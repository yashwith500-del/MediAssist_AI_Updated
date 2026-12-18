"""MediAssist deterministic screening rules. Not a diagnostic system."""
import math

def _valid_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)

def _reading(value, unit, low, high, label, low_text, high_text):
    if value is None:
        return {"value": None, "unit": unit, "status": "UNAVAILABLE",
                "message": f"{label} measurement is unavailable."}
    if not _valid_number(value):
        return {"value": None, "unit": unit, "status": "INVALID",
                "message": f"{label} measurement is invalid."}
    if value < low:
        return {"value": value, "unit": unit, "status": "LOW", "message": low_text}
    if value > high:
        return {"value": value, "unit": unit, "status": "HIGH", "message": high_text}
    return {"value": value, "unit": unit, "status": "NORMAL",
            "message": f"{label} is within the configured reference range."}

def classify_heart_rate(value):
    if value is None:
        return {"value":None,"unit":"BPM","status":"UNAVAILABLE","message":"Heart rate unavailable."}
    if not _valid_number(value) or value <= 0 or value > 250:
        return {"value":None,"unit":"BPM","status":"INVALID","message":"Heart-rate value is invalid."}
    if value < 60:
        status, msg = "LOW", "Below the typical adult resting reference of 60–100 BPM; may occur with athletic conditioning, medicines or bradycardia."
    elif value > 100:
        status, msg = "HIGH", "Above the typical adult resting reference of 60–100 BPM; possible factors include activity, stress, fever, dehydration, anemia or tachycardia."
    else:
        status, msg = "NORMAL", "Within the typical adult resting reference of 60–100 BPM."
    return {"value":value,"unit":"BPM","status":status,"message":msg}

def classify_spo2(value):
    if value is None:
        return {"value":None,"unit":"%","status":"UNAVAILABLE","message":"SpO2 unavailable; valid optical samples may still be collecting."}
    if not _valid_number(value) or value <= 0 or value > 100:
        return {"value":None,"unit":"%","status":"INVALID","message":"SpO2 value is invalid."}
    if value < 90:
        status, msg = "CRITICAL", "Below 90%; a genuine reading at this level can indicate severe hypoxemia and warrants emergency medical assessment."
    elif value <= 92:
        status, msg = "VERY_LOW", "90–92%; significantly below expected adult levels and needs prompt medical assessment."
    elif value <= 94:
        status, msg = "LOW", "93–94%; below the usual adult reference. Repeat carefully and seek medical advice."
    else:
        status, msg = "NORMAL", "Within the configured 95–100% adult reference."
    return {"value":value,"unit":"%","status":status,"message":msg}

def classify_body_temperature(value):
    if value is None:
        return {"value":None,"unit":"°C","status":"UNAVAILABLE",
                "message":"Human body temperature unavailable. MAX30102 sensor_temperature is chip temperature and cannot be used for fever screening."}
    if not _valid_number(value) or value < 25 or value > 45:
        return {"value":None,"unit":"°C","status":"INVALID","message":"Body-temperature measurement is invalid."}
    if value < 35:
        status, msg = "CRITICAL", "Below 35°C; possible hypothermia requires urgent assessment."
    elif value < 36.1:
        status, msg = "LOW", "Below the common body-temperature reference; measurement method and environment matter."
    elif value <= 37.2:
        status, msg = "NORMAL", "Within the common body-temperature reference."
    elif value < 38:
        status, msg = "ELEVATED", "Elevated body temperature; monitor symptoms and measurement conditions."
    else:
        status, msg = "HIGH", "In the fever range; infection and inflammation are among possible causes."
    return {"value":value,"unit":"°C","status":status,"message":msg}

def analyze_vitals(heart_rate=None, spo2=None, body_temperature=None):
    hr, ox, temp = classify_heart_rate(heart_rate), classify_spo2(spo2), classify_body_temperature(body_temperature)
    statuses = (hr["status"], ox["status"], temp["status"])
    findings, conditions = [], []
    if hr["status"] in ("LOW","HIGH"):
        findings.append(hr["message"])
        conditions.append("Bradycardia" if hr["status"]=="LOW" else "Tachycardia")
    if ox["status"] in ("LOW","VERY_LOW","CRITICAL"):
        findings.append(ox["message"]); conditions.append("Hypoxemia is a possible concern if a low reading is confirmed.")
    if temp["status"] in ("LOW","CRITICAL","ELEVATED","HIGH"):
        findings.append(temp["message"])
        if temp["status"]=="CRITICAL": conditions.append("Possible hypothermia.")
    if hr["status"]=="HIGH" and temp["status"]=="HIGH" and ox["status"] in ("LOW","VERY_LOW","CRITICAL"):
        conditions.append("A severe respiratory infection or sepsis may need clinical consideration; these readings cannot identify either condition.")
    elif hr["status"]=="HIGH" and ox["status"] in ("LOW","VERY_LOW","CRITICAL"):
        conditions.append("Respiratory or cardiovascular illness may need clinical assessment.")
    elif temp["status"]=="HIGH" and hr["status"]=="HIGH":
        conditions.append("Infection, fever-related tachycardia or dehydration may be considered.")
    if not findings:
        findings.append("No abnormality identified among the available valid measurements.")
    if "CRITICAL" in statuses:
        risk, emergency = "CRITICAL", True
    elif "VERY_LOW" in statuses:
        risk, emergency = "HIGH", True
    elif "LOW" in statuses or "HIGH" in statuses or "ELEVATED" in statuses:
        risk, emergency = "MODERATE", False
    else:
        risk, emergency = "LOW", False
    return {"risk_level":risk,"emergency_attention":emergency,
            "measurements":{"heart_rate":hr,"spo2":ox,"body_temperature":temp},
            "findings":findings,"possible_conditions":conditions,
            "limitations":["Adult resting reference ranges only; age and context affect interpretation.",
                           "MAX30102 chip temperature is not body temperature.",
                           "Prototype RED/IR SpO2 estimate is experimental and not clinically validated.",
                           "This is screening support, not a diagnosis."]}
