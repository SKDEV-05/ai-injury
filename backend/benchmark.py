"""
Benchmark & Evaluation Suite for Athlete Shield (AI4FC'26)
Evaluates real FPS, latency (ms/frame), pose coverage, anomaly detection,
and compares EMA + Persistence (Ours) vs Raw unsmoothed kinematics (Baseline).
"""

from __future__ import annotations

import json
import os
import time
from typing import Any, Dict, List

import cv2

from risk_engine import EngineConfig, InjuryRiskEngine
from video_worker import _load_pose_tracker

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

EVAL_SCENARIOS: List[Dict[str, Any]] = [
    {
        "id": "hafidi_acl",
        "video": "hafidi_injury.mp4",
        "player_id": "abdelilah_hafidi",
        "player_name": "Abdelilah Hafidi",
        "club": "Raja Club Athletic",
        "expected_injury": True,
        "medical_profile": {
            "previous_injuries": ["acl_tear", "knee_instability", "thigh_muscle_strain"],
            "surgeries": ["acl_surgery", "knee_surgery"],
            "repeated_injury_history": True,
        },
    },
    {
        "id": "benhalib_acl",
        "video": "benhalib_injury.mp4",
        "player_id": "mahmoud_benhalib",
        "player_name": "Mahmoud Benhalib",
        "club": "Raja Club Athletic",
        "expected_injury": True,
        "medical_profile": {
            "previous_injuries": ["acl_tear", "knee_instability", "meniscus_tear"],
            "surgeries": ["acl_surgery", "knee_surgery"],
            "repeated_injury_history": True,
        },
    },
    {
        "id": "salah_shoulder",
        "video": "salah_injury.mp4",
        "player_id": "mohamed_salah",
        "player_name": "Mohamed Salah",
        "club": "Liverpool FC",
        "expected_injury": True,
        "medical_profile": {
            "previous_injuries": ["shoulder_dislocation", "shoulder_instability"],
            "surgeries": [],
            "repeated_injury_history": False,
        },
    },
    {
        "id": "neymar_ankle_knee",
        "video": "neymar_jr.mp4",
        "player_id": "neymar_jr",
        "player_name": "Neymar Jr",
        "club": "Santos FC",
        "expected_injury": True,
        "medical_profile": {
            "previous_injuries": ["ankle_sprain", "metatarsal_fracture", "acl_tear"],
            "surgeries": ["ankle_surgery", "acl_surgery"],
            "repeated_injury_history": True,
        },
    },
    {
        "id": "normal_run",
        "video": "run_test.mp4",
        "player_id": "normal_control",
        "player_name": "Athlète Contrôle (Course)",
        "club": "Botola Pro Test",
        "expected_injury": False,
        "medical_profile": {
            "previous_injuries": [],
            "surgeries": [],
            "repeated_injury_history": False,
        },
    },
]


