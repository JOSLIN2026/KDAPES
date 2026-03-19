# ================================================================
# KDAPES — Laptop Inference Bridge for ESP32-CAM
# ================================================================
# This script runs on YOUR LAPTOP and does:
#   1. Connects to ESP32-CAM MJPEG stream
#   2. Grabs a frame every few seconds
#   3. Runs Edge Impulse TFLite model inference
#   4. Pushes result to Firebase Realtime Database
#   5. KDAPES website reads Firebase and shows live results
#
# ── Setup Instructions ──────────────────────────────────────────
# 1. Install dependencies:
#      pip install opencv-python tflite-runtime firebase-admin requests numpy
#      (If tflite-runtime doesn't install on Windows, use:)
#      pip install tensorflow  (includes TFLite interpreter)
#
# 2. From Edge Impulse Studio:
#    - Go to your project → Deployment → TensorFlow Lite
#    - Download the .tflite model file
#    - Put it in the same folder as this script
#    - Set MODEL_PATH below
#
# 3. From Firebase Console:
#    - Go to Project Settings → Service Accounts
#    - Click "Generate new private key" → download the JSON file
#    - Set FIREBASE_CRED_PATH below
#
# 4. Set your ESP32-CAM IP address (check Serial Monitor in Arduino IDE)
# ================================================================

import cv2
import numpy as np
import time
import json
import threading
import sys
import requests

# ── Configuration ────────────────────────────────────────────────
ESP32_CAM_IP     = "192.168.1.100"        # ⚠️ Change to your ESP32-CAM IP
STREAM_URL       = f"http://{ESP32_CAM_IP}:81/stream"   # MJPEG stream
SNAPSHOT_URL     = f"http://{ESP32_CAM_IP}/capture"     # Single frame (faster)

MODEL_PATH       = "model.tflite"          # ⚠️ Your exported Edge Impulse TFLite model
FIREBASE_CRED_PATH = "serviceAccountKey.json"  # ⚠️ Your Firebase service account key
FIREBASE_DB_URL  = "https://YOUR_PROJECT_ID-default-rtdb.firebaseio.com/"  # ⚠️ Change this

INFERENCE_INTERVAL = 3      # Run inference every N seconds
IMAGE_SIZE         = 96     # Edge Impulse default input size (check your model — may be 96 or 160 or 224)
CONFIDENCE_MIN     = 0.50   # Minimum confidence to accept a prediction

# ── Class Labels (must match Edge Impulse project labels exactly) ──
CLASS_LABELS = [
    "Brown Plant Hopper",
    "Leaf Folder",
    "Stem Borer",
    "Healthy Crop"
]

# ── Risk Logic (same as recommendations.js) ─────────────────────
PEST_HUMIDITY_THRESHOLD = {
    "Brown Plant Hopper": 70,
    "Leaf Folder":        65,
    "Stem Borer":         60,
    "Healthy Crop":       100
}

def calculate_risk(pest_name, temperature=30, humidity=70):
    threshold = PEST_HUMIDITY_THRESHOLD.get(pest_name, 70)
    if pest_name == "Healthy Crop":
        return "LOW"
    if humidity >= threshold and temperature >= 28:
        return "HIGH"
    if humidity >= threshold - 10:
        return "MEDIUM"
    return "LOW"

# ================================================================
# Firebase Setup
# ================================================================
db_ref = None

def init_firebase():
    global db_ref
    try:
        import firebase_admin
        from firebase_admin import credentials, db as rtdb
        cred = credentials.Certificate(FIREBASE_CRED_PATH)
        firebase_admin.initialize_app(cred, {"databaseURL": FIREBASE_DB_URL})
        db_ref = rtdb.reference("/live_result")
        print("[KDAPES] Firebase RTDB connected ✅")
        return True
    except Exception as e:
        print(f"[KDAPES] Firebase init failed: {e}")
        print("[KDAPES] Running without Firebase — results printed to console only")
        return False

