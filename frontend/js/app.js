
const $ = (id) => document.getElementById(id);

// ==========================================
// 1. CLOCK
// ==========================================

function updateClock() {
    const clock = $("live-clock");
    if (clock) {
        clock.textContent = new Date().toLocaleString();
    }
}

updateClock();
setInterval(updateClock, 1000);


// ==========================================
// 2. VITAL DATA
// ==========================================

async function fetchVitals() {
    const response = await fetch("/api/vitals");

    if (!response.ok) {
        throw new Error("Could not load vital readings.");
    }

    return response.json();
}


// ==========================================
// 3. DASHBOARD
// ==========================================

function displayVitalValue(value, digits = 0) {
    if (value === null || value === undefined || value === "") {
        return "—";
    }

    const number = Number(value);

    if (!Number.isFinite(number)) return "—";

    return digits > 0 ? number.toFixed(digits) : String(number);
}

let currentVitalData = null;

async function loadClinicalSummary() {
    const riskEl = $("clinical-risk");
    const summaryEl = $("clinical-summary");
    const findingsEl = $("clinical-findings");
    if (!riskEl || !summaryEl || !findingsEl) return;
    try {
        const response = await fetch("/api/clinical-analysis", { cache: "no-store" });
        const payload = await response.json();
        if (!payload.available || !payload.analysis) {
            riskEl.textContent = "WAITING";
            riskEl.className = "status-badge";
            summaryEl.textContent = payload.message || "Fresh readings are unavailable.";
            findingsEl.textContent = "";
            return;
        }
        const analysis = payload.analysis;
        riskEl.textContent = analysis.risk_level || "UNAVAILABLE";
        riskEl.className = "status-badge " + (analysis.risk_level === "LOW" ? "online" : "");
        summaryEl.textContent = (analysis.findings || []).join(" ");
        findingsEl.textContent = (analysis.possible_conditions || []).join(" ");
    } catch (error) {
        riskEl.textContent = "UNAVAILABLE";
        summaryEl.textContent = "Clinical analysis could not be loaded.";
        findingsEl.textContent = "";
    }
}

async function loadDashboard() {
    const statusEl = $("server-status");
    const modeEl = $("data-mode");

    if (!statusEl || !modeEl) return;

    try {
        const [statusResponse, vitals] = await Promise.all([
            fetch("/api/status"),
            fetchVitals()
        ]);

        if (!statusResponse.ok) {
            throw new Error("Backend unavailable.");
        }

        const status = await statusResponse.json();

        currentVitalData = vitals;

        const geminiText = status.gemini_connected
            ? "Gemini online"
            : "Gemini not configured";

        const arduinoText = status.arduino_connected
            ? "Arduino connected"
            : "Arduino disconnected";

        statusEl.textContent =
            `● Backend online · ${geminiText} · ${arduinoText}`;

        statusEl.classList.toggle(
            "online",
            Boolean(status.arduino_connected)
        );

        const heartEl = $("heart-rate");
        const temperatureEl = $("temperature");
        const spo2El = $("spo2");

        if (heartEl) {
            heartEl.textContent =
                displayVitalValue(vitals.heart_rate);
        }

        if (temperatureEl) {
            temperatureEl.textContent =
                displayVitalValue(vitals.temperature, 1);
        }

        if (spo2El) {
            spo2El.textContent =
                displayVitalValue(vitals.spo2, 1);
        }

        modeEl.textContent =
            vitals.message || "Waiting for sensor readings.";

        await loadClinicalSummary();

        const updatedEl = $("last-updated");

        if (updatedEl) {
            updatedEl.textContent =
                "Last checked: " + new Date().toLocaleTimeString();
        }

    } catch (error) {

        statusEl.textContent = "● Backend unavailable";
        statusEl.classList.remove("online");

        modeEl.textContent =
            "Unable to load readings. Check the Flask backend.";

        console.error("Dashboard loading error:", error);
    }
}

const refreshButton = $("refresh-button");

if (refreshButton) {
    refreshButton.addEventListener("click", loadDashboard);
}


// ==========================================
// 4. VITAL CONFIGURATION
// ==========================================

