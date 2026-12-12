import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from risk_engine import EngineConfig, InjuryRiskEngine, calculate_angle


class Lm:
    def __init__(self, x: float, y: float, z: float = 0.0, visibility: float = 0.99):
        self.x = x
        self.y = y
        self.z = z
        self.visibility = visibility


def make_standing_pose(
    knee_ly: float = 0.70,
    knee_lx: float = 0.45,
    ankle_lx: float = 0.45,
    ankle_rx: float = 0.55,
    hip_y: float = 0.50,
    shoulder_ly: float = 0.30,
    shoulder_ry: float = 0.30,
    wrist_lx: float = 0.40,
    wrist_ly: float = 0.48,
):
    lms = [Lm(0.5, 0.5) for _ in range(33)]
    lms[11] = Lm(0.45, shoulder_ly)
    lms[12] = Lm(0.55, shoulder_ry)
    lms[13] = Lm(0.42, 0.40)
    lms[14] = Lm(0.58, 0.40)
    lms[15] = Lm(wrist_lx, wrist_ly)
    lms[16] = Lm(0.60, 0.48)
    lms[23] = Lm(0.46, hip_y)
    lms[24] = Lm(0.54, hip_y)
    lms[25] = Lm(knee_lx, knee_ly)
    lms[26] = Lm(0.55, 0.70)
    lms[27] = Lm(ankle_lx, 0.90)
    lms[28] = Lm(ankle_rx, 0.90)
    lms[31] = Lm(ankle_lx - 0.02, 0.93)
    lms[32] = Lm(ankle_rx + 0.02, 0.93)
    return lms


def test_calculate_angle_geometry():
    assert abs(calculate_angle((0, 1), (0, 0), (1, 0)) - 90.0) < 1e-4
    assert abs(calculate_angle((0, 1), (0, 0), (0, -1)) - 180.0) < 1e-4


def test_normal_pose_is_safe():
    engine = InjuryRiskEngine(EngineConfig(enable_persistence=True, persistence_frames=2))
    lms = make_standing_pose()
    out = engine.process_landmarks(lms, 640, 480, dt_override=0.033)
    assert out["status"] == "SAFE"
    assert out["risk_score"] < 0.40
    assert out["features"]["knee_angle_left"] > 160.0


def test_knee_collapse_with_acl_history_triggers_high_risk():
    engine = InjuryRiskEngine(EngineConfig(enable_smoothing=False, persistence_frames=2))
    # Severe knee flexion (< 80 deg): hip=(0.46, 0.50), knee=(0.30, 0.70), ankle=(0.50, 0.72)
    lms = make_standing_pose(knee_lx=0.30, knee_ly=0.70, ankle_lx=0.50)
    lms[27] = Lm(0.50, 0.72)
    profile = {
        "previous_injuries": ["acl_tear"],
        "surgeries": ["acl_surgery"],
        "repeated_injury_history": True,
    }
    # Frames 1-3 gated by persistence (min_frames=4)
    for _ in range(3):
        out = engine.process_landmarks(lms, 640, 480, medical_profile=profile, dt_override=0.033)
        assert out["features"]["unstable_knee_detected"] is False
    # Frame 4 confirms persistent anomaly
    out4 = engine.process_landmarks(lms, 640, 480, medical_profile=profile, dt_override=0.033)
    assert out4["features"]["unstable_knee_detected"] is True
    assert out4["status"] in ("HIGH RISK", "CRITICAL")
    assert out4["risk_score"] >= 0.70
    assert len(out4["risk_breakdown"]) >= 2


def test_fall_detection():
    engine = InjuryRiskEngine(EngineConfig(enable_smoothing=False, persistence_frames=2))
    standing = make_standing_pose(hip_y=0.50)
    for _ in range(4):
        engine.process_landmarks(standing, 640, 480, dt_override=0.033)

    fallen = make_standing_pose(hip_y=0.83, shoulder_ly=0.72, shoulder_ry=0.74)
    engine.process_landmarks(fallen, 640, 480, dt_override=0.033)
    out = engine.process_landmarks(fallen, 640, 480, dt_override=0.033)
    assert out["features"]["fall_detected"] is True
    assert out["risk_score"] >= 0.50
