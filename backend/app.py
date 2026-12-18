import os, json, time, math, logging, threading, hmac
from collections import deque
from pathlib import Path

import serial
from flask import Flask, jsonify, request, send_from_directory

try:
    from .ai_assistant import get_ai_response, is_ai_ready
    from .clinical_engine import analyze_vitals
except ImportError:
    from ai_assistant import get_ai_response, is_ai_ready
    from clinical_engine import analyze_vitals

PROJECT_ROOT = Path(__file__).resolve().parent.parent
FRONTEND_DIR = PROJECT_ROOT / "frontend"
SERIAL_PORT = os.getenv("ARDUINO_PORT", "COM5")
BAUD_RATE = 115200
DATA_TIMEOUT = 4
SAMPLE_WINDOW = 100
SPO2_UPDATE_INTERVAL = 25
FINGER_THRESHOLD = 50000

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("mediassist")
app = Flask(__name__, static_folder=None)

data_lock = threading.Lock()
serial_start_lock = threading.Lock()
latest_data = {
    "serial_connected": False, "heart_sensor": "not_found",
    "finger_detected": False, "heart_rate_bpm": None,
    "spo2_percent": None, "sensor_temperature": None,
    "red": None, "ir": None, "last_received": None
}
heart_history = deque(maxlen=60)
spo2_history = deque(maxlen=60)
red_samples, ir_samples = deque(maxlen=SAMPLE_WINDOW), deque(maxlen=SAMPLE_WINDOW)
sample_counter = 0
serial_thread_started = False

def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)

def calculate_spo2(red_values, ir_values):
    """Experimental AC/DC estimate. Not clinically validated."""
    if len(red_values) < SAMPLE_WINDOW or len(ir_values) < SAMPLE_WINDOW:
        return None
    red_mean, ir_mean = sum(red_values)/len(red_values), sum(ir_values)/len(ir_values)
    if red_mean <= 0 or ir_mean <= 0:
        return None
    red_ac = math.sqrt(sum((x-red_mean)**2 for x in red_values)/len(red_values))
    ir_ac = math.sqrt(sum((x-ir_mean)**2 for x in ir_values)/len(ir_values))
    if ir_ac <= 0:
        return None
    ratio = (red_ac/red_mean)/(ir_ac/ir_mean)
    value = 110 - 25*ratio
    return round(value, 1) if math.isfinite(value) and 70 <= value <= 100 else None

def _clear_finger_locked():
    global sample_counter
    red_samples.clear(); ir_samples.clear(); sample_counter = 0
    latest_data.update(finger_detected=False, heart_rate_bpm=None,
                       spo2_percent=None, sensor_temperature=None,
                       red=None, ir=None)

def update_hardware_data(data):
    global sample_counter
    if not isinstance(data, dict):
        return
    finger = data.get("finger_detected") is True
    red, ir = data.get("red"), data.get("ir")
    hr, temp = data.get("heart_rate"), data.get("sensor_temperature")
    with data_lock:
        latest_data["serial_connected"] = True
        latest_data["heart_sensor"] = "connected"
        latest_data["last_received"] = time.time()
        if not finger:
            _clear_finger_locked()
            return
        latest_data["finger_detected"] = True
        latest_data["heart_rate_bpm"] = round(float(hr), 1) if _number(hr) and 40 <= hr <= 180 else None
        latest_data["sensor_temperature"] = round(float(temp), 1) if _number(temp) and -20 <= temp <= 100 else None
        latest_data["red"] = int(red) if _number(red) and red > 0 else None
        latest_data["ir"] = int(ir) if _number(ir) and ir >= FINGER_THRESHOLD else None
        if latest_data["heart_rate_bpm"] is not None:
            heart_history.append(latest_data["heart_rate_bpm"])
        if latest_data["red"] is not None and latest_data["ir"] is not None:
            red_samples.append(float(red)); ir_samples.append(float(ir)); sample_counter += 1
            if len(red_samples) == SAMPLE_WINDOW and (sample_counter-SAMPLE_WINDOW) % SPO2_UPDATE_INTERVAL == 0:
                value = calculate_spo2(list(red_samples), list(ir_samples))
                latest_data["spo2_percent"] = value
                if value is not None:
                    spo2_history.append(value)
        else:
            red_samples.clear(); ir_samples.clear(); sample_counter = 0
            latest_data["spo2_percent"] = None

def _valid_measurement(value, low, high):
    return _number(value) and low <= value <= high


