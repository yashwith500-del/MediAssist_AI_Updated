
"""
MediAssist AI - Clinical Risk Interpretation Engine

Classifies adult resting heart rate, SpO2 and actual
human body temperature.

IMPORTANT:
- Sensor/chip temperature is not body temperature.
- This engine provides screening information, not diagnoses.
"""

def classify_heart_rate(value):
    if value is None:
        return {
            "value": None,
            "status": "UNAVAILABLE",
            "message": "Heart rate reading is unavailable."
        }

    value = float(value)

    if value < 0:
        status = "INVALID"
        message = "Invalid heart rate measurement."
    elif value < 60:
        status = "LOW"
        message = (
            "Heart rate is below the typical adult resting range "
            "of 60–100 BPM. Possible explanations include athletic "
            "conditioning, medication effects or bradycardia."
        )
    elif value <= 100:
        status = "NORMAL"
        message = "Heart rate is within the typical adult resting range."
    else:
        status = "HIGH"
        message = (
            "Heart rate is above the typical adult resting range. "
            "Possible explanations include fever, dehydration, "
            "anemia or tachycardia."
        )

    return {
        "value": value,
        "status": status,
        "message": message
    }


def classify_spo2(value):
    if value is None:
        return {
            "value": None,
            "status": "UNAVAILABLE",
            "message": "SpO2 reading is unavailable."
        }

    value = float(value)

    if value < 0 or value > 100:
        status = "INVALID"
        message = "Invalid SpO2 measurement."
    elif value < 90:
        status = "CRITICAL"
        message = (
            "Oxygen saturation is below 90%. This can indicate "
            "severe hypoxemia. Seek emergency medical assessment."
        )
    elif value <= 92:
        status = "VERY_LOW"
        message = (
            "Oxygen saturation is significantly below the expected "
            "range. Prompt medical assessment is needed."
        )
    elif value <= 94:
        status = "LOW"
        message = (
            "Oxygen saturation is below the typical range. "
            "Repeat the measurement and seek medical advice."
        )
    else:
        status = "NORMAL"
        message = "Oxygen saturation is within the typical adult range."

    return {
        "value": value,
        "status": status,
        "message": message
    }


def classify_body_temperature(value):
    if value is None:
        return {
            "value": None,
            "status": "UNAVAILABLE",
            "message": (
                "Human body temperature is unavailable. "
                "The MAX30102 measures its internal chip temperature."
            )
        }

    value = float(value)

    if value < 25 or value > 45:
        status = "INVALID"
        message = "Body temperature measurement is outside the supported range."
    elif value < 35:
        status = "CRITICAL"
        message = (
            "Body temperature is below 35°C. This may indicate "
            "hypothermia and requires urgent medical assessment."
        )
    elif value < 36.1:
        status = "LOW"
        message = "Body temperature is below the common reference range."
    elif value <= 37.2:
        status = "NORMAL"
        message = "Body temperature is within the common reference range."
    elif value < 38:
        status = "ELEVATED"
        message = "Body temperature is elevated."
    else:
        status = "HIGH"
        message = (
            "Body temperature is in the fever range. "
            "Possible explanations include infection or inflammation."
        )

    return {
        "value": value,
        "status": status,
        "message": message
    }


def analyze_vitals(heart_rate=None, spo2=None, body_temperature=None):
    """
    body_temperature must be a genuine human body temperature
    measurement, never MAX30102 sensor_temperature.
    """

    hr = classify_heart_rate(heart_rate)
    oxygen = classify_spo2(spo2)
    temp = classify_body_temperature(body_temperature)

    findings = []
    possible_conditions = []
    emergency = False

    # Individual abnormalities
    if hr["status"] == "HIGH":
        findings.append("Elevated resting heart rate.")

    if hr["status"] == "LOW":
        findings.append("Low resting heart rate.")

    if oxygen["status"] in ("LOW", "VERY_LOW", "CRITICAL"):
        findings.append("Reduced oxygen saturation.")

    if temp["status"] in ("ELEVATED", "HIGH"):
        findings.append("Elevated body temperature.")

    if temp["status"] in ("LOW", "CRITICAL"):
        findings.append("Low body temperature.")

    # Combined patterns
    if (
        hr["status"] == "HIGH"
        and temp["status"] == "HIGH"
        and oxygen["status"] in ("LOW", "VERY_LOW", "CRITICAL")
    ):
        possible_conditions.append(
            "Severe respiratory infection or sepsis may need consideration."
        )

    if (
        hr["status"] == "HIGH"
        and oxygen["status"] in ("LOW", "VERY_LOW", "CRITICAL")
    ):
        possible_conditions.append(
            "Respiratory or cardiovascular conditions associated "
            "with low oxygen may need consideration."
        )

    if (
        temp["status"] == "HIGH"
        and hr["status"] == "HIGH"
    ):
        possible_conditions.append(
            "Infection, fever-related tachycardia or dehydration "
            "may need consideration."
        )

    if oxygen["status"] in ("LOW", "VERY_LOW", "CRITICAL"):
        possible_conditions.append("Hypoxemia.")

    if temp["status"] == "CRITICAL":
        possible_conditions.append("Possible hypothermia.")

    if not possible_conditions and not findings:
        possible_conditions.append(
            "No abnormal pattern identified in the available measurements."
        )

    # Risk classification
    if oxygen["status"] == "CRITICAL" or temp["status"] == "CRITICAL":
        risk = "CRITICAL"
        emergency = True
    elif oxygen["status"] == "VERY_LOW":
        risk = "HIGH"
    elif oxygen["status"] == "LOW":
        risk = "MODERATE"
    elif (
        hr["status"] in ("HIGH", "LOW")
        or temp["status"] in ("HIGH", "LOW", "ELEVATED")
    ):
        risk = "MODERATE"
    else:
        risk = "LOW"

    return {
        "risk_level": risk,
        "emergency_attention": emergency,
        "measurements": {
            "heart_rate": hr,
            "spo2": oxygen,
            "body_temperature": temp
        },
        "findings": findings,
        "possible_conditions": possible_conditions,
        "disclaimer": (
            "This is a screening interpretation, not a medical diagnosis. "
            "Symptoms and clinical examination are also important."
        )
    }