const VITAL_CONFIG = {
    "heart-rate": {
        key: "heart_rate",
        title: "Heart rate",
        unit: "BPM",

        subtitle:
            "Live heart-rate readings from the MAX30102 prototype.",

        description:
            "Experimental prototype reading. This is not a certified medical measurement.",

        guide:
            "Rest your finger gently on the sensor, keep it still and wait for readings to stabilise.",

        duration: "30–60 sec",

        firstQuestion:
            "Hello! Welcome to MediAssist. What is your name?"
    },

    "temperature": {
        key: "temperature",
        title: "Sensor temperature",
        unit: "°C",

        subtitle:
            "Internal temperature reading from the MAX30102 sensor.",

        description:
            "This is the sensor chip temperature, not human body temperature or room temperature.",

        guide:
            "Place your finger on the sensor to activate the live readings.",

        duration: "Live",

        firstQuestion:
            "Hello! Welcome to MediAssist. What is your name?"
    },

    "spo2": {
        key: "spo2",
        title: "Blood oxygen (SpO₂)",
        unit: "%",

        subtitle:
            "Experimental SpO₂ estimate calculated from RED and IR sensor readings.",

        description:
            "This prototype estimate is not medically validated and must not be used for diagnosis.",

        guide:
            "Place your finger gently on the sensor and keep it still while RED and IR samples are collected.",

        duration: "Live",

        firstQuestion:
            "Hello! Welcome to MediAssist. What is your name?"
    }
};


// ==========================================
// 5. APPLICATION STATE
// ==========================================

let chatHistory = [];

let activeVital = null;

let chatStarted = false;

let voiceEnabled = false;

let recognition = null;

let isListening = false;

let lastAssistantAnswer = "";

let currentUtterance = null;


// ==========================================
// 6. AUTOMATIC DASHBOARD CONTEXT
// ==========================================

function buildDashboardContext() {

    if (!currentVitalData) {
        return "Dashboard readings are currently unavailable.";
    }

    const heartRate =
        displayVitalValue(currentVitalData.heart_rate);

    const temperature =
        displayVitalValue(currentVitalData.sensor_temperature ?? currentVitalData.temperature, 1);

    const spo2 =
        displayVitalValue(currentVitalData.spo2, 1);

    const dataMode =
        currentVitalData.mode || "UNKNOWN";

    const dataMessage =
        currentVitalData.message || "No additional information.";

    return `
AUTOMATICALLY RETRIEVED DASHBOARD READINGS

Heart rate: ${heartRate} BPM

MAX30102 chip temperature (NOT body temperature): ${temperature} °C

Experimental SpO2 estimate: ${spo2} %

Finger detected: ${
    currentVitalData.finger_detected ? "Yes" : "No"
}

Data mode: ${dataMode}

Data information: ${dataMessage}

IMPORTANT INSTRUCTIONS:

1. These readings were automatically retrieved from the MediAssist AI dashboard.

2. Do not ask the user to manually enter these readings again.

3. Heart rate comes from the MAX30102 prototype.

4. Temperature is the MAX30102 chip temperature, NOT body temperature.

5. SpO2 is an experimental estimate calculated using RED and IR sensor samples.

6. Do not treat SpO2 as a medically validated measurement.

7. A displayed zero means no valid reading is currently available.

8. Do not invent readings or diagnose medical conditions.

9. Do not assume these readings belong to a particular person.

10. Ask the user's name first in a new conversation. Do not automatically ask age after the name.

11. Ask relevant questions about rest, physical activity and symptoms when appropriate.

12. Ask one follow-up question at a time.

13. Explain limitations clearly.
`;
}


// ==========================================
// 7. CHAT MESSAGE DISPLAY
// ==========================================

function addChatMessage(role, text) {

    const messages = $("chat-messages");

    if (!messages) return null;

    const node = document.createElement("div");

    node.className =
        role === "user" ? "user-message" : "bot-message";

    if (role === "model") {

        const heading = document.createElement("strong");

        heading.textContent = "MediAssist AI";

        node.appendChild(heading);
    }

    const body = document.createElement("div");

    body.className = "ai-answer";

    body.textContent = text;

    node.appendChild(body);

    messages.appendChild(node);

    messages.scrollTop = messages.scrollHeight;

    return node;
}


// ==========================================
// 8. GEMINI API REQUEST
// ==========================================

