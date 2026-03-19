import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getMessaging, getToken, onMessage } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging.js";
import {
    addDoc,
    collection,
    getDocs,
    getFirestore,
    limit,
    orderBy,
    query,
    serverTimestamp,
    where
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const STORAGE_KEY = "kdapes_history";

const firebaseConfig = {
    apiKey: "YOUR_API_KEY",
    authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
    projectId: "YOUR_PROJECT_ID",
    storageBucket: "YOUR_PROJECT_ID.appspot.com",
    messagingSenderId: "YOUR_SENDER_ID",
    appId: "YOUR_APP_ID"
};

const VAPID_KEY = "YOUR_VAPID_KEY";

const hasFirebaseConfig = !Object.values(firebaseConfig).some((value) => String(value).includes("YOUR_"));
const hasVapidKey = !VAPID_KEY.includes("YOUR_");

let db = null;
let messaging = null;
let firebaseEnabled = false;
let fcmToken = null;

if (hasFirebaseConfig) {
    try {
        const app = initializeApp(firebaseConfig);
        db = getFirestore(app);
        firebaseEnabled = true;

        if (canUseMessaging()) {
            messaging = getMessaging(app);
            initFCM().catch((error) => {
                console.warn("[KDAPES] FCM init failed:", error.message);
            });
        }
    } catch (error) {
        console.error("[KDAPES] Firebase init failed:", error);
    }
}

function canUseMessaging() {
    return (
        typeof window !== "undefined" &&
        "serviceWorker" in navigator &&
        "Notification" in window &&
        window.isSecureContext &&
        hasVapidKey
    );
}

async function initFCM() {
    if (!messaging) return;

    const registration = await navigator.serviceWorker.register("./firebase-messaging-sw.js");
    const permission = await Notification.requestPermission();

    if (permission !== "granted") {
        return;
    }

    fcmToken = await getToken(messaging, {
        vapidKey: VAPID_KEY,
        serviceWorkerRegistration: registration
    });

    if (fcmToken) {
        sessionStorage.setItem("kdapes_fcm_token", fcmToken);
    }

    onMessage(messaging, (payload) => {
        const { title, body } = payload.notification || {};
        if (title) showInAppNotification(title, body || "");
    });
}

export async function sendHighRiskNotification(pestName, riskLevel) {
    if (riskLevel !== "HIGH") return;

    if (document.visibilityState === "visible" && "Notification" in window && Notification.permission === "granted") {
        new Notification("KDAPES High Risk Alert", {
            body: `${pestName} detected. Immediate action required.`,
            tag: "kdapes-high-risk"
        });
    }

    if (fcmToken) {
        console.log("[KDAPES] Background notification token ready:", fcmToken);
    }
}

function showInAppNotification(title, body) {
    const toast = document.getElementById("fcm-toast");
    if (!toast) return;

    document.getElementById("fcm-toast-title").textContent = title;
    document.getElementById("fcm-toast-body").textContent = body;
    toast.classList.add("show");

    setTimeout(() => {
        toast.classList.remove("show");
    }, 6000);
}

export async function saveScan(record) {
    if (!firebaseEnabled || !db) {
        saveLocally(record);
        return "local";
    }

    try {
        const firestoreRecord = {
            ...record,
            imageDataUrl: record.imageDataUrl ? record.imageDataUrl.substring(0, 500) : null,
            timestamp: serverTimestamp()
        };

        const docRef = await addDoc(collection(db, "scans"), firestoreRecord);
        return docRef.id;
    } catch (error) {
        console.error("[KDAPES] Failed to save scan:", error);
        saveLocally(record);
        return null;
    }
}

export async function loadHistory() {
    if (!firebaseEnabled || !db) {
        return readLocalHistory().slice(0, 10);
    }

    try {
        const snapshot = await getDocs(
            query(collection(db, "scans"), orderBy("timestamp", "desc"), limit(10))
        );

        return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    } catch (error) {
        console.error("[KDAPES] Failed to load history:", error);
        return readLocalHistory().slice(0, 10);
    }
}

export async function getLeafFolderTimeSeries(days = 14) {
    if (!firebaseEnabled || !db) {
        return generateLocalLeafFolderSeries(days);
    }

    try {
        const since = new Date();
        since.setDate(since.getDate() - (days - 1));

        const snapshot = await getDocs(
            query(
                collection(db, "scans"),
                where("pestName", "==", "Leaf Folder"),
                orderBy("timestamp", "asc")
            )
        );

        const buckets = buildDateBuckets(days);

        snapshot.docs.forEach((doc) => {
            const data = doc.data();
            const timestamp = normalizeTimestamp(data.timestamp);
            if (!timestamp || timestamp < since) return;

            const key = formatDay(timestamp);
            if (!buckets[key]) return;

            buckets[key].count += 1;
            buckets[key].totalConfidence += Number(data.confidence || 0);
        });

        return mapBucketsToSeries(buckets);
    } catch (error) {
        console.error("[KDAPES] Analytics query failed:", error);
        return generateLocalLeafFolderSeries(days);
    }
}

function saveLocally(record) {
    const history = readLocalHistory();
    history.unshift(record);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(0, 20)));
}

function readLocalHistory() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch {
        return [];
    }
}

function generateLocalLeafFolderSeries(days) {
    const buckets = buildDateBuckets(days);

    readLocalHistory().forEach((item) => {
        if (item.pestName !== "Leaf Folder") return;
        const timestamp = normalizeTimestamp(item.timestamp);
        if (!timestamp) return;

        const key = formatDay(timestamp);
        if (!buckets[key]) return;

        buckets[key].count += 1;
        buckets[key].totalConfidence += Number(item.confidence || 0);
    });

    return mapBucketsToSeries(buckets);
}

function buildDateBuckets(days) {
    const buckets = {};
    const today = new Date();

    for (let index = days - 1; index >= 0; index -= 1) {
        const date = new Date(today);
        date.setHours(0, 0, 0, 0);
        date.setDate(today.getDate() - index);
        buckets[formatDay(date)] = { count: 0, totalConfidence: 0 };
    }

    return buckets;
}

function mapBucketsToSeries(buckets) {
    return Object.entries(buckets).map(([date, values]) => ({
        date,
        count: values.count,
        avgConfidence: values.count ? Math.round(values.totalConfidence / values.count) : 0
    }));
}

function normalizeTimestamp(value) {
    if (!value) return null;
    if (value.seconds) return new Date(value.seconds * 1000);
    return new Date(value);
}

function formatDay(date) {
    return date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}