def update_bridge_data(data):
    """Accept measurements relayed by the Windows USB-to-cloud bridge."""
    if not isinstance(data, dict):
        return False
    if data.get("type") not in (None, "vitals"):
        return False
    if "finger_detected" not in data or not isinstance(data.get("finger_detected"), bool):
        return False

    finger = data["finger_detected"]
    heart_rate = data.get("heart_rate_bpm", data.get("heart_rate"))
    spo2 = data.get("spo2_percent", data.get("spo2"))
    temperature = data.get("sensor_temperature", data.get("temperature"))
    red = data.get("red")
    ir = data.get("ir")

    with data_lock:
        latest_data["serial_connected"] = True
        latest_data["heart_sensor"] = str(data.get("heart_sensor") or "connected")[:40]
        latest_data["last_received"] = time.time()

        if not finger:
            _clear_finger_locked()
            return True

        latest_data["finger_detected"] = True
        latest_data["heart_rate_bpm"] = (
            round(float(heart_rate), 1)
            if _valid_measurement(heart_rate, 40, 180) else None
        )
        latest_data["spo2_percent"] = (
            round(float(spo2), 1)
            if _valid_measurement(spo2, 70, 100) else None
        )
        latest_data["sensor_temperature"] = (
            round(float(temperature), 1)
            if _valid_measurement(temperature, -20, 100) else None
        )
        latest_data["red"] = int(red) if _number(red) and red > 0 else None
        latest_data["ir"] = int(ir) if _number(ir) and ir > 0 else None

        if latest_data["heart_rate_bpm"] is not None:
            heart_history.append(latest_data["heart_rate_bpm"])
        if latest_data["spo2_percent"] is not None:
            spo2_history.append(latest_data["spo2_percent"])

    return True


def serial_reader():
    while True:
        port = None
        try:
            logger.info("Connecting to %s at %s baud", SERIAL_PORT, BAUD_RATE)
            port = serial.Serial(SERIAL_PORT, BAUD_RATE, timeout=2)
            time.sleep(2); port.reset_input_buffer()
            with data_lock:
                latest_data["serial_connected"] = True
                latest_data["heart_sensor"] = "connected"
            logger.info("Arduino connected")
            while True:
                raw = port.readline()
                if not raw:
                    continue
                line = raw.decode("utf-8", errors="ignore").strip()
                if not (line.startswith("{") and line.endswith("}")):
                    continue
                try:
                    payload = json.loads(line)
                    if isinstance(payload, dict):
                        update_hardware_data(payload)
                except json.JSONDecodeError:
                    logger.warning("Ignored malformed Arduino JSON")
        except (serial.SerialException, OSError) as exc:
            logger.warning("Serial connection unavailable: %s", exc)
            with data_lock:
                latest_data["serial_connected"] = False
                latest_data["heart_sensor"] = "not_found"
                latest_data["last_received"] = None
                _clear_finger_locked()
        except Exception:
            logger.exception("Unexpected serial reader failure")
            with data_lock:
                latest_data["serial_connected"] = False
                latest_data["last_received"] = None
                _clear_finger_locked()
        finally:
            if port and port.is_open:
                port.close()
            time.sleep(3)

def start_serial_reader():
    global serial_thread_started
    with serial_start_lock:
        if serial_thread_started:
            return
        threading.Thread(target=serial_reader, daemon=True, name="MediAssistSerial").start()
        serial_thread_started = True

def current_snapshot():
    with data_lock:
        snap = dict(latest_data)
        hr_hist, ox_hist = list(heart_history), list(spo2_history)
    fresh = snap["last_received"] is not None and time.time()-snap["last_received"] <= DATA_TIMEOUT
    if not fresh:
        snap.update(finger_detected=False, heart_rate_bpm=None, spo2_percent=None,
                    sensor_temperature=None, red=None, ir=None)
    snap["data_fresh"] = fresh
    return snap, hr_hist, ox_hist

def public_vitals():
    snap, hh, sh = current_snapshot()
    connected = snap["serial_connected"]
    finger = snap["finger_detected"] and snap["data_fresh"]
    if not connected:
        mode, msg = "UNAVAILABLE", "Arduino is not connected. Check COM5 and USB."
    elif not snap["data_fresh"]:
        mode, msg = "WAITING", "No fresh Arduino data received."
    elif not finger:
        mode, msg = "WAITING", "Place your finger on the sensor."
    elif snap["spo2_percent"] is None:
        mode, msg = "CALCULATING", "Collecting valid RED and IR samples for the experimental SpO2 estimate."
    else:
        mode, msg = "HARDWARE", "Fresh readings received from the MAX30102."
    return {
        "mode": mode, "message": msg, "heart_rate": snap["heart_rate_bpm"],
        "temperature": snap["sensor_temperature"], "sensor_temperature": snap["sensor_temperature"],
        "spo2": snap["spo2_percent"], "red": snap["red"], "ir": snap["ir"],
        "finger_detected": bool(finger), "heart_sensor": snap["heart_sensor"],
        "arduino_connected": connected, "last_received": snap["last_received"],
        "data_fresh": snap["data_fresh"],
        "spo2_method": "experimental_red_ir_estimate",
        "history": {"heart_rate": hh, "temperature": [], "spo2": sh}
    }