async function askGemini(question, includeHistory = true) {

    const dashboardContext = buildDashboardContext();

    const completeQuestion = `
${dashboardContext}

USER MESSAGE:

${question}
`;

    const response = await fetch("/api/chat", {

        method: "POST",

        headers: {
            "Content-Type": "application/json"
        },

        body: JSON.stringify({

            question: completeQuestion,

            history: includeHistory
                ? chatHistory.slice(-12)
                : []

        })
    });

    const data = await response.json();

    if (!response.ok) {

        throw new Error(
            data.error || "Unable to contact the AI assistant."
        );
    }

    return data.answer;
}


// ==========================================
// 9. AVATAR
// ==========================================

function setAvatarState(state) {

    if (
        window.MediAssistAvatar &&
        typeof window.MediAssistAvatar.setState === "function"
    ) {

        window.MediAssistAvatar.setState(state);
    }
}


// ==========================================
// 10. VOICE STATUS
// ==========================================

function setVoiceStatus(message) {

    const status = $("voice-status");

    if (status) {
        status.textContent = message;
    }
}


// ==========================================
// 11. VOICE SELECTION
// ==========================================

function getPreferredVoice() {

    if (!("speechSynthesis" in window)) {
        return null;
    }

    const voices = window.speechSynthesis.getVoices();

    return voices.find(
        voice => /^en-IN$/i.test(voice.lang)
    )
    || voices.find(
        voice => /^en-GB/i.test(voice.lang)
    )
    || voices.find(
        voice => /^en-US/i.test(voice.lang)
    )
    || voices.find(
        voice => /^en/i.test(voice.lang)
    )
    || null;
}


// ==========================================
// 12. TEXT TO SPEECH
// ==========================================