def push_result(result_dict):
    """Push inference result to Firebase RTDB → website reads this"""
    if db_ref:
        try:
            db_ref.set(result_dict)
            print(f"[KDAPES] Pushed to Firebase: {result_dict['pestName']} | {result_dict['riskLevel']}")
        except Exception as e:
            print(f"[KDAPES] Firebase push failed: {e}")
    else:
        print(f"[KDAPES] Result (offline): {json.dumps(result_dict, indent=2)}")

# ================================================================
# TFLite Model Loader
# ================================================================
interpreter = None
input_details  = None
output_details = None

def load_model():
    global interpreter, input_details, output_details
    try:
        # Try lightweight tflite-runtime first
        try:
            import tflite_runtime.interpreter as tflite
            interpreter = tflite.Interpreter(model_path=MODEL_PATH)
        except ImportError:
            # Fall back to full TensorFlow
            import tensorflow as tf
            interpreter = tf.lite.Interpreter(model_path=MODEL_PATH)

        interpreter.allocate_tensors()
        input_details  = interpreter.get_input_details()
        output_details = interpreter.get_output_details()

        print(f"[KDAPES] TFLite model loaded: {MODEL_PATH}")
        print(f"[KDAPES] Input shape: {input_details[0]['shape']}")
        print(f"[KDAPES] Output classes: {len(CLASS_LABELS)}")
        return True
    except Exception as e:
        print(f"[KDAPES] Model load failed: {e}")
        return False

def run_inference(frame_bgr):
    """
    Run Edge Impulse TFLite inference on a BGR frame from OpenCV.
    Returns (pest_name, confidence_pct) or (None, 0) on failure.
    """
    if interpreter is None:
        return None, 0

    try:
        # Resize to model input size
        img = cv2.resize(frame_bgr, (IMAGE_SIZE, IMAGE_SIZE))
        img = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)

        # Normalize based on model dtype
        dtype = input_details[0]['dtype']
        if dtype == np.uint8:
            img_input = img.astype(np.uint8)
        else:
            img_input = (img / 255.0).astype(np.float32)

        img_input = np.expand_dims(img_input, axis=0)

        # Inference
        interpreter.set_tensor(input_details[0]['index'], img_input)
        interpreter.invoke()

        output = interpreter.get_tensor(output_details[0]['index'])[0]

        # De-quantize if needed
        if output_details[0]['dtype'] == np.uint8:
            scale, zero_point = output_details[0]['quantization']
            output = (output.astype(np.float32) - zero_point) * scale

        # Get top prediction
        idx  = int(np.argmax(output))
        conf = float(output[idx])

        if conf < CONFIDENCE_MIN:
            return "Unknown", round(conf * 100)

        return CLASS_LABELS[idx], round(conf * 100)

    except Exception as e:
        print(f"[KDAPES] Inference error: {e}")
        return None, 0

# ================================================================
# ESP32-CAM Frame Grabber
# ================================================================
def grab_frame_snapshot():
    """Grab a single frame from ESP32-CAM /capture endpoint"""
    try:
        resp = requests.get(SNAPSHOT_URL, timeout=5)
        resp.raise_for_status()
        img_array = np.frombuffer(resp.content, dtype=np.uint8)
        frame = cv2.imdecode(img_array, cv2.IMREAD_COLOR)
        return frame
    except Exception as e:
        print(f"[KDAPES] Snapshot failed: {e}")
        return None

def grab_frame_stream(cap):
    """Grab the latest frame from an OpenCV MJPEG stream capture"""
    ret, frame = cap.read()
    return frame if ret else None

# ================================================================
# Preview Window (optional)
# ================================================================
SHOW_PREVIEW = True    # Set False if running headless (no monitor)

