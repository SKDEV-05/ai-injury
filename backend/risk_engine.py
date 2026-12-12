"""
Biomechanical Injury Risk Engine (v2.0)
Pure Python + NumPy kinematic analysis with:
- EMA (Exponential Moving Average) landmark/angle smoothing
- Visibility gating for occluded joints
- Consecutive-frame persistence filtering to suppress false positives
- Calibrated normalized velocity (m/s) based on athlete body height
- Explainable risk score breakdown
"""

from __future__ import annotations

import math
import time
from collections import deque
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

import numpy as np


def calculate_angle(a: Tuple[float, float], b: Tuple[float, float], c: Tuple[float, float]) -> float:
    """Calculates the interior angle abc (in degrees) between 2D/3D points a, b, c."""
    va = np.array(a, dtype=np.float64)
    vb = np.array(b, dtype=np.float64)
    vc = np.array(c, dtype=np.float64)

    ba = va - vb
    bc = vc - vb

    denom = max(float(np.linalg.norm(ba) * np.linalg.norm(bc)), 1e-9)
    cosine_angle = float(np.dot(ba, bc) / denom)
    angle = np.arccos(np.clip(cosine_angle, -1.0, 1.0))
    return float(np.degrees(angle))


@dataclass
class EngineConfig:
    ema_alpha: float = 0.45
    min_visibility: float = 0.50
    assumed_athlete_height_m: float = 1.78
    knee_warning_angle: float = 100.0
    knee_critical_angle: float = 75.0
    limp_asymmetry_threshold: float = 0.55
    sudden_stop_high_speed: float = 2.6  # m/s
    sudden_stop_low_speed: float = 0.5   # m/s
    shoulder_tilt_threshold: float = 0.068
    imbalance_threshold: float = 0.14
    persistence_frames: int = 4
    enable_smoothing: bool = True
    enable_persistence: bool = True


