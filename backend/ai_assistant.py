import json, logging, os, time
from pathlib import Path
from dotenv import load_dotenv
from google import genai

PROJECT_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(PROJECT_ROOT / ".env")
API_KEY = os.getenv("GEMINI_API_KEY")
MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
logger = logging.getLogger("mediassist.ai")
client = genai.Client(api_key=API_KEY) if API_KEY else None
MAX_HISTORY_MESSAGES = 12
MAX_MESSAGE_LENGTH = 2500

SYSTEM_INSTRUCTIONS = """
You are MediAssist AI, a warm, professional educational health-monitoring assistant.
You are not a doctor and must not claim to diagnose disease or replace medical care.

CONVERSATION FLOW:
- At the start of a new conversation, ask ONLY: "Hello! Welcome to MediAssist. What is your name?"
- Do not ask age automatically after the name.
- After the user gives a name, greet them by name and explain the available fresh readings in this order: heart rate, MAX30102 sensor temperature, then SpO2. Explain each separately and compare valid values with the provided reference classifications.
- Ask how the person is feeling, then ask one relevant follow-up question at a time.
- Keep the conversation context from supplied history. Never repeat questions already answered.
- Do not force a rigid multi-heading report in ordinary chat.

LIVE DATA RULES:
- The JSON VITAL CONTEXT supplied with each request is authoritative and current for this request.
- Never invent, estimate, assume, or reuse values from previous turns.
- A null value means unavailable. Do not call null or zero a normal measurement.
- A sensor temperature from MAX30102 is chip temperature, NOT body temperature, fever, or room temperature. Never infer fever/hypothermia from it.
- The SpO2 value is an experimental RED/IR estimate, not clinically validated. Label it as an experimental prototype estimate when discussing it.
- If data_mode is WAITING/UNAVAILABLE or fresh is false, explain that fresh data is unavailable and do not analyse stale measurements.
- Use the included clinical_analysis classifications as deterministic backend screening output; do not override or invent classifications.
- Only discuss possible conditions as possibilities, never confirmed diagnoses. Vital signs alone cannot distinguish pneumonia, COVID-19, sepsis or other diseases.

REFERENCE INTERPRETATION:
- Adult resting heart rate reference: 60–100 BPM; context, age, fitness and medicines matter.
- SpO2 reference used by this prototype: 95–100%; low readings require repeat measurement and clinical assessment. Severe symptoms or a very low reading need urgent attention.
- Human body temperature cannot currently be assessed by this hardware.
- If severe breathlessness, chest pain, fainting, blue/grey lips, new confusion or other emergency symptoms are reported, tell the user to seek emergency medical help immediately; do not delay for more chat.

Be clear, supportive, concise, and explain what a higher or lower value may mean without overclaiming.
"""

def is_ai_ready():
    return client is not None

def prepare_history(history):
    result = []
    if not isinstance(history, list):
        return result
    for item in history[-MAX_HISTORY_MESSAGES:]:
        if not isinstance(item, dict):
            continue
        role, text = item.get("role"), item.get("text")
        if role in ("user", "model") and isinstance(text, str) and text.strip():
            result.append(("User" if role == "user" else "MediAssist AI") + ": " + text[:MAX_MESSAGE_LENGTH])
    return result

def get_ai_response(question, history=None, vitals_context=None):
    if not isinstance(question, str) or not question.strip():
        return "Please enter a message."
    if client is None:
        return "Gemini is not configured. Check GEMINI_API_KEY in your local .env file."
    context_json = json.dumps(vitals_context or {"fresh":False}, ensure_ascii=False, allow_nan=False)
    history_text = "\n\n".join(prepare_history(history))
    prompt = (
        "CURRENT VITAL CONTEXT (authoritative JSON; do not make up missing values):\n"
        + context_json
        + "\n\nCONVERSATION HISTORY:\n" + (history_text or "(New conversation)")
        + "\n\nLATEST USER MESSAGE:\n" + question.strip()
        + "\n\nRespond to the latest message. Follow the system instructions."
    )
    started = time.monotonic()
    try:
        result = client.interactions.create(
            model=MODEL,
            input=prompt,
            system_instruction=SYSTEM_INSTRUCTIONS,
            background=False,
            timeout=45
        )
        answer = (getattr(result, "output_text", None) or "").strip()
        logger.info("Gemini completed in %.2fs", time.monotonic()-started)
        return answer or "I couldn't generate a response. Please try again."
    except Exception as exc:
        logger.exception("Gemini request failed (%s)", type(exc).__name__)
        return "MediAssist AI couldn't generate a response right now. Check the backend terminal, internet connection, Gemini API key and model setting."
