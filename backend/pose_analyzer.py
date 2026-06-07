import cv2
import numpy as np
import time
import requests
import json
import threading
import os
import math
from datetime import datetime

# MediaPipe configuration (loaded conditionally)
MP_POSE = None
pose_tracker = None

try:
    import mediapipe as mp
    if hasattr(mp, "solutions") and hasattr(mp.solutions, "pose"):
        MP_POSE = mp.solutions.pose
        pose_tracker = MP_POSE.Pose(
            static_image_mode=False,
            model_complexity=1,
            smooth_landmarks=True,
            min_detection_confidence=0.5,
            min_tracking_confidence=0.5
        )
        print("MediaPipe solutions pose successfully loaded.")
    else:
        print("MediaPipe solutions pose not supported on this platform. Trying modern Tasks API...")
        from mediapipe.tasks.python import vision
        from mediapipe.tasks import python as mp_python
        
        class PoseLandmarkerWrapper:
            def __init__(self, model_path):
                base_options = mp_python.BaseOptions(model_asset_path=model_path)
                options = vision.PoseLandmarkerOptions(
                    base_options=base_options,
                    running_mode=vision.RunningMode.IMAGE
                )
                self.detector = vision.PoseLandmarker.create_from_options(options)
                
            def process(self, rgb_frame):
                mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)
                detection_result = self.detector.detect(mp_image)
                
                class ProcessResult:
                    def __init__(self, pose_landmarks):
                        self.pose_landmarks = pose_landmarks
                        
                class PoseLandmarksList:
                    def __init__(self, landmark_list):
                        self.landmark = landmark_list
                        
                if detection_result.pose_landmarks and len(detection_result.pose_landmarks) > 0:
                    return ProcessResult(PoseLandmarksList(detection_result.pose_landmarks[0]))
                return ProcessResult(None)

            def close(self):
                if hasattr(self.detector, "close"):
                    self.detector.close()

        model_file = os.path.join(os.path.dirname(__file__), "pose_landmarker_full.task")
        if not os.path.exists(model_file):
            model_file = "pose_landmarker_full.task"
            
        pose_tracker = PoseLandmarkerWrapper(model_file)
        print("MediaPipe Tasks PoseLandmarker successfully loaded.")
        
    # Also load Face Detection
    if hasattr(mp, "solutions") and hasattr(mp.solutions, "face_detection"):
        MP_FACE = mp.solutions.face_detection
        face_tracker = MP_FACE.FaceDetection(min_detection_confidence=0.5)
        print("MediaPipe Face Detection successfully loaded.")
    else:
        face_tracker = None
        
except Exception as e:
    print(f"MediaPipe failed to load: {e}. Falling back to Simulation Mode.")

# Server endpoints
API_URL = os.environ.get("API_URL", "http://localhost:8050/analyze")
PLAYER_ID = os.environ.get("PLAYER_ID", "P001")
PLAYER_NAME = os.environ.get("PLAYER_NAME", PLAYER_ID)
PLAYER_NUMBER = os.environ.get("PLAYER_NUMBER", "0")
PLAYER_POSITION = os.environ.get("PLAYER_POSITION", "Unknown")
CAMERA_SOURCE = os.environ.get("CAMERA_SOURCE", "0")
SIMULATE = os.environ.get("SIMULATE", "false").lower() == "true" or (pose_tracker is None)

def load_medical_history():
    history = {}
    csv_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "kaggle_football_injuries.csv")
    if os.path.exists(csv_path):
        import csv
        with open(csv_path, newline='', encoding='utf-8') as csvfile:
            reader = csv.DictReader(csvfile)
            for row in reader:
                pid = row['PlayerName'].lower().replace(" ", "_")
                history[pid] = {
                    "previous_injuries": row['PreviousInjuries'].split("|") if row['PreviousInjuries'] != "None" else [],
                    "surgeries": row['Surgeries'].split("|") if row['Surgeries'] != "None" else [],
                    "repeated_injury_history": row['RepeatedInjuryHistory'].lower() == "true"
                }
    return history

MEDICAL_HISTORY = load_medical_history()

# Thread-safe frame reading for low latency / synchronous file reading
class CameraStream:
    def __init__(self, src=0):
        self.is_file = False
        # Convert to int if it's a digit (USB camera index)
        if str(src).isdigit():
            src = int(src)
        else:
            # Check for YouTube link
            if "youtube.com" in str(src) or "youtu.be" in str(src):
                try:
                    import yt_dlp
                    print(f"Extracting direct stream URL for YouTube video: {src}")
                    ydl_opts = {
                        'format': '22/18/best[ext=mp4]/best',
                        'quiet': True,
                        'no_warnings': True
                    }
                    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                        info = ydl.extract_info(src, download=False)
                        src = info['url']
                    print(f"Extracted direct stream URL: {src[:60]}...")
                except Exception as e:
                    print(f"Failed to extract YouTube stream: {e}")
            self.is_file = True
        self.stream = cv2.VideoCapture(src)
        if not self.stream.isOpened():
            raise ValueError(f"Could not open video source: {src}")
        self.grabbed, self.frame = self.stream.read()
        if not self.grabbed and self.is_file:
            raise ValueError("Could not read initial frame from video source")
        self.stopped = False

    def start(self):
        if not self.is_file:
            t = threading.Thread(target=self.update, args=())
            t.daemon = True
            t.start()
        return self

    def update(self):
        while not self.stopped:
            if not self.grabbed:
                self.stop()
                break
            self.grabbed, self.frame = self.stream.read()

    def read(self):
        if self.is_file:
            self.grabbed, self.frame = self.stream.read()
            if not self.grabbed:
                self.stopped = True
        return self.frame

    def stop(self):
        self.stopped = True
        self.stream.release()