class InjuryRiskEngine:
    """Real-time biomechanical motion analyzer with anti-jitter filtering and explainable scoring."""

    TARGET_LANDMARKS: Dict[str, int] = {
        "L_shoulder": 11, "R_shoulder": 12,
        "L_elbow": 13, "R_elbow": 14,
        "L_wrist": 15, "R_wrist": 16,
        "L_hip": 23, "R_hip": 24,
        "L_knee": 25, "R_knee": 26,
        "L_ankle": 27, "R_ankle": 28,
        "L_foot_index": 31, "R_foot_index": 32,
    }

    def __init__(self, config: Optional[EngineConfig] = None):
        self.config = config or EngineConfig()
        self.reset()

    def reset(self) -> None:
        self.hip_y_history: deque[float] = deque(maxlen=30)
        self.speed_history: deque[float] = deque(maxlen=30)
        self.left_ankle_speed_history: deque[float] = deque(maxlen=30)
        self.right_ankle_speed_history: deque[float] = deque(maxlen=30)
        self.imbalance_history: deque[float] = deque(maxlen=30)
        self.last_positions: Dict[str, Tuple[float, float]] = {}
        self.smoothed_landmarks: Dict[str, Dict[str, float]] = {}
        self.smoothed_angles: Dict[str, float] = {}
        self.anomaly_streaks: Dict[str, int] = {
            "limp": 0,
            "sudden_stop": 0,
            "fall": 0,
            "unstable_knee": 0,
            "shoulder": 0,
            "imbalance": 0,
            "fatigue": 0,
        }
        self.last_time: float = time.time()

    def _smooth_point(self, name: str, x: float, y: float, z: float, vis: float) -> Dict[str, float]:
        if not self.config.enable_smoothing or name not in self.smoothed_landmarks:
            pt = {"x": x, "y": y, "z": z, "vis": vis}
        else:
            prev = self.smoothed_landmarks[name]
            alpha = self.config.ema_alpha
            # If joint visibility drops, trust previous smoothed position more
            if vis < self.config.min_visibility:
                alpha = 0.15
            pt = {
                "x": alpha * x + (1.0 - alpha) * prev["x"],
                "y": alpha * y + (1.0 - alpha) * prev["y"],
                "z": alpha * z + (1.0 - alpha) * prev["z"],
                "vis": vis,
            }
        self.smoothed_landmarks[name] = pt
        return pt

    def _smooth_angle(self, key: str, raw_angle: float) -> float:
        if not self.config.enable_smoothing or key not in self.smoothed_angles:
            val = raw_angle
        else:
            alpha = self.config.ema_alpha
            val = alpha * raw_angle + (1.0 - alpha) * self.smoothed_angles[key]
        self.smoothed_angles[key] = val
        return val

    def _gate_persistence(self, key: str, raw_flag: bool, min_frames: Optional[int] = None) -> bool:
        if raw_flag:
            self.anomaly_streaks[key] = self.anomaly_streaks.get(key, 0) + 1
        else:
            self.anomaly_streaks[key] = 0

        if not self.config.enable_persistence:
            return raw_flag
        required = min_frames if min_frames is not None else self.config.persistence_frames
        return self.anomaly_streaks[key] >= required

    def process_landmarks(
        self,
        landmarks: Any,
        width: int,
        height: int,
        player_id: str = "P001",
        player_name: str = "Athlete",
        player_number: int = 0,
        player_position: str = "Midfielder",
        medical_profile: Optional[Dict[str, Any]] = None,
        dt_override: Optional[float] = None,
    ) -> Dict[str, Any]:
        current_time = time.time()
        dt = dt_override if dt_override is not None else (current_time - self.last_time)
        if dt <= 0.001 or dt > 0.5:
            dt = 0.033  # ~30 FPS fallback
        self.last_time = current_time

        pts: Dict[str, Dict[str, float]] = {}
        for name, idx in self.TARGET_LANDMARKS.items():
            lm = landmarks[idx]
            vis = float(getattr(lm, "visibility", 0.95))
            pts[name] = self._smooth_point(name, float(lm.x), float(lm.y), float(getattr(lm, "z", 0.0)), vis)

        # Estimate athlete apparent height in normalized image coordinates (shoulder -> ankle)
        l_body_h = abs(pts["L_shoulder"]["y"] - pts["L_ankle"]["y"])
        r_body_h = abs(pts["R_shoulder"]["y"] - pts["R_ankle"]["y"])
        apparent_torso_leg_norm = max(0.18, (l_body_h + r_body_h) / 2.0)
        # Shoulder-to-ankle is roughly 82% of full standing height
        meters_per_norm_unit = (self.config.assumed_athlete_height_m * 0.82) / apparent_torso_leg_norm

        # --- FEATURE 1: Joint Angles (with visibility gating) ---
        knee_l_vis = min(pts["L_hip"]["vis"], pts["L_knee"]["vis"], pts["L_ankle"]["vis"])
        knee_r_vis = min(pts["R_hip"]["vis"], pts["R_knee"]["vis"], pts["R_ankle"]["vis"])

        raw_knee_l = calculate_angle(
            (pts["L_hip"]["x"], pts["L_hip"]["y"]),
            (pts["L_knee"]["x"], pts["L_knee"]["y"]),
            (pts["L_ankle"]["x"], pts["L_ankle"]["y"]),
        )
        raw_knee_r = calculate_angle(
            (pts["R_hip"]["x"], pts["R_hip"]["y"]),
            (pts["R_knee"]["x"], pts["R_knee"]["y"]),
            (pts["R_ankle"]["x"], pts["R_ankle"]["y"]),
        )
        knee_angle_l = self._smooth_angle("knee_l", raw_knee_l)
        knee_angle_r = self._smooth_angle("knee_r", raw_knee_r)

        raw_ankle_l = calculate_angle(
            (pts["L_knee"]["x"], pts["L_knee"]["y"]),
            (pts["L_ankle"]["x"], pts["L_ankle"]["y"]),
            (pts["L_foot_index"]["x"], pts["L_foot_index"]["y"]),
        )
        raw_ankle_r = calculate_angle(
            (pts["R_knee"]["x"], pts["R_knee"]["y"]),
            (pts["R_ankle"]["x"], pts["R_ankle"]["y"]),
            (pts["R_foot_index"]["x"], pts["R_foot_index"]["y"]),
        )
        ankle_angle_l = self._smooth_angle("ankle_l", raw_ankle_l)
        ankle_angle_r = self._smooth_angle("ankle_r", raw_ankle_r)

        # --- FEATURE 2: Calibrated Movement Speed (m/s) ---
        hip_center_x = (pts["L_hip"]["x"] + pts["R_hip"]["x"]) / 2.0
        hip_center_y = (pts["L_hip"]["y"] + pts["R_hip"]["y"]) / 2.0

        speed_mps = 0.0
        if "hip_center" in self.last_positions:
            prev_x, prev_y = self.last_positions["hip_center"]
            dist_norm = math.hypot(hip_center_x - prev_x, hip_center_y - prev_y)
            raw_speed_mps = (dist_norm * meters_per_norm_unit) / dt
            # Clamp unreal camera-cut spikes (> 12 m/s sprint world record ~10.4 m/s)
            speed_mps = min(11.5, raw_speed_mps)
        self.last_positions["hip_center"] = (hip_center_x, hip_center_y)
        self.speed_history.append(speed_mps)

        # Left/Right Ankle speeds (m/s) for stride asymmetry
        ankle_speed_l = 0.0
        if "L_ankle" in self.last_positions:
            prev_lx, prev_ly = self.last_positions["L_ankle"]
            dist_l = math.hypot(pts["L_ankle"]["x"] - prev_lx, pts["L_ankle"]["y"] - prev_ly)
            ankle_speed_l = min(14.0, (dist_l * meters_per_norm_unit) / dt)
        self.last_positions["L_ankle"] = (pts["L_ankle"]["x"], pts["L_ankle"]["y"])
        self.left_ankle_speed_history.append(ankle_speed_l)

        ankle_speed_r = 0.0
        if "R_ankle" in self.last_positions:
            prev_rx, prev_ry = self.last_positions["R_ankle"]
            dist_r = math.hypot(pts["R_ankle"]["x"] - prev_rx, pts["R_ankle"]["y"] - prev_ry)
            ankle_speed_r = min(14.0, (dist_r * meters_per_norm_unit) / dt)
        self.last_positions["R_ankle"] = (pts["R_ankle"]["x"], pts["R_ankle"]["y"])
        self.right_ankle_speed_history.append(ankle_speed_r)

        # --- FEATURE 3: Body Imbalance & Trunk Lean ---
        shoulder_diff = abs(pts["L_shoulder"]["y"] - pts["R_shoulder"]["y"])
        hip_diff = abs(pts["L_hip"]["y"] - pts["R_hip"]["y"])
        imbalance = shoulder_diff + hip_diff
        self.imbalance_history.append(imbalance)
        self.hip_y_history.append(hip_center_y)

        # --- BIOMECHANICAL RULES ---
        # 1. Limp Detection (Gait Asymmetry Index)
        raw_limp = False
        asymmetry_index = 0.0
        ankle_vis_ok = min(pts["L_ankle"]["vis"], pts["R_ankle"]["vis"]) >= self.config.min_visibility
        if ankle_vis_ok and len(self.left_ankle_speed_history) >= 15:
            max_l = max(self.left_ankle_speed_history)
            max_r = max(self.right_ankle_speed_history)
            peak = max(max_l, max_r)
            if peak > 1.2:
                asymmetry_index = abs(max_l - max_r) / (peak + 1e-6)
                if asymmetry_index > self.config.limp_asymmetry_threshold:
                    raw_limp = True
        limp_detected = self._gate_persistence("limp", raw_limp, min_frames=6)

        # 2. Sudden Deceleration / Stop
        raw_sudden_stop = False
        if len(self.speed_history) >= 6:
            past_speeds = list(self.speed_history)[:-3]
            avg_past = float(np.mean(past_speeds)) if past_speeds else 0.0
            current_speed = self.speed_history[-1]
            if avg_past > self.config.sudden_stop_high_speed and current_speed < self.config.sudden_stop_low_speed:
                raw_sudden_stop = True
        sudden_stop_detected = self._gate_persistence("sudden_stop", raw_sudden_stop, min_frames=3)

        # 3. Fall Detection
        raw_fall = False
        if len(self.hip_y_history) >= 5:
            hip_list = list(self.hip_y_history)
            hip_drop = hip_list[-1] - hip_list[-4]
            avg_ankle_y = (pts["L_ankle"]["y"] + pts["R_ankle"]["y"]) / 2.0
            if hip_drop > 0.22 and hip_center_y > (avg_ankle_y - 0.16):
                raw_fall = True
        fall_detected = self._gate_persistence("fall", raw_fall, min_frames=2)

        # 4. Unstable Knee Angle / Valgus Collapse
        raw_unstable_knee = False
        left_valid = knee_l_vis >= self.config.min_visibility
        right_valid = knee_r_vis >= self.config.min_visibility
        min_valid_knee = 180.0
        if left_valid:
            min_valid_knee = min(min_valid_knee, knee_angle_l)
        if right_valid:
            min_valid_knee = min(min_valid_knee, knee_angle_r)

        if min_valid_knee < self.config.knee_warning_angle:
            if (
                min_valid_knee < self.config.knee_critical_angle
                or imbalance > self.config.imbalance_threshold
            ):
                raw_unstable_knee = True
        unstable_knee_detected = self._gate_persistence("unstable_knee", raw_unstable_knee, min_frames=4)

        # 5. Shoulder Tilt & Guarding
        shoulder_vis = min(pts["L_shoulder"]["vis"], pts["R_shoulder"]["vis"])
        raw_shoulder_tilt = shoulder_vis >= self.config.min_visibility and shoulder_diff > self.config.shoulder_tilt_threshold
        shoulder_tilt_detected = self._gate_persistence("shoulder", raw_shoulder_tilt, min_frames=5)

        dist_l_l = math.hypot(pts["L_wrist"]["x"] - pts["L_shoulder"]["x"], pts["L_wrist"]["y"] - pts["L_shoulder"]["y"])
        dist_r_r = math.hypot(pts["R_wrist"]["x"] - pts["R_shoulder"]["x"], pts["R_wrist"]["y"] - pts["R_shoulder"]["y"])
        dist_l_r = math.hypot(pts["L_wrist"]["x"] - pts["R_shoulder"]["x"], pts["L_wrist"]["y"] - pts["R_shoulder"]["y"])
        dist_r_l = math.hypot(pts["R_wrist"]["x"] - pts["L_shoulder"]["x"], pts["R_wrist"]["y"] - pts["L_shoulder"]["y"])

        l_guarding = dist_l_l < 0.20 or dist_l_r < 0.22
        r_guarding = dist_r_r < 0.20 or dist_r_l < 0.22
        shoulder_guarding_detected = (
            (l_guarding and not r_guarding and dist_r_r > 0.25)
            or (r_guarding and not l_guarding and dist_l_l > 0.25)
        )

        # 6. Repeated Imbalance
        repeated_imbalance_detected = False
        if len(self.imbalance_history) >= 15:
            high_imb_count = sum(1 for imb in self.imbalance_history if imb > 0.08)
            if high_imb_count > 5:
                repeated_imbalance_detected = True

        # 7. Fatigue Trend
        fatigue_trend_detected = False
        if len(self.speed_history) >= 20:
            s_list = list(self.speed_history)
            first_half = float(np.mean(s_list[:10]))
            second_half = float(np.mean(s_list[10:]))
            if first_half > 2.0 and second_half < (first_half * 0.55):
                fatigue_trend_detected = True

        # --- EXPLAINABLE RISK SCORING ---
        medical_profile = medical_profile or {}
        prev_injuries = medical_profile.get("previous_injuries", [])
        surgeries = medical_profile.get("surgeries", [])
        repeated_hist = bool(medical_profile.get("repeated_injury_history", False))

        risk_score = 0.0
        risk_breakdown: List[Dict[str, Any]] = []
        medical_matches: List[str] = []

        def add_factor(label: str, pts_val: float, category: str = "kinematic") -> None:
            nonlocal risk_score
            risk_score += pts_val
            risk_breakdown.append({"factor": label, "points": round(pts_val, 2), "category": category})

        if fall_detected:
            add_factor("Chute / Effondrement vertical détecté", 0.50)
        if limp_detected:
            add_factor(f"Boiterie / Asymétrie foulée ({int(asymmetry_index * 100)}%)", 0.35)
        if sudden_stop_detected:
            add_factor("Décélération brutale (freinage à haute vitesse)", 0.25)
        if unstable_knee_detected:
            add_factor(f"Instabilité / Flexion critique genou ({min_valid_knee:.1f}°)", 0.25)
        if shoulder_tilt_detected or shoulder_guarding_detected:
            add_factor("Protection / Déséquilibre de l'épaule", 0.20)
        if repeated_imbalance_detected:
            add_factor("Déséquilibre postural répété", 0.25)
        if fatigue_trend_detected:
            add_factor("Baisse de régime / Fatigue musculaire", 0.15)

        # Medical History Cross-Matching
        history_risk = 0.0
        if shoulder_tilt_detected or shoulder_guarding_detected:
            if "shoulder_instability" in prev_injuries or "shoulder_dislocation" in prev_injuries:
                history_risk += 0.30
                medical_matches.append("Antécédent de blessure à l'épaule")
                add_factor("Historique : Blessure épaule", 0.30, "history")
            if "shoulder_surgery" in surgeries:
                history_risk += 0.40
                medical_matches.append("Antécédent de chirurgie de l'épaule")
                add_factor("Historique : Chirurgie épaule", 0.40, "history")

        if unstable_knee_detected or limp_detected:
            if "acl_tear" in prev_injuries:
                history_risk += 0.35
                medical_matches.append("Antécédent de rupture du LCA")
                add_factor("Historique : Rupture LCA", 0.35, "history")
            if "knee_instability" in prev_injuries or "limping" in prev_injuries or "meniscus_tear" in prev_injuries:
                history_risk += 0.30
                medical_matches.append("Antécédent d'instabilité du genou")
                add_factor("Historique : Instabilité genou/ménisque", 0.30, "history")
            if "acl_surgery" in surgeries:
                history_risk += 0.45
                medical_matches.append("Antécédent de chirurgie du LCA")
                add_factor("Historique : Chirurgie LCA", 0.45, "history")
            if "knee_surgery" in surgeries or "meniscus_surgery" in surgeries:
                history_risk += 0.40
                medical_matches.append("Antécédent de chirurgie du genou")
                add_factor("Historique : Chirurgie genou", 0.40, "history")

        if limp_detected or sudden_stop_detected:
            if any(k in prev_injuries for k in ("thigh_muscle_strain", "hamstring_strain", "hamstring_tear", "calf_strain")):
                history_risk += 0.30
                medical_matches.append("Antécédent de lésion musculaire (cuisse/ischios)")
                add_factor("Historique : Lésion musculaire", 0.30, "history")

        if history_risk > 0 and repeated_hist:
            medical_matches.append("Profil de blessures répétitives")
            add_factor("Profil à récidives multiples", 0.20, "history")

        risk_score = float(np.clip(risk_score, 0.0, 1.0))

        if risk_score >= 0.90:
            status = "CRITICAL"
        elif risk_score >= 0.70:
            status = "HIGH RISK"
        elif risk_score >= 0.40:
            status = "WARNING"
        else:
            status = "SAFE"

        return {
            "player_id": player_id,
            "player_name": player_name,
            "player_number": int(player_number),
            "player_position": player_position,
            "risk_score": round(risk_score, 2),
            "status": status,
            "timestamp": datetime.now().strftime("%H:%M:%S"),
            "medical_matches": medical_matches,
            "risk_breakdown": risk_breakdown,
            "features": {
                "knee_angle_left": round(knee_angle_l, 1),
                "knee_angle_right": round(knee_angle_r, 1),
                "ankle_angle_left": round(ankle_angle_l, 1),
                "ankle_angle_right": round(ankle_angle_r, 1),
                "speed": round(speed_mps, 2),
                "imbalance": round(imbalance, 3),
                "asymmetry_index": round(asymmetry_index, 3),
                "limp_detected": limp_detected,
                "sudden_stop_detected": sudden_stop_detected,
                "fall_detected": fall_detected,
                "unstable_knee_detected": unstable_knee_detected,
                "shoulder_tilt_detected": shoulder_tilt_detected,
                "shoulder_guarding_detected": shoulder_guarding_detected,
            },
        }
