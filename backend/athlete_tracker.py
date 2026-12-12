"""
Modular Athlete Detection, Crop-Before-Pose Projection & Persistent Multi-Player Tracking
Layer 1: Person Detection (MediaPipe EfficientDet-Lite0 INT8)
Layer 2: Multi-Person Pose + Wide-Angle Crop-Before-Pose Fallback
Layer 3: Persistent Athlete Tracking (IoU + Centroid matching, scene-cut reset)
Layer 4: Structured Evidence Records & ATHLETE_IDENTITY_UNCERTAIN gating
"""

from __future__ import annotations

import math
import os
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np

from risk_engine import InjuryRiskEngine

BASE_DIR = os.path.dirname(os.path.abspath(__file__))


@dataclass
class PersonDetection:
    bbox: Tuple[float, float, float, float]  # normalized (x1, y1, x2, y2)
    confidence: float


class _ProjectedLandmark:
    __slots__ = ("x", "y", "z", "visibility")

    def __init__(self, x: float, y: float, z: float, visibility: float):
        self.x = x
        self.y = y
        self.z = z
        self.visibility = visibility


class _PoseList:
    def __init__(self, landmarks: List[Any], detection_confidence: float = 0.85, source: str = "full_frame"):
        self.landmark = landmarks
        self.detection_confidence = detection_confidence
        self.source = source


class PersonDetector:
    """Lightweight INT8 EfficientDet-Lite0 person detector via MediaPipe Tasks."""

    def __init__(self, model_path: Optional[str] = None, score_threshold: float = 0.25, max_results: int = 12):
        self.model_path = model_path or os.path.join(BASE_DIR, "efficientdet_lite0.tflite")
        self.score_threshold = score_threshold
        self.max_results = max_results
        self.detector = None
        self.available = False
        self._load()

    def _load(self) -> None:
        if not os.path.exists(self.model_path):
            return
        try:
            from mediapipe.tasks import python as mp_python
            from mediapipe.tasks.python import vision

            options = vision.ObjectDetectorOptions(
                base_options=mp_python.BaseOptions(model_asset_path=self.model_path),
                running_mode=vision.RunningMode.IMAGE,
                score_threshold=self.score_threshold,
                max_results=self.max_results,
                category_allowlist=["person"],
            )
            self.detector = vision.ObjectDetector.create_from_options(options)
            self.available = True
        except Exception as exc:
            print(f"[PersonDetector] Unavailable ({exc}); continuing without person detector.")
            self.available = False

    def detect(self, rgb_frame: np.ndarray) -> List[PersonDetection]:
        if not self.available or self.detector is None:
            return []
        import mediapipe as mp

        h, w = rgb_frame.shape[:2]
        if h <= 0 or w <= 0:
            return []
        mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)
        res = self.detector.detect(mp_img)
        detections: List[PersonDetection] = []
        for det in res.detections or []:
            bb = det.bounding_box
            score = float(det.categories[0].score) if det.categories else 0.0
            x1 = max(0.0, bb.origin_x / w)
            y1 = max(0.0, bb.origin_y / h)
            x2 = min(1.0, (bb.origin_x + bb.width) / w)
            y2 = min(1.0, (bb.origin_y + bb.height) / h)
            if (x2 - x1) < 0.015 or (y2 - y1) < 0.04:
                continue
            detections.append(PersonDetection(bbox=(x1, y1, x2, y2), confidence=round(score, 3)))
        return detections

    def close(self) -> None:
        if self.detector is not None and hasattr(self.detector, "close"):
            self.detector.close()


