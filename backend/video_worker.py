"""
In-Process Multi-Person Video Analysis Worker & Zero-Disk MJPEG Streamer (v3.0)
- Multi-pose MediaPipe Tasks detection (num_poses=5, calibrated confidence)
- Persistent MultiPlayerTracker (prevents identity jumping across players)
- Scene-cut detector (resets tracker & kinematic buffers on camera cuts)
- Producer-consumer drop-oldest frame queue for live camera/stream sources
- Thread-safe in-memory JPEG buffer and direct asyncio telemetry dispatch
"""

from __future__ import annotations

import asyncio
import math
import os
import queue
import threading
import time
from typing import Any, Callable, Coroutine, Dict, List, Optional, Tuple

import cv2
import numpy as np

from athlete_tracker import AthleteTracker, PersonDetector, detect_poses_with_wide_fallback
from risk_engine import InjuryRiskEngine

BASE_DIR = os.path.dirname(os.path.abspath(__file__))


def _load_pose_tracker(num_poses: int = 5):
    """Load MediaPipe Pose (supports multi-pose Tasks API and legacy solutions fallback)."""
    try:
        import mediapipe as mp

        if hasattr(mp, "solutions") and hasattr(mp.solutions, "pose"):
            tracker = mp.solutions.pose.Pose(
                static_image_mode=False,
                model_complexity=1,
                smooth_landmarks=True,
                min_detection_confidence=0.5,
                min_tracking_confidence=0.5,
            )
            return tracker, "solutions"

        from mediapipe.tasks import python as mp_python
        from mediapipe.tasks.python import vision

        model_file = os.path.join(BASE_DIR, "pose_landmarker_full.task")
        if not os.path.exists(model_file):
            raise FileNotFoundError(f"Missing pose model at {model_file}")

        class PoseLandmarkerWrapper:
            def __init__(self, model_path: str, max_poses: int):
                base_options = mp_python.BaseOptions(model_asset_path=model_path)
                options = vision.PoseLandmarkerOptions(
                    base_options=base_options,
                    running_mode=vision.RunningMode.IMAGE,
                    num_poses=max_poses,
                    min_pose_detection_confidence=0.35,
                    min_pose_presence_confidence=0.35,
                )
                self.detector = vision.PoseLandmarker.create_from_options(options)

            def process(self, rgb_frame: np.ndarray):
                mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)
                result = self.detector.detect(mp_image)

                class _List:
                    def __init__(self, lms):
                        self.landmark = lms

                class _Res:
                    def __init__(self, pl, all_pl):
                        self.pose_landmarks = pl
                        self.all_pose_landmarks = all_pl

                if result.pose_landmarks and len(result.pose_landmarks) > 0:
                    all_lists = [_List(lms) for lms in result.pose_landmarks]
                    return _Res(all_lists[0], all_lists)
                return _Res(None, [])

            def close(self):
                if hasattr(self.detector, "close"):
                    self.detector.close()

        return PoseLandmarkerWrapper(model_file, num_poses), "tasks"
    except Exception as exc:
        print(f"[VideoWorker] MediaPipe unavailable ({exc}); simulation mode only.")
        return None, "none"