def draw_overlay(frame, pest_name, confidence, risk_level):
    """Draw inference result overlay on the preview frame"""
    h, w = frame.shape[:2]
    overlay = frame.copy()

    # Background bar
    cv2.rectangle(overlay, (0, h - 90), (w, h), (0, 0, 0), -1)
    cv2.addWeighted(overlay, 0.6, frame, 0.4, 0, frame)

    # Risk color
    color = {"HIGH": (0, 0, 255), "MEDIUM": (0, 165, 255), "LOW": (0, 200, 80)}.get(risk_level, (200, 200, 200))

    cv2.putText(frame, f"Pest: {pest_name}", (10, h - 62), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 1)
    cv2.putText(frame, f"Conf: {confidence}%", (10, h - 40), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (180, 255, 180), 1)
    cv2.putText(frame, f"Risk: {risk_level}", (10, h - 18), cv2.FONT_HERSHEY_SIMPLEX, 0.55, color, 2)
    return frame

# ================================================================
# Main Loop
# ================================================================
def main():
    print("=" * 55)
    print("  KDAPES IoT Bridge — ESP32-CAM + Edge Impulse")
    print("=" * 55)
    print(f"  Stream  : {STREAM_URL}")
    print(f"  Snapshot: {SNAPSHOT_URL}")
    print(f"  Model   : {MODEL_PATH}")
    print("=" * 55)

    firebase_ok = init_firebase()
    model_ok    = load_model()

    if not model_ok:
        print("[KDAPES] ⚠️  No TFLite model — inference will be skipped.")
        print("         Export model from Edge Impulse → Deployment → TFLite")

    # Try OpenCV MJPEG stream (preferred for low latency preview)
    cap = None
    use_snapshot = False
    if SHOW_PREVIEW:
        print(f"\n[KDAPES] Connecting to stream: {STREAM_URL}")
        cap = cv2.VideoCapture(STREAM_URL)
        if not cap.isOpened():
            print("[KDAPES] MJPEG stream failed — switching to snapshot mode")
            use_snapshot = True
    else:
        use_snapshot = True

    last_inference_time = 0
    last_pest    = "—"
    last_conf    = 0
    last_risk    = "LOW"

    print("[KDAPES] Starting live loop. Press Q (in preview) or Ctrl+C to stop.\n")

    try:
        while True:
            # ── Grab Frame ──────────────────────────────────────
            if use_snapshot:
                frame = grab_frame_snapshot()
                if frame is None:
                    time.sleep(1)
                    continue
            else:
                frame = grab_frame_stream(cap)
                if frame is None:
                    print("[KDAPES] Lost stream, retrying...")
                    time.sleep(2)
                    cap = cv2.VideoCapture(STREAM_URL)
                    continue

            now = time.time()

            # ── Run Inference Every N Seconds ────────────────────
            if model_ok and (now - last_inference_time) >= INFERENCE_INTERVAL:
                pest_name, confidence = run_inference(frame)
                last_inference_time  = now

                if pest_name:
                    last_pest = pest_name
                    last_conf = confidence
                    last_risk = calculate_risk(pest_name)

                    result = {
                        "pestName":   last_pest,
                        "confidence": last_conf,
                        "riskLevel":  last_risk,
                        "timestamp":  int(now * 1000),   # ms epoch
                        "source":     "esp32cam"
                    }
                    push_result(result)

            # ── Preview Window ───────────────────────────────────
            if SHOW_PREVIEW and not use_snapshot:
                display = draw_overlay(frame.copy(), last_pest, last_conf, last_risk)
                cv2.imshow("KDAPES — ESP32-CAM Live Feed", display)
                if cv2.waitKey(1) & 0xFF == ord('q'):
                    break

            # Brief sleep in snapshot mode
            if use_snapshot:
                time.sleep(INFERENCE_INTERVAL)

    except KeyboardInterrupt:
        print("\n[KDAPES] Stopped by user.")
    finally:
        if cap:
            cap.release()
        if SHOW_PREVIEW:
            cv2.destroyAllWindows()
        print("[KDAPES] Bridge shut down. Goodbye! 🌿")

if __name__ == "__main__":
    main()
