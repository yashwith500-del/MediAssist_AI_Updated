
import json
import logging
import os
import time
from pathlib import Path

from dotenv import load_dotenv
from google import genai

PROJECT_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(PROJECT_ROOT / ".env")

MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")

logger = logging.getLogger("mediassist.ai")

_client = None
_client_key = None

MAX_HISTORY_MESSAGES = 12
MAX_MESSAGE_LENGTH = 2500

SYSTEM_INSTRUCTIONS = """
You are MediAssist AI, a warm, professional educational health-monitoring assistant.
You are not a doctor and must not claim to diagnose disease or replace medical care.

CONVERSATION FLOW:
- At the start of a new conversation, ask ONLY: "Hello! Welcome to MediAssist. What is your name?"
- Do not ask age automatically after the name.
- After the user gives a name, greet them by name and explain the available fresh readings in this order: heart rate, MAX30102 sensor temperature, then SpO2.
- Ask how the person is feeling, then ask one relevant follow-up question at a time.
- Keep conversation context from supplied history. Never repeat questions already answered.
- Do not force a rigid multi-heading report in ordinary chat.

LIVE DATA RULES:
- The JSON VITAL CONTEXT supplied with each request is authoritative and current.
- Never invent, estimate, assume, or reuse values from previous turns.
- A null value means unavailable. Do not call null or zero a normal measurement.
- MAX30102 sensor temperature is chip temperature, NOT body temperature, fever, or room temperature.
- SpO2 is an experimental RED/IR estimate, not clinically validated.
- If data_mode is WAITING/UNAVAILABLE or fresh is false, explain that fresh data is unavailable.
- Use included clinical_analysis classifications as deterministic backend screening output.
- Discuss possible conditions only as possibilities, never confirmed diagnoses.
- Vital signs alone cannot distinguish pneumonia, COVID-19, sepsis or other diseases.

REFERENCE INTERPRETATION:
- Adult resting heart rate reference: 60–100 BPM; context matters.
- Prototype SpO2 reference: 95–100%; low readings require repeat measurement and clinical assessment.
- Human body temperature cannot currently be assessed by this hardware.
- Severe breathlessness, chest pain, fainting, blue/grey lips or new confusion require immediate emergency medical help.

Be clear, supportive, concise, and avoid overclaiming.
"""


def get_gemini_client():
    """
    Read the API key when needed instead of relying only on
    the value available when this module was first imported.
    """
    global _client, _client_key

    api_key = os.getenv("GEMINI_API_KEY")

    if not api_key or not api_key.strip():
        _client = None
        _client_key = None
        logger.error("GEMINI_API_KEY is not available in this process.")
        return None

    api_key = api_key.strip()

    if _client is None or _client_key != api_key:
        try:
            _client = genai.Client(api_key=api_key)
            _client_key = api_key
            logger.info("Gemini client initialized successfully.")
        except Exception:
            _client = None
            _client_key = None
            logger.exception("Gemini client initialization failed.")
            return None

    return _client


def is_ai_ready():
    return get_gemini_client() is not None


def prepare_history(history):
    result = []

    if not isinstance(history, list):
        return result

    for item in history[-MAX_HISTORY_MESSAGES:]:
        if not isinstance(item, dict):
            continue

        role = item.get("role")
        text = item.get("text")

        if role in ("user", "model") and isinstance(text, str) and text.strip():
            name = "User" if role == "user" else "MediAssist AI"
            result.append(name + ": " + text[:MAX_MESSAGE_LENGTH])

    return result


def get_ai_response(question, history=None, vitals_context=None):
    if not isinstance(question, str) or not question.strip():
        return "Please enter a message."

    client = get_gemini_client()

    if client is None:
        return (
            "Gemini API key is not available to the running backend. "
            "Please check the GEMINI_API_KEY environment variable "
            "in the deployed service."
        )

    try:
        context_json = json.dumps(
            vitals_context or {"fresh": False},
            ensure_ascii=False,
            allow_nan=False
        )

        history_text = "\n\n".join(prepare_history(history))

        prompt = (
            "CURRENT VITAL CONTEXT (authoritative JSON; do not make up missing values):\n"
            + context_json
            + "\n\nCONVERSATION HISTORY:\n"
            + (history_text or "(New conversation)")
            + "\n\nLATEST USER MESSAGE:\n"
            + question.strip()
            + "\n\nRespond to the latest message. Follow the system instructions."
        )

        started = time.monotonic()

        result = client.interactions.create(
            model=os.getenv("GEMINI_MODEL", MODEL),
            input=prompt,
            system_instruction=SYSTEM_INSTRUCTIONS,
            background=False,
            timeout=45
        )

        answer = (getattr(result, "output_text", None) or "").strip()

        logger.info(
            "Gemini completed in %.2f seconds",
            time.monotonic() - started
        )

        return answer or "I couldn't generate a response. Please try again."

    except Exception as exc:
        logger.exception(
            "Gemini request failed (%s)",
            type(exc).__name__
        )

        return (
            "MediAssist AI couldn't generate a response right now. "
            "Please check the backend logs and Gemini model configuration."
        )