def check_jersey_color(
    frame: np.ndarray,
    landmarks: Any,
    width: int,
    height: int,
    target_color: str = "auto",
) -> bool:
    """Optional dynamic HSV jersey filter (auto = accept any athlete)."""
    if not target_color or target_color == "auto":
        return True
    if not landmarks or len(landmarks) <= 24:
        return True

    lm11, lm12, lm23, lm24 = landmarks[11], landmarks[12], landmarks[23], landmarks[24]
    if getattr(lm11, "visibility", 0.9) < 0.3 or getattr(lm12, "visibility", 0.9) < 0.3:
        return True

    xs = [lm11.x, lm12.x, lm23.x, lm24.x]
    ys = [lm11.y, lm12.y, lm23.y, lm24.y]
    min_x, max_x = max(0.0, min(xs) - 0.03), min(1.0, max(xs) + 0.03)
    min_y, max_y = max(0.0, min(ys) - 0.03), min(1.0, max(ys) + 0.03)

    px1, py1, px2, py2 = int(min_x * width), int(min_y * height), int(max_x * width), int(max_y * height)
    if px2 - px1 < 5 or py2 - py1 < 5:
        return True

    crop = frame[py1:py2, px1:px2]
    if crop.size == 0:
        return True

    hsv = cv2.cvtColor(crop, cv2.COLOR_BGR2HSV)
    ranges = {
        "green": (np.array([35, 50, 40]), np.array([85, 255, 255])),
        "yellow": (np.array([15, 50, 40]), np.array([35, 255, 255])),
        "blue": (np.array([95, 50, 40]), np.array([130, 255, 255])),
        "red": (np.array([0, 70, 50]), np.array([12, 255, 255])),
    }
    if target_color not in ranges:
        return True
    lo, hi = ranges[target_color]
    mask = cv2.inRange(hsv, lo, hi)
    pct = (cv2.countNonZero(mask) / (crop.shape[0] * crop.shape[1])) * 100.0
    return pct >= 5.0


class MultiPlayerTracker:
    """Maintains persistent track IDs and dedicated InjuryRiskEngine instances per athlete."""

    def __init__(self, max_dist: float = 0.16, max_missed: int = 15):
        self.max_dist = max_dist
        self.max_missed = max_missed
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

    def update(self, poses: List[Any], scene_cut: bool = False) -> List[Tuple[int, Any, InjuryRiskEngine]]:
        if scene_cut:
            self.reset()

        if not poses:
            for tid in list(self.tracks.keys()):
                self.tracks[tid]["missed"] += 1
                if self.tracks[tid]["missed"] > self.max_missed:
                    del self.tracks[tid]
            return []

        centroids = [self._pose_centroid(p.landmark) for p in poses]
        assigned_tracks: Dict[int, int] = {}
        used_track_ids = set()

        # Greedy nearest-neighbor matching (sufficient for <= 5 poses per frame)
        pairs: List[Tuple[float, int, int]] = []
        for p_idx, (cx, cy) in enumerate(centroids):
            for tid, tdata in self.tracks.items():
                tx, ty = tdata["centroid"]
                dist = math.hypot(cx - tx, cy - ty)
                if dist <= self.max_dist:
                    pairs.append((dist, p_idx, tid))
        pairs.sort(key=lambda x: x[0])

        for _, p_idx, tid in pairs:
            if p_idx in assigned_tracks or tid in used_track_ids:
                continue
            assigned_tracks[p_idx] = tid
            used_track_ids.add(tid)

        # Age unmatched tracks
        for tid in list(self.tracks.keys()):
            if tid not in used_track_ids:
                self.tracks[tid]["missed"] += 1
                if self.tracks[tid]["missed"] > self.max_missed:
                    del self.tracks[tid]

        results: List[Tuple[int, Any, InjuryRiskEngine]] = []
        for p_idx, pose_obj in enumerate(poses):
            cx, cy = centroids[p_idx]
            if p_idx in assigned_tracks:
                tid = assigned_tracks[p_idx]
                self.tracks[tid]["centroid"] = (cx, cy)
                self.tracks[tid]["missed"] = 0
            else:
                tid = self.next_id
                self.next_id += 1
                self.tracks[tid] = {
                    "centroid": (cx, cy),
                    "missed": 0,
                    "engine": InjuryRiskEngine(),
                }
            results.append((tid, pose_obj.landmark, self.tracks[tid]["engine"]))

        return results


