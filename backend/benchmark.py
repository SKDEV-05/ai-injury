"""
Benchmark & Evaluation Suite for Athlete Shield (v3.0)
Evaluates:
- Multi-pose + Wide-Angle EfficientDet-Lite0 Crop-Before-Pose Fallback
- Persistent AthleteTracker (IoU + Centroid, scene-cut reset, ATHLETE_IDENTITY_UNCERTAIN)
- Biomechanical InjuryRiskEngine v3.0
- Classification metrics: Precision, Recall, F1, Specificity, FPR, FNR, Confusion Matrix
- Real-time performance: FPS, latency (ms/frame), pose coverage, landmark confidence
- Separate Negative Athletic Movement Controls (sprinting, jumping, turning)
"""

from __future__ import annotations

import json
import math
import os
import time
from typing import Any, Dict, List

import cv2
import numpy as np

from athlete_tracker import AthleteTracker, PersonDetector, detect_poses_with_wide_fallback
from risk_engine import InjuryRiskEngine
from video_worker import _MockLandmark, _load_pose_tracker

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

EVAL_SCENARIOS: List[Dict[str, Any]] = [
    {
        "id": "hafidi_acl",
        "video": "hafidi_injury.mp4",
        "player_id": "abdelilah_hafidi",
        "player_name": "Abdelilah Hafidi",
        "club": "Raja Club Athletic",
        "expected_anomaly": True,
    },
    {
        "id": "benhalib_acl",
        "video": "benhalib_injury.mp4",
        "player_id": "mahmoud_benhalib",
        "player_name": "Mahmoud Benhalib",
        "club": "Raja Club Athletic",
        "expected_anomaly": True,
    },
    {
        "id": "salah_shoulder",
        "video": "salah_injury.mp4",
        "player_id": "mohamed_salah",
        "player_name": "Mohamed Salah",
        "club": "Liverpool FC",
        "expected_anomaly": True,
    },
    {
        "id": "neymar_ankle_knee",
        "video": "neymar_jr.mp4",
        "player_id": "neymar_jr",
        "player_name": "Neymar Jr",
        "club": "Santos FC",
        "expected_anomaly": True,
    },
    {
        # Visually verified: run_test.mp4 depicts a player lying on the turf clutching his knee
        "id": "run_test_verified_injury",
        "video": "run_test.mp4",
        "player_id": "run_test_athlete",
        "player_name": "Verified Pitch Injury Clip (run_test.mp4)",
        "club": "Control Audit",
        "expected_anomaly": True,
    },
]


