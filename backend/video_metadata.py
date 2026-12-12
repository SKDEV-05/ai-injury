"""
FFmpeg-Powered Video Metadata Extraction & Normalization
Uses imageio-ffmpeg (bundled ffmpeg binary) with OpenCV fallback to extract full
technical video metadata and normalize uploaded videos for reliable AI inference.
"""

from __future__ import annotations

import hashlib
import math
import os
import re
import shutil
import subprocess
from typing import Any, Dict, Optional

import cv2


def get_ffmpeg_binary() -> Optional[str]:
    try:
        import imageio_ffmpeg
        exe = imageio_ffmpeg.get_ffmpeg_exe()
        if exe and os.path.exists(exe):
            return exe
    except Exception:
        pass
    return shutil.which("ffmpeg")


def _sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _parse_ffmpeg_probe(ffmpeg_exe: str, video_path: str) -> Dict[str, Any]:
    info: Dict[str, Any] = {
        "video_codec": "unknown",
        "pixel_format": "unknown",
        "bitrate_kbps": 0,
        "audio_codec": "none",
        "has_audio": False,
        "ffmpeg_duration_s": 0.0,
        "ffmpeg_fps": 0.0,
        "ffmpeg_width": 0,
        "ffmpeg_height": 0,
    }
    try:
        proc = subprocess.run(
            [ffmpeg_exe, "-hide_banner", "-i", video_path],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=15,
        )
        stderr = proc.stderr or ""

        m_dur = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", stderr)
        if m_dur:
            h, m, s = int(m_dur.group(1)), int(m_dur.group(2)), float(m_dur.group(3))
            info["ffmpeg_duration_s"] = round(h * 3600 + m * 60 + s, 2)

        m_br = re.search(r"bitrate:\s*(\d+)\s*kb/s", stderr)
        if m_br:
            info["bitrate_kbps"] = int(m_br.group(1))

        m_vid = re.search(r"Stream #\d+:\d+.*?Video:\s*([a-zA-Z0-9_]+)(?:.*?\),\s*([a-zA-Z0-9_]+))?", stderr)
        if m_vid:
            info["video_codec"] = m_vid.group(1)
            if m_vid.group(2):
                info["pixel_format"] = m_vid.group(2)

        m_res = re.search(r"Video:.*?,\s*(\d{2,5})x(\d{2,5})", stderr)
        if m_res:
            info["ffmpeg_width"] = int(m_res.group(1))
            info["ffmpeg_height"] = int(m_res.group(2))

        m_fps = re.search(r"(\d+(?:\.\d+)?)\s*fps", stderr)
        if m_fps:
            info["ffmpeg_fps"] = round(float(m_fps.group(1)), 2)

        m_aud = re.search(r"Stream #\d+:\d+.*?Audio:\s*([a-zA-Z0-9_]+)", stderr)
        if m_aud:
            info["has_audio"] = True
            info["audio_codec"] = m_aud.group(1)
    except Exception:
        pass
    return info


def extract_video_metadata(video_path: str) -> Dict[str, Any]:
    if not os.path.exists(video_path):
        return {"error": f"Video not found: {video_path}"}

    size_bytes = os.path.getsize(video_path)
    sha256_full = _sha256_file(video_path)

    cap = cv2.VideoCapture(video_path)
    cv_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
    cv_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
    cv_fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
    cv_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    cap.release()

    ffmpeg_exe = get_ffmpeg_binary()
    ff = _parse_ffmpeg_probe(ffmpeg_exe, video_path) if ffmpeg_exe else {}

    width = ff.get("ffmpeg_width") or cv_w
    height = ff.get("ffmpeg_height") or cv_h
    fps = round(ff.get("ffmpeg_fps") or cv_fps or 30.0, 2)
    duration_s = ff.get("ffmpeg_duration_s") or (round(cv_frames / fps, 2) if fps > 0 and cv_frames > 0 else 0.0)
    total_frames = cv_frames if cv_frames > 0 else int(round(duration_s * fps))

    mins = int(duration_s // 60)
    secs = int(round(duration_s % 60))
    duration_fmt = f"{mins:02d}:{secs:02d}"

    gcd = math.gcd(width, height) if width > 0 and height > 0 else 1
    aspect_ratio = f"{width // gcd}:{height // gcd}" if width > 0 and height > 0 else "N/A"

    return {
        "file_name": os.path.basename(video_path),
        "file_path": video_path,
        "size_mb": round(size_bytes / (1024 * 1024), 2),
        "sha256": sha256_full[:16],
        "sha256_full": sha256_full,
        "width": width,
        "height": height,
        "resolution": f"{width}x{height}" if width and height else "Unknown",
        "aspect_ratio": aspect_ratio,
        "fps": fps,
        "total_frames": total_frames,
        "duration_s": duration_s,
        "duration_formatted": duration_fmt,
        "video_codec": ff.get("video_codec", "unknown"),
        "pixel_format": ff.get("pixel_format", "unknown"),
        "bitrate_kbps": ff.get("bitrate_kbps", 0),
        "audio_codec": ff.get("audio_codec", "none"),
        "has_audio": ff.get("has_audio", False),
        "ffmpeg_available": bool(ffmpeg_exe),
    }


def normalize_uploaded_video(src_path: str, dst_path: str) -> Dict[str, Any]:
    """
    Normalizes an uploaded video via FFmpeg into clean H.264 yuv420p MP4 (+faststart)
    for guaranteed OpenCV + browser compatibility, and returns full metadata.
    """
    ffmpeg_exe = get_ffmpeg_binary()
    normalized = False
    if ffmpeg_exe:
        try:
            cmd = [
                ffmpeg_exe,
                "-y",
                "-i", src_path,
                "-c:v", "libx264",
                "-preset", "veryfast",
                "-crf", "23",
                "-pix_fmt", "yuv420p",
                "-movflags", "+faststart",
                "-an",
                dst_path,
            ]
            res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=60)
            if res.returncode == 0 and os.path.exists(dst_path) and os.path.getsize(dst_path) > 0:
                normalized = True
        except Exception:
            normalized = False

    if not normalized and src_path != dst_path:
        shutil.copy2(src_path, dst_path)

    meta = extract_video_metadata(dst_path)
    meta["ffmpeg_normalized"] = normalized
    return meta