@app.get("/api/status")
def status():
    snap, _, _ = current_snapshot()
    return jsonify({"project":"MediAssist AI","status":"online",
                    "gemini_connected":is_ai_ready(),
                    "arduino_connected":snap["serial_connected"],
                    "finger_detected":snap["finger_detected"],
                    "message":"Backend is running."})

@app.get("/api/vitals")
def vitals():
    return jsonify(public_vitals())


@app.post("/api/hardware")
def receive_hardware():
    """Authenticated endpoint for fresh readings relayed from the local Arduino bridge."""
    expected_token = os.getenv("HARDWARE_INGEST_TOKEN", "").strip()
    if not expected_token:
        return jsonify({"accepted": False, "error": "Hardware ingestion is not configured."}), 503

    supplied = request.headers.get("Authorization", "")
    prefix = "Bearer "
    if not supplied.startswith(prefix) or not hmac.compare_digest(supplied[len(prefix):], expected_token):
        return jsonify({"accepted": False, "error": "Unauthorized hardware sender."}), 401

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"accepted": False, "error": "Expected a JSON object."}), 400
    if not update_bridge_data(payload):
        return jsonify({"accepted": False, "error": "Unsupported or incomplete sensor payload."}), 400

    return jsonify({"accepted": True, "data": public_vitals()}), 200

@app.get("/api/clinical-analysis")
def clinical_analysis():
    vitals_data = public_vitals()
    if not vitals_data["data_fresh"] or not vitals_data["finger_detected"]:
        return jsonify({"available":False,"message":vitals_data["message"],
                        "measurements":None})
    # No human body-temperature sensor is installed.
    analysis = analyze_vitals(
        heart_rate=vitals_data["heart_rate"],
        spo2=vitals_data["spo2"],
        body_temperature=None
    )
    return jsonify({"available":True,"analysis":analysis})

@app.get("/")
def home():
    return send_from_directory(str(FRONTEND_DIR), "index.html")

@app.get("/css/<path:filename>")
def serve_css(filename):
    return send_from_directory(str(FRONTEND_DIR/"css"), filename)

@app.get("/js/<path:filename>")
def serve_js(filename):
    return send_from_directory(str(FRONTEND_DIR/"js"), filename)

@app.get("/vital/<vital_name>")
def vital_detail(vital_name):
    if vital_name not in {"heart-rate","temperature","spo2"}:
        return "Vital page not found", 404
    return send_from_directory(str(FRONTEND_DIR), "vital.html")

@app.post("/api/chat")
def chat():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error":"Invalid request format."}), 400
    question = data.get("question")
    if not isinstance(question, str) or not question.strip() or len(question) > 3000:
        return jsonify({"error":"Enter a message up to 3000 characters."}), 400
    if not is_ai_ready():
        return jsonify({"error":"Gemini is not configured. Check GEMINI_API_KEY in .env."}), 503
    history = data.get("history", [])
    if not isinstance(history, list):
        history = []
    vitals_data = public_vitals()
    clinical = None
    if vitals_data["data_fresh"] and vitals_data["finger_detected"]:
        clinical = analyze_vitals(heart_rate=vitals_data["heart_rate"],
                                  spo2=vitals_data["spo2"],
                                  body_temperature=None)
    context = {
        "data_mode": vitals_data["mode"],
        "fresh": vitals_data["data_fresh"],
        "finger_detected": vitals_data["finger_detected"],
        "heart_rate_bpm": vitals_data["heart_rate"],
        "spo2_percent": vitals_data["spo2"],
        "max30102_sensor_temperature_c": vitals_data["sensor_temperature"],
        "human_body_temperature_c": None,
        "spo2_is_experimental": True,
        "clinical_analysis": clinical
    }
    answer = get_ai_response(question=question, history=history, vitals_context=context)
    return jsonify({"answer":answer,"mode":"GEMINI_AI","vitals_context":context})

if __name__ == "__main__":
    port = int(os.getenv("PORT","5001"))
    print(f"MediAssist AI: http://127.0.0.1:{port}")
    print(f"Serial: {SERIAL_PORT} @ {BAUD_RATE}")
    start_serial_reader()
    app.run(host="127.0.0.1", port=port, debug=False, use_reloader=False)
