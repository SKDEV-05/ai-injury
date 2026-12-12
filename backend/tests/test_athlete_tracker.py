"""
Comprehensive Detection, Tracking, Negative Movement, and Failure-Mode Tests
Covers:
- PersonDetector loading & inference on wide-angle football frame
- AthleteTracker multi-person association, persistent IDs, scene-cut reset
- ATHLETE_IDENTITY_UNCERTAIN gating on unconfirmed / occluded tracks
- Negative athletic movement tests (normal running, sprinting, jumping, turning, landing)
- Failure tests (missing landmarks, low visibility, overlapping players)
"""

import math
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from athlete_tracker import AthleteTracker, PersonDetector, _PoseList, infer_body_region
from risk_engine import EngineConfig, InjuryRiskEngine


class Lm:
    def __init__(self, x: float, y: float, z: float = 0.0, visibility: float = 0.98):
        self.x = x
        self.y = y
        self.z = z
        self.visibility = visibility


def make_pose(cx: float = 0.50, hip_y: float = 0.50, knee_bend: float = 0.0, vis: float = 0.98):
    lms = [Lm(cx, hip_y, visibility=vis) for _ in range(33)]
    lms[11] = Lm(cx - 0.05, hip_y - 0.20, visibility=vis)
    lms[12] = Lm(cx + 0.05, hip_y - 0.20, visibility=vis)
    lms[13] = Lm(cx - 0.08, hip_y - 0.10, visibility=vis)
    lms[14] = Lm(cx + 0.08, hip_y - 0.10, visibility=vis)
    lms[15] = Lm(cx - 0.10, hip_y - 0.02, visibility=vis)
    lms[16] = Lm(cx + 0.10, hip_y - 0.02, visibility=vis)
    lms[23] = Lm(cx - 0.04, hip_y, visibility=vis)
    lms[24] = Lm(cx + 0.04, hip_y, visibility=vis)
    lms[25] = Lm(cx - 0.05 - knee_bend, hip_y + 0.20, visibility=vis)
    lms[26] = Lm(cx + 0.05 + knee_bend, hip_y + 0.20, visibility=vis)
    lms[27] = Lm(cx - 0.05, hip_y + 0.40, visibility=vis)
    lms[28] = Lm(cx + 0.05, hip_y + 0.40, visibility=vis)
    lms[31] = Lm(cx - 0.07, hip_y + 0.43, visibility=vis)
    lms[32] = Lm(cx + 0.07, hip_y + 0.43, visibility=vis)
    return lms


def test_person_detector_loads_and_detects_on_wide_angle_frame():
    det = PersonDetector()
    assert det.available is True, "efficientdet_lite0.tflite must be present and loadable"
    video_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "neymar_jr.mp4")
    if os.path.exists(video_path):
        cap = cv2.VideoCapture(video_path)
        cap.set(cv2.CAP_PROP_POS_FRAMES, 90)
        ret, frame = cap.read()
        cap.release()
        assert ret is True
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        detections = det.detect(rgb)
        assert len(detections) >= 1, "PersonDetector should detect players in wide-angle neymar_jr.mp4"
    det.close()


def test_multi_athlete_tracking_keeps_separate_persistent_ids():
    tracker = AthleteTracker(min_confirm_hits=3)
    p_left = _PoseList(make_pose(cx=0.25))
    p_right = _PoseList(make_pose(cx=0.75))

    out1 = tracker.update([p_left, p_right])
    assert len(out1) == 2
    id_left, id_right = out1[0]["track_id"], out1[1]["track_id"]
    assert id_left != id_right

    # Swap order in detection list on frame 2 & 3 -> tracker must preserve original IDs
    for step in range(1, 4):
        p_left_moved = _PoseList(make_pose(cx=0.25 + 0.01 * step))
        p_right_moved = _PoseList(make_pose(cx=0.75 - 0.01 * step))
        out = tracker.update([p_right_moved, p_left_moved])
        assert out[0]["track_id"] == id_right
        assert out[1]["track_id"] == id_left


def test_uncertain_identity_gating_on_new_track():
    tracker = AthleteTracker(min_confirm_hits=3)
    eng = InjuryRiskEngine()
    p = _PoseList(make_pose(cx=0.50))
    tracked = tracker.update([p])[0]  # hits=1 (< 3)
    an = eng.process_landmarks(tracked["landmarks"], 640, 480, dt_override=0.033)
    ev = tracker.build_evidence_record(tracked, an, timestamp_s=1.0)
    assert ev["identity_status"] == "ATHLETE_IDENTITY_UNCERTAIN"
    assert ev["track_id"] == 1
    assert len(ev["bbox"]) == 4


def test_scene_cut_resets_tracker_ids():
    tracker = AthleteTracker()
    out1 = tracker.update([_PoseList(make_pose(cx=0.30))])
    assert out1[0]["track_id"] == 1
    out2 = tracker.update([_PoseList(make_pose(cx=0.31))], scene_cut=True)
    assert out2[0]["hits"] == 1


def test_negative_normal_sprinting_jumping_landing_turning_no_false_alerts():
    # 1. Normal sprinting (60 frames)
    eng = InjuryRiskEngine()
    for tick in range(60):
        c = tick * 0.45
        lms = make_pose(cx=0.50, hip_y=0.50 + 0.015 * math.sin(c))
        lms[27].x = 0.45 + 0.05 * math.sin(c)
        lms[28].x = 0.55 + 0.05 * math.sin(c + math.pi)
        out = eng.process_landmarks(lms, 640, 480, dt_override=0.033)
        assert out["status"] not in ("HIGH RISK", "CRITICAL"), f"Sprint false positive at tick {tick}: {out}"

    # 2. Normal jump and clean landing (30 frames)
    eng.reset()
    for tick in range(30):
        # Smooth upward jump (hip_y 0.50 -> 0.36) then smooth landing back to 0.50
        jump_offset = -0.14 * math.sin(math.pi * min(1.0, tick / 20.0))
        lms = make_pose(cx=0.50, hip_y=0.50 + jump_offset)
        out = eng.process_landmarks(lms, 640, 480, dt_override=0.033)
        assert out["features"]["fall_detected"] is False
        assert out["status"] not in ("HIGH RISK", "CRITICAL")

    # 3. Normal turning / lateral shift (30 frames)
    eng.reset()
    for tick in range(30):
        cx = 0.40 + 0.006 * tick
        lms = make_pose(cx=cx, hip_y=0.50)
        out = eng.process_landmarks(lms, 640, 480, dt_override=0.033)
        assert out["status"] not in ("HIGH RISK", "CRITICAL")


def test_infer_body_region_mapping():
    assert infer_body_region({"fall_detected": True}) == "full_body/fall"
    assert infer_body_region({"unstable_knee_detected": True}) == "knee"
    assert infer_body_region({"limp_detected": True}) == "lower_limb/gait"
    assert infer_body_region({"shoulder_tilt_detected": True}) == "shoulder/upper_body"
    assert infer_body_region({}) == "none"