def detect_poses_with_wide_fallback(
    frame_bgr: np.ndarray,
    pose_tracker: Any,
    person_detector: Optional[PersonDetector] = None,
    infer_width: int = 512,
    max_crops: int = 4,
) -> Tuple[List[_PoseList], List[PersonDetection]]:
    """
    Runs full-frame multi-pose estimation first; if 0 poses are found (e.g., wide-angle
    broadcast football footage where players are <15% of frame height), invokes PersonDetector
    and runs crop-before-pose on the top pitch-region athlete crops, projecting landmarks
    back into full-frame normalized coordinates.
    """
    h, w = frame_bgr.shape[:2]
    infer_frame = cv2.resize(frame_bgr, (infer_width, int(h * (infer_width / w)))) if w > infer_width else frame_bgr
    rgb_infer = cv2.cvtColor(infer_frame, cv2.COLOR_BGR2RGB)

    res = pose_tracker.process(rgb_infer)
    raw_poses = getattr(res, "all_pose_landmarks", None)
    if raw_poses is None:
        raw_poses = [res.pose_landmarks] if res.pose_landmarks else []

    if raw_poses:
        wrapped = [_PoseList(p.landmark, detection_confidence=0.85, source="full_frame") for p in raw_poses]
        return wrapped, []

    # Wide-angle fallback: detect players on full resolution (up to 960px) and crop-before-pose
    if person_detector is None or not person_detector.available:
        return [], []

    det_w = min(w, 960)
    det_frame = cv2.resize(frame_bgr, (det_w, int(h * (det_w / w)))) if w > det_w else frame_bgr
    rgb_det = cv2.cvtColor(det_frame, cv2.COLOR_BGR2RGB)
    detections = person_detector.detect(rgb_det)
    if not detections:
        return [], []

    # Filter out stadium-crowd detections in top 18% of frame; prioritize pitch-region players by area & confidence
    pitch_dets = [d for d in detections if ((d.bbox[1] + d.bbox[3]) / 2.0) >= 0.18]
    if not pitch_dets:
        pitch_dets = detections

    pitch_dets.sort(
        key=lambda d: (d.bbox[2] - d.bbox[0]) * (d.bbox[3] - d.bbox[1]) * (0.5 + d.confidence),
        reverse=True,
    )

    dh, dw = rgb_det.shape[:2]
    projected_poses: List[_PoseList] = []

    for det in pitch_dets[:max_crops]:
        x1, y1, x2, y2 = det.bbox
        bw = x2 - x1
        bh = y2 - y1
        pad_x = bw * 0.45
        pad_y = bh * 0.35
        cx1 = max(0, int((x1 - pad_x) * dw))
        cy1 = max(0, int((y1 - pad_y) * dh))
        cx2 = min(dw, int((x2 + pad_x) * dw))
        cy2 = min(dh, int((y2 + pad_y) * dh))
        if (cx2 - cx1) < 24 or (cy2 - cy1) < 36:
            continue

        crop = rgb_det[cy1:cy2, cx1:cx2]
        # Upscale small crops so MediaPipe BlazePose sees a crisp >= 192px tall athlete
        ch, cw = crop.shape[:2]
        if ch < 224:
            scale = 224.0 / max(1, ch)
            crop_in = cv2.resize(crop, (max(32, int(cw * scale)), 224), interpolation=cv2.INTER_LINEAR)
        else:
            crop_in = crop

        crop_res = pose_tracker.process(crop_in)
        if crop_res.pose_landmarks:
            lms_crop = crop_res.pose_landmarks.landmark
            proj = []
            for lm in lms_crop:
                fx = (cx1 + float(lm.x) * (cx2 - cx1)) / dw
                fy = (cy1 + float(lm.y) * (cy2 - cy1)) / dh
                proj.append(_ProjectedLandmark(fx, fy, float(getattr(lm, "z", 0.0)), float(getattr(lm, "visibility", 0.9))))
            projected_poses.append(_PoseList(proj, detection_confidence=det.confidence, source="crop_fallback"))

    return projected_poses, detections


def _compute_pose_bbox(landmarks: Any) -> Tuple[float, float, float, float]:
    xs = [float(lm.x) for lm in landmarks if float(getattr(lm, "visibility", 0.9)) > 0.3]
    ys = [float(lm.y) for lm in landmarks if float(getattr(lm, "visibility", 0.9)) > 0.3]
    if not xs or not ys:
        return (0.0, 0.0, 0.0, 0.0)
    return (max(0.0, min(xs)), max(0.0, min(ys)), min(1.0, max(xs)), min(1.0, max(ys)))


