import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from biomechanics_physics import BiomechanicalPhysicsCalculator
import player_similarity


def _make_pts(knee_x_offset: float = 0.0, trunk_x_offset: float = 0.0):
    return {
        "L_shoulder": {"x": 0.45 + trunk_x_offset, "y": 0.30, "z": 0.0, "vis": 0.99},
        "R_shoulder": {"x": 0.55 + trunk_x_offset, "y": 0.30, "z": 0.0, "vis": 0.99},
        "L_hip": {"x": 0.46, "y": 0.50, "z": 0.0, "vis": 0.99},
        "R_hip": {"x": 0.54, "y": 0.50, "z": 0.0, "vis": 0.99},
        "L_knee": {"x": 0.45 + knee_x_offset, "y": 0.70, "z": 0.0, "vis": 0.99},
        "R_knee": {"x": 0.55, "y": 0.70, "z": 0.0, "vis": 0.99},
        "L_ankle": {"x": 0.45, "y": 0.90, "z": 0.0, "vis": 0.99},
        "R_ankle": {"x": 0.55, "y": 0.90, "z": 0.0, "vis": 0.99},
    }


def test_physics_braking_gforce_torque_and_power():
    calc = BiomechanicalPhysicsCalculator(athlete_mass_kg=74.0)
    pts_upright = _make_pts()
    # Frame 1: sprinting at 6.0 m/s
    calc.compute(pts_upright, speed_mps=6.0, knee_angle_l=165.0, knee_angle_r=165.0, max_ankle_l=5.0, max_ankle_r=5.0, dt=0.1)
    # Frame 2: acute braking from 6.0 -> 3.5 m/s in 0.1s (-25 m/s^2 => ~2.55 G) with knee bend & medial valgus
    pts_valgus = _make_pts(knee_x_offset=0.07, trunk_x_offset=0.08)
    out = calc.compute(pts_valgus, speed_mps=3.5, knee_angle_l=110.0, knee_angle_r=160.0, max_ankle_l=5.0, max_ankle_r=2.0, dt=0.1)

    assert out["deceleration_g"] > 2.0
    assert out["impact_power_w"] > 1000.0
    assert out["estimated_knee_torque_nm"] > 100.0
    assert out["knee_angular_velocity_dps"] > 300.0
    assert out["fppa_valgus_deg"] > 5.0
    assert out["trunk_lean_deg"] > 15.0
    assert out["robinson_si_pct"] > 50.0
    assert out["mechanical_strain_index"] > 40.0


def test_historical_player_search_and_similarity():
    catalog = {
        "abdelilah_hafidi": {
            "id": "abdelilah_hafidi",
            "name": "Abdelilah Hafidi",
            "club": "Raja Club Athletic",
            "position": "Milieu Offensif",
            "previous_injuries": ["acl_tear", "knee_instability", "thigh_muscle_strain"],
            "surgeries": ["acl_surgery", "knee_surgery"],
            "repeated_injury_history": True,
        },
        "mahmoud_benhalib": {
            "id": "mahmoud_benhalib",
            "name": "Mahmoud Benhalib",
            "club": "Raja Club Athletic",
            "position": "Attaquant",
            "previous_injuries": ["acl_tear", "knee_instability", "meniscus_tear"],
            "surgeries": ["acl_surgery", "knee_surgery"],
            "repeated_injury_history": True,
        },
        "mohamed_salah": {
            "id": "mohamed_salah",
            "name": "Mohamed Salah",
            "club": "Liverpool FC",
            "position": "Ailier Droit",
            "previous_injuries": ["shoulder_dislocation", "shoulder_instability"],
            "surgeries": [],
            "repeated_injury_history": False,
        },
    }

    # French alias search ("lca" / "genou")
    res_lca = player_similarity.search_players(catalog, query="lca")
    names = {p["name"] for p in res_lca}
    assert "Abdelilah Hafidi" in names
    assert "Mahmoud Benhalib" in names
    assert "Mohamed Salah" not in names

    # Similarity matching for Hafidi with active knee anomaly -> Benhalib must rank #1 over Salah
    sim = player_similarity.find_similar_players(catalog["abdelilah_hafidi"], catalog, active_body_region="knee", top_k=2)
    assert len(sim["similar_players"]) >= 1
    assert sim["similar_players"][0]["id"] == "mahmoud_benhalib"
    assert sim["similar_players"][0]["similarity_pct"] >= 60
    assert "acl_tear" in sim["similar_players"][0]["shared_factors"]