def draw_hud_overlay(
    frame: np.ndarray,
    landmarks: Any,
    width: int,
    height: int,
    analysis: Dict[str, Any],
    fps: float,
    latency_ms: float,
    is_locked: bool = False,
    secondary_poses: Optional[List[Tuple[int, Any]]] = None,
) -> None:
    """Draws real-time biomechanical skeleton, joint highlights, secondary tracks, and HUD telemetry."""
    if secondary_poses:
        for tid, sec_lms in secondary_poses:
            sxs = [lm.x * width for lm in sec_lms if getattr(lm, "visibility", 0.9) > 0.4]
            sys_ = [lm.y * height for lm in sec_lms if getattr(lm, "visibility", 0.9) > 0.4]
            if sxs and sys_:
                sx1, sx2 = max(2, int(min(sxs)) - 8), min(width - 2, int(max(sxs)) + 8)
                sy1, sy2 = max(68, int(min(sys_)) - 12), min(height - 2, int(max(sys_)) + 8)
                cv2.rectangle(frame, (sx1, sy1), (sx2, sy2), (148, 163, 184), 1)
                cv2.putText(frame, f"ID:{tid}", (sx1 + 2, max(80, sy1 - 4)), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (203, 213, 225), 1)

    f = analysis["features"]
    status = analysis["status"]
    risk_pct = int(analysis["risk_score"] * 100)
    player_number = analysis["player_number"]

    highlight_shoulder = f.get("shoulder_tilt_detected", False) or f.get("shoulder_guarding_detected", False)
    highlight_knee = f.get("unstable_knee_detected", False) or f.get("limp_detected", False)

    connections = [
        (11, 12), (11, 13), (13, 15), (12, 14), (14, 16),
        (11, 23), (12, 24), (23, 24),
        (23, 25), (25, 27), (24, 26), (26, 28),
    ]

    for pt1_idx, pt2_idx in connections:
        if pt1_idx < len(landmarks) and pt2_idx < len(landmarks):
            lm1, lm2 = landmarks[pt1_idx], landmarks[pt2_idx]
            if getattr(lm1, "visibility", 0.9) > 0.4 and getattr(lm2, "visibility", 0.9) > 0.4:
                x1, y1 = int(lm1.x * width), int(lm1.y * height)
                x2, y2 = int(lm2.x * width), int(lm2.y * height)
                is_shoulder = pt1_idx in (11, 12, 13, 14, 15, 16) or pt2_idx in (11, 12, 13, 14, 15, 16)
                is_leg = pt1_idx in (23, 24, 25, 26, 27, 28) or pt2_idx in (23, 24, 25, 26, 27, 28)
                if highlight_shoulder and is_shoulder:
                    color = (0, 0, 255)
                elif highlight_knee and is_leg:
                    color = (0, 69, 255) if f.get("unstable_knee_detected") else (0, 165, 255)
                else:
                    color = (129, 185, 16)
                cv2.line(frame, (x1, y1), (x2, y2), color, 3)

    for idx, lm in enumerate(landmarks):
        if getattr(lm, "visibility", 0.9) > 0.4:
            cx, cy = int(lm.x * width), int(lm.y * height)
            is_shoulder_pt = idx in (11, 12, 13, 14, 15, 16)
            is_knee_pt = idx in (25, 26)
            if (highlight_shoulder and is_shoulder_pt) or (f.get("unstable_knee_detected") and is_knee_pt):
                pt_color = (0, 0, 255)
            else:
                pt_color = (248, 250, 248)
            cv2.circle(frame, (cx, cy), 5, pt_color, -1)
            cv2.circle(frame, (cx, cy), 7, (15, 23, 42), 1)

    xs = [lm.x * width for lm in landmarks if getattr(lm, "visibility", 0.9) > 0.4]
    ys = [lm.y * height for lm in landmarks if getattr(lm, "visibility", 0.9) > 0.4]
    if xs and ys:
        min_x, max_x = max(5, int(min(xs)) - 18), min(width - 5, int(max(xs)) + 18)
        min_y, max_y = max(72, int(min(ys)) - 30), min(height - 5, int(max(ys)) + 18)
        box_color = (0, 0, 255) if status in ("CRITICAL", "HIGH RISK") else (0, 215, 255)
        cv2.rectangle(frame, (min_x, min_y), (max_x, max_y), box_color, 1)
        speed_kmh = round(f["speed"] * 3.6, 1)
        label = f"#{player_number} | {speed_kmh} km/h | Risque {risk_pct}%"
        tag_w = min(width - min_x, max(160, len(label) * 7 + 12))
        cv2.rectangle(frame, (min_x, max(68, min_y - 22)), (min_x + tag_w, min_y), box_color, -1)
        cv2.putText(
            frame, label, (min_x + 4, max(82, min_y - 6)),
            cv2.FONT_HERSHEY_SIMPLEX, 0.40, (0, 0, 0) if status not in ("CRITICAL", "HIGH RISK") else (255, 255, 255), 1, cv2.LINE_AA
        )

    if is_locked:
        banner_color = (30, 30, 220)
        title = f"SAFETY: BLESSE ({status}) - LOCK ACTIF | RISQUE {risk_pct}%"
    elif status in ("CRITICAL", "HIGH RISK"):
        banner_color = (20, 40, 210)
        title = f"SAFETY: ALERTE {status} - RISQUE {risk_pct}%"
    elif status in ("OBSERVE", "WARNING"):
        banner_color = (11, 140, 217)
        title = f"SAFETY: VIGILANCE ({status}) - RISQUE {risk_pct}%"
    elif status == "INSUFFICIENT_EVIDENCE":
        banner_color = (71, 85, 105)
        title = "SAFETY: VISIBILITE INSUFFISANTE"
    else:
        banner_color = (16, 145, 75)
        title = f"SAFETY: SURVEILLANCE EN DIRECT - RISQUE {risk_pct}%"

    cv2.rectangle(frame, (0, 0), (width, 64), banner_color, -1)
    cv2.putText(frame, title, (12, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 2, cv2.LINE_AA)
    metrics_line = (
        f"Genou G:{f['knee_angle_left']:.0f}deg  D:{f['knee_angle_right']:.0f}deg | "
        f"Vitesse:{f['speed']:.1f}m/s | {fps:.1f} FPS ({latency_ms:.0f}ms)"
    )
    cv2.putText(frame, metrics_line, (12, 48), cv2.FONT_HERSHEY_SIMPLEX, 0.42, (235, 245, 255), 1, cv2.LINE_AA)


class _MockLandmark:
    def __init__(self, x: float, y: float, z: float = 0.0, visibility: float = 0.99):
        self.x = x
        self.y = y
        self.z = z
        self.visibility = visibility


class VideoAnalysisWorker:
    """Manages background video/pose processing and serves zero-disk MJPEG frames."""

    def __init__(self):
        self._lock = threading.Lock()
        self._frame_lock = threading.Lock()
        self._thread: Optional[threading.Thread] = None
        self._stop_event = threading.Event()
        self._running = False
        self._latest_jpeg: Optional[bytes] = None
        self._frame_seq: int = 0
        self._fps: float = 0.0
        self._latency_ms: float = 0.0
        self._frame_index: int = 0
        self._total_frames: int = 0
        self._pass_count: int = 0
        self._max_passes: int = 1
        self._completed: bool = False
        self._current_source: str = ""
        self._current_player_id: str = ""
        self._pose_tracker = None
        self._pose_backend: str = "lazy"
        self._person_detector: Optional[PersonDetector] = None

    def _ensure_models_loaded(self) -> None:
        if self._pose_tracker is None and self._pose_backend == "lazy":
            self._pose_tracker, self._pose_backend = _load_pose_tracker(num_poses=5)
        if self._person_detector is None:
            self._person_detector = PersonDetector()

    @property
    def is_running(self) -> bool:
        return self._running and self._thread is not None and self._thread.is_alive()

    @property
    def stats(self) -> Dict[str, Any]:
        progress_pct = (
            round(min(100.0, (self._frame_index / self._total_frames) * 100.0), 1)
            if self._total_frames > 0
            else 0.0
        )
        return {
            "running": self.is_running,
            "fps": round(self._fps, 1),
            "latency_ms": round(self._latency_ms, 1),
            "source": self._current_source,
            "player_id": self._current_player_id,
            "pose_backend": self._pose_backend,
            "frame_index": self._frame_index,
            "total_frames": self._total_frames,
            "progress_pct": progress_pct,
            "pass_count": self._pass_count,
            "max_passes": self._max_passes,
            "completed": self._completed,
        }

    def get_latest_jpeg(self) -> Optional[bytes]:
        with self._frame_lock:
            return self._latest_jpeg

    def _set_latest_frame(self, frame_bgr: np.ndarray) -> None:
        ok, buf = cv2.imencode(".jpg", frame_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 82])
        if ok:
            with self._frame_lock:
                self._latest_jpeg = buf.tobytes()
                self._frame_seq += 1

    def get_idle_jpeg(self) -> bytes:
        canvas = np.zeros((480, 640, 3), dtype=np.uint8)
        canvas[:] = (15, 23, 42)
        cv2.putText(canvas, "ATHLETE SHIELD - FLUX PRET", (145, 225), cv2.FONT_HERSHEY_SIMPLEX, 0.75, (56, 189, 248), 2)
        cv2.putText(canvas, "Selectionnez un scenario et lancez l'analyse", (125, 260), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (148, 163, 184), 1)
        _, buf = cv2.imencode(".jpg", canvas)
        return buf.tobytes()

    def start(
        self,
        source: str,
        player_id: str,
        player_name: str,
        player_number: int,
        player_position: str,
        medical_profile: Dict[str, Any],
        simulate: bool,
        target_color: str,
        loop_video: bool,
        loop: asyncio.AbstractEventLoop,
        on_report: Callable[[Dict[str, Any]], Coroutine[Any, Any, None]],
        on_complete: Callable[[], Coroutine[Any, Any, None]],
    ) -> None:
        self.stop()
        with self._lock:
            self._stop_event.clear()
            self._running = True
            self._current_source = source
            self._current_player_id = player_id
            self._latest_jpeg = None
            self._fps = 0.0
            self._latency_ms = 0.0

            if not simulate:
                self._ensure_models_loaded()

            self._thread = threading.Thread(
                target=self._run_loop,
                args=(
                    source,
                    player_id,
                    player_name,
                    player_number,
                    player_position,
                    medical_profile,
                    simulate or (self._pose_tracker is None),
                    target_color,
                    loop_video,
                    loop,
                    on_report,
                    on_complete,
                ),
                daemon=True,
            )
            self._thread.start()

    def stop(self) -> None:
        with self._lock:
            self._stop_event.set()
            t = self._thread
        if t and t.is_alive():
            t.join(timeout=3.0)
        with self._lock:
            self._running = False
            self._thread = None

    def _emit_async(self, loop: asyncio.AbstractEventLoop, coro_fn: Callable[[], Coroutine[Any, Any, None]]) -> None:
        if loop.is_closed():
            return
        coro = coro_fn()
        try:
            asyncio.run_coroutine_threadsafe(coro, loop)
        except Exception:
            coro.close()

    def _resolve_video_source(self, source: str) -> Any:
        if source.lower() == "camera" or source.isdigit():
            return int(source) if source.isdigit() else 0
        if "youtube.com" in source or "youtu.be" in source:
            import yt_dlp
            ydl_opts = {"format": "22/18/best[ext=mp4]/best", "quiet": True, "no_warnings": True}
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(source, download=False)
                return info["url"]
        candidate = os.path.join(BASE_DIR, source) if not os.path.isabs(source) else source
        if os.path.exists(candidate):
            return candidate
        return source

    def _start_live_capture_thread(self, cap: cv2.VideoCapture) -> Tuple[queue.Queue, threading.Event]:
        """Producer thread for live camera/RTSP sources using drop-oldest queue(maxsize=2)."""
        frame_q: queue.Queue = queue.Queue(maxsize=2)
        cap_done = threading.Event()

        def _reader():
            try:
                while not self._stop_event.is_set():
                    ret, frm = cap.read()
                    if not ret:
                        break
                    if frame_q.full():
                        try:
                            frame_q.get_nowait()
                        except queue.Empty:
                            pass
                    frame_q.put(frm)
            finally:
                cap_done.set()

        t = threading.Thread(target=_reader, daemon=True)
        t.start()
        return frame_q, cap_done

    def _run_loop(
        self,
        source: str,
        player_id: str,
        player_name: str,
        player_number: int,
        player_position: str,
        medical_profile: Dict[str, Any],
        simulate: bool,
        target_color: str,
        loop_video: bool,
        loop: asyncio.AbstractEventLoop,
        on_report: Callable[[Dict[str, Any]], Coroutine[Any, Any, None]],
        on_complete: Callable[[], Coroutine[Any, Any, None]],
    ) -> None:
        if simulate:
            self._run_simulation(InjuryRiskEngine(), player_id, player_name, player_number, player_position, medical_profile, loop, on_report)
            self._running = False
            return

        try:
            resolved = self._resolve_video_source(source)
            cap = cv2.VideoCapture(resolved)
            if not cap.isOpened():
                raise ValueError(f"Impossible d'ouvrir la source video: {source}")
        except Exception as exc:
            print(f"[VideoWorker] Source error ({exc}), falling back to simulation.")
            self._run_simulation(InjuryRiskEngine(), player_id, player_name, player_number, player_position, medical_profile, loop, on_report)
            self._running = False
            return

        is_live_stream = isinstance(resolved, int) or str(resolved).startswith(("rtsp://", "http://", "https://"))
        frame_q, cap_done = (self._start_live_capture_thread(cap) if is_live_stream else (None, None))

        src_fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        if src_fps <= 1 or src_fps > 120:
            src_fps = 30.0
        frame_interval = 1.0 / min(src_fps, 30.0)

        tracker = AthleteTracker()
        prev_gray: Optional[np.ndarray] = None
        frame_counter = 0
        self._total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0) if not is_live_stream else 0
        self._frame_index = 0
        self._pass_count = 1
        self._max_passes = 2 if loop_video else 1
        self._completed = False
        best_snapshot_risk = 0.0
        static_dir = os.path.join(BASE_DIR, "static")
        os.makedirs(static_dir, exist_ok=True)
        last_telemetry_sent = 0.0

        try:
            while not self._stop_event.is_set():
                t0 = time.perf_counter()
                now = time.time()

                if is_live_stream and frame_q is not None:
                    try:
                        frame = frame_q.get(timeout=0.25)
                    except queue.Empty:
                        if cap_done is not None and cap_done.is_set():
                            break
                        continue
                else:
                    ret, frame = cap.read()
                    if not ret:
                        if loop_video and not str(resolved).isdigit() and self._pass_count < self._max_passes:
                            self._pass_count += 1
                            self._frame_index = 0
                            cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                            tracker.reset()
                            prev_gray = None
                            continue
                        self._completed = True
                        break

                self._frame_index += 1

                h, w, _ = frame.shape
                frame_resized = cv2.resize(frame, (640, int(h * (640 / w)))) if w > 640 else frame
                h, w, _ = frame_resized.shape

                # Scene-cut detection (downsampled 160x90 grayscale diff)
                small_gray = cv2.cvtColor(cv2.resize(frame_resized, (160, 90)), cv2.COLOR_BGR2GRAY)
                scene_cut = False
                if prev_gray is not None:
                    if float(np.mean(cv2.absdiff(small_gray, prev_gray))) > 28.0:
                        scene_cut = True
                prev_gray = small_gray

                frame_counter += 1
                all_poses, _ = detect_poses_with_wide_fallback(
                    frame, self._pose_tracker, self._person_detector, infer_width=512, max_crops=4
                )
                frame_draw = frame_resized.copy()

                infer_ms = (time.perf_counter() - t0) * 1000.0
                self._latency_ms = infer_ms
                self._fps = 1000.0 / max(infer_ms, 1.0)
                display_fps = min(self._fps, 30.0)

                tracked = tracker.update(all_poses, scene_cut=scene_cut)
                # Prefer jersey-matching athletes when visible, but keep confirmed tracks during falls/occlusion
                matched_tracked = [
                    ti for ti in tracked
                    if check_jersey_color(frame_resized, ti["landmarks"], w, h, target_color)
                ]
                eval_pool = matched_tracked if matched_tracked else tracked

                candidates: List[Tuple[Dict[str, Any], Dict[str, Any]]] = []
                for t_item in eval_pool:
                    lms = t_item["landmarks"]
                    eng = t_item["engine"]
                    an = eng.process_landmarks(
                        lms, w, h,
                        player_id=player_id,
                        player_name=player_name,
                        player_number=player_number,
                        player_position=player_position,
                        medical_profile=medical_profile,
                        dt_override=frame_interval,
                        scene_cut=scene_cut,
                    )
                    ev = tracker.build_evidence_record(t_item, an, timestamp_s=frame_counter / src_fps)
                    an["evidence"] = ev
                    an["track_id"] = ev["track_id"]
                    if an["status"] in ("CRITICAL", "HIGH RISK") and ev["identity_status"] == "ATHLETE_IDENTITY_UNCERTAIN":
                        an["status"] = "ATHLETE_IDENTITY_UNCERTAIN"
                    candidates.append((t_item, an))

                if candidates:
                    # Select primary athlete: highest kinematic risk (tie-break by tracking & pose confidence)
                    primary_item, analysis = max(
                        candidates,
                        key=lambda c: (
                            c[1].get("kinematic_risk_score", 0.0),
                            c[0].get("tracking_confidence", 0.0),
                            c[1].get("pose_confidence", 0.0),
                        ),
                    )
                    primary_tid = primary_item["track_id"]
                    primary_lms = primary_item["landmarks"]
                    secondary_poses = [(ti["track_id"], ti["landmarks"]) for ti, _ in candidates if ti["track_id"] != primary_tid]
                    analysis["fps"] = round(display_fps, 1)
                    analysis["latency_ms"] = round(infer_ms, 1)
                    analysis["active_tracks"] = len(tracked)

                    if analysis["status"] in ("CRITICAL", "HIGH RISK") and analysis["risk_score"] >= best_snapshot_risk:
                        best_snapshot_risk = analysis["risk_score"]
                        frame_snap = frame_resized.copy()
                        draw_hud_overlay(
                            frame_snap, primary_lms, w, h,
                            analysis, display_fps, infer_ms, is_locked=False, secondary_poses=secondary_poses
                        )
                        img_path = os.path.join(static_dir, f"injury_{player_id}.jpg")
                        cv2.imwrite(img_path, frame_snap)

                    draw_hud_overlay(
                        frame_draw, primary_lms, w, h,
                        analysis, display_fps, infer_ms, is_locked=False, secondary_poses=secondary_poses
                    )
                    if (now - last_telemetry_sent) >= 0.12 or analysis["status"] in ("CRITICAL", "HIGH RISK"):
                        an_copy = analysis
                        self._emit_async(loop, lambda an=an_copy: on_report(an))
                        last_telemetry_sent = now
                else:
                    cv2.rectangle(frame_draw, (0, 0), (w, 46), (30, 41, 59), -1)
                    cv2.putText(
                        frame_draw,
                        f"SAFETY: ANALYSE VIDEO... ({display_fps:.1f} FPS)",
                        (12, 28), cv2.FONT_HERSHEY_SIMPLEX, 0.52, (255, 255, 255), 1, cv2.LINE_AA
                    )

                self._set_latest_frame(frame_draw)
                elapsed = time.perf_counter() - t0
                sleep_for = frame_interval - elapsed
                if sleep_for > 0 and not is_live_stream:
                    time.sleep(sleep_for)
        finally:
            cap.release()
            self._running = False
            if not self._stop_event.is_set():
                self._emit_async(loop, on_complete)

    def _run_simulation(
        self,
        engine: InjuryRiskEngine,
        player_id: str,
        player_name: str,
        player_number: int,
        player_position: str,
        medical_profile: Dict[str, Any],
        loop: asyncio.AbstractEventLoop,
        on_report: Callable[[Dict[str, Any]], Coroutine[Any, Any, None]],
    ) -> None:
        states = ["NORMAL", "NORMAL", "UNSTABLE_KNEE", "LIMPING", "SUDDEN_STOP", "FALLING"]
        tick = 0
        while not self._stop_event.is_set():
            t0 = time.perf_counter()
            state = states[(tick // 8) % len(states)]
            cycle = tick * 0.55

            y_run = 0.02 * math.sin(cycle)
            x_l = 0.05 * math.sin(cycle)
            x_r = 0.05 * math.sin(cycle + math.pi)
            s_ly, s_ry = 0.30, 0.30
            h_ly, h_ry = 0.50 + y_run, 0.50 + y_run
            k_ly, k_ry = 0.70, 0.70
            a_ly, a_ry = 0.90, 0.90
            l_ax, r_ax = 0.45 + x_l, 0.55 + x_r

            if state == "LIMPING":
                l_ax = 0.45 + 0.01 * math.sin(cycle)
                h_ly += 0.03
                s_ly += 0.025
            elif state == "SUDDEN_STOP":
                l_ax, r_ax = 0.48, 0.52
                engine.speed_history.extend([4.2, 3.8, 3.5, 0.2])
            elif state == "FALLING":
                s_ly, s_ry = 0.72, 0.74
                h_ly, h_ry = 0.82, 0.82
                k_ly, k_ry = 0.86, 0.86
                a_ly, a_ry = 0.90, 0.90
                engine.hip_y_history.extend([0.50, 0.58, 0.68, 0.82])
            elif state == "UNSTABLE_KNEE":
                k_ly = 0.80
                l_ax = 0.42

            lms = [_MockLandmark(0.5, 0.5) for _ in range(33)]
            lms[11] = _MockLandmark(0.45, s_ly)
            lms[12] = _MockLandmark(0.55, s_ry)
            lms[23] = _MockLandmark(0.46, h_ly)
            lms[24] = _MockLandmark(0.54, h_ry)
            lms[25] = _MockLandmark(0.43 if state == "UNSTABLE_KNEE" else 0.45, k_ly)
            lms[26] = _MockLandmark(0.56, k_ry)
            lms[27] = _MockLandmark(l_ax, a_ly)
            lms[28] = _MockLandmark(r_ax, a_ry)
            lms[31] = _MockLandmark(l_ax - 0.02, a_ly + 0.03)
            lms[32] = _MockLandmark(r_ax + 0.02, a_ry + 0.03)

            analysis = engine.process_landmarks(
                lms, 640, 480,
                player_id=player_id,
                player_name=player_name,
                player_number=player_number,
                player_position=player_position,
                medical_profile=medical_profile,
                dt_override=0.25,
            )
            infer_ms = (time.perf_counter() - t0) * 1000.0
            analysis["fps"] = 25.0
            analysis["latency_ms"] = round(max(infer_ms, 4.2), 1)

            field = np.zeros((480, 640, 3), dtype=np.uint8)
            field[:] = (22, 68, 24)
            cv2.line(field, (320, 0), (320, 480), (190, 215, 190), 2)
            cv2.circle(field, (320, 240), 75, (190, 215, 190), 2)
            cv2.rectangle(field, (0, 100), (75, 380), (190, 215, 190), 2)
            cv2.rectangle(field, (565, 100), (640, 380), (190, 215, 190), 2)

            draw_hud_overlay(field, lms, 640, 480, analysis, 25.0, analysis["latency_ms"])
            if analysis["status"] in ("CRITICAL", "HIGH RISK"):
                static_dir = os.path.join(BASE_DIR, "static")
                os.makedirs(static_dir, exist_ok=True)
                cv2.imwrite(os.path.join(static_dir, f"injury_{player_id}.jpg"), field)

            self._set_latest_frame(field)
            an = analysis
            self._emit_async(loop, lambda an=an: on_report(an))
            tick += 1
            time.sleep(0.25)