def _bbox_iou(a: Tuple[float, float, float, float], b: Tuple[float, float, float, float]) -> float:
    ix1, iy1 = max(a[0], b[0]), max(a[1], b[1])
    ix2, iy2 = min(a[2], b[2]), min(a[3], b[3])
    iw, ih = max(0.0, ix2 - ix1), max(0.0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0.0:
        return 0.0
    area_a = max(1e-6, (a[2] - a[0]) * (a[3] - a[1]))
    area_b = max(1e-6, (b[2] - b[0]) * (b[3] - b[1]))
    return inter / (area_a + area_b - inter)


def infer_body_region(features: Dict[str, Any]) -> str:
    if features.get("fall_detected"):
        return "full_body/fall"
    if features.get("unstable_knee_detected"):
        return "knee"
    if features.get("limp_detected"):
        return "lower_limb/gait"
    if features.get("shoulder_tilt_detected") or features.get("shoulder_guarding_detected"):
        return "shoulder/upper_body"
    if features.get("sudden_stop_detected"):
        return "locomotion/deceleration"
    return "none"


class AthleteTracker:
    """
    Persistent multi-athlete tracker combining IoU and hip-centroid distance.
    Assigns stable track IDs, dedicated InjuryRiskEngine instances, and identity confidence.
    """

    def __init__(self, max_dist: float = 0.16, max_missed: int = 15, min_confirm_hits: int = 3):
        self.max_dist = max_dist
        self.max_missed = max_missed
        self.min_confirm_hits = min_confirm_hits
        self.next_id = 1
        self.tracks: Dict[int, Dict[str, Any]] = {}

    def reset(self) -> None:
        self.tracks.clear()
        self.next_id = 1

    @staticmethod
    def _pose_centroid(landmarks: Any) -> Tuple[float, float]:
        hx = (float(landmarks[23].x) + float(landmarks[24].x)) / 2.0
        hy = (float(landmarks[23].y) + float(landmarks[24].y)) / 2.0
        return hx, hy

    def update(self, poses: List[Any], scene_cut: bool = False) -> List[Dict[str, Any]]:
        if scene_cut:
            self.reset()

        if not poses:
            for tid in list(self.tracks.keys()):
                self.tracks[tid]["missed"] += 1
                if self.tracks[tid]["missed"] > self.max_missed:
                    del self.tracks[tid]
            return []

        centroids = [self._pose_centroid(p.landmark) for p in poses]
        bboxes = [_compute_pose_bbox(p.landmark) for p in poses]
        assigned: Dict[int, int] = {}
        used_tids = set()

        pairs: List[Tuple[float, int, int]] = []
        for p_idx, (cx, cy) in enumerate(centroids):
            pb = bboxes[p_idx]
            for tid, tdata in self.tracks.items():
                tx, ty = tdata["centroid"]
                dist = math.hypot(cx - tx, cy - ty)
                iou = _bbox_iou(pb, tdata["bbox"])
                # Combined cost: favor high IoU and low centroid distance
                cost = dist - 0.10 * iou
                if dist <= self.max_dist or iou >= 0.30:
                    pairs.append((cost, p_idx, tid))
        pairs.sort(key=lambda x: x[0])

        for _, p_idx, tid in pairs:
            if p_idx in assigned or tid in used_tids:
                continue
            assigned[p_idx] = tid
            used_tids.add(tid)

        for tid in list(self.tracks.keys()):
            if tid not in used_tids:
                self.tracks[tid]["missed"] += 1
                if self.tracks[tid]["missed"] > self.max_missed:
                    del self.tracks[tid]

        tracked_outputs: List[Dict[str, Any]] = []
        for p_idx, pose_obj in enumerate(poses):
            cx, cy = centroids[p_idx]
            pb = bboxes[p_idx]
            det_conf = float(getattr(pose_obj, "detection_confidence", 0.85))
            pose_src = str(getattr(pose_obj, "source", "full_frame"))

            if p_idx in assigned:
                tid = assigned[p_idx]
                self.tracks[tid]["centroid"] = (cx, cy)
                self.tracks[tid]["bbox"] = pb
                self.tracks[tid]["missed"] = 0
                self.tracks[tid]["hits"] += 1
            else:
                tid = self.next_id
                self.next_id += 1
                self.tracks[tid] = {
                    "centroid": (cx, cy),
                    "bbox": pb,
                    "missed": 0,
                    "hits": 1,
                    "engine": InjuryRiskEngine(),
                }

            hits = self.tracks[tid]["hits"]
            tracking_conf = round(min(1.0, hits / float(max(1, self.min_confirm_hits + 2))), 3)
            tracked_outputs.append({
                "track_id": tid,
                "landmarks": pose_obj.landmark,
                "bbox": [round(v, 4) for v in pb],
                "hits": hits,
                "tracking_confidence": tracking_conf,
                "detection_confidence": round(det_conf, 3),
                "pose_source": pose_src,
                "engine": self.tracks[tid]["engine"],
            })

        return tracked_outputs

    def build_evidence_record(
        self,
        track_item: Dict[str, Any],
        analysis: Dict[str, Any],
        timestamp_s: Optional[float] = None,
    ) -> Dict[str, Any]:
        """Builds a structured evidence record enforcing ATHLETE_IDENTITY_UNCERTAIN when needed."""
        pose_conf = float(analysis.get("pose_confidence", 0.0))
        track_conf = float(track_item.get("tracking_confidence", 0.0))
        det_conf = float(track_item.get("detection_confidence", 0.0))
        hits = int(track_item.get("hits", 0))

        identity_confirmed = (hits >= self.min_confirm_hits) and (pose_conf >= 0.45) and (track_conf >= 0.50)
        identity_status = "CONFIRMED" if identity_confirmed else "ATHLETE_IDENTITY_UNCERTAIN"

        return {
            "track_id": track_item["track_id"],
            "bbox": track_item["bbox"],
            "body_region": infer_body_region(analysis.get("features", {})),
            "timestamp_s": round(timestamp_s, 2) if timestamp_s is not None else None,
            "supporting_evidence": [b["factor"] for b in analysis.get("risk_breakdown", []) if b.get("category") != "history"],
            "detection_confidence": det_conf,
            "pose_confidence": pose_conf,
            "tracking_confidence": track_conf,
            "pose_source": track_item.get("pose_source", "full_frame"),
            "identity_status": identity_status,
        }
