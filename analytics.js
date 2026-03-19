let leafFolderChart = null;

export async function initAnalytics() {
    const data = await loadLeafFolderSeries();
    renderLeafFolderChart(data);
}

export async function refreshAnalytics() {
    const data = await loadLeafFolderSeries();
    renderLeafFolderChart(data);
}

async function loadLeafFolderSeries() {
    try {
        const { getLeafFolderTimeSeries } = await import("./firebase.js");
        return await getLeafFolderTimeSeries(14);
    } catch (error) {
        console.warn("[KDAPES] Analytics fallback in use:", error.message);
        return [];
    }
}

function renderLeafFolderChart(data) {
    const canvas = document.getElementById("leaf-folder-chart");
    if (!canvas || typeof Chart === "undefined") return;

    const ctx = canvas.getContext("2d");
    const safeData = Array.isArray(data) && data.length > 0 ? data : buildEmptySeries();

    if (leafFolderChart) {
        leafFolderChart.destroy();
    }

    const labels = safeData.map((item) => item.date);
    const counts = safeData.map((item) => item.count);
    const confidence = safeData.map((item) => item.avgConfidence);

    const fillGradient = ctx.createLinearGradient(0, 0, 0, 280);
    fillGradient.addColorStop(0, "rgba(52, 211, 153, 0.35)");
    fillGradient.addColorStop(0.6, "rgba(52, 211, 153, 0.08)");
    fillGradient.addColorStop(1, "rgba(52, 211, 153, 0)");

    const confidenceGradient = ctx.createLinearGradient(0, 0, 0, 280);
    confidenceGradient.addColorStop(0, "rgba(245, 158, 11, 0.25)");
    confidenceGradient.addColorStop(1, "rgba(245, 158, 11, 0)");

    leafFolderChart = new Chart(ctx, {
        type: "line",
        data: {
            labels,
            datasets: [
                {
                    label: "Detection Count",
                    data: counts,
                    borderColor: "#34d399",
                    borderWidth: 2.5,
                    pointBackgroundColor: "#34d399",
                    pointRadius: 4,
                    pointHoverRadius: 6,
                    backgroundColor: fillGradient,
                    fill: true,
                    tension: 0.45,
                    yAxisID: "yCount"
                },
                {
                    label: "Avg Confidence (%)",
                    data: confidence,
                    borderColor: "#f59e0b",
                    borderWidth: 2,
                    borderDash: [5, 4],
                    pointBackgroundColor: "#f59e0b",
                    pointRadius: 3,
                    pointHoverRadius: 5,
                    backgroundColor: confidenceGradient,
                    fill: true,
                    tension: 0.4,
                    yAxisID: "yConf"
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: "index", intersect: false },
            plugins: {
                legend: {
                    labels: {
                        color: "#86efac",
                        font: { family: "Outfit", size: 12 },
                        usePointStyle: true,
                        pointStyleWidth: 8
                    }
                },
                tooltip: {
                    backgroundColor: "rgba(13, 26, 18, 0.95)",
                    borderColor: "rgba(52, 211, 153, 0.3)",
                    borderWidth: 1,
                    titleColor: "#ecfdf5",
                    bodyColor: "#86efac",
                    padding: 12
                }
            },
            scales: {
                x: {
                    ticks: { color: "#6b7280", font: { family: "Outfit", size: 11 } },
                    grid: { color: "rgba(255, 255, 255, 0.04)" }
                },
                yCount: {
                    position: "left",
                    title: { display: true, text: "Detections", color: "#34d399", font: { size: 11 } },
                    ticks: { color: "#34d399", stepSize: 1 },
                    grid: { color: "rgba(52, 211, 153, 0.06)" },
                    min: 0
                },
                yConf: {
                    position: "right",
                    title: { display: true, text: "Confidence %", color: "#f59e0b", font: { size: 11 } },
                    ticks: { color: "#f59e0b" },
                    grid: { drawOnChartArea: false },
                    min: 0,
                    max: 100
                }
            }
        }
    });
}

function buildEmptySeries() {
    const result = [];
    const today = new Date();

    for (let index = 13; index >= 0; index -= 1) {
        const day = new Date(today);
        day.setDate(today.getDate() - index);
        result.push({
            date: day.toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
            count: 0,
            avgConfidence: 0
        });
    }

    return result;
}