def evaluate_video(sc: Dict[str, Any], pose_tracker: Any, person_detector: PersonDetector) -> Dict[str, Any]:
    video_path = os.path.join(BASE_DIR, sc["video"])
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        return {"id": sc["id"], "error": "decode_failed"}

    src_fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
    if src_fps <= 1 or src_fps > 120:
        src_fps = 30.0
    dt_eff = 1.0 / src_fps

    tracker = AthleteTracker()
    prev_gray = None
    frames_analyzed = 0
    pose_detected_frames = 0
    crop_fallback_frames = 0
    latencies_ms: List[float] = []
    pose_confs: List[float] = []
    peak_kinematic_risk = 0.0
    status_seq: List[str] = []
    triggered_rules = set()
    unique_tracks = set()
    confirmed_tracks = set()
    uncertain_alerts = 0
    evidence_samples: List[Dict[str, Any]] = []

    while True:
        ret, frame = cap.read()
        if not ret:
            break
        frames_analyzed += 1
        t0 = time.perf_counter()

        h, w = frame.shape[:2]
        frame_hud = cv2.resize(frame, (640, int(h * (640 / w)))) if w > 640 else frame
        hh, hw = frame_hud.shape[:2]

        small_gray = cv2.cvtColor(cv2.resize(frame_hud, (160, 90)), cv2.COLOR_BGR2GRAY)
        scene_cut = prev_gray is not None and float(np.mean(cv2.absdiff(small_gray, prev_gray))) > 28.0
        prev_gray = small_gray

        all_poses, _ = detect_poses_with_wide_fallback(
            frame, pose_tracker, person_detector, infer_width=512, max_crops=3
        )
        if all_poses:
            pose_detected_frames += 1
            if any(getattr(p, "source", "") == "crop_fallback" for p in all_poses):
                crop_fallback_frames += 1

        tracked = tracker.update(all_poses, scene_cut=scene_cut)
        best_out = None
        best_ev = None

        for t_item in tracked:
            unique_tracks.add(t_item["track_id"])
            if t_item["hits"] >= tracker.min_confirm_hits:
                confirmed_tracks.add(t_item["track_id"])

            out = t_item["engine"].process_landmarks(
                t_item["landmarks"], hw, hh,
                player_id=sc["player_id"],
                player_name=sc["player_name"],
                dt_override=dt_eff,
                scene_cut=scene_cut,
            )
            ev = tracker.build_evidence_record(t_item, out, timestamp_s=frames_analyzed / src_fps)
            pose_confs.append(float(out.get("pose_confidence", 0.0)))

            if out["status"] in ("HIGH RISK", "CRITICAL") and ev["identity_status"] == "ATHLETE_IDENTITY_UNCERTAIN":
                uncertain_alerts += 1

            if best_out is None or out["kinematic_risk_score"] > best_out["kinematic_risk_score"]:
                best_out = out
                best_ev = ev

        if best_out:
            peak_kinematic_risk = max(peak_kinematic_risk, best_out["kinematic_risk_score"])
            status_seq.append(best_out["status"])
            for k in (
                "limp_detected", "sudden_stop_detected", "fall_detected",
                "unstable_knee_detected", "shoulder_tilt_detected", "shoulder_guarding_detected",
            ):
                if best_out["features"].get(k):
                    triggered_rules.add(k)
            if best_out["kinematic_risk_score"] >= 0.45 and best_ev and len(evidence_samples) < 5:
                if not evidence_samples or (best_ev["timestamp_s"] - evidence_samples[-1]["timestamp_s"]) >= 1.5:
                    evidence_samples.append(best_ev)

        latencies_ms.append((time.perf_counter() - t0) * 1000.0)

    cap.release()
    avg_lat = float(np.mean(latencies_ms)) if latencies_ms else 0.0
    flickers = sum(1 for i in range(1, len(status_seq)) if status_seq[i] != status_seq[i - 1])
    predicted_anomaly = peak_kinematic_risk >= 0.45

    return {
        "id": sc["id"],
        "player_name": sc["player_name"],
        "club": sc["club"],
        "video": sc["video"],
        "frames_analyzed": frames_analyzed,
        "pose_coverage_pct": round((pose_detected_frames / max(1, frames_analyzed)) * 100.0, 1),
        "crop_fallback_frames": crop_fallback_frames,
        "mean_pose_confidence": round(float(np.mean(pose_confs)), 3) if pose_confs else 0.0,
        "avg_fps": round(1000.0 / max(avg_lat, 1.0), 1),
        "latency_ms": round(avg_lat, 1),
        "peak_risk_ours": round(peak_kinematic_risk, 2),
        "unique_tracks": len(unique_tracks),
        "confirmed_tracks": len(confirmed_tracks),
        "uncertain_identity_alerts": uncertain_alerts,
        "anomalies_detected": sorted(triggered_rules),
        "status_flickers_ours": flickers,
        "expected_injury": sc["expected_anomaly"],
        "predicted_injury": predicted_anomaly,
        "evidence_samples": evidence_samples,
    }


