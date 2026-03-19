const MODEL_URL = "https://teachablemachine.withgoogle.com/models/YOUR_MODEL_ID/";
const STORAGE_KEY = "kdapes_history";
const MAX_HISTORY_ITEMS = 20;

let tmModel = null;
let currentImageFile = null;
let isModelLoaded = false;
let currentLatitude = null;
let currentLongitude = null;
let currentDeviceId = getOrCreateDeviceId();

const dropZone = document.getElementById("drop-zone");
const fileInput = document.getElementById("file-input");
const previewContainer = document.getElementById("preview-container");
const previewImg = document.getElementById("preview-img");
const previewOverlay = document.querySelector(".preview-overlay");
const changeImgBtn = document.getElementById("change-image-btn");
const analyzeBtn = document.getElementById("analyze-btn");
const alertBanner = document.getElementById("alert-banner");
const alertText = document.getElementById("alert-text");
const modelStatus = document.getElementById("model-status");
const tempSlider = document.getElementById("temp-slider");
const tempValue = document.getElementById("temp-value");
const humidSlider = document.getElementById("humid-slider");
const humidValue = document.getElementById("humid-value");
const idleState = document.getElementById("idle-state");
const loadingState = document.getElementById("loading-state");
const resultsState = document.getElementById("results-state");
const historyList = document.getElementById("history-list");
const cropTypeSelect = document.getElementById("crop-type");
const geoStatusChip = document.getElementById("geo-status-chip");
const loaderSteps = document.querySelectorAll(".loader-step");

document.addEventListener("DOMContentLoaded", () => {
    setupSliders();
    setupDropZone();
    setupImageInput();
    loadHistoryPanel();
    showState("idle");
    loadModel();
    captureGeoAndDevice();

    analyzeBtn.addEventListener("click", handleAnalyze);
    changeImgBtn.addEventListener("click", () => {
        fileInput.value = "";
        fileInput.click();
    });

    import("./analytics.js")
        .then(({ initAnalytics }) => initAnalytics())
        .catch((error) => console.warn("[KDAPES] Analytics not available:", error.message));
});

function getOrCreateDeviceId() {
    const key = "kdapes_device_id";
    let id = localStorage.getItem(key);

    if (!id) {
        id = "dev_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
        localStorage.setItem(key, id);
    }

    return id;
}

function captureGeoAndDevice() {
    if (!geoStatusChip) return;

    geoStatusChip.style.display = "inline-flex";
    geoStatusChip.textContent = "Location unavailable";

    if (!navigator.geolocation) {
        geoStatusChip.textContent = "GPS not supported on this device";
        return;
    }

    geoStatusChip.textContent = "Getting current location...";

    navigator.geolocation.getCurrentPosition(
        (position) => {
            currentLatitude = Number(position.coords.latitude.toFixed(6));
            currentLongitude = Number(position.coords.longitude.toFixed(6));
            geoStatusChip.textContent = `Location: ${currentLatitude}, ${currentLongitude}`;
        },
        () => {
            geoStatusChip.textContent = "Location permission denied";
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 300000 }
    );
}

async function loadModel() {
    const hasRealModelUrl = !MODEL_URL.includes("YOUR_MODEL_ID");

    if (!hasRealModelUrl) {
        isModelLoaded = false;
        setModelStatus("error", "Demo mode active. Add your Teachable Machine model URL.");
        return;
    }

    setModelStatus("loading", "Loading AI model...");

    try {
        if (typeof tmImage === "undefined") {
            throw new Error("Teachable Machine library not loaded");
        }

        const modelJSON = `${MODEL_URL}model.json`;
        const metaJSON = `${MODEL_URL}metadata.json`;
        tmModel = await tmImage.load(modelJSON, metaJSON);
        isModelLoaded = true;
        setModelStatus("ready", "AI model ready");
        setTimeout(() => {
            modelStatus.style.opacity = "0";
        }, 3000);
    } catch (error) {
        isModelLoaded = false;
        tmModel = null;
        console.warn("[KDAPES] Could not load Teachable Machine model:", error.message);
        setModelStatus("error", "Could not load AI model. Using demo detection.");
    }
}

function setModelStatus(type, message) {
    modelStatus.textContent = message;
    modelStatus.className = type;
    modelStatus.style.opacity = "1";
}

function setupSliders() {
    updateSliderReadout(tempSlider, tempValue, " C", 15, 50);
    updateSliderReadout(humidSlider, humidValue, "%", 0, 100);

    tempSlider.addEventListener("input", () => updateSliderReadout(tempSlider, tempValue, " C", 15, 50));
    humidSlider.addEventListener("input", () => updateSliderReadout(humidSlider, humidValue, "%", 0, 100));
}