function cleanTextForSpeech(text) {

    return text
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .replace(/[*_~`#]/g, "")
        .replace(/^\s*>\s?/gm, "")
        .replace(/^\s*[-+]\s+/gm, "")
        .replace(/^\s*\d+[.)]\s+/gm, "")
        .replace(/\|/g, " ")
        .replace(/['’‘"“”]/g, "")
        .replace(/,/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function speakText(text) {

    if (
        !voiceEnabled ||
        !("speechSynthesis" in window) ||
        !text
    ) {
        return;
    }

    const cleanText = cleanTextForSpeech(text);

    if (!cleanText) return;

    window.speechSynthesis.cancel();

    currentUtterance =
        new SpeechSynthesisUtterance(cleanText);

    currentUtterance.lang = "en-IN";
    currentUtterance.rate = 0.96;
    currentUtterance.pitch = 1.0;
    currentUtterance.volume = 1;

    const voice = getPreferredVoice();

    if (voice) {
        currentUtterance.voice = voice;
    }

    currentUtterance.onstart = () => {
        setAvatarState("speaking");
        setVoiceStatus("MediAssist AI is speaking...");
    };

    currentUtterance.onend = () => {
        setAvatarState("idle");
        setVoiceStatus(
            "Voice enabled. You can ask another question."
        );
        currentUtterance = null;
    };

    currentUtterance.onerror = (event) => {
        setAvatarState("idle");
        setVoiceStatus(
            "Speech playback could not start: " +
            (event.error || "unknown error")
        );
        currentUtterance = null;
    };

    window.speechSynthesis.speak(currentUtterance);
}


// ==========================================
// 13. STOP SPEAKING
// ==========================================

function stopSpeaking() {

    if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
    }

    currentUtterance = null;

    setAvatarState(
        isListening ? "listening" : "idle"
    );

    setVoiceStatus(
        voiceEnabled
            ? "Playback stopped. Voice is still enabled."
            : "Voice is off."
    );
}


// ==========================================
// 14. VOICE ENABLE / DISABLE
// ==========================================

function setVoiceEnabled(enabled, replayLatest = true) {

    const wasEnabled = voiceEnabled;

    if (
        enabled &&
        !("speechSynthesis" in window)
    ) {

        voiceEnabled = false;

        setVoiceStatus(
            "Speech playback is unavailable in this browser."
        );

        return;
    }

    voiceEnabled = Boolean(enabled);

    const button = $("voice-toggle-button");

    if (button) {

        button.textContent = voiceEnabled
            ? "VOICE ENABLED ✓"
            : "ENABLE VOICE";

        button.classList.toggle(
            "primary",
            voiceEnabled
        );
    }

    if (!voiceEnabled) {

        stopSpeaking();

        setVoiceStatus(
            "Voice is off. Text chat remains available."
        );

    } else {

        setVoiceStatus(
            "Voice enabled. Gemini's next reply will be spoken aloud."
        );

        if (
            !wasEnabled &&
            replayLatest &&
            lastAssistantAnswer
        ) {

            speakText(lastAssistantAnswer);
        }
    }
}


// ==========================================
// 15. SPEECH RECOGNITION
// ==========================================

function setupSpeechRecognition() {

    const Recognition =
        window.SpeechRecognition ||
        window.webkitSpeechRecognition;

    const micButton = $("mic-button");

    if (!Recognition) {

        if (micButton) {
            micButton.disabled = true;
        }

        setVoiceStatus(
            "Speech recognition is unavailable. You can still type questions."
        );

        return;
    }

    recognition = new Recognition();

    recognition.lang = "en-IN";

    recognition.continuous = false;

    recognition.interimResults = true;

    recognition.maxAlternatives = 1;

    recognition.onstart = () => {

        isListening = true;

        setAvatarState("listening");

        if (micButton) {

            micButton.textContent = "● LISTENING...";

            micButton.classList.add("listening");
        }

        setVoiceStatus("Listening. Speak clearly.");
    };

    recognition.onresult = (event) => {

        let transcript = "";

        let finalTranscript = "";

        for (
            let i = event.resultIndex;
            i < event.results.length;
            i += 1
        ) {

            const words =
                event.results[i][0].transcript;

            transcript += words;

            if (event.results[i].isFinal) {
                finalTranscript += words;
            }
        }

        const input = $("user-question");

        if (input && transcript.trim()) {
            input.value = transcript.trim();
        }

        if (finalTranscript.trim()) {

            setVoiceStatus(
                "Recognized speech. Sending your question..."
            );

            recognition.stop();

            window.setTimeout(() => {

                const form = $("chat-form");

                if (
                    form &&
                    $("user-question").value.trim()
                ) {

                    form.requestSubmit();
                }

            }, 180);
        }
    };

    recognition.onerror = (event) => {

        isListening = false;

        setAvatarState("idle");

        if (micButton) {

            micButton.textContent = "🎙 SPEAK TO AI";

            micButton.classList.remove("listening");
        }

        const messages = {

            "not-allowed":
                "Microphone permission was blocked.",

            "no-speech":
                "No speech detected. Please try again.",

            "network":
                "Speech recognition network service unavailable.",

            "audio-capture":
                "No microphone was detected."
        };

        setVoiceStatus(
            messages[event.error] ||
            ("Speech recognition error: " + event.error)
        );
    };

    recognition.onend = () => {

        isListening = false;

        setAvatarState("idle");

        if (micButton) {

            micButton.textContent = "🎙 SPEAK TO AI";

            micButton.classList.remove("listening");
        }
    };
}


// ==========================================
// 16. VOICE BUTTONS
// ==========================================

const voiceToggleButton = $("voice-toggle-button");

if (voiceToggleButton) {

    voiceToggleButton.addEventListener(
        "click",
        () => setVoiceEnabled(!voiceEnabled)
    );
}

const micButton = $("mic-button");

if (micButton) {

    setupSpeechRecognition();

    micButton.addEventListener("click", () => {

        if (!recognition) {

            setVoiceStatus(
                "Speech recognition is unavailable."
            );

            return;
        }

        if (isListening) {

            recognition.stop();

            return;
        }

        try {

            setVoiceEnabled(true, false);

            recognition.start();

        } catch (error) {

            setVoiceStatus(
                "Could not start microphone: " +
                error.message
            );
        }
    });
}

const stopButton = $("stop-speaking-button");

if (stopButton) {
    stopButton.addEventListener("click", stopSpeaking);
}

const replayButton = $("replay-button");

if (replayButton) {

    replayButton.addEventListener("click", () => {

        if (!lastAssistantAnswer) {

            setVoiceStatus(
                "There is no assistant response to replay."
            );

            return;
        }

        if (!voiceEnabled) {
            setVoiceEnabled(true);
        } else {
            speakText(lastAssistantAnswer);
        }
    });
}


// ==========================================
// 17. AUTOMATIC GEMINI CONVERSATION
// ==========================================

async function startAssistantConversation() {

    if (
        chatStarted ||
        !activeVital ||
        !currentVitalData
    ) {
        return;
    }

    chatStarted = true;

    const status = $("ai-status");

    if (status) {
        status.textContent = "Starting conversation...";
    }

    const context = buildDashboardContext();

    const contextEl = $("assistant-context-text");

    if (contextEl) {
        contextEl.textContent = context;
    }

    const loading = addChatMessage(
        "model",
        "Automatically retrieving dashboard readings and preparing your assistant..."
    );

    try {

        const answer = await askGemini(
            activeVital.firstQuestion,
            false
        );

        const answerEl =
            loading && loading.querySelector(".ai-answer");

        if (answerEl) {
            answerEl.textContent = answer;
        }

        lastAssistantAnswer = answer;

        chatHistory.push(
            {
                role: "user",
                text: activeVital.firstQuestion
            },
            {
                role: "model",
                text: answer
            }
        );

        if (status) {

            status.textContent = "Gemini assistant ready";

            status.classList.add("online");
        }

        if (voiceEnabled) {
            speakText(answer);
        }

    } catch (error) {

        const answerEl =
            loading && loading.querySelector(".ai-answer");

        if (answerEl) {

            answerEl.textContent =
                "I couldn't start the AI conversation. " +
                error.message;
        }

        if (status) {
            status.textContent = "AI unavailable";
        }

        console.error(
            "Assistant start error:",
            error
        );
    }
}


// ==========================================
// 18. TREND CHART
// ==========================================

function drawTrendChart(canvas, values) {

    if (!canvas) return;

    if (!Array.isArray(values) || values.length < 2) {

        const ctx = canvas.getContext("2d");

        const rect = canvas.getBoundingClientRect();

        const width = Math.max(280, rect.width);

        const height = 190;

        const dpr = window.devicePixelRatio || 1;

        canvas.width = width * dpr;

        canvas.height = height * dpr;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        ctx.clearRect(0, 0, width, height);

        ctx.fillStyle = "#7894a8";

        ctx.font = "12px Arial";

        ctx.textAlign = "center";

        ctx.fillText(
            "Waiting for live readings...",
            width / 2,
            height / 2
        );

        ctx.textAlign = "start";

        return;
    }

    const rect = canvas.getBoundingClientRect();

    const width = Math.max(280, rect.width);

    const height = 190;

    const dpr = window.devicePixelRatio || 1;

    canvas.width = width * dpr;

    canvas.height = height * dpr;

    const ctx = canvas.getContext("2d");

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.clearRect(0, 0, width, height);

    const pad = {
        left: 36,
        right: 12,
        top: 15,
        bottom: 25
    };

    const min = Math.min(...values);

    const max = Math.max(...values);

    const spread = Math.max(max - min, 1);

    const low = min - spread * 0.35;

    const high = max + spread * 0.35;

    const x = i =>
        pad.left +
        i * (width - pad.left - pad.right) /
        (values.length - 1);

    const y = value =>
        pad.top +
        (high - value) *
        (height - pad.top - pad.bottom) /
        (high - low);

    ctx.font = "10px Arial";

    ctx.fillStyle = "#7894a8";

    ctx.strokeStyle = "rgba(117,174,198,.16)";

    ctx.lineWidth = 1;

    for (let i = 0; i <= 3; i += 1) {

        const yy =
            pad.top +
            i * (height - pad.top - pad.bottom) / 3;

        ctx.beginPath();

        ctx.moveTo(pad.left, yy);

        ctx.lineTo(width - pad.right, yy);

        ctx.stroke();
    }

    ctx.fillText(
        String(Math.round(high)),
        2,
        pad.top + 4
    );

    ctx.fillText(
        String(Math.round(low)),
        2,
        height - pad.bottom + 3
    );

    ctx.fillText("Earlier", pad.left, height - 5);

    ctx.fillText("Latest", width - 48, height - 5);

    const gradient = ctx.createLinearGradient(
        0,
        pad.top,
        0,
        height - pad.bottom
    );

    gradient.addColorStop(
        0,
        "rgba(53,229,237,.20)"
    );

    gradient.addColorStop(
        1,
        "rgba(53,229,237,.01)"
    );

    ctx.beginPath();

    values.forEach((value, i) => {

        if (i === 0) {
            ctx.moveTo(x(i), y(value));
        } else {
            ctx.lineTo(x(i), y(value));
        }
    });

    ctx.lineTo(
        x(values.length - 1),
        height - pad.bottom
    );

    ctx.lineTo(x(0), height - pad.bottom);

    ctx.closePath();

    ctx.fillStyle = gradient;

    ctx.fill();

    ctx.beginPath();

    values.forEach((value, i) => {

        if (i === 0) {
            ctx.moveTo(x(i), y(value));
        } else {
            ctx.lineTo(x(i), y(value));
        }
    });

    ctx.strokeStyle = "#35e5ed";

    ctx.lineWidth = 2.2;

    ctx.lineJoin = "round";

    ctx.shadowColor = "rgba(53,229,237,.45)";

    ctx.shadowBlur = 8;

    ctx.stroke();

    ctx.shadowBlur = 0;

    values.forEach((value, i) => {

        ctx.beginPath();

        ctx.arc(x(i), y(value), 3, 0, Math.PI * 2);

        ctx.fillStyle = "#07131d";

        ctx.fill();

        ctx.strokeStyle = "#61f4f2";

        ctx.lineWidth = 1.5;

        ctx.stroke();
    });
}


// ==========================================
// 19. VITAL DETAIL PAGE
// ==========================================

function updateMeasurementStatus() {

    const status = $("measurement-status");

    if (!status || !activeVital || !currentVitalData) return;

    if (!currentVitalData.finger_detected) {

        status.textContent =
            "Place your finger on the sensor to obtain readings.";

        return;
    }

    if (activeVital.key === "heart_rate") {

        status.textContent =
            "Live heart-rate reading · experimental prototype.";

    } else if (activeVital.key === "temperature") {

        status.textContent =
            "Live MAX30102 chip temperature · not body temperature.";

    } else if (activeVital.key === "spo2") {

        status.textContent =
            currentVitalData.spo2 > 0
                ? "Experimental RED/IR-based SpO2 estimate."
                : "Collecting sensor samples. Please keep your finger still.";
    }
}

async function loadVitalPage() {

    const slug = window.location.pathname
        .split("/")
        .filter(Boolean)
        .pop();

    activeVital = VITAL_CONFIG[slug];

    if (!activeVital) return;

    const title = $("vital-title");
    const breadcrumb = $("breadcrumb-name");
    const subtitle = $("vital-subtitle");
    const unit = $("detail-unit");
    const description = $("reading-description");
    const guide = $("measurement-guide-text");
    const duration = $("duration-target");

    if (title) title.textContent = activeVital.title;
    if (breadcrumb) breadcrumb.textContent = activeVital.title;
    if (subtitle) subtitle.textContent = activeVital.subtitle;
    if (unit) unit.textContent = activeVital.unit;
    if (description) description.textContent = activeVital.description;
    if (guide) guide.textContent = activeVital.guide;
    if (duration) duration.textContent = activeVital.duration;

    try {

        currentVitalData = await fetchVitals();

        const value = activeVital.key === "temperature"
            ? (currentVitalData.sensor_temperature ?? currentVitalData.temperature)
            : currentVitalData[activeVital.key];

        const detailValue = $("detail-value");

        if (detailValue) {
            detailValue.textContent = displayVitalValue(
                value,
                activeVital.key === "temperature" ||
                activeVital.key === "spo2" ? 1 : 0
            );
        }

        updateMeasurementStatus();

        drawTrendChart(
            $("vital-chart"),
            currentVitalData.history?.[activeVital.key] || []
        );

        await startAssistantConversation();

    } catch (error) {

        const detailValue = $("detail-value");

        if (detailValue) detailValue.textContent = "0";

        const status = $("measurement-status");

        if (status) {
            status.textContent = "Unable to load dashboard values.";
        }

        addChatMessage(
            "model",
            "The dashboard readings could not be loaded. Check that Flask is running."
        );

        console.error("Vital page error:", error);
    }
}


// ==========================================
// 20. REFRESH VITAL DETAIL
// ==========================================

async function refreshVitalDetail() {

    if (!activeVital) return;

    try {

        currentVitalData = await fetchVitals();

        const value = activeVital.key === "temperature"
            ? (currentVitalData.sensor_temperature ?? currentVitalData.temperature)
            : currentVitalData[activeVital.key];

        const detailValue = $("detail-value");

        if (detailValue) {

            detailValue.textContent = displayVitalValue(
                value,
                activeVital.key === "temperature" ||
                activeVital.key === "spo2" ? 1 : 0
            );
        }

        updateMeasurementStatus();

        drawTrendChart(
            $("vital-chart"),
            currentVitalData.history?.[activeVital.key] || []
        );

        const contextEl = $("assistant-context-text");

        if (contextEl) {
            contextEl.textContent = buildDashboardContext();
        }

    } catch (error) {

        console.error("Vital refresh error:", error);
    }
}


// ==========================================
// 21. CHAT FORM
// ==========================================

const chatForm = $("chat-form");

if (chatForm) {

    chatForm.addEventListener("submit", async event => {

        event.preventDefault();

        const input = $("user-question");

        const button = $("send-button");

        const question = input.value.trim();

        if (!question || button.disabled) {
            return;
        }

        if (isListening && recognition) {
            recognition.stop();
        }

        addChatMessage("user", question);

        input.value = "";

        button.disabled = true;

        button.textContent = "THINKING...";

        const loading = addChatMessage(
            "model",
            "Thinking about your response..."
        );

        try {

            if (
                document.body.dataset.page === "vital" ||
                document.body.dataset.page === "dashboard"
            ) {
                currentVitalData = await fetchVitals();
            }

            const answer = await askGemini(question);

            const answerEl =
                loading && loading.querySelector(".ai-answer");

            if (answerEl) {
                answerEl.textContent = answer;
            }

            lastAssistantAnswer = answer;

            chatHistory.push(
                {
                    role: "user",
                    text: question
                },
                {
                    role: "model",
                    text: answer
                }
            );

            chatHistory = chatHistory.slice(-12);

            if (voiceEnabled) {
                speakText(answer);
            }

        } catch (error) {

            const answerEl =
                loading && loading.querySelector(".ai-answer");

            if (answerEl) {

                answerEl.textContent =
                    "I couldn't get a response: " + error.message;
            }

            console.error("Chat error:", error);

        } finally {

            button.disabled = false;

            button.textContent = "SEND ↗";

            input.focus();
        }
    });
}


// ==========================================
// 22. PAGE INITIALIZATION
// ==========================================

if (document.body.dataset.page === "dashboard") {

    loadDashboard();

    window.setInterval(loadDashboard, 2000);
}

if (document.body.dataset.page === "vital") {

    loadVitalPage();

    window.setInterval(refreshVitalDetail, 2000);
}


// ==========================================
// 23. RESPONSIVE CHART
// ==========================================

window.addEventListener("resize", () => {

    if (activeVital && currentVitalData) {

        drawTrendChart(
            $("vital-chart"),
            currentVitalData.history?.[activeVital.key] || []
        );
    }
});


// ==========================================
// 24. LIVE WEATHER MODULE - OPEN-METEO
// ==========================================

const WeatherModule = (() => {

    const API_URL =
        "https://api.open-meteo.com/v1/forecast";

    const elements = {
        status: document.getElementById("weather-status"),
        city: document.getElementById("weather-city"),
        temperature: document.getElementById("weather-temperature"),
        condition: document.getElementById("weather-condition"),
        icon: document.getElementById("weather-icon"),
        feels: document.getElementById("weather-feels"),
        humidity: document.getElementById("weather-humidity"),
        wind: document.getElementById("weather-wind"),
        updated: document.getElementById("weather-updated"),
        cityInput: document.getElementById("weather-city-input"),
        searchButton: document.getElementById("weather-search-button"),
        locationButton: document.getElementById("weather-location-button")
    };

    function describeWeather(code) {

        if (code === 0) return ["Clear sky", "☀️"];
        if ([1, 2].includes(code)) return ["Partly cloudy", "🌤️"];
        if (code === 3) return ["Overcast", "☁️"];
        if ([45, 48].includes(code)) return ["Foggy", "🌫️"];
        if ([51, 53, 55, 56, 57].includes(code)) return ["Drizzle", "🌦️"];
        if ([61, 63, 65, 66, 67].includes(code)) return ["Rain", "🌧️"];
        if ([71, 73, 75, 77].includes(code)) return ["Snow", "❄️"];
        if ([80, 81, 82].includes(code)) return ["Rain showers", "🌧️"];
        if ([85, 86].includes(code)) return ["Snow showers", "🌨️"];
        if ([95, 96, 99].includes(code)) return ["Thunderstorm", "⛈️"];

        return ["Unknown conditions", "🌡️"];
    }

    function setStatus(message) {

        if (elements.status) {
            elements.status.textContent = message;
        }
    }

    function displayWeather(data, cityName) {

        const current = data.current;

        if (!current) {
            throw new Error("Weather information is unavailable.");
        }

        const [condition, icon] = describeWeather(
            current.weather_code
        );

        elements.city.textContent = cityName;

        elements.temperature.textContent =
            Math.round(current.temperature_2m);

        elements.condition.textContent = condition;

        elements.icon.textContent = icon;

        elements.feels.textContent =
            `${Math.round(current.apparent_temperature)} °C`;

        elements.humidity.textContent =
            `${current.relative_humidity_2m} %`;

        elements.wind.textContent =
            `${Math.round(current.wind_speed_10m)} km/h`;

        elements.updated.textContent =
            `Last updated: ${new Date().toLocaleTimeString()}`;

        setStatus("Live weather connected");
    }

    async function fetchWeather(latitude, longitude, cityName) {

        setStatus("Fetching live weather...");

        const url = new URL(API_URL);

        url.search = new URLSearchParams({

            latitude: latitude,
            longitude: longitude,

            current: [
                "temperature_2m",
                "relative_humidity_2m",
                "apparent_temperature",
                "weather_code",
                "wind_speed_10m"
            ].join(","),

            timezone: "auto"
        });

        const response = await fetch(url);

        if (!response.ok) {
            throw new Error("Weather service request failed.");
        }

        const data = await response.json();

        displayWeather(data, cityName);
    }

    async function getCityCoordinates(city) {

        const url = new URL(
            "https://geocoding-api.open-meteo.com/v1/search"
        );

        url.search = new URLSearchParams({

            name: city,
            count: 1,
            language: "en",
            format: "json"
        });

        const response = await fetch(url);

        if (!response.ok) {
            throw new Error("City search failed.");
        }

        const data = await response.json();

        if (!data.results || data.results.length === 0) {
            throw new Error("City not found. Try another city.");
        }

        return data.results[0];
    }

    async function searchCity() {

        const city = elements.cityInput.value.trim();

        if (!city) {
            setStatus("Please enter a city name.");
            return;
        }

        try {

            setStatus("Searching city...");

            const result = await getCityCoordinates(city);

            const cityName = [
                result.name,
                result.admin1,
                result.country
            ].filter(Boolean).join(", ");

            await fetchWeather(
                result.latitude,
                result.longitude,
                cityName
            );

        } catch (error) {

            setStatus(error.message);
        }
    }

    function useMyLocation() {

        if (!navigator.geolocation) {

            setStatus(
                "Location is not supported by this browser."
            );

            return;
        }

        setStatus("Requesting your location...");

        navigator.geolocation.getCurrentPosition(

            async position => {

                try {

                    await fetchWeather(
                        position.coords.latitude,
                        position.coords.longitude,
                        "Your current location"
                    );

                } catch (error) {

                    setStatus(error.message);
                }
            },

            () => {

                setStatus(
                    "Location unavailable. Please search for a city."
                );
            },

            {
                enableHighAccuracy: false,
                timeout: 10000,
                maximumAge: 300000
            }
        );
    }

    function init() {

        if (!elements.status) return;

        if (elements.searchButton) {
            elements.searchButton.addEventListener(
                "click",
                searchCity
            );
        }

        if (elements.cityInput) {

            elements.cityInput.addEventListener(
                "keydown",
                event => {

                    if (event.key === "Enter") {
                        searchCity();
                    }
                }
            );
        }

        if (elements.locationButton) {

            elements.locationButton.addEventListener(
                "click",
                useMyLocation
            );
        }

        useMyLocation();
    }

    return { init };

})();

document.addEventListener("DOMContentLoaded", () => {
    WeatherModule.init();
});