def run_benchmark(max_frames_per_video: int = 300) -> Dict[str, Any]:
    tracker, backend = _load_pose_tracker()
    if tracker is None:
        return {"error": "MediaPipe tracker unavailable", "scenarios": []}

    results: List[Dict[str, Any]] = []
    total_frames_all = 0
    total_infer_s = 0.0
    total_raw_flickers = 0
    total_ours_flickers = 0
    correct_classifications = 0

    for sc in EVAL_SCENARIOS:
        video_path = os.path.join(BASE_DIR, sc["video"])
        if not os.path.exists(video_path):
            continue

        cap = cv2.VideoCapture(video_path)
        if not cap.isOpened():
            continue

        ours_engine = InjuryRiskEngine(EngineConfig(enable_smoothing=True, enable_persistence=True))
        raw_engine = InjuryRiskEngine(EngineConfig(enable_smoothing=False, enable_persistence=False))

        frames = 0
        pose_detected = 0
        infer_time = 0.0
        max_risk_ours = 0.0
        max_risk_raw = 0.0
        min_knee = 180.0
        anomalies_seen = set()
        ours_statuses: List[str] = []
        raw_statuses: List[str] = []

        src_fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        dt = 1.0 / min(max(src_fps, 15.0), 60.0)

        while frames < max_frames_per_video:
            ret, frame = cap.read()
            if not ret:
                break
            frames += 1
            h, w, _ = frame.shape
            if w > 384:
                frame = cv2.resize(frame, (384, int(h * (384 / w))))
                h, w, _ = frame.shape
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)

            t0 = time.perf_counter()
            res = tracker.process(rgb)
            infer_time += time.perf_counter() - t0

            if res.pose_landmarks:
                pose_detected += 1
                lms = res.pose_landmarks.landmark
                out_ours = ours_engine.process_landmarks(
                    lms, w, h,
                    player_id=sc["player_id"],
                    player_name=sc["player_name"],
                    medical_profile=sc["medical_profile"],
                    dt_override=dt,
                )
                out_raw = raw_engine.process_landmarks(
                    lms, w, h,
                    player_id=sc["player_id"],
                    player_name=sc["player_name"],
                    medical_profile=sc["medical_profile"],
                    dt_override=dt,
                )
                max_risk_ours = max(max_risk_ours, out_ours["risk_score"])
                max_risk_raw = max(max_risk_raw, out_raw["risk_score"])
                ours_statuses.append(out_ours["status"])
                raw_statuses.append(out_raw["status"])

                f = out_ours["features"]
                min_knee = min(min_knee, f["knee_angle_left"], f["knee_angle_right"])
                for k, label in (
                    ("limp_detected", "Boiterie"),
                    ("unstable_knee_detected", "Genou instable"),
                    ("sudden_stop_detected", "Arrêt brutal"),
                    ("fall_detected", "Chute"),
                    ("shoulder_tilt_detected", "Épaule inclinée"),
                    ("shoulder_guarding_detected", "Protection épaule"),
                ):
                    if f.get(k):
                        anomalies_seen.add(label)

        cap.release()

        # Count status transitions (jitter/flicker metric: lower is more stable)
        ours_transitions = sum(1 for i in range(1, len(ours_statuses)) if ours_statuses[i] != ours_statuses[i - 1])
        raw_transitions = sum(1 for i in range(1, len(raw_statuses)) if raw_statuses[i] != raw_statuses[i - 1])

        total_frames_all += frames
        total_infer_s += infer_time
        total_raw_flickers += raw_transitions
        total_ours_flickers += ours_transitions

        predicted_injury = max_risk_ours >= 0.40
        if predicted_injury == sc["expected_injury"]:
            correct_classifications += 1

        avg_ms = (infer_time / max(frames, 1)) * 1000.0
        avg_fps = frames / max(infer_time, 1e-6)
        coverage = (pose_detected / max(frames, 1)) * 100.0

        results.append(
            {
                "id": sc["id"],
                "player_name": sc["player_name"],
                "club": sc["club"],
                "video": sc["video"],
                "frames_analyzed": frames,
                "pose_coverage_pct": round(coverage, 1),
                "avg_fps": round(avg_fps, 1),
                "latency_ms": round(avg_ms, 1),
                "peak_risk_ours": round(max_risk_ours, 2),
                "peak_risk_baseline": round(max_risk_raw, 2),
                "min_knee_angle": round(min_knee, 1),
                "anomalies_detected": sorted(anomalies_seen),
                "status_flickers_ours": ours_transitions,
                "status_flickers_baseline": raw_transitions,
                "expected_injury": sc["expected_injury"],
                "predicted_injury": predicted_injury,
            }
        )

    flicker_reduction = (
        round(((total_raw_flickers - total_ours_flickers) / total_raw_flickers) * 100.0, 1)
        if total_raw_flickers > 0
        else 0.0
    )

    summary = {
        "pose_backend": backend,
        "total_scenarios": len(results),
        "scenario_accuracy_pct": round((correct_classifications / max(len(results), 1)) * 100.0, 1),
        "overall_avg_fps": round(total_frames_all / max(total_infer_s, 1e-6), 1),
        "overall_latency_ms": round((total_infer_s / max(total_frames_all, 1)) * 1000.0, 1),
        "status_flickers_baseline": total_raw_flickers,
        "status_flickers_ours": total_ours_flickers,
        "flicker_reduction_pct": flicker_reduction,
        "scenarios": results,
    }

    out_path = os.path.join(BASE_DIR, "benchmark_results.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2, ensure_ascii=False)
    return summary


if __name__ == "__main__":
    data = run_benchmark()
    print(json.dumps(data, indent=2, ensure_ascii=False))
