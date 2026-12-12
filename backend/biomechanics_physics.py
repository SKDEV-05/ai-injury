"""
Mathematical Sports Biomechanics & Classical Physics Engine
Computes real physical quantities from smoothed 2D/3D pose landmarks:
- Linear acceleration & braking G-force: a = dv/dt, G = |a| / 9.81
- Knee angular velocity (deg/s, rad/s) & angular acceleration (rad/s^2)
- Estimated kinetic energy delta (J) & braking impact power (W)
- Knee torque proxy (N*m) using segment inertia + braking lever arm
- Frontal Plane Projection Angle (FPPA) 2D dynamic knee valgus proxy (deg)
- Trunk lateral flexion angle relative to gravity vertical (deg)
- Robinson Bilateral Symmetry Index: SI = |vL - vR| / (0.5 * (vL + vR)) * 100%
"""

from __future__ import annotations

import math
from typing import Any, Dict, Optional

GRAVITY_MPS2 = 9.80665
DEFAULT_ATHLETE_MASS_KG = 74.0
SHANK_INERTIA_KGM2 = 0.055  # Typical adult lower-leg rotational inertia (~0.05-0.06 kg*m^2)
KNEE_LEVER_ARM_M = 0.22     # Effective braking moment arm around knee joint (m)


class BiomechanicalPhysicsCalculator:
    """Stateful per-athlete physics calculator with scene-cut reset support."""

    def __init__(self, athlete_mass_kg: float = DEFAULT_ATHLETE_MASS_KG):
        self.mass_kg = athlete_mass_kg
        self.reset()

    def reset(self) -> None:
        self.prev_speed_mps: Optional[float] = None
        self.prev_knee_l_deg: Optional[float] = None
        self.prev_knee_r_deg: Optional[float] = None
        self.prev_omega_l_rads: Optional[float] = None
        self.prev_omega_r_rads: Optional[float] = None

    @staticmethod
    def _angle_from_vertical_deg(dx: float, dy: float) -> float:
        """Angle in degrees between vector (dx, dy) and vertical axis (0, 1)."""
        mag = max(math.hypot(dx, dy), 1e-6)
        cos_v = max(-1.0, min(1.0, abs(dy) / mag))
        return float(math.degrees(math.acos(cos_v)))

    @staticmethod
    def _fppa_valgus_deg(hip: Dict[str, float], knee: Dict[str, float], ankle: Dict[str, float]) -> float:
        """
        Frontal Plane Projection Angle (FPPA) deviation from 180 deg alignment.
        Measures lateral/medial deviation of knee relative to the hip-ankle vector.
        """
        v1x, v1y = hip["x"] - knee["x"], hip["y"] - knee["y"]
        v2x, v2y = ankle["x"] - knee["x"], ankle["y"] - knee["y"]
        denom = max(math.hypot(v1x, v1y) * math.hypot(v2x, v2y), 1e-9)
        dot = max(-1.0, min(1.0, (v1x * v2x + v1y * v2y) / denom))
        interior = math.degrees(math.acos(dot))
        # Deviation from straight 180-deg alignment weighted by horizontal medial/lateral shift
        mid_x = (hip["x"] + ankle["x"]) * 0.5
        horiz_ratio = abs(knee["x"] - mid_x) / max(abs(hip["y"] - ankle["y"]), 0.08)
        return float(min(60.0, (180.0 - interior) * min(1.0, horiz_ratio * 2.2)))

    def compute(
        self,
        pts: Dict[str, Dict[str, float]],
        speed_mps: float,
        knee_angle_l: float,
        knee_angle_r: float,
        max_ankle_l: float,
        max_ankle_r: float,
        dt: float,
    ) -> Dict[str, Any]:
        dt_safe = max(dt, 0.01)

        # 1. Linear acceleration & braking G-force (a = dv/dt)
        accel_mps2 = 0.0
        decel_g = 0.0
        impact_power_w = 0.0
        if self.prev_speed_mps is not None:
            dv = speed_mps - self.prev_speed_mps
            accel_mps2 = max(-35.0, min(35.0, dv / dt_safe))
            if dv < 0:
                decel_g = min(4.0, abs(accel_mps2) / GRAVITY_MPS2)
            # Kinetic energy delta: dEk = 0.5 * m * (v1^2 - v2^2), Power = |dEk| / dt
            ek_prev = 0.5 * self.mass_kg * (self.prev_speed_mps ** 2)
            ek_curr = 0.5 * self.mass_kg * (speed_mps ** 2)
            impact_power_w = min(4500.0, abs(ek_prev - ek_curr) / dt_safe)
        self.prev_speed_mps = speed_mps

        # 2. Knee angular velocity (deg/s & rad/s) & angular acceleration (rad/s^2)
        omega_l_dps = 0.0
        omega_r_dps = 0.0
        alpha_max_rads2 = 0.0
        if self.prev_knee_l_deg is not None and self.prev_knee_r_deg is not None:
            omega_l_dps = min(900.0, abs(knee_angle_l - self.prev_knee_l_deg) / dt_safe)
            omega_r_dps = min(900.0, abs(knee_angle_r - self.prev_knee_r_deg) / dt_safe)
            omega_l_rads = math.radians(omega_l_dps)
            omega_r_rads = math.radians(omega_r_dps)
            if self.prev_omega_l_rads is not None and self.prev_omega_r_rads is not None:
                alpha_l = abs(omega_l_rads - self.prev_omega_l_rads) / dt_safe
                alpha_r = abs(omega_r_rads - self.prev_omega_r_rads) / dt_safe
                alpha_max_rads2 = min(150.0, max(alpha_l, alpha_r))
            self.prev_omega_l_rads = omega_l_rads
            self.prev_omega_r_rads = omega_r_rads

        self.prev_knee_l_deg = knee_angle_l
        self.prev_knee_r_deg = knee_angle_r
        max_knee_omega_dps = max(omega_l_dps, omega_r_dps)

        # 3. Estimated Knee Joint Torque Proxy (N*m): tau = I*alpha + 0.5*m*|a_dec|*L_lever
        decel_mps2 = max(0.0, -accel_mps2)
        estimated_torque_nm = min(
            380.0,
            (SHANK_INERTIA_KGM2 * alpha_max_rads2) + (0.35 * self.mass_kg * decel_mps2 * KNEE_LEVER_ARM_M),
        )

        # 4. Trunk lateral flexion angle relative to vertical
        sh_mx = (pts["L_shoulder"]["x"] + pts["R_shoulder"]["x"]) * 0.5
        sh_my = (pts["L_shoulder"]["y"] + pts["R_shoulder"]["y"]) * 0.5
        hp_mx = (pts["L_hip"]["x"] + pts["R_hip"]["x"]) * 0.5
        hp_my = (pts["L_hip"]["y"] + pts["R_hip"]["y"]) * 0.5
        trunk_lean_deg = self._angle_from_vertical_deg(sh_mx - hp_mx, hp_my - sh_my)

        # 5. Frontal Plane Projection Angle (FPPA) 2D dynamic knee valgus proxy
        fppa_l = self._fppa_valgus_deg(pts["L_hip"], pts["L_knee"], pts["L_ankle"])
        fppa_r = self._fppa_valgus_deg(pts["R_hip"], pts["R_knee"], pts["R_ankle"])
        fppa_valgus_deg = max(fppa_l, fppa_r)

        # 6. Robinson Bilateral Gait Symmetry Index: |L - R| / (0.5*(L + R)) * 100
        mean_ankle = 0.5 * (max_ankle_l + max_ankle_r)
        if mean_ankle > 0.6:
            robinson_si_pct = min(100.0, (abs(max_ankle_l - max_ankle_r) / mean_ankle) * 100.0)
        else:
            robinson_si_pct = 0.0

        # 7. Composite Mechanical Strain Index (0-100): physics-grounded stress summary
        strain_g = min(1.0, decel_g / 2.2) * 0.30
        strain_torque = min(1.0, estimated_torque_nm / 220.0) * 0.25
        strain_valgus = min(1.0, fppa_valgus_deg / 25.0) * 0.25
        strain_trunk = min(1.0, trunk_lean_deg / 35.0) * 0.20
        mechanical_strain_idx = round((strain_g + strain_torque + strain_valgus + strain_trunk) * 100.0, 1)

        return {
            "acceleration_mps2": round(accel_mps2, 2),
            "deceleration_g": round(decel_g, 2),
            "knee_angular_velocity_dps": round(max_knee_omega_dps, 1),
            "knee_angular_accel_rads2": round(alpha_max_rads2, 1),
            "impact_power_w": round(impact_power_w, 1),
            "estimated_knee_torque_nm": round(estimated_torque_nm, 1),
            "trunk_lean_deg": round(trunk_lean_deg, 1),
            "fppa_valgus_deg": round(fppa_valgus_deg, 1),
            "robinson_si_pct": round(robinson_si_pct, 1),
            "mechanical_strain_index": mechanical_strain_idx,
        }