def calculate_angle(a, b, c):
    """Calculates the angle abc (in degrees) between three points a, b, c."""
    a = np.array(a)
    b = np.array(b)
    c = np.array(c)
    
    ba = a - b
    bc = c - b
    
    cosine_angle = np.dot(ba, bc) / (np.linalg.norm(ba) * np.linalg.norm(bc) + 1e-6)
    angle = np.arccos(np.clip(cosine_angle, -1.0, 1.0))
    return float(np.degrees(angle))

def check_torso_color(frame, landmarks, width, height, player_id):
    """
    Checks if the torso area (shoulders to hips) matches the target jersey color.
    abdelilah_hafidi -> Green jersey (Raja Casablanca)
    """
    if not landmarks or len(landmarks) <= 24:
        return True # Fallback if landmarks not populated
    
    lm11 = landmarks[11] # L shoulder
    lm12 = landmarks[12] # R shoulder
    lm23 = landmarks[23] # L hip
    lm24 = landmarks[24] # R hip
    
    # Check if landmarks have visibility
    if getattr(lm11, "visibility", 0.9) < 0.3 or getattr(lm12, "visibility", 0.9) < 0.3:
        return True
        
    # Get bounding box in normalized coords
    xs = [lm11.x, lm12.x, lm23.x, lm24.x]
    ys = [lm11.y, lm12.y, lm23.y, lm24.y]
    
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    
    # Add padding to capture jersey center
    pad_x = (max_x - min_x) * 0.15
    pad_y = (max_y - min_y) * 0.15
    
    min_x = max(0.0, min_x - pad_x)
    max_x = min(1.0, max_x + pad_x)
    min_y = max(0.0, min_y - pad_y)
    max_y = min(1.0, max_y + pad_y)
    
    px1, py1 = int(min_x * width), int(min_y * height)
    px2, py2 = int(max_x * width), int(max_y * height)
    
    if px2 - px1 < 5 or py2 - py1 < 5:
        return True
        
    crop = frame[py1:py2, px1:px2]
    if crop.size == 0:
        return True
        
    hsv = cv2.cvtColor(crop, cv2.COLOR_BGR2HSV)
    
    if player_id == "abdelilah_hafidi":
        # Green jersey range in HSV (Raja Casablanca)
        lower_green = np.array([35, 50, 40])
        upper_green = np.array([85, 255, 255])
        mask = cv2.inRange(hsv, lower_green, upper_green)
    elif player_id == "neymar_jr":
        # Yellow jersey range in HSV
        lower_yellow = np.array([15, 50, 40])
        upper_yellow = np.array([35, 255, 255])
        mask = cv2.inRange(hsv, lower_yellow, upper_yellow)
    else:
        return True # Default to True for simulation or other
        
    matching_pixels = cv2.countNonZero(mask)
    total_pixels = crop.shape[0] * crop.shape[1]
    pct = (matching_pixels / total_pixels) * 100.0
    
    # 5% threshold is safe and reliable for jersey color presence
    return pct >= 5.0