function updateSliderReadout(slider, output, suffix, min, max) {
    output.textContent = `${slider.value}${suffix}`;
    const percentage = ((Number(slider.value) - min) / (max - min)) * 100;
    slider.style.setProperty("--slider-fill", `${percentage}%`);
}

function setupDropZone() {
    dropZone.addEventListener("dragover", (event) => {
        event.preventDefault();
        dropZone.classList.add("dragover");
    });

    dropZone.addEventListener("dragleave", () => {
        dropZone.classList.remove("dragover");
    });

    dropZone.addEventListener("drop", (event) => {
        event.preventDefault();
        dropZone.classList.remove("dragover");

        const [file] = event.dataTransfer.files;
        if (file && file.type.startsWith("image/")) {
            handleImageSelect(file);
        }
    });
}

function setupImageInput() {
    fileInput.addEventListener("change", () => {
        const [file] = fileInput.files;
        if (file) handleImageSelect(file);
    });
}

function handleImageSelect(file) {
    currentImageFile = file;

    const reader = new FileReader();
    reader.onload = (event) => {
        previewImg.src = event.target.result;
        previewContainer.style.display = "block";
        dropZone.style.display = "none";
        previewOverlay.textContent = file.name;
    };
    reader.readAsDataURL(file);
}

async function handleAnalyze() {
    if (!currentImageFile) {
        shakeElement(dropZone);
        return;
    }

    const temperature = Number(tempSlider.value);
    const humidity = Number(humidSlider.value);
    const cropType = cropTypeSelect.value;

    showState("loading");
    clearAlert();
    analyzeBtn.disabled = true;

    try {
        await animateLoaderStep(0);
        const image = await prepareImage(currentImageFile);

        await animateLoaderStep(1);
        const prediction = await detectPest(image);

        await animateLoaderStep(2);
        const risk = calculateRisk(prediction.pestName, temperature, humidity);

        await animateLoaderStep(3);
        const pestInfo = getPestInfo(prediction.pestName);

        renderResults({
            pestName: prediction.pestName,
            pestInfo,
            confidence: prediction.confidence,
            risk,
            temperature,
            humidity,
            cropType
        });

        showState("results");

        const record = {
            pestName: prediction.pestName,
            confidence: prediction.confidence,
            riskLevel: risk.level,
            riskScore: risk.score,
            temperature,
            humidity,
            cropType,
            imageDataUrl: previewImg.src,
            latitude: currentLatitude,
            longitude: currentLongitude,
            device_id: currentDeviceId,
            timestamp: new Date().toISOString()
        };

        await persistScan(record);
        await loadHistoryPanel();

        if (risk.level === "HIGH") {
            showAlert(`High risk alert: ${prediction.pestName} detected under favorable conditions.`);

            try {
                const { sendHighRiskNotification } = await import("./firebase.js");
                await sendHighRiskNotification(prediction.pestName, risk.level);
            } catch (error) {
                console.warn("[KDAPES] Notification skipped:", error.message);
            }
        }

        import("./analytics.js")
            .then(({ refreshAnalytics }) => refreshAnalytics())
            .catch(() => {});
    } finally {
        analyzeBtn.disabled = false;
    }
}

async function detectPest(image) {
    if (isModelLoaded && tmModel) {
        try {
            const predictions = await tmModel.predict(image);
            const validPredictions = predictions.filter((item) => typeof item.probability === "number");

            if (validPredictions.length > 0) {
                const topPrediction = validPredictions.reduce((best, current) => (
                    current.probability > best.probability ? current : best
                ));

                return {
                    pestName: topPrediction.className,
                    confidence: Math.round(topPrediction.probability * 100)
                };
            }
        } catch (error) {
            console.error("[KDAPES] Prediction error:", error);
        }
    }

    const demoPests = ["Brown Plant Hopper", "Stem Borer", "Leaf Folder"];
    const pestName = demoPests[Math.floor(Math.random() * demoPests.length)];

    return {
        pestName,
        confidence: Math.floor(Math.random() * 25) + 72
    };
}

function prepareImage(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = (event) => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = () => reject(new Error("Image could not be loaded"));
            image.src = event.target.result;
        };

        reader.onerror = () => reject(new Error("Image could not be read"));
        reader.readAsDataURL(file);
    });
}

