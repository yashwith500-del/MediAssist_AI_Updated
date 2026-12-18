# MediAssist AI — integrated prototype

## Run
1. Create `.env` from `.env.example` and set `GEMINI_API_KEY` locally.
2. Install: `python -m pip install -r requirements.txt`
3. Close Arduino Serial Monitor so COM5 is free.
4. From this directory run: `python -m backend.app`
5. Open `http://127.0.0.1:5001`.

Serial configuration defaults to COM5 at 115200 baud. Override with `ARDUINO_PORT` if needed.

## APIs
- `GET /api/status`
- `GET /api/vitals`
- `GET /api/clinical-analysis`
- `POST /api/chat` with `{ "question": "...", "history": [...] }`

The chat endpoint supplies the same fresh backend snapshot used by the dashboard to Gemini. A stale or missing reading is represented as unavailable, never as a fabricated measurement.

## Hardware and measurement limitations
- The Arduino sketch is not included in this software update and must remain unchanged.
- MAX30102 `sensor_temperature` is internal chip temperature, not human body or room temperature. It is never used for fever/hypothermia analysis.
- The RED/IR SpO2 formula is an experimental prototype estimate, not clinically validated. It must not be used for medical decisions.
- Adult resting reference thresholds are educational screening thresholds, not diagnostic criteria. Age, symptoms, altitude, activity, medicines and measurement conditions matter.
- The project cannot diagnose pneumonia, COVID-19, sepsis, or any other disease. It can only explain patterns that may warrant clinical assessment.
- Emergency symptoms such as severe breathlessness, chest pain, fainting, blue/grey lips or new confusion require urgent emergency help; do not wait for the AI.

## Testing
Run `python -m unittest discover -s tests` if a tests directory is added. Software tests cannot validate the physical sensor, optical signal quality or clinical accuracy.