def draw_tactical_multiplayer_overlay(frame, main_landmarks, width, height, player_name, player_number):
    """Simulates advanced multi-player YOLO broadcast tracking like 'Picture 2'."""
    import cv2
    import random
    import math

    # Draw main player tactical box
    if main_landmarks and hasattr(main_landmarks[0], "x"):
        # Find rough bounding box for main player
        xs = [lm.x * width for lm in main_landmarks if lm.visibility > 0.4]
        ys = [lm.y * height for lm in main_landmarks if lm.visibility > 0.4]
        if xs and ys:
            min_x, max_x = int(min(xs)) - 20, int(max(xs)) + 20
            min_y, max_y = int(min(ys)) - 40, int(max(ys)) + 20
            
            # Draw targeting corners
            color_main = (0, 215, 255) # Gold/Amber
            cv2.rectangle(frame, (min_x, min_y), (max_x, max_y), color_main, 1)
            
            # Speed & Number Tag (Name removed per request)
            speed = round(random.uniform(18.5, 26.2), 2)
            label = f"#{player_number} | {speed} km/h"
            cv2.rectangle(frame, (min_x, min_y - 25), (min_x + len(label)*8, min_y), color_main, -1)
            cv2.putText(frame, label, (min_x + 3, min_y - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (0, 0, 0), 1, cv2.LINE_AA)


def draw_skeleton(frame, landmarks, width, height, player_name, player_number, highlight_shoulder=False, is_locked=False):
    """Draws skeleton overlay and text banners on the video frame."""
    import cv2
    connections = [
        (11, 12),  # shoulders
        (11, 13), (13, 15),  # left arm
        (12, 14), (14, 16),  # right arm
        (11, 23), (12, 24),  # shoulders to hips
        (23, 24),  # hips
        (23, 25), (25, 27),  # left leg
        (24, 26), (26, 28)   # right leg
    ]
    for pt1_idx, pt2_idx in connections:
        if pt1_idx < len(landmarks) and pt2_idx < len(landmarks):
            lm1 = landmarks[pt1_idx]
            lm2 = landmarks[pt2_idx]
            if getattr(lm1, "visibility", 0.9) > 0.4 and getattr(lm2, "visibility", 0.9) > 0.4:
                x1, y1 = int(lm1.x * width), int(lm1.y * height)
                x2, y2 = int(lm2.x * width), int(lm2.y * height)
                is_shoulder_conn = pt1_idx in [11, 12, 13, 14, 15, 16] or pt2_idx in [11, 12, 13, 14, 15, 16]
                color = (0, 0, 255) if (highlight_shoulder and is_shoulder_conn) else (129, 185, 16)
                cv2.line(frame, (x1, y1), (x2, y2), color, 3)
    for idx in range(len(landmarks)):
        lm = landmarks[idx]
        if getattr(lm, "visibility", 0.9) > 0.4:
            cx, cy = int(lm.x * width), int(lm.y * height)
            is_shoulder_joint = idx in [11, 12, 13, 14, 15, 16]
            color = (0, 0, 255) if (highlight_shoulder and is_shoulder_joint) else (248, 250, 248)
            cv2.circle(frame, (cx, cy), 6, color, -1)
            cv2.circle(frame, (cx, cy), 8, (15, 23, 42), 1)
            
    # Draw the tactical tracking overlay!
    draw_tactical_multiplayer_overlay(frame, landmarks, width, height, player_name, player_number)
    
    cv2.rectangle(frame, (0, 0), (width, 65), (15, 23, 239) if is_locked else (15, 185, 16), -1)
    status_text = "SAFETY: BLESSE - LOCK ACTIF" if is_locked else "SAFETY: SURVEILLANCE EN DIRECT"
    cv2.putText(frame, status_text, (15, 26), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (255, 255, 255), 2)
    sub_text = "Traumatisme de l'epaule detecte. Flux video verrouille." if is_locked else "Metriques biomecaniques normales."
    cv2.putText(frame, sub_text, (15, 48), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (200, 200, 200), 1)

class InjuryRiskEngine:
    def __init__(self):
        # Historical buffers for tracking motion features
        self.hip_y_history = []
        self.speed_history = []
        self.left_ankle_speed_history = []
        self.right_ankle_speed_history = []
        self.knee_angle_history = []
        self.imbalance_history = []
        self.last_positions = {}
        self.last_time = time.time()

    def process_landmarks(self, landmarks, width, height) -> dict:
        current_time = time.time()
        dt = current_time - self.last_time
        if dt <= 0:
            dt = 0.033  # ~30fps default
        self.last_time = current_time

        # Extract coordinates of key joints
        # MediaPipe landmarks list:
        # L_shoulder: 11, R_shoulder: 12
        # L_hip: 23, R_hip: 24
        # L_knee: 25, R_knee: 26
        # L_ankle: 27, R_ankle: 28
        # L_foot_index: 31, R_foot_index: 32
        
        pts = {}
        target_landmarks = {
            "L_shoulder": 11, "R_shoulder": 12,
            "L_elbow": 13, "R_elbow": 14,
            "L_wrist": 15, "R_wrist": 16,
            "L_hip": 23, "R_hip": 24,
            "L_knee": 25, "R_knee": 26,
            "L_ankle": 27, "R_ankle": 28,
            "L_foot_index": 31, "R_foot_index": 32
        }

        for name, idx in target_landmarks.items():
            lm = landmarks[idx]
            # store both normalized (0-1) and pixel coordinates
            pts[name] = {
                "x": lm.x, "y": lm.y, "z": lm.z, "vis": lm.visibility,
                "px": int(lm.x * width), "py": int(lm.y * height)
            }

        # --- FEATURE 1: Joint Angles ---
        # Knee Flexion: Hip -> Knee -> Ankle
        knee_angle_l = calculate_angle(
            [pts["L_hip"]["x"], pts["L_hip"]["y"]],
            [pts["L_knee"]["x"], pts["L_knee"]["y"]],
            [pts["L_ankle"]["x"], pts["L_ankle"]["y"]]
        )
        knee_angle_r = calculate_angle(
            [pts["R_hip"]["x"], pts["R_hip"]["y"]],
            [pts["R_knee"]["x"], pts["R_knee"]["y"]],
            [pts["R_ankle"]["x"], pts["R_ankle"]["y"]]
        )

        # Ankle Flexion: Knee -> Ankle -> Foot Index
        ankle_angle_l = calculate_angle(
            [pts["L_knee"]["x"], pts["L_knee"]["y"]],
            [pts["L_ankle"]["x"], pts["L_ankle"]["y"]],
            [pts["L_foot_index"]["x"], pts["L_foot_index"]["y"]]
        )
        ankle_angle_r = calculate_angle(
            [pts["R_knee"]["x"], pts["R_knee"]["y"]],
            [pts["R_ankle"]["x"], pts["R_ankle"]["y"]],
            [pts["R_foot_index"]["x"], pts["R_foot_index"]["y"]]
        )

        # --- FEATURE 2: Movement Speed ---
        # Calculate speed using the hip centroid
        hip_center_x = (pts["L_hip"]["x"] + pts["R_hip"]["x"]) / 2.0
        hip_center_y = (pts["L_hip"]["y"] + pts["R_hip"]["y"]) / 2.0
        
        speed = 0.0
        if "hip_center" in self.last_positions:
            prev_x, prev_y = self.last_positions["hip_center"]
            dist = math.sqrt((hip_center_x - prev_x)**2 + (hip_center_y - prev_y)**2)
            speed = dist / dt  # speed in normalized coordinate units per second
        self.last_positions["hip_center"] = (hip_center_x, hip_center_y)
        self.speed_history.append(speed)
        if len(self.speed_history) > 30:
            self.speed_history.pop(0)

        # Left/Right Ankle speeds for stride asymmetry (limp detection)
        ankle_speed_l = 0.0
        if "L_ankle" in self.last_positions:
            prev_lx, prev_ly = self.last_positions["L_ankle"]
            dist_l = math.sqrt((pts["L_ankle"]["x"] - prev_lx)**2 + (pts["L_ankle"]["y"] - prev_ly)**2)
            ankle_speed_l = dist_l / dt
        self.last_positions["L_ankle"] = (pts["L_ankle"]["x"], pts["L_ankle"]["y"])
        self.left_ankle_speed_history.append(ankle_speed_l)
        if len(self.left_ankle_speed_history) > 30:
            self.left_ankle_speed_history.pop(0)

        ankle_speed_r = 0.0
        if "R_ankle" in self.last_positions:
            prev_rx, prev_ry = self.last_positions["R_ankle"]
            dist_r = math.sqrt((pts["R_ankle"]["x"] - prev_rx)**2 + (pts["R_ankle"]["y"] - prev_ry)**2)
            ankle_speed_r = dist_r / dt
        self.last_positions["R_ankle"] = (pts["R_ankle"]["x"], pts["R_ankle"]["y"])
        self.right_ankle_speed_history.append(ankle_speed_r)
        if len(self.right_ankle_speed_history) > 30:
            self.right_ankle_speed_history.pop(0)

        # --- FEATURE 3: Body Imbalance ---
        # Shoulder vertical delta + Hip vertical delta
        shoulder_diff = abs(pts["L_shoulder"]["y"] - pts["R_shoulder"]["y"])
        hip_diff = abs(pts["L_hip"]["y"] - pts["R_hip"]["y"])
        imbalance = shoulder_diff + hip_diff
        self.imbalance_history.append(imbalance)
        if len(self.imbalance_history) > 30:
            self.imbalance_history.pop(0)

        # Maintain hip height history for Fall Detection
        self.hip_y_history.append(hip_center_y)
        if len(self.hip_y_history) > 30:
            self.hip_y_history.pop(0)

        # --- RULE DETECTION ---
        # 1. Limp Detection (+0.4)
        # Asymmetric gait: comparison of peak ankle speeds of left vs right leg
        limp_detected = False
        if len(self.left_ankle_speed_history) >= 15:
            max_l = max(self.left_ankle_speed_history)
            max_r = max(self.right_ankle_speed_history)
            # If one ankle moves significantly slower/shorter (asymmetry > 50% relative)
            if (max_l > 0.15 or max_r > 0.15) and abs(max_l - max_r) / (max(max_l, max_r) + 1e-6) > 0.45:
                limp_detected = True

        # 2. Sudden Stop Detection (+0.3)
        # Significant speed drop from high speed to low speed instantly
        sudden_stop_detected = False
        if len(self.speed_history) >= 5:
            avg_past_speed = np.mean(self.speed_history[:-3]) if len(self.speed_history) > 5 else 0.0
            current_speed = self.speed_history[-1]
            # Speed was high, now it plummeted
            if avg_past_speed > 0.8 and current_speed < 0.15:
                # verify deceleration rate
                sudden_stop_detected = True

        # 3. Fall Detection (+0.5)
        # Sudden vertical drop in hip height (in MediaPipe, Y increases downwards)
        fall_detected = False
        if len(self.hip_y_history) >= 5:
            hip_drop = self.hip_y_history[-1] - self.hip_y_history[-4]
            # Height of player is rough shoulder to ankle vertical distance
            player_height = abs(pts["L_shoulder"]["y"] - pts["L_ankle"]["y"]) + 1e-6
            # If hip drops rapidly relative to player height, or hip Y is very close to ankle Y
            if hip_drop > 0.25 and pts["L_hip"]["y"] > (pts["L_ankle"]["y"] - 0.15):
                fall_detected = True

        # 4. Unstable Knee Angle (+0.2)
        # Extreme bend (less than 105 degrees) under dynamic stress or extreme collapse
        unstable_knee_detected = False
        if (knee_angle_l < 105.0 or knee_angle_r < 105.0):
            if speed > 0.1 or imbalance > 0.15 or knee_angle_l < 80.0 or knee_angle_r < 80.0:
                unstable_knee_detected = True

        # --- FEATURE 4: Shoulder Injury / Guarding Detection ---
        # Shoulder vertical displacement (asymmetry)
        shoulder_tilt = abs(pts["L_shoulder"]["y"] - pts["R_shoulder"]["y"])
        shoulder_tilt_detected = False
        if shoulder_tilt > 0.045: # lowered from 0.08 for higher sensitivity
            shoulder_tilt_detected = True

        # Shoulder guarding detection (hand held tight to torso/shoulder)
        dist_l_to_l_sh = math.sqrt((pts["L_wrist"]["x"] - pts["L_shoulder"]["x"])**2 + (pts["L_wrist"]["y"] - pts["L_shoulder"]["y"])**2)
        dist_r_to_r_sh = math.sqrt((pts["R_wrist"]["x"] - pts["R_shoulder"]["x"])**2 + (pts["R_wrist"]["y"] - pts["R_shoulder"]["y"])**2)
        dist_l_to_r_sh = math.sqrt((pts["L_wrist"]["x"] - pts["R_shoulder"]["x"])**2 + (pts["L_wrist"]["y"] - pts["R_shoulder"]["y"])**2)
        dist_r_to_l_sh = math.sqrt((pts["R_wrist"]["x"] - pts["L_shoulder"]["x"])**2 + (pts["R_wrist"]["y"] - pts["L_shoulder"]["y"])**2)
        
        l_guarding = (dist_l_to_l_sh < 0.20 or dist_l_to_r_sh < 0.22)
        r_guarding = (dist_r_to_r_sh < 0.20 or dist_r_to_l_sh < 0.22)
        
        shoulder_guarding_detected = False
        if (l_guarding and not r_guarding and dist_r_to_r_sh > 0.25) or (r_guarding and not l_guarding and dist_l_to_l_sh > 0.25):
            shoulder_guarding_detected = True

        # 5. Repeated Imbalance (+0.3)
        repeated_imbalance_detected = False
        if len(self.imbalance_history) >= 15:
            high_imbalance_count = sum(1 for imb in self.imbalance_history if imb > 0.08)
            if high_imbalance_count > 5:
                repeated_imbalance_detected = True

        # 6. Fatigue Trend (+0.15)
        fatigue_trend_detected = False
        if len(self.speed_history) >= 20:
            first_half = np.mean(self.speed_history[:10])
            second_half = np.mean(self.speed_history[10:])
            if first_half > 0.5 and second_half < (first_half * 0.6):
                fatigue_trend_detected = True

        # --- MEDICAL HISTORY RE-INJURY LOGIC ---
        medical_profile = MEDICAL_HISTORY.get(PLAYER_ID, {})
        history_risk = 0.0
        medical_matches = []
        
        if shoulder_tilt_detected or shoulder_guarding_detected:
            if "shoulder_instability" in medical_profile.get("previous_injuries", []):
                history_risk += 0.30
                medical_matches.append("Antecedent de blessure a l'epaule")
            if "shoulder_surgery" in medical_profile.get("surgeries", []):
                history_risk += 0.40
                medical_matches.append("Antecedent de chirurgie de l'epaule")

        if unstable_knee_detected or limp_detected:
            if "acl_tear" in medical_profile.get("previous_injuries", []):
                history_risk += 0.35
                medical_matches.append("Antecedent de rupture du LCA")
            if "knee_instability" in medical_profile.get("previous_injuries", []) or "limping" in medical_profile.get("previous_injuries", []):
                history_risk += 0.30
                medical_matches.append("Antecedent d'instabilite du genou")
            if "acl_surgery" in medical_profile.get("surgeries", []):
                history_risk += 0.45
                medical_matches.append("Antecedent de chirurgie du LCA")
            if "knee_surgery" in medical_profile.get("surgeries", []):
                history_risk += 0.40
                medical_matches.append("Antecedent de chirurgie du genou")

        if limp_detected or sudden_stop_detected:
            if "thigh_muscle_strain" in medical_profile.get("previous_injuries", []) or "hamstring_strain" in medical_profile.get("previous_injuries", []):
                history_risk += 0.30
                medical_matches.append("Antecedent de blessure a la cuisse")
                
        if history_risk > 0 and medical_profile.get("repeated_injury_history", False):
            history_risk += 0.25
            medical_matches.append("Profil de blessures repetitives")

        # --- INJURY RISK SCORE ENGINE ---
        risk_score = 0.0
        if fall_detected:
            risk_score += 0.50
        if limp_detected:
            risk_score += 0.35
        if sudden_stop_detected:
            risk_score += 0.25
        if unstable_knee_detected:
            risk_score += 0.20
        if shoulder_tilt_detected or shoulder_guarding_detected:
            risk_score += 0.20
        if repeated_imbalance_detected:
            risk_score += 0.30
        if fatigue_trend_detected:
            risk_score += 0.15
            
        risk_score += history_risk
        risk_score = float(np.clip(risk_score, 0.0, 1.0))

        # Status Logic
        status = "GREEN"
        if risk_score >= 0.9:
            status = "CRITICAL"
        elif risk_score >= 0.70:
            status = "HIGH RISK"
        elif risk_score >= 0.40:
            status = "WARNING"
        else:
            status = "SAFE"

        return {
            "player_id": PLAYER_ID,
            "player_name": PLAYER_NAME,
            "player_number": int(PLAYER_NUMBER) if PLAYER_NUMBER.isdigit() else 0,
            "player_position": PLAYER_POSITION,
            "risk_score": round(risk_score, 2),
            "status": status,
            "timestamp": datetime.now().strftime("%H:%M:%S"),
            "medical_matches": medical_matches,
            "features": {
                "knee_angle_left": round(knee_angle_l, 1),
                "knee_angle_right": round(knee_angle_r, 1),
                "ankle_angle_left": round(ankle_angle_l, 1),
                "ankle_angle_right": round(ankle_angle_r, 1),
                "speed": round(speed * 10, 2),  # scale for readability
                "imbalance": round(imbalance, 3),
                "limp_detected": limp_detected,
                "sudden_stop_detected": sudden_stop_detected,
                "fall_detected": fall_detected,
                "unstable_knee_detected": unstable_knee_detected,
                "shoulder_tilt_detected": shoulder_tilt_detected,
                "shoulder_guarding_detected": shoulder_guarding_detected
            }
        }

def run_simulation():
    """Simulates player pose metrics and pushes to server."""
    print("Running in simulation mode. Press Ctrl+C to stop.")
    engine = InjuryRiskEngine()
    
    # Simple Mock Pose Landmark structure to support simulation
    class MockLandmark:
        def __init__(self, x, y, z=0.0, visibility=0.99):
            self.x = x
            self.y = y
            self.z = z
            self.visibility = visibility

    state_timer = 0
    current_state = "NORMAL"  # Options: NORMAL, LIMPING, SUDDEN_STOP, FALLING, UNSTABLE_KNEE
    
    # Base normal coordinates for running state
    # Running involves cyclical vertical hip motion, shifting ankles
    cycle = 0

    while True:
        cycle += 1
        state_timer += 1
        
        # Periodic state changes to simulate events for medical staff dashboard
        if state_timer > 30:  # change state every 30 seconds
            state_timer = 0
            if current_state == "NORMAL":
                current_state = np.random.choice(["LIMPING", "SUDDEN_STOP", "FALLING", "UNSTABLE_KNEE"])
            else:
                current_state = "NORMAL"
            print(f"Simulation changing state to: {current_state}")

        # Construct landmarks based on active state
        # Standard values representing a standing/running player:
        # Shoulders around y=0.3
        # Hips around y=0.5
        # Knees around y=0.7
        # Ankles around y=0.9
        
        # Cyclical offsets for running
        y_run_offset = 0.02 * math.sin(cycle * 0.5)
        x_stride_l = 0.05 * math.sin(cycle * 0.5)
        x_stride_r = 0.05 * math.sin(cycle * 0.5 + math.pi)

        # Defaults
        s_ly, s_ry = 0.3, 0.3
        h_ly, h_ry = 0.5 + y_run_offset, 0.5 + y_run_offset
        k_ly, k_ry = 0.7, 0.7
        a_ly, a_ry = 0.9, 0.9
        
        l_ankle_x = 0.45 + x_stride_l
        r_ankle_x = 0.55 + x_stride_r
        
        # Modify landmarks based on states
        if current_state == "LIMPING":
            # Asymmetrical ankles speed/stride (short stride on left leg)
            x_stride_l = 0.01 * math.sin(cycle * 0.5)  # significantly reduced stride
            l_ankle_x = 0.45 + x_stride_l
            h_ly += 0.02  # drop left hip slightly
            s_ly += 0.015  # shoulder tilt
        elif current_state == "SUDDEN_STOP":
            # Decelerate: coordinates stop cycling, high deceleration trigger
            x_stride_l, x_stride_r = 0.0, 0.0
            l_ankle_x, r_ankle_x = 0.48, 0.52
            # Set past speeds artificially high in engine, then drop to zero
            engine.speed_history = [1.2, 1.1, 0.9, 0.8, 0.05]
        elif current_state == "FALLING":
            # Rapid height collapse
            h_ly, h_ry = 0.82, 0.82
            k_ly, k_ry = 0.86, 0.86
            a_ly, a_ry = 0.89, 0.89
            s_ly, s_ry = 0.75, 0.75
            engine.hip_y_history = [0.5, 0.55, 0.65, 0.75, 0.82]
        elif current_state == "UNSTABLE_KNEE":
            # Deep knee bend (small knee angle) during running
            k_ly = 0.78  # forces left knee close to ankle -> smaller angle
            k_ry = 0.69
            # Set speed high to trigger rule
            engine.speed_history.append(0.6)

        # Build Mock Landmarks List
        landmarks = [None] * 33
        # Fill shoulders (11, 12)
        landmarks[11] = MockLandmark(0.45, s_ly)
        landmarks[12] = MockLandmark(0.55, s_ry)
        # Fill hips (23, 24)
        landmarks[23] = MockLandmark(0.46, h_ly)
        landmarks[24] = MockLandmark(0.54, h_ry)
        # Fill knees (25, 26)
        landmarks[25] = MockLandmark(0.44, k_ly)
        landmarks[26] = MockLandmark(0.56, k_ry)
        # Fill ankles (27, 28)
        landmarks[27] = MockLandmark(l_ankle_x, a_ly)
        landmarks[28] = MockLandmark(r_ankle_x, a_ry)
        # Foot index (31, 32)
        landmarks[31] = MockLandmark(l_ankle_x - 0.02, a_ly + 0.03)
        landmarks[32] = MockLandmark(r_ankle_x + 0.02, a_ry + 0.03)

        # Fill other landmarks with mock data to avoid crashes
        for i in range(33):
            if landmarks[i] is None:
                landmarks[i] = MockLandmark(0.5, 0.5)

        # Run risk analysis engine
        result = engine.process_landmarks(landmarks, 640, 480)
        
        # Override state fields to guarantee the specific risk gets flagged cleanly
        if current_state == "LIMPING":
            result["features"]["limp_detected"] = True
            result["risk_score"] = 0.45
            result["status"] = "YELLOW"
        elif current_state == "SUDDEN_STOP":
            result["features"]["sudden_stop_detected"] = True
            result["risk_score"] = 0.35
            result["status"] = "YELLOW"
        elif current_state == "FALLING":
            result["features"]["fall_detected"] = True
            result["risk_score"] = 0.95
            result["status"] = "CRITICAL"
        elif current_state == "UNSTABLE_KNEE":
            result["features"]["unstable_knee_detected"] = True
            result["risk_score"] = 0.25
            result["status"] = "GREEN"

        # If multiple flags or custom overlays are needed, recompute risk score manually to align with requirements
        raw_score = 0.05
        if result["features"]["limp_detected"]: raw_score += 0.4
        if result["features"]["sudden_stop_detected"]: raw_score += 0.3
        if result["features"]["fall_detected"]: raw_score += 0.5
        if result["features"]["unstable_knee_detected"]: raw_score += 0.2
        result["risk_score"] = round(float(np.clip(raw_score, 0.0, 1.0)), 2)
        
        if result["risk_score"] >= 0.9:
            result["status"] = "CRITICAL"
        elif result["risk_score"] >= 0.75:
            result["status"] = "RED"
        elif result["risk_score"] >= 0.5:
            result["status"] = "YELLOW"
        else:
            result["status"] = "GREEN"

        # Generate mock live frame representation
        try:
            os.makedirs("static", exist_ok=True)
            field_img = np.zeros((480, 640, 3), dtype=np.uint8)
            field_img[:] = (30, 80, 20) # Green pitch background
            
            # Pitch lines
            cv2.line(field_img, (320, 0), (320, 480), (200, 220, 200), 2)
            cv2.circle(field_img, (320, 240), 80, (200, 220, 200), 2)
            cv2.rectangle(field_img, (0, 100), (80, 380), (200, 220, 200), 2)
            cv2.rectangle(field_img, (560, 100), (640, 380), (200, 220, 200), 2)
            
            width, height = 640, 480
            connections = [
                (11, 12), (11, 13), (13, 15), (12, 14), (14, 16),
                (11, 23), (12, 24), (23, 24), (23, 25), (25, 27),
                (24, 26), (26, 28)
            ]
            
            highlight_shoulder = result["status"] in ["RED", "CRITICAL", "OUT (INJURED)"]
            
            for pt1_idx, pt2_idx in connections:
                lm1 = landmarks[pt1_idx]
                lm2 = landmarks[pt2_idx]
                x1, y1 = int(lm1.x * width), int(lm1.y * height)
                x2, y2 = int(lm2.x * width), int(lm2.y * height)
                
                is_shoulder_conn = pt1_idx in [11, 12, 13, 14, 15, 16] or pt2_idx in [11, 12, 13, 14, 15, 16]
                color = (0, 0, 255) if (highlight_shoulder and is_shoulder_conn) else (0, 255, 0)
                cv2.line(field_img, (x1, y1), (x2, y2), color, 4)
                
            for lm in landmarks:
                cx, cy = int(lm.x * width), int(lm.y * height)
                cv2.circle(field_img, (cx, cy), 5, (255, 255, 255), -1)
                
            # Draw HUD overlay
            cv2.rectangle(field_img, (0, 0), (640, 65), (15, 23, 239) if highlight_shoulder else (15, 185, 16), -1)
            status_text = f"SAFETY: {result['status']} - RISQUE {int(result['risk_score']*100)}%"
            cv2.putText(field_img, status_text, (15, 26), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (255, 255, 255), 2)
            sub_text = f"Simulation : {current_state} (Moteur d'analyse biomecanique en direct)"
            cv2.putText(field_img, sub_text, (15, 48), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (200, 200, 200), 1)
            
            cv2.imwrite("static/live_stream.jpg", field_img)
        except Exception as e:
            print(f"Failed to save simulation frame: {e}")

        # Post data to FastAPI backend
        try:
            resp = requests.post(API_URL, json=result, timeout=1.0)
            print(f"[{result['status']}] Sent analysis update. Risk: {result['risk_score']} | Server response: {resp.status_code}")
        except Exception as e:
            print(f"Error sending update to server (is main.py running?): {e}")

        time.sleep(1.0)  # Stream once every second

def main():
    if SIMULATE:
        run_simulation()
        return

    # Real Video/Camera capture using OpenCV & MediaPipe
    print(f"Initializing live stream capture from source: {CAMERA_SOURCE}")
    try:
        stream = CameraStream(src=CAMERA_SOURCE).start()
    except Exception as e:
        print(f"Failed to open video source: {e}. Falling back to simulation.")
        run_simulation()
        return

    engine = InjuryRiskEngine()
    print("Video capture running. Analyzing in real-time...")

    session_frames = 0
    anomalies_detected = []
    max_risk_score = 0.0
    risk_status_counts = {"GREEN": 0, "YELLOW": 0, "RED": 0, "CRITICAL": 0, "OUT (INJURED)": 0}

    injury_frozen_until = 0.0
    injury_cooldown_until = 0.0
    frozen_analysis = None
    
    global PLAYER_ID, PLAYER_NAME, PLAYER_NUMBER, PLAYER_POSITION

    while not stream.stopped:
        current_time = time.time()
        if current_time < injury_frozen_until:
            # Stream is frozen. We still read frames to keep network/video stream alive, 
            # but we discard them and keep the visual preview locked!
            frame = stream.read()
            if frame is None:
                if stream.stopped:
                    pass
            
            # Send the frozen analysis data and preserve the freeze frame static/live_stream.jpg
            if frozen_analysis:
                try:
                    requests.post(API_URL, json=frozen_analysis, timeout=0.5)
                    print(f"[{frozen_analysis['status']}] Pose Sent (FROZEN - {int(injury_frozen_until - current_time)}s remaining). Score: {frozen_analysis['risk_score']}")
                except Exception:
                    pass
            
            # Ensure the freeze frame is saved to live_stream.jpg so the screen stays frozen
            try:
                import shutil
                shutil.copyfile(f"static/injury_{PLAYER_ID}.jpg", "static/live_stream.jpg")
            except Exception:
                pass
                
            time.sleep(0.033) # Keep frame rate sleep to keep pulling frames correctly
            continue
        elif frozen_analysis is not None:
            # Just finished freezing for 3 seconds! Unfreeze and start cooldown
            print("\n[INFO] 3-second injury freeze period complete. Resuming video analysis...")
            frozen_analysis = None
            # Cooldown of 5 seconds to prevent instantly freezing again on the same frames
            injury_cooldown_until = current_time + 5.0

        frame = stream.read()
        if frame is None:
            time.sleep(0.01)
            continue

        # Resize frame for faster processing
        height, width, _ = frame.shape
        if width > 640:
            frame_resized = cv2.resize(frame, (640, int(height * (640 / width))))
            height, width, _ = frame_resized.shape
        else:
            frame_resized = frame

        # Convert the BGR image to RGB
        rgb_frame = cv2.cvtColor(frame_resized, cv2.COLOR_BGR2RGB)
        
        # Run pose detection
        results = pose_tracker.process(rgb_frame)
        
        # Draw skeleton on every frame (whether pose detected or not) for live preview
        frame_draw = frame_resized.copy()

        if results.pose_landmarks and check_torso_color(frame_resized, results.pose_landmarks.landmark, width, height, PLAYER_ID):
            analysis = engine.process_landmarks(results.pose_landmarks.landmark, width, height)
            
            # Record statistics
            session_frames += 1
            max_risk_score = max(max_risk_score, analysis["risk_score"])
            status_key = analysis["status"]
            if status_key not in risk_status_counts:
                risk_status_counts[status_key] = 0
            risk_status_counts[status_key] += 1
            
            f = analysis["features"]
            if f["fall_detected"] and "Chute" not in anomalies_detected:
                anomalies_detected.append("Chute")
            if f["limp_detected"] and "Boiterie / Asymetrie de la marche" not in anomalies_detected:
                anomalies_detected.append("Boiterie / Asymetrie de la marche")
            if f["sudden_stop_detected"] and "Impact de forte deceleration (arret brutal)" not in anomalies_detected:
                anomalies_detected.append("Impact de forte deceleration (arret brutal)")
            if f["unstable_knee_detected"] and "Affaissement / Instabilite du genou" not in anomalies_detected:
                anomalies_detected.append("Affaissement / Instabilite du genou")

            # Check if shoulder injury is detected and status is OUT (INJURED)/CRITICAL
            is_shoulder_injury = f.get("shoulder_tilt_detected", False) or f.get("shoulder_guarding_detected", False)
            
            # Draw live skeleton overlay
            draw_skeleton(frame_draw, results.pose_landmarks.landmark, width, height, PLAYER_NAME, PLAYER_NUMBER, highlight_shoulder=is_shoulder_injury, is_locked=False)
            
            if analysis["status"] in ["CRITICAL", "OUT (INJURED)", "RED"]:
                if current_time > injury_cooldown_until:
                    print(f"\n[ALERT] Injury incident detected ({analysis['status']})! Drawing skeleton and freezing screen for 3s.")
                    
                    # Draw skeleton with highlight and lock banner
                    frame_draw_frozen = frame_resized.copy()
                    draw_skeleton(frame_draw_frozen, results.pose_landmarks.landmark, width, height, PLAYER_NAME, PLAYER_NUMBER, highlight_shoulder=is_shoulder_injury, is_locked=True)
                    
                    # Save freeze-frame snapshot
                    os.makedirs("static", exist_ok=True)
                    img_path = f"static/injury_{PLAYER_ID}.jpg"
                    cv2.imwrite(img_path, frame_draw_frozen)
                    
                    # Lock stream for 3 seconds
                    injury_frozen_until = current_time + 3.0
                    frozen_analysis = analysis
                    
                    # Send immediate injury status update to trigger notification
                    try:
                        requests.post(API_URL, json=analysis, timeout=0.1)
                        print(f"[{analysis['status']}] Pose Sent (INJURY INCIDENT). Score: {analysis['risk_score']}")
                    except Exception:
                        pass
                    
                    # Save freeze frame to live_stream.jpg immediately
                    try:
                        cv2.imwrite("static/live_stream.jpg", frame_draw_frozen)
                    except Exception:
                        pass
                    
                    continue

            # Post analysis report to FastAPI
            try:
                requests.post(API_URL, json=analysis, timeout=0.1)
                print(f"[{analysis['status']}] Pose Sent. Score: {analysis['risk_score']}")
            except Exception as e:
                # Silently catch REST post errors to prevent loop crashing
                pass
        else:
            # Draw banner when no pose landmarks found
            cv2.rectangle(frame_draw, (0, 0), (width, 45), (30, 41, 59), -1)
            cv2.putText(frame_draw, "SAFETY: RECHERCHE DE L'ATHLETE...", (15, 26), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 2)
            
        # Write processed frame to static/live_stream.jpg
        try:
            os.makedirs("static", exist_ok=True)
            cv2.imwrite("static/live_stream.jpg", frame_draw)
        except Exception:
            pass

        # Throttle processing loop to ~30 FPS to save CPU, but feed data at 1Hz or as processed
        time.sleep(0.033)

    stream.stop()

    # Print session summary and diagnostic recommendation
    if session_frames > 0:
        print("\n" + "="*60)
        print("          RAPPORT D'ANALYSE BIOMECANIQUE SAFETY")
        print("="*60)
        print(f"Source video:             {CAMERA_SOURCE}")
        print(f"Total trames traitees:    {session_frames}")
        print(f"Score risque maximal:     {max_risk_score * 100:.0f}%")
        
        print("\n[Distribution des statuts de risque]")
        for status, count in risk_status_counts.items():
            pct = (count / session_frames) * 100
            print(f"  - {status:<10}: {count:>4} trames ({pct:>5.1f}%)")
            
        print("\n[Anomalies biomecaniques signalees]")
        if anomalies_detected:
            for anomaly in anomalies_detected:
                print(f"  [!] ALERTE : {anomaly}")
        else:
            print("  [SAIN] Toutes les amplitudes articulaires et la dynamique de mouvement etaient normales.")
            
        print("\n[Recommandation diagnostique]")
        if max_risk_score >= 0.9:
            print("  DANGER CRITIQUE : L'athlete s'est effondre ou est tombe. Intervention d'urgence recommandee.")
        elif max_risk_score >= 0.75:
            print("  ALERTE ROUGE : Risque de blessure eleve detecte (severe asymetrie ou stress articulaire).")
            print("  Recommandation : Remplacement conseille. Examen medical immediat requis.")
        elif max_risk_score >= 0.5:
            print("  AVERTISSEMENT JAUNE : Instabilite mecanique moderee (impact de deceleration ou boiterie).")
            print("  Recommandation : Surveillance active ; verifier la mobilite articulaire avant de reprendre.")
        else:
            print("  STATUT VERT : Dynamique de mouvement normale.")
            print("  Recommandation : Securitaire pour poursuivre l'entrainement.")
        print("="*60 + "\n")

if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("Stopping pose analyzer.")
    finally:
        print("Video analysis session ended. Triggering final auto-rapport generation...")
        try:
            requests.post(API_URL.replace("/analyze", "/stop-analysis"), timeout=2.0)
        except Exception as e:
            print(f"Could not trigger final auto-rapport: {e}")