function renderResults({ pestName, pestInfo, confidence, risk, temperature, humidity, cropType }) {
    document.getElementById("result-pest-icon").textContent = pestInfo.icon || "P";
    document.getElementById("result-pest-name").textContent = pestName;
    document.getElementById("result-pest-sci").textContent = pestInfo.scientificName ? `(${pestInfo.scientificName})` : "";
    document.getElementById("result-pest-desc").textContent = pestInfo.description;

    const confidenceBar = document.getElementById("conf-bar");
    const confidencePct = document.getElementById("conf-pct");
    confidenceBar.style.width = "0%";
    confidencePct.textContent = `${confidence}%`;

    setTimeout(() => {
        confidenceBar.style.width = `${confidence}%`;
    }, 100);

    const badge = document.getElementById("risk-badge");
    badge.textContent = risk.level;
    badge.className = `risk-badge ${risk.level}`;

    document.getElementById("risk-detail-text").innerHTML =
        `<strong>Risk Score: ${risk.score}/100</strong>` +
        `Based on ${temperature} C temperature and ${humidity}% humidity for ${pestName.toLowerCase()}.`;

    document.getElementById("env-temp-chip").textContent = `Temperature ${temperature} C`;
    document.getElementById("env-humid-chip").textContent = `Humidity ${humidity}%`;
    document.getElementById("env-crop-chip").textContent = `Crop ${cropType}`;

    const recommendationList = document.getElementById("rec-list");
    recommendationList.innerHTML = "";

    pestInfo.actions.forEach((action, index) => {
        const item = document.createElement("li");
        item.className = "rec-item";
        item.style.animationDelay = `${index * 0.08}s`;
        item.innerHTML = `<span class="rec-num">${index + 1}</span><span>${action}</span>`;
        recommendationList.appendChild(item);
    });

    document.getElementById("prevention-text").textContent = pestInfo.prevention;
}

async function loadHistoryPanel() {
    historyList.innerHTML = "";

    let history = [];
    try {
        const { loadHistory } = await import("./firebase.js");
        history = await loadHistory();
    } catch {
        history = readLocalHistory();
    }

    if (!Array.isArray(history) || history.length === 0) {
        historyList.innerHTML = '<div class="history-empty">No scans yet.<br>Upload your first crop image.</div>';
        return;
    }

    history.forEach((item) => {
        const div = document.createElement("div");
        div.className = "history-item";

        const date = normalizeTimestamp(item.timestamp);
        const timeString = date.toLocaleString("en-IN", {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit"
        });

        div.innerHTML = `
            <div class="history-item-header">
              <span class="history-pest">${item.pestName || "Unknown"}</span>
              <span class="history-risk ${item.riskLevel || "LOW"}">${item.riskLevel || "LOW"}</span>
            </div>
            <div class="history-meta">
              <span>${item.temperature ?? "-"} C</span>
              <span>${item.humidity ?? "-"}%</span>
              <span>${item.confidence ?? "-"}%</span>
              <span>${timeString}</span>
            </div>
        `;

        historyList.appendChild(div);
    });
}

function normalizeTimestamp(timestamp) {
    if (!timestamp) return new Date();
    if (typeof timestamp === "string" || typeof timestamp === "number") return new Date(timestamp);
    if (timestamp.seconds) return new Date(timestamp.seconds * 1000);
    return new Date();
}

async function persistScan(record) {
    try {
        const { saveScan } = await import("./firebase.js");
        const result = await saveScan(record);

        if (!result) {
            saveScanLocally(record);
        }
    } catch {
        saveScanLocally(record);
    }
}

function saveScanLocally(record) {
    const history = readLocalHistory();
    history.unshift(record);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(0, MAX_HISTORY_ITEMS)));
}

function readLocalHistory() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch {
        return [];
    }
}

function showState(state) {
    idleState.style.display = state === "idle" ? "flex" : "none";
    loadingState.style.display = state === "loading" ? "flex" : "none";
    resultsState.style.display = state === "results" ? "block" : "none";
}

function showAlert(message) {
    alertText.textContent = message;
    alertBanner.classList.add("show");
    window.scrollTo({ top: 0, behavior: "smooth" });
}

function clearAlert() {
    alertText.textContent = "High pest risk detected. Immediate action required.";
    alertBanner.classList.remove("show");
}

function animateLoaderStep(index) {
    loaderSteps.forEach((step, stepIndex) => {
        step.classList.toggle("done", stepIndex < index);
        step.classList.toggle("active", stepIndex === index);
    });

    return delay(450 + index * 150);
}

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function shakeElement(element) {
    element.style.animation = "none";
    element.getBoundingClientRect();
    element.style.animation = "shake 0.5s ease";
}