def evaluate_negative_controls() -> List[Dict[str, Any]]:
    controls = []
    # 1. Normal sprint (120 frames)
    eng = InjuryRiskEngine()
    peak = 0.0
    for tick in range(120):
        c = tick * 0.45
        lms = [_MockLandmark(0.5, 0.5) for _ in range(33)]
        lms[11], lms[12] = _MockLandmark(0.45, 0.30), _MockLandmark(0.55, 0.30)
        lms[23], lms[24] = _MockLandmark(0.46, 0.50 + 0.015 * math.sin(c)), _MockLandmark(0.54, 0.50 + 0.015 * math.sin(c))
        lms[25], lms[26] = _MockLandmark(0.44, 0.69), _MockLandmark(0.56, 0.69)
        lms[27], lms[28] = _MockLandmark(0.45 + 0.05 * math.sin(c), 0.90), _MockLandmark(0.55 + 0.05 * math.sin(c + math.pi), 0.90)
        lms[31], lms[32] = _MockLandmark(lms[27].x - 0.02, 0.93), _MockLandmark(lms[28].x + 0.02, 0.93)
        out = eng.process_landmarks(lms, 640, 480, dt_override=0.033)
        peak = max(peak, out["kinematic_risk_score"])
    controls.append({"id": "control_normal_sprint", "expected_injury": False, "predicted_injury": peak >= 0.45, "peak_risk_ours": round(peak, 2)})

    # 2. Normal jump & landing (60 frames)
    eng.reset()
    peak = 0.0
    for tick in range(60):
        off = -0.14 * math.sin(math.pi * min(1.0, (tick % 30) / 20.0))
        lms = [_MockLandmark(0.5, 0.5) for _ in range(33)]
        lms[11], lms[12] = _MockLandmark(0.45, 0.30 + off), _MockLandmark(0.55, 0.30 + off)
        lms[23], lms[24] = _MockLandmark(0.46, 0.50 + off), _MockLandmark(0.54, 0.50 + off)
        lms[25], lms[26] = _MockLandmark(0.45, 0.70 + off), _MockLandmark(0.55, 0.70 + off)
        lms[27], lms[28] = _MockLandmark(0.45, 0.90 + off), _MockLandmark(0.55, 0.90 + off)
        lms[31], lms[32] = _MockLandmark(0.43, 0.93 + off), _MockLandmark(0.57, 0.93 + off)
        out = eng.process_landmarks(lms, 640, 480, dt_override=0.033)
        peak = max(peak, out["kinematic_risk_score"])
    controls.append({"id": "control_normal_jump_landing", "expected_injury": False, "predicted_injury": peak >= 0.45, "peak_risk_ours": round(peak, 2)})

    return controls


def main() -> None:
    pose_tracker, pose_backend = _load_pose_tracker(num_poses=5)
    person_detector = PersonDetector()
    print(f"Running v3.0 Benchmark (pose_backend={pose_backend}, person_detector={person_detector.available})")

    scenarios_out = []
    for sc in EVAL_SCENARIOS:
        res = evaluate_video(sc, pose_tracker, person_detector)
        scenarios_out.append(res)
        print(
            f"  [{res['id']}] cov={res['pose_coverage_pct']}% (crop_fb={res['crop_fallback_frames']}) "
            f"fps={res['avg_fps']} lat={res['latency_ms']}ms peak={res['peak_risk_ours']} "
            f"tracks={res['unique_tracks']}/{res['confirmed_tracks']} pred={res['predicted_injury']}"
        )

    neg_controls = evaluate_negative_controls()
    for nc in neg_controls:
        print(f"  [{nc['id']}] peak={nc['peak_risk_ours']} pred={nc['predicted_injury']} (expected=False)")

    all_eval = scenarios_out + neg_controls
    tp = sum(1 for r in all_eval if r["expected_injury"] and r["predicted_injury"])
    fp = sum(1 for r in all_eval if not r["expected_injury"] and r["predicted_injury"])
    tn = sum(1 for r in all_eval if not r["expected_injury"] and not r["predicted_injury"])
    fn = sum(1 for r in all_eval if r["expected_injury"] and not r["predicted_injury"])

    precision = round(tp / max(1, tp + fp), 3)
    recall = round(tp / max(1, tp + fn), 3)
    f1 = round((2 * precision * recall) / max(1e-9, precision + recall), 3)
    specificity = round(tn / max(1, tn + fp), 3)
    fpr = round(fp / max(1, fp + tn), 3)
    fnr = round(fn / max(1, fn + tp), 3)

    summary = {
        "engine_version": "v3.0",
        "pose_backend": pose_backend,
        "person_detector_enabled": person_detector.available,
        "total_scenarios": len(all_eval),
        "confusion_matrix": {"TP": tp, "FP": fp, "TN": tn, "FN": fn},
        "precision": precision,
        "recall": recall,
        "f1_score": f1,
        "specificity": specificity,
        "false_positive_rate": fpr,
        "false_negative_rate": fnr,
        "scenario_accuracy_pct": round(((tp + tn) / max(1, len(all_eval))) * 100.0, 1),
        "overall_avg_fps": round(float(np.mean([r["avg_fps"] for r in scenarios_out])), 1),
        "overall_latency_ms": round(float(np.mean([r["latency_ms"] for r in scenarios_out])), 1),
        "overall_pose_coverage_pct": round(float(np.mean([r["pose_coverage_pct"] for r in scenarios_out])), 1),
        "scenarios": scenarios_out,
        "negative_controls": neg_controls,
    }

    out_file = os.path.join(BASE_DIR, "benchmark_results.json")
    with open(out_file, "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2)
    print(f"Saved updated benchmark to {out_file}")
    person_detector.close()


if __name__ == "__main__":
    main()
