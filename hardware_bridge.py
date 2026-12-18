"""Relay Arduino Nano JSON readings from Windows COM port to MediAssist on Render.

Required local .env values:
    HARDWARE_INGEST_TOKEN=<same secret configured on Render>

Optional:
    ARDUINO_PORT=COM5
    ARDUINO_BAUD_RATES=9600,115200
    MEDIASSIST_URL=https://mediassist-ai-gd7t.onrender.com
"""
import json
import os
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import serial
from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent
load_dotenv(PROJECT_ROOT / ".env")

SERIAL_PORT = os.getenv("ARDUINO_PORT", "COM5").strip()
BAUD_RATES = [
    int(value.strip())
    for value in os.getenv("ARDUINO_BAUD_RATES", "9600,115200").split(",")
    if value.strip().isdigit()
]
BASE_URL = os.getenv("MEDIASSIST_URL", "https://mediassist-ai-gd7t.onrender.com").rstrip("/")
INGEST_TOKEN = os.getenv("HARDWARE_INGEST_TOKEN", "").strip()
ENDPOINT = BASE_URL + "/api/hardware"


def is_vitals_message(payload):
    if not isinstance(payload, dict):
        return False
    if payload.get("type") not in (None, "vitals"):
        return False
    return "finger_detected" in payload and any(
        key in payload for key in ("heart_rate_bpm", "heart_rate", "spo2_percent", "spo2")
    )


def post_to_render(payload):
    body = json.dumps(payload, allow_nan=False).encode("utf-8")
    request = Request(
        ENDPOINT,
        data=body,
        headers={
            "Content-Type": "application/json",
            "Authorization": "Bearer " + INGEST_TOKEN,
            "User-Agent": "MediAssist-Local-Hardware-Bridge/1.0",
        },
        method="POST",
    )
    try:
        with urlopen(request, timeout=12) as response:
            result = response.read(500).decode("utf-8", errors="replace")
            print(f"[Render] HTTP {response.status}: {result}")
            return 200 <= response.status < 300
    except HTTPError as exc:
        detail = exc.read(500).decode("utf-8", errors="replace")
        print(f"[Render] HTTP {exc.code}: {detail}")
    except (URLError, TimeoutError, OSError) as exc:
        print(f"[Render] Upload failed: {exc}")
    return False


def open_and_detect_stream():
    """Try both common baud rates; select the first one that emits vitals JSON."""
    for baud in BAUD_RATES:
        port = None
        try:
            print(f"\n[Arduino] Opening {SERIAL_PORT} at {baud} baud...")
            port = serial.Serial(SERIAL_PORT, baudrate=baud, timeout=1)
            time.sleep(2)  # Nano may reset when the serial port opens.
            deadline = time.monotonic() + 12
            while time.monotonic() < deadline:
                raw = port.readline()
                if not raw:
                    continue
                line = raw.decode("utf-8", errors="replace").strip()
                if not line:
                    continue
                print(f"[Serial {baud}] {line[:300]}")
                try:
                    payload = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if is_vitals_message(payload):
                    print(f"[Arduino] Valid vitals JSON detected at {baud} baud.")
                    return port, baud, payload
            print(f"[Arduino] No vitals JSON detected at {baud} baud.")
        except (serial.SerialException, OSError) as exc:
            print(f"[Arduino] Could not read {SERIAL_PORT} at {baud}: {exc}")
        if port is not None and port.is_open:
            port.close()
    return None, None, None


def main():
    if not INGEST_TOKEN:
        raise SystemExit(
            "HARDWARE_INGEST_TOKEN is missing. Add it to the project-root .env "
            "and to the Render service environment."
        )
    if not BAUD_RATES:
        raise SystemExit("ARDUINO_BAUD_RATES contains no valid baud rates.")

    print("MediAssist Arduino-to-Render bridge")
    print(f"Serial port: {SERIAL_PORT}; baud-rate candidates: {BAUD_RATES}")
    print(f"Render endpoint: {ENDPOINT}")
    print("Press Ctrl+C to stop. Keep this computer and Arduino connected.")

    while True:
        port, baud, first_payload = open_and_detect_stream()
        if port is None:
            print("\nNo vitals JSON received. Check the Arduino sketch's Serial.begin() and Serial.println().")
            print("Retrying in 5 seconds...\n")
            time.sleep(5)
            continue

        try:
            post_to_render(first_payload)
            while True:
                raw = port.readline()
                if not raw:
                    continue
                line = raw.decode("utf-8", errors="replace").strip()
                if not line:
                    continue
                print(f"[Serial {baud}] {line[:300]}")
                try:
                    payload = json.loads(line)
                except json.JSONDecodeError:
                    print("[Bridge] Ignored non-JSON serial line.")
                    continue
                if not is_vitals_message(payload):
                    print("[Bridge] JSON does not contain the expected vitals fields.")
                    continue
                post_to_render(payload)
        except KeyboardInterrupt:
            print("\nBridge stopped by user.")
            break
        except (serial.SerialException, OSError) as exc:
            print(f"\n[Arduino] Serial connection lost: {exc}")
        finally:
            if port is not None and port.is_open:
                port.close()

        print("Reconnecting in 3 seconds...")
        time.sleep(3)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nBridge stopped.")
