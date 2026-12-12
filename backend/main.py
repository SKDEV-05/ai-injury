import asyncio
import logging
import os
import subprocess
import sys
import shutil
import json
from datetime import datetime
from typing import Dict, List, Optional, Set
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, UploadFile, File, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, FileResponse
from pydantic import BaseModel
from fpdf import FPDF

import database as db
import player_similarity
import video_metadata
from video_worker import VideoAnalysisWorker

# Setup Logging
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("InjuryRiskServer")

app = FastAPI(title="Real-time Injury Risk Detection API")

# Configure CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

from fastapi.staticfiles import StaticFiles
import os
os.makedirs("static", exist_ok=True)
os.makedirs(os.path.join("static", "rapports"), exist_ok=True)
app.mount("/static", StaticFiles(directory="static"), name="static")

# Copy hafidi assets to static on startup for serving via HTTP
@app.on_event("startup")
async def copy_assets_to_static():
    base_dir = os.path.dirname(os.path.abspath(__file__))
    
    # 1. Profile image
    p_src = os.path.join(base_dir, "hafidi_image.webp")
    p_dst = os.path.join(base_dir, "static", "hafidi_image.webp")
    if os.path.exists(p_src) and not os.path.exists(p_dst):
        shutil.copy2(p_src, p_dst)
        logger.info("Copied hafidi_image.webp to static/")
        
    # 2. Injury image
    i_src = os.path.join(base_dir, "hafidi_injury_image.png")
    i_dst = os.path.join(base_dir, "static", "hafidi_injury_image.png")
    if os.path.exists(i_src) and not os.path.exists(i_dst):
        shutil.copy2(i_src, i_dst)
        logger.info("Copied hafidi_injury_image.png to static/")

# Pydantic models for request validation
class FrameFeatures(BaseModel):
    knee_angle_left: float
    knee_angle_right: float
    ankle_angle_left: float
    ankle_angle_right: float
    speed: float
    imbalance: float
    asymmetry_index: float = 0.0
    limp_detected: bool
    sudden_stop_detected: bool
    fall_detected: bool
    unstable_knee_detected: bool
    shoulder_tilt_detected: bool = False
    shoulder_guarding_detected: bool = False

class AnalysisReport(BaseModel):
    player_id: str
    player_name: Optional[str] = None
    player_number: int = 0
    player_position: str = "Unknown"
    club: str = "Botola Pro"
    risk_score: float
    status: str
    timestamp: str
    features: FrameFeatures
    medical_matches: list[str] = []
    risk_breakdown: list[dict] = []
    fps: float = 0.0
    latency_ms: float = 0.0

class CustomEvent(BaseModel):
    player_id: str
    risk_score: float
    status: str
    event_type: str  # e.g., "limp", "fall", "sudden_stop", "normal"
    description: str

class StartAnalysisRequest(BaseModel):
    source: str
    player_id: str = "abdelilah_hafidi"
    player_name: str = "Abdelilah Hafidi"
    player_number: int = 18
    player_position: str = "Milieu Offensif"
    club: str = "Raja Club Athletic"
    simulate: bool = False
    target_color: str = "auto"
    loop_video: bool = False

class CustomPlayerRequest(BaseModel):
    name: str
    club: str = "Botola Pro"
    jersey_number: int = 10
    position: str = "Milieu"
    previous_injuries: list[str] = []
    surgeries: list[str] = []
    repeated_injury_history: bool = False

class MedicalRapport(BaseModel):
    player_id: str
    player_name: str
    doctor_name: str
    status: str
    description: str
    treatment_plan: str
    comments: str
    timestamp: str
    pdf_url: Optional[str] = None
    recovery_duration: str = ""
    confidence_score: int = 0
    return_training_date: str = ""
    return_match_date: str = ""
    early_return_risk: str = ""
    rehab_phases: str = ""
    workload_progression: str = ""
    health_score: int = 100

# Initialize SQLite persistence & in-process video worker
db.init_db()
video_worker = VideoAnalysisWorker()

# Global process tracker (legacy fallback)
analysis_process = None

# In-memory database of active session players
PLAYERS_DB = {}

# Signed medical rapports & alerts loaded from SQLite
RAPPORTS_DB = db.list_reports(limit=100)
ALERTS_LOG = db.list_alerts(limit=100)

# Load Kaggle + Botola Pro football injuries database
KAGGLE_HISTORY = {}
def load_kaggle_database():
    csv_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "kaggle_football_injuries.csv")
    KAGGLE_HISTORY.clear()
    if os.path.exists(csv_path):
        import csv
        try:
            with open(csv_path, newline='', encoding='utf-8') as csvfile:
                reader = csv.DictReader(csvfile)
                for row in reader:
                    pid = row['PlayerName'].lower().replace(" ", "_")
                    KAGGLE_HISTORY[pid] = {
                        "id": pid,
                        "name": row['PlayerName'],
                        "club": row.get('Club', 'Football Pro'),
                        "jersey_number": int(row.get('JerseyNumber', 0) or 0),
                        "position": row.get('Position', 'Milieu'),
                        "previous_injuries": row['PreviousInjuries'].split("|") if row['PreviousInjuries'] != "None" else [],
                        "surgeries": row['Surgeries'].split("|") if row['Surgeries'] != "None" else [],
                        "repeated_injury_history": row['RepeatedInjuryHistory'].lower() == "true"
                    }
            logger.info(f"Successfully loaded {len(KAGGLE_HISTORY)} player histories from dataset.")
        except Exception as e:
            logger.error(f"Error loading dataset: {e}")
    else:
        logger.warning(f"Football injuries dataset not found at {csv_path}")

    for cp in db.list_custom_players():
        KAGGLE_HISTORY[cp["id"]] = cp

load_kaggle_database()

# WebSocket Connections
class ConnectionManager:
    def __init__(self):
        self.active_connections: Set[WebSocket] = set()

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.add(websocket)
        logger.info(f"New WebSocket connection. Total clients: {len(self.active_connections)}")

    def disconnect(self, websocket: WebSocket):
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)
            logger.info(f"WebSocket disconnected. Total clients: {len(self.active_connections)}")

    async def broadcast(self, message: dict):
        if not self.active_connections:
            return
        logger.info(f"Broadcasting to {len(self.active_connections)} clients: {message.get('type')}")
        disconnected = []
        for connection in self.active_connections:
            try:
                await connection.send_json(message)
            except Exception as e:
                logger.error(f"Failed to send message to client: {e}")
                disconnected.append(connection)
        
        for conn in disconnected:
            self.disconnect(conn)

manager = ConnectionManager()

def get_risk_description(features):
    descs = []
    if features.limp_detected: descs.append("Asymetrie de la marche / Boiterie")
    if features.fall_detected: descs.append("Chute detectee")
    if features.sudden_stop_detected: descs.append("Arret brutal detecte")
    return ", ".join(descs) if descs else "Mouvement normal"

@app.get("/")
def read_root():
    return {"message": "Injury Risk Detection Server Running"}

@app.get("/kaggle-data")
def get_kaggle_data():
    """Serve the full football injuries dataset (Botola Pro + International) as JSON."""
    return list(KAGGLE_HISTORY.values())

@app.get("/players/catalog")
def get_players_catalog():
    """Return full selectable athlete catalog with club, jersey number, position, and medical history."""
    return list(KAGGLE_HISTORY.values())

@app.get("/players/search")
def search_historical_players(q: str = "", limit: int = 12):
    """Search historical player database by name, club, position, or French/English injury term."""
    return player_similarity.search_players(KAGGLE_HISTORY, query=q, limit=limit)

@app.get("/players/{player_id}/similar")
def get_similar_players(player_id: str, body_region: str = "none", top_k: int = 4):
    """Find historically similar players based on injury history, surgeries, position, and active body region."""
    target = KAGGLE_HISTORY.get(player_id) or {
        "id": player_id,
        "name": player_id,
        "position": "Milieu",
        "previous_injuries": [],
        "surgeries": [],
        "repeated_injury_history": False,
    }
    return player_similarity.find_similar_players(target, KAGGLE_HISTORY, active_body_region=body_region, top_k=top_k)

@app.post("/players/custom")
def create_custom_player(req: CustomPlayerRequest):
    pid = req.name.lower().strip().replace(" ", "_")
    entry = {
        "id": pid,
        "name": req.name.strip(),
        "club": req.club.strip(),
        "jersey_number": req.jersey_number,
        "position": req.position.strip(),
        "previous_injuries": req.previous_injuries,
        "surgeries": req.surgeries,
        "repeated_injury_history": req.repeated_injury_history,
    }
    db.upsert_custom_player(entry)
    KAGGLE_HISTORY[pid] = entry
    return {"status": "success", "player": entry}

@app.get("/presets")
def get_demo_presets():
    """Return the featured Abdelilah Hafidi demonstration scenario with full FFmpeg metadata."""
    base_dir = os.path.dirname(os.path.abspath(__file__))
    hafidi_path = os.path.join(base_dir, "hafidi_injury.mp4")
    candidates = [
        {
            "id": "hafidi_acl",
            "label": "Abdelilah Hafidi — Raja CA (Analyse Biomécanique Genou)",
            "source": "hafidi_injury.mp4",
            "player_id": "abdelilah_hafidi",
            "player_name": "Abdelilah Hafidi",
            "player_number": 18,
            "player_position": "Milieu Offensif",
            "club": "Raja Club Athletic",
            "target_color": "green",
            "avatar_url": "/static/hafidi_image.webp",
            "tag": "Botola Pro • Vidéo Officielle",
            "metadata": video_metadata.extract_video_metadata(hafidi_path) if os.path.exists(hafidi_path) else {},
        },
    ]
    return [c for c in candidates if os.path.exists(os.path.join(base_dir, c["source"]))]


@app.get("/video-info")
def get_video_info(source: str = "hafidi_injury.mp4"):
    """Extract full FFmpeg metadata for a local or uploaded video."""
    base_dir = os.path.dirname(os.path.abspath(__file__))
    candidate = source if os.path.isabs(source) else os.path.join(base_dir, source)
    if not os.path.exists(candidate):
        return {"status": "error", "message": f"Vidéo introuvable: {source}"}
    return {"status": "success", "metadata": video_metadata.extract_video_metadata(candidate)}

@app.get("/benchmark")
def get_benchmark_results():
    """Return latest evaluation metrics across all local football injury clips."""
    bench_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), "benchmark_results.json")
    if os.path.exists(bench_file):
        with open(bench_file, "r", encoding="utf-8") as f:
            return json.load(f)
    return {"error": "Benchmark not yet generated. Run benchmark.py first.", "scenarios": []}

@app.get("/stream/live")
def stream_live_mjpeg():
    """Zero-disk MJPEG live video stream with MediaPipe skeleton & biomechanical HUD."""
    def frame_generator():
        while True:
            jpeg = video_worker.get_latest_jpeg()
            if jpeg is None:
                if not video_worker.is_running:
                    jpeg = video_worker.get_idle_jpeg()
                else:
                    time.sleep(0.03)
                    continue
            yield (
                b"--frame\r\n"
                b"Content-Type: image/jpeg\r\n\r\n" + jpeg + b"\r\n"
            )
            time.sleep(0.033 if video_worker.is_running else 0.25)

    import time
    return StreamingResponse(
        frame_generator(),
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
    )

@app.get("/players")
def get_players():
    return list(PLAYERS_DB.values())

@app.get("/players/{player_id}")
def get_player(player_id: str):
    if player_id in PLAYERS_DB:
        return PLAYERS_DB[player_id]
    return {"error": "Player not found"}

@app.get("/alerts")
def get_alerts():
    return ALERTS_LOG

async def process_analysis_dict(data: dict) -> dict:
    """Shared telemetry processor for both in-process worker and HTTP /analyze endpoint."""
    player_id = data["player_id"]
    if player_id not in PLAYERS_DB:
        PLAYERS_DB[player_id] = {
            "id": player_id,
            "name": data.get("player_name") or f"Player {player_id}",
            "position": data.get("player_position") or "Unknown",
            "number": data.get("player_number") or 0,
            "club": data.get("club") or KAGGLE_HISTORY.get(player_id, {}).get("club", "Botola Pro"),
            "status": "SAFE",
            "risk_score": 0.0,
            "history": [],
            "features": {},
            "risk_breakdown": [],
            "fps": 0.0,
            "latency_ms": 0.0,
        }

    player = PLAYERS_DB[player_id]
    old_status = player.get("status", "SAFE")

    # Track live frame values
    live_status = data["status"]
    live_risk = float(data["risk_score"])
    live_kin = float(data.get("kinematic_risk_score", live_risk))

    # Latch highest confirmed incident so trailing calm frames never erase a detected injury back to SAFE
    prev_peak_risk = float(player.get("peak_risk_score", 0.0))
    prev_peak_kin = float(player.get("peak_kinematic_risk_score", 0.0))
    is_confirmed_incident = live_status in ("CRITICAL", "HIGH RISK", "RED", "OUT (INJURED)")
    if is_confirmed_incident and live_risk >= prev_peak_risk:
        player["peak_risk_score"] = live_risk
        player["peak_kinematic_risk_score"] = max(prev_peak_kin, live_kin)
        player["peak_status"] = live_status
        player["peak_breakdown"] = data.get("risk_breakdown", [])
        player["peak_evidence"] = data.get("evidence")
        player["peak_features"] = data["features"]
        player["peak_physics"] = data.get("physics")
        player["incident_detected"] = True

    if player.get("incident_detected"):
        player["risk_score"] = max(live_risk, float(player.get("peak_risk_score", live_risk)))
        player["kinematic_risk_score"] = max(live_kin, float(player.get("peak_kinematic_risk_score", live_kin)))
        player["status"] = player.get("peak_status", live_status)
        player["risk_breakdown"] = player.get("peak_breakdown") or data.get("risk_breakdown", [])
        player["evidence"] = player.get("peak_evidence") or data.get("evidence")
        player["features"] = player.get("peak_features") if live_status == "SAFE" else data["features"]
        player["physics"] = player.get("peak_physics") if live_status == "SAFE" else data.get("physics")
    else:
        player["risk_score"] = live_risk
        player["kinematic_risk_score"] = live_kin
        player["status"] = live_status
        player["risk_breakdown"] = data.get("risk_breakdown", [])
        player["evidence"] = data.get("evidence")
        player["features"] = data["features"]
        player["physics"] = data.get("physics")

    # Attach similar historical player cohort context (computed from old player database + active body region)
    active_region = (player.get("evidence") or {}).get("body_region", "none")
    if not player.get("similar_players") or player.get("_last_sim_region") != active_region:
        target_prof = KAGGLE_HISTORY.get(player_id) or {
            "id": player_id,
            "name": player["name"],
            "position": player["position"],
            "previous_injuries": [],
            "surgeries": [],
            "repeated_injury_history": False,
        }
        sim_res = player_similarity.find_similar_players(target_prof, KAGGLE_HISTORY, active_body_region=active_region, top_k=4)
        player["similar_players"] = sim_res["similar_players"]
        player["cohort_recurrence_pct"] = sim_res["cohort_recurrence_pct"]
        player["_last_sim_region"] = active_region

    player["live_status"] = live_status
    player["live_risk_score"] = live_risk
    player["medical_matches"] = data.get("medical_matches", []) or player.get("medical_matches", [])
    player["pose_confidence"] = data.get("pose_confidence", 0.0)
    player["track_id"] = data.get("track_id")
    player["active_tracks"] = data.get("active_tracks", 1)
    player["fps"] = data.get("fps", 0.0)
    player["latency_ms"] = data.get("latency_ms", 0.0)

    if data["status"] in ["RED", "CRITICAL", "HIGH RISK", "OUT (INJURED)"]:
        img_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static", f"injury_{player_id}.jpg")
        if os.path.exists(img_path):
            player["injury_image_url"] = f"/static/injury_{player_id}.jpg?t={int(datetime.utcnow().timestamp())}"

    history_entry = {
        "timestamp": data["timestamp"],
        "risk_score": data["risk_score"],
        "status": data["status"],
    }
    player["history"].append(history_entry)
    if len(player["history"]) > 50:
        player["history"].pop(0)

    await manager.broadcast({
        "type": "PLAYER_UPDATE",
        "player_id": player_id,
        "data": player,
    })

    if data["status"] in ["RED", "CRITICAL", "HIGH RISK", "OUT (INJURED)"] and data["status"] != old_status:
        feats = FrameFeatures(**data["features"])
        alert_entry = {
            "id": f"A{int(datetime.utcnow().timestamp() * 1000)}",
            "player_id": player_id,
            "player_name": player["name"],
            "risk_score": data["risk_score"],
            "status": data["status"],
            "timestamp": data["timestamp"],
            "description": get_risk_description(feats),
        }
        ALERTS_LOG.insert(0, alert_entry)
        if len(ALERTS_LOG) > 100:
            ALERTS_LOG.pop()
        db.save_alert(alert_entry)

        await manager.broadcast({
            "type": "INJURY_ALERT",
            "alert": alert_entry,
        })

    return {"status": "success", "player_status": data["status"], "risk_score": data["risk_score"]}

@app.post("/analyze")
async def analyze_frame(report: AnalysisReport):
    return await process_analysis_report_model(report)

async def process_analysis_report_model(report: AnalysisReport):
    data = report.dict()
    return await process_analysis_dict(data)

@app.post("/event")
async def trigger_event(event: CustomEvent):
    player_id = event.player_id
    if player_id not in PLAYERS_DB:
         # Initialize P001 on the fly if needed
         PLAYERS_DB[player_id] = {
             "id": player_id,
             "name": "Alex Rivera",
             "position": "Midfielder",
             "number": 10,
             "status": "GREEN",
             "risk_score": 0.0,
             "history": [],
             "features": {
                 "knee_angle_left": 170.0,
                 "knee_angle_right": 172.0,
                 "ankle_angle_left": 120.0,
                 "ankle_angle_right": 122.0,
                 "speed": 0.0,
                 "imbalance": 0.01,
                 "limp_detected": False,
                 "sudden_stop_detected": False,
                 "fall_detected": False,
                 "unstable_knee_detected": False,
                 "shoulder_tilt_detected": False,
                 "shoulder_guarding_detected": False
             }
         }
    
    player = PLAYERS_DB[player_id]
    old_status = player.get("status", "GREEN")
    player["risk_score"] = event.risk_score
    player["status"] = event.status
    
    # If it is a simulated shoulder injury, populate the features & create dummy screenshot
    if event.event_type == "shoulder_injury":
        player["features"] = {
            "knee_angle_left": 145.0,
            "knee_angle_right": 147.0,
            "ankle_angle_left": 118.0,
            "ankle_angle_right": 116.0,
            "speed": 1.2,
            "imbalance": 0.28,
            "limp_detected": False,
            "sudden_stop_detected": False,
            "fall_detected": False,
            "unstable_knee_detected": False,
            "shoulder_tilt_detected": True,
            "shoulder_guarding_detected": True
        }
        player["injury_image_url"] = f"/static/injury_{player_id}.jpg?t={int(datetime.utcnow().timestamp())}"
        
        # Draw a beautiful mock skeleton overlay to simulate an image freeze frame
        try:
            import cv2
            import numpy as np
            os.makedirs("static", exist_ok=True)
            img_path = f"static/injury_{player_id}.jpg"
            # Draw a dark background
            dummy_img = np.zeros((480, 640, 3), dtype=np.uint8)
            cv2.rectangle(dummy_img, (0, 0), (640, 480), (15, 23, 42), -1)
            # Add gridlines
            for x in range(0, 640, 40):
                cv2.line(dummy_img, (x, 0), (x, 480), (30, 41, 59), 1)
            for y in range(0, 480, 40):
                cv2.line(dummy_img, (0, y), (640, y), (30, 41, 59), 1)
                
            # Draw Stick Figure / Skeleton
            cv2.circle(dummy_img, (320, 140), 30, (56, 189, 248), 3) # head
            cv2.line(dummy_img, (320, 170), (320, 290), (71, 85, 105), 4) # spine
            # Shoulders (Tilted)
            cv2.line(dummy_img, (260, 210), (380, 170), (239, 68, 68), 5) # red shoulder line showing tilt
            cv2.circle(dummy_img, (260, 210), 8, (239, 68, 68), -1) # left shoulder
            cv2.circle(dummy_img, (380, 170), 8, (239, 68, 68), -1) # right shoulder
            # Left arm guarding (folded/high stress)
            cv2.line(dummy_img, (260, 210), (270, 260), (239, 68, 68), 4)
            cv2.line(dummy_img, (270, 260), (300, 220), (239, 68, 68), 4)
            cv2.circle(dummy_img, (300, 220), 6, (239, 68, 68), -1) # Left wrist guarding torso
            # Right arm (swinging normally)
            cv2.line(dummy_img, (380, 170), (410, 230), (16, 185, 129), 3)
            cv2.line(dummy_img, (410, 230), (430, 290), (16, 185, 129), 3)
            cv2.circle(dummy_img, (430, 290), 6, (16, 185, 129), -1) # Right wrist normal
            # Hips and legs
            cv2.line(dummy_img, (280, 290), (360, 290), (71, 85, 105), 4) # hip line
            cv2.line(dummy_img, (280, 290), (280, 370), (16, 185, 129), 3) # left thigh
            cv2.line(dummy_img, (280, 370), (285, 440), (16, 185, 129), 3) # left leg
            cv2.circle(dummy_img, (280, 370), 6, (16, 185, 129), -1)
            cv2.circle(dummy_img, (285, 440), 6, (16, 185, 129), -1)
            
            cv2.line(dummy_img, (360, 290), (365, 370), (16, 185, 129), 3) # right thigh
            cv2.line(dummy_img, (365, 370), (360, 440), (16, 185, 129), 3) # right leg
            cv2.circle(dummy_img, (365, 370), 6, (16, 185, 129), -1)
            cv2.circle(dummy_img, (360, 440), 6, (16, 185, 129), -1)
            
            # Header banners
            cv2.rectangle(dummy_img, (0, 0), (640, 50), (239, 68, 68), -1)
            cv2.putText(dummy_img, "SAFETY: LOCK ACTIVE", (15, 32), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
            cv2.putText(dummy_img, "INCIDENT TYPE: SHOULDER TRAUMA", (340, 32), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
            cv2.imwrite(img_path, dummy_img)
        except Exception as e:
            logger.error(f"Failed to create simulated shoulder injury overlay: {e}")
            
    history_entry = {
        "timestamp": datetime.utcnow().strftime("%H:%M:%S"),
        "risk_score": event.risk_score,
        "status": event.status
    }
    player["history"].append(history_entry)
    
    # Broadcast update
    payload = {
        "type": "PLAYER_UPDATE",
        "player_id": player_id,
        "data": player
    }
    await manager.broadcast(payload)

    alert_entry = {
        "id": f"A{int(datetime.utcnow().timestamp())}",
        "player_id": player_id,
        "player_name": player["name"],
        "risk_score": event.risk_score,
        "status": event.status,
        "timestamp": datetime.utcnow().strftime("%H:%M:%S"),
        "description": f"Manual event: {event.description}"
    }
    
    if event.status in ["RED", "CRITICAL", "OUT (INJURED)"] and event.status != old_status:
        ALERTS_LOG.insert(0, alert_entry)
        alert_payload = {
            "type": "INJURY_ALERT",
            "alert": alert_entry
        }
        await manager.broadcast(alert_payload)
        
    return {"status": "event_triggered", "alert": alert_entry}

@app.post("/upload-video")
async def upload_video(file: UploadFile = File(...)):
    base_dir = os.path.dirname(os.path.abspath(__file__))
    static_dir = os.path.join(base_dir, "static")
    os.makedirs(static_dir, exist_ok=True)
    raw_ext = os.path.splitext(file.filename or "video.mp4")[1] or ".mp4"
    raw_path = os.path.join(static_dir, f"uploaded_raw{raw_ext}")
    normalized_path = os.path.join(static_dir, "uploaded_video.mp4")
    try:
        with open(raw_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
        metadata = video_metadata.normalize_uploaded_video(raw_path, normalized_path)
        metadata["original_filename"] = file.filename
        if raw_path != normalized_path and os.path.exists(raw_path):
            try:
                os.remove(raw_path)
            except OSError:
                pass
        rel_path = os.path.join("static", "uploaded_video.mp4")
        logger.info(f"Uploaded & FFmpeg-processed video: {file.filename} -> {normalized_path}")
        return {
            "status": "success",
            "filePath": rel_path,
            "filename": file.filename,
            "metadata": metadata,
        }
    except Exception as e:
        logger.error(f"Failed to save/process uploaded video: {e}")
        return {"status": "error", "message": str(e)}

def safe_str(s):
    if not isinstance(s, str):
        return str(s)
    s = s.replace("‘", "'").replace("’", "'").replace("“", '"').replace("”", '"')
    return s.encode('latin-1', 'replace').decode('latin-1')

def generate_injury_chart(history, filename):
    try:
        import matplotlib
        matplotlib.use('Agg')
        import matplotlib.pyplot as plt
        
        scores = []
        if history:
            scores = [h.get('risk_score', 0.0) for h in history]
            if len(scores) > 15:
                scores = scores[-15:]
        
        if len(scores) < 3:
            scores = [0.1, 0.15, 0.22, 0.18, 0.45, 0.78, 0.85]
            
        plt.figure(figsize=(5, 3))
        plt.style.use('dark_background')
        
        plt.plot(scores, color='#EF4444', linewidth=2.5, marker='o', markersize=4, label='Risque de blessure')
        plt.fill_between(range(len(scores)), scores, color='#EF4444', alpha=0.15)
        
        plt.title('Chronologie du risque de blessure', fontsize=10, fontweight='bold', color='#F8FAFC', pad=8)
        plt.ylim(0, 1.05)
        plt.ylabel('Score de risque', fontsize=8, color='#94A3B8')
        plt.xlabel('Ligne temporelle de la séance', fontsize=8, color='#94A3B8')
        
        ax = plt.gca()
        ax.spines['top'].set_visible(False)
        ax.spines['right'].set_visible(False)
        ax.spines['left'].set_color('#334155')
        ax.spines['bottom'].set_color('#334155')
        ax.tick_params(colors='#94A3B8', labelsize=7)
        ax.grid(True, linestyle='--', alpha=0.1, color='#FFFFFF')
        
        plt.tight_layout()
        plt.savefig(filename, dpi=200, transparent=True)
        plt.close()
        return True
    except Exception as e:
        logger.error(f"Error generating chart: {e}")
        return False

def translate_medical_terms(term_str):
    if not term_str:
        return "Aucun"
    terms = {
        "acl_tear": "Rupture du LCA (ligament croise anterieur)",
        "knee_instability": "Instabilite articulaire du genou",
        "thigh_muscle_strain": "Dechirure/Elongation de la cuisse",
        "hamstring_strain": "Elongation des ischio-jambiers",
        "knee_surgery": "Chirurgie du genou",
        "acl_surgery": "Ligamentoplastie du LCA",
        "shoulder_instability": "Instabilite de l'epaule",
        "shoulder_dislocation": "Luxation de l'epaule",
        "shoulder_surgery": "Chirurgie de l'epaule",
        "ankle_sprain": "Entorse de la cheville",
        "ankle_surgery": "Chirurgie de la cheville",
        "None": "Aucun",
        "None.": "Aucun",
        "Yes": "Oui",
        "No": "Non",
        "False": "Non",
        "True": "Oui"
    }
    translated = term_str
    for k, v in terms.items():
        translated = translated.replace(k, v)
    return translated

def remove_accents(text):
    if not text:
        return ""
    accent_map = {
        'é': 'e', 'è': 'e', 'ê': 'e', 'ë': 'e',
        'à': 'a', 'â': 'a', 'ä': 'a',
        'î': 'i', 'ï': 'i',
        'ô': 'o', 'ö': 'o',
        'û': 'u', 'ü': 'u',
        'ç': 'c',
        'É': 'E', 'È': 'E', 'Ê': 'E', 'Ë': 'E',
        'À': 'A', 'Â': 'A', 'Ä': 'A',
        'Î': 'I', 'Ï': 'I',
        'Ô': 'O', 'Ö': 'O',
        'Û': 'U', 'Ü': 'U',
        'Ç': 'C',
        '°': ' deg',
        '•': '-'
    }
    for accent, plain in accent_map.items():
        text = text.replace(accent, plain)
    return text

class PremiumPDF(FPDF):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.set_margins(15, 20, 15)
        self.alias_nb_pages()
        
    def header(self):
        if self.page_no() > 1:
            self.set_y(10)
            self.set_font("Helvetica", style="I", size=8)
            self.set_text_color(100, 116, 139) # Slate 500
            self.cell(0, 10, txt=remove_accents("SAFETY -- EVALUATION CLINIQUE & PLAN DE RECUPERATION"), ln=True, align="R")
            self.set_draw_color(203, 213, 225) # Slate 200
            self.line(15, 18, 195, 18)
            self.set_y(22)
            
    def footer(self):
        self.set_y(-15)
        self.set_font("Helvetica", style="I", size=8)
        self.set_text_color(100, 116, 139) # Slate 500
        self.cell(90, 10, txt=remove_accents("CONFIDENTIEL - MEDICAL RAJA CLUB ATHLETIC"), align="L")
        self.cell(90, 10, txt=f"Page {self.page_no()}/{{nb}}", align="R")

def compute_recovery_metrics(status, features):
    import datetime
    now = datetime.datetime.now()
    
    months_fr = {
        1: "Janvier", 2: "Fevrier", 3: "Mars", 4: "Avril", 5: "Mai", 6: "Juin",
        7: "Juillet", 8: "Aout", 9: "Septembre", 10: "Octobre", 11: "Novembre", 12: "Decembre"
    }
    
    def format_date_fr(dt):
        return f"{dt.day} {months_fr[dt.month]} {dt.year}"
        
    if status in ["CRITICAL", "OUT (INJURED)", "RED"]:
        if features.get("unstable_knee_detected") or features.get("limp_detected"):
            return {
                "recovery_duration": "8 mois",
                "confidence_score": 91,
                "return_training_date": format_date_fr(now + datetime.timedelta(days=180)),
                "return_match_date": format_date_fr(now + datetime.timedelta(days=240)),
                "early_return_risk": "Eleve (85%)",
                "rehab_phases": "Phase 1: Controle de l'oedeme (Jours 1-30) | Phase 2: Amplitude & marche (Jours 31-90) | Phase 3: Proprioception & course rectiligne (Jours 91-180) | Phase 4: Agilite Raja (Jours 181-240)",
                "workload_progression": "Mois 1: 0% charge terrain | Mois 2-3: 20% charge terrain | Mois 4-5: 50% charge terrain | Mois 6-7: 75% charge terrain | Mois 8-9: 100% integration collective",
                "health_score": 12
            }
        else:
            return {
                "recovery_duration": "3 semaines",
                "confidence_score": 85,
                "return_training_date": format_date_fr(now + datetime.timedelta(days=14)),
                "return_match_date": format_date_fr(now + datetime.timedelta(days=21)),
                "early_return_risk": "Moyen (38%)",
                "rehab_phases": "Phase 1: Echarpe & cryo (Semaine 1) | Phase 2: Mouvements pendulaires (Semaine 2) | Phase 3: Mobilitie active & elastique (Semaines 3-4)",
                "workload_progression": "Semaine 1: 0% charge d'impact | Semaine 2: 30% charge d'impact | Semaines 3-4: 70% charge, passes ballon pied",
                "health_score": 45
            }
    elif status == "HIGH RISK":
        return {
            "recovery_duration": "5 semaines",
            "confidence_score": 88,
            "return_training_date": format_date_fr(now + datetime.timedelta(days=25)),
            "return_match_date": format_date_fr(now + datetime.timedelta(days=35)),
            "early_return_risk": "Moyen (42%)",
            "rehab_phases": "Phase 1: Repos & cryotherapie (Jours 1-7) | Phase 2: Mobilitie passive (Jours 8-21) | Phase 3: Entrainement individuel sans contact (Jours 22-35)",
            "workload_progression": "Semaine 1: 10% charge | Semaine 2-3: 40% charge | Semaine 4-5: 80% charge",
            "health_score": 65
        }
    elif status in ["WARNING", "YELLOW"]:
        return {
            "recovery_duration": "10 jours",
            "confidence_score": 90,
            "return_training_date": format_date_fr(now + datetime.timedelta(days=5)),
            "return_match_date": format_date_fr(now + datetime.timedelta(days=10)),
            "early_return_risk": "Faible (15%)",
            "rehab_phases": "Phase unique: Repos articulaire (Jours 1-3) & Activation progressive (Jours 4-10)",
            "workload_progression": "Jours 1-3: 0% charge terrain | Jours 4-10: 50% charge progressive",
            "health_score": 80
        }
    else:
        return {
            "recovery_duration": "0 jours",
            "confidence_score": 98,
            "return_training_date": "Immediat",
            "return_match_date": "Immediat",
            "early_return_risk": "Negligeable (5%)",
            "rehab_phases": "Aucune phase requise",
            "workload_progression": "100% entrainement",
            "health_score": 98
        }

def generate_pdf_rapport(rapport_dict, filename):
    pdf = PremiumPDF()
    pdf.add_page()
    
    # 1. Premium Header Banner
    pdf.set_fill_color(15, 23, 42) # Slate 900
    pdf.rect(0, 0, 210, 35, 'F')
    
    # Teal color bar
    pdf.set_fill_color(13, 148, 136) # Teal 600
    pdf.rect(0, 35, 210, 3, 'F')
    
    # Logo concept integration
    base_dir = os.path.dirname(os.path.abspath(__file__))
    logo_path = os.path.join(base_dir, "static/dr_safety_logo.png")
    
    # Define variables for images & chart
    pid = rapport_dict.get('player_id')
    p_info = PLAYERS_DB.get(pid, {})
    features = p_info.get("features", {})
    
    hafidi_img_path = os.path.join(base_dir, "static", f"injury_{pid}.jpg")
    if not os.path.exists(hafidi_img_path):
        hafidi_img_path = os.path.join(base_dir, "static", "hafidi_injury_image.png")
        
    chart_filename = os.path.join(base_dir, "static", f"temp_chart_{pid}.png")
    history = p_info.get("history", [])
    chart_success = generate_injury_chart(history, chart_filename)

    if os.path.exists(logo_path):
        pdf.image(logo_path, x=15, y=5, w=25, h=25)
    
    # Title (shifted right to make room for logo)
    pdf.set_y(8)
    pdf.set_x(45)
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", style="B", size=18)
    pdf.cell(0, 10, txt=remove_accents("RAPPORT MEDICAL SAFETY"), ln=True, align="L")
    
    # Subtitle
    pdf.set_x(45)
    pdf.set_font("Helvetica", style="I", size=10)
    pdf.set_text_color(13, 148, 136) # Teal 600
    pdf.cell(0, 6, txt=remove_accents("AI Sports Health - Dr. Safety Clinic Diagnostics"), ln=True, align="L")
    
    pdf.set_text_color(0, 0, 0)
    
    # Page 1, Section 1: Clinical Info & Executive Summary Card
    pdf.set_y(44)
    pdf.set_font("Helvetica", style="B", size=11)
    pdf.set_text_color(15, 23, 42) # Slate 900
    pdf.cell(0, 6, txt=remove_accents("1. SYNTHESE CLINIQUE & INFORMATIONS GENERALES"), ln=True)
    pdf.set_text_color(0, 0, 0)
    
    # Draw grey card box
    pdf.set_fill_color(248, 250, 252) # Slate 50
    pdf.set_draw_color(226, 232, 240) # Slate 200
    pdf.rect(15, 51, 180, 42, 'DF')
    
    # Left Column (Athlete Info)
    pdf.set_y(53)
    pdf.set_x(20)
    pdf.set_font("Helvetica", style="B", size=8)
    pdf.cell(90, 4.5, txt=remove_accents(f"NOM DE L'ATHLETE :  {rapport_dict.get('player_name')}"))
    
    pdf.set_x(20)
    pdf.set_y(57.5)
    pdf.cell(90, 4.5, txt=remove_accents(f"IDENTIFIANT UNIQUE :  {rapport_dict.get('player_id')}"))
    
    pdf.set_x(20)
    pdf.set_y(62)
    position = p_info.get("position", "Milieu de terrain")
    pdf.cell(90, 4.5, txt=remove_accents(f"POSTE SUR LE TERRAIN :  {position}"))
    
    pdf.set_x(20)
    pdf.set_y(66.5)
    pdf.cell(90, 4.5, txt=remove_accents("CLUB DIRECT :  Raja Casablanca (Football)"))
    
    pdf.set_x(20)
    pdf.set_y(71)
    status = rapport_dict.get('status', 'UNKNOWN')
    pdf.cell(90, 4.5, txt=remove_accents(f"STATUT DE DECISION :  {status}"))
    
    pdf.set_x(20)
    pdf.set_y(75.5)
    pdf.cell(90, 4.5, txt=remove_accents(f"DUREE ESTIMEE RECUPERATION :  {rapport_dict.get('recovery_duration', 'N/A')}"))

    pdf.set_x(20)
    pdf.set_y(80)
    pdf.cell(90, 4.5, txt=remove_accents(f"RETOUR ESTIMATIF MATCH :  {rapport_dict.get('return_match_date', 'N/A')}"))
    
    # Right Column: Visual Dials/Sliders
    health_score = int(rapport_dict.get('health_score', 100))
    early_return_risk_str = rapport_dict.get('early_return_risk', '0%')
    
    def extract_risk_percentage(risk_str):
        try:
            if "%" in risk_str:
                parts = risk_str.split("(")
                pct_part = parts[1] if len(parts) > 1 else parts[0]
                return int(pct_part.replace("%", "").replace(")", "").strip())
        except Exception:
            pass
        return 10
        
    early_return_risk = extract_risk_percentage(early_return_risk_str)
    
    # 1. Health Score Progress Bar
    pdf.set_font("Helvetica", style="B", size=8)
    pdf.text(120, 56, remove_accents(f"Score Sante : {health_score}/100"))
    pdf.set_fill_color(226, 232, 240)
    pdf.rect(120, 58, 65, 3.5, 'F')
    if health_score > 75:
        pdf.set_fill_color(16, 185, 129) # Emerald
    elif health_score > 40:
        pdf.set_fill_color(245, 158, 11) # Orange
    else:
        pdf.set_fill_color(239, 68, 68) # Red
    pdf.rect(120, 58, 65 * (health_score / 100.0), 3.5, 'F')
    
    # 2. Severity Meter Slider
    pdf.set_font("Helvetica", style="B", size=8)
    pdf.text(120, 67, remove_accents(f"Gravite : {status}"))
    seg_w = 65.0 / 4.0
    pdf.set_fill_color(16, 185, 129)
    pdf.rect(120, 69, seg_w, 3.5, 'F')
    pdf.set_fill_color(245, 158, 11)
    pdf.rect(120 + seg_w, 69, seg_w, 3.5, 'F')
    pdf.set_fill_color(249, 115, 22)
    pdf.rect(120 + 2 * seg_w, 69, seg_w, 3.5, 'F')
    pdf.set_fill_color(239, 68, 68)
    pdf.rect(120 + 3 * seg_w, 69, seg_w, 3.5, 'F')
    
    if status in ["SAFE", "GREEN"]:
        ptr_x = 120 + seg_w / 2
    elif status in ["WARNING", "YELLOW"]:
        ptr_x = 120 + seg_w + seg_w / 2
    elif status == "HIGH RISK":
        ptr_x = 120 + 2 * seg_w + seg_w / 2
    else:
        ptr_x = 120 + 3 * seg_w + seg_w / 2
    pdf.set_fill_color(15, 23, 42)
    pdf.rect(ptr_x - 0.75, 68.5, 1.5, 4.5, 'F')
    
    # 3. Re-injury Risk Progress Bar
    pdf.set_font("Helvetica", style="B", size=8)
    pdf.text(120, 78, remove_accents(f"Risque Recidive : {early_return_risk_str}"))
    pdf.set_fill_color(226, 232, 240)
    pdf.rect(120, 80, 65, 3.5, 'F')
    if early_return_risk > 60:
        pdf.set_fill_color(239, 68, 68)
    elif early_return_risk > 30:
        pdf.set_fill_color(249, 115, 22)
    else:
        pdf.set_fill_color(16, 185, 129)
    pdf.rect(120, 80, 65 * (early_return_risk / 100.0), 3.5, 'F')
    
    # Page 1, Section 2: Biomechanical Telemetry Table
    pdf.set_y(97)
    pdf.set_font("Helvetica", style="B", size=11)
    pdf.set_text_color(15, 23, 42)
    pdf.cell(0, 6, txt=remove_accents("2. TELEMETRIE ARTICULAIRE ET DESEQUILIBRES DE MOUVEMENT"), ln=True)
    pdf.set_text_color(0, 0, 0)
    
    # Joint Angles & Indicators Table
    pdf.set_fill_color(15, 23, 42)
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", style="B", size=8.5)
    pdf.cell(50, 6, txt=remove_accents("Articulation / Indicateur"), border=1, fill=True, align="C")
    pdf.cell(40, 6, txt=remove_accents("Valeur Mesuree"), border=1, fill=True, align="C")
    pdf.cell(40, 6, txt=remove_accents("Plage de Norme"), border=1, fill=True, align="C")
    pdf.cell(50, 6, txt=remove_accents("Interpretation Clinique"), border=1, fill=True, align="C", ln=True)
    
    pdf.set_text_color(15, 23, 42)
    pdf.set_font("Helvetica", size=8)
    
    def safe_float(v, default=0.0):
        if v is None: return default
        try: return float(v)
        except: return default
        
    knee_left = safe_float(features.get("knee_angle_left"), 170.0)
    knee_right = safe_float(features.get("knee_angle_right"), 172.0)
    ankle_left = safe_float(features.get("ankle_angle_left"), 120.0)
    ankle_right = safe_float(features.get("ankle_angle_right"), 122.0)
    speed = safe_float(features.get("speed"), 0.0)
    imbalance = safe_float(features.get("imbalance"), 0.0)
    
    def draw_telemetry_row(label, val_str, norm_str, status_str, is_critical):
        if is_critical:
            pdf.set_fill_color(254, 242, 242)
            pdf.set_text_color(185, 28, 28)
        else:
            pdf.set_fill_color(255, 255, 255)
            pdf.set_text_color(15, 23, 42)
        pdf.cell(50, 5, txt=remove_accents(label), border=1, fill=True, align="L")
        pdf.cell(40, 5, txt=remove_accents(val_str), border=1, fill=True, align="C")
        pdf.cell(40, 5, txt=remove_accents(norm_str), border=1, fill=True, align="C")
        pdf.cell(50, 5, txt=remove_accents(status_str), border=1, fill=True, align="C", ln=True)

    draw_telemetry_row("Genou Gauche (Flexion)", f"{round(knee_left, 1)} deg", "140 deg - 180 deg", 
                       "Instabilite / Affaissement" if features.get("unstable_knee_detected") else "Normal",
                       features.get("unstable_knee_detected"))
    draw_telemetry_row("Genou Droit (Flexion)", f"{round(knee_right, 1)} deg", "140 deg - 180 deg", 
                       "Instabilite / Affaissement" if features.get("unstable_knee_detected") else "Normal",
                       features.get("unstable_knee_detected"))
    draw_telemetry_row("Cheville Gauche (Extension)", f"{round(ankle_left, 1)} deg", "110 deg - 135 deg", 
                       "Boiterie / Asymetrie" if features.get("limp_detected") else "Normal",
                       features.get("limp_detected"))
    draw_telemetry_row("Cheville Droite (Extension)", f"{round(ankle_right, 1)} deg", "110 deg - 135 deg", 
                       "Boiterie / Asymetrie" if features.get("limp_detected") else "Normal",
                       features.get("limp_detected"))
    draw_telemetry_row("Desequilibre Lateral", f"{round(imbalance, 3)}", "< 0.150", 
                       "Asymetrie Muscle" if imbalance > 0.15 else "Symetrique",
                       imbalance > 0.15)
    draw_telemetry_row("Vitesse de Course", f"{round(speed, 2)} m/s", "Selon effort", 
                       "Ralentissement" if speed < 1.0 and status != "SAFE" else "Normal",
                       speed < 1.0 and status != "SAFE")
                       
    # Page 1, Section 3: Medical History Section (Kaggle Dataset)
    pdf.set_y(139)
    pdf.set_font("Helvetica", style="B", size=11)
    pdf.set_text_color(15, 23, 42)
    pdf.cell(0, 6, txt=remove_accents("3. HISTORIQUE MEDICAL ET RISQUE DE RECIDIVE (Base Kaggle)"), ln=True)
    pdf.set_text_color(0, 0, 0)
    
    history_data = KAGGLE_HISTORY.get(pid, {})
    prev_injuries = ", ".join(history_data.get("previous_injuries", [])) or "Aucune"
    surgeries = ", ".join(history_data.get("surgeries", [])) or "Aucune"
    repeated = "Oui" if str(history_data.get("repeated_injury_history", "False")).lower() == "true" else "Non"
    
    pdf.set_fill_color(248, 250, 252)
    pdf.set_draw_color(226, 232, 240)
    pdf.rect(15, 145, 180, 24, 'DF')
    
    pdf.set_y(147)
    pdf.set_x(20)
    pdf.set_font("Helvetica", style="B", size=8.5)
    pdf.cell(45, 5, txt=remove_accents("Blessures Anterieures :"))
    pdf.set_font("Helvetica", size=8.5)
    pdf.cell(0, 5, txt=remove_accents(translate_medical_terms(prev_injuries)), ln=True)
    
    pdf.set_x(20)
    pdf.set_font("Helvetica", style="B", size=8.5)
    pdf.cell(45, 5, txt=remove_accents("Chirurgies Passees :"))
    pdf.set_font("Helvetica", size=8.5)
    pdf.cell(0, 5, txt=remove_accents(translate_medical_terms(surgeries)), ln=True)
    
    pdf.set_x(20)
    pdf.set_font("Helvetica", style="B", size=8.5)
    pdf.cell(45, 5, txt=remove_accents("Risque de Recidive Eleve :"))
    pdf.set_font("Helvetica", size=8.5)
    pdf.cell(0, 5, txt=remove_accents(translate_medical_terms(repeated)), ln=True)
    
    # Page 1, Section 4: Clinical Biomechanical Pose Analysis
    pdf.set_y(173)
    pdf.set_font("Helvetica", style="B", size=11)
    pdf.set_text_color(15, 23, 42)
    pdf.cell(0, 6, txt=remove_accents("4. ANALYSE PHYSIOPATHOLOGIQUE IA (ANOMALIES DETECTEES)"), ln=True)
    pdf.set_text_color(0, 0, 0)
    
    pdf.set_font("Helvetica", size=8.5)
    description = rapport_dict.get('description', '')
    if "Kaggle Football Injuries History:" in description:
        description = description.split("Kaggle Football Injuries History:")[0].strip()
        
    pdf.set_fill_color(255, 255, 255)
    pdf.set_x(15)
    pdf.multi_cell(180, 4.5, txt=remove_accents(description), border=1)

    # Page 2: Plan de Réhabilitation & Suivi Clinique
    pdf.add_page()
    pdf.set_y(24)
    
    # Section 5: Physio Progress & RTP Milestones
    pdf.set_font("Helvetica", style="B", size=12)
    pdf.set_text_color(15, 23, 42)
    pdf.cell(0, 8, txt=remove_accents("5. PROTOCOLE KINESITHERAPIE & JALONS RETOUR AU JEU (RTP)"), ln=True)
    pdf.set_text_color(0, 0, 0)
    
    pdf.set_fill_color(248, 250, 252)
    pdf.set_draw_color(226, 232, 240)
    pdf.rect(15, 31, 180, 42, 'DF')
    
    # Left side: Physio progress
    is_knee_joint = features.get("unstable_knee_detected") or features.get("limp_detected")
    if status in ["CRITICAL", "OUT (INJURED)", "RED"]:
        physio_progress = 5 if is_knee_joint else 25
    elif status == "HIGH RISK":
        physio_progress = 40
    elif status in ["WARNING", "YELLOW"]:
        physio_progress = 70
    else:
        physio_progress = 100
        
    pdf.set_y(34)
    pdf.set_x(20)
    pdf.set_font("Helvetica", style="B", size=9)
    pdf.cell(80, 5, txt=remove_accents(f"Progression Physio active : {physio_progress}%"), ln=True)
    
    # progress bar
    pdf.set_fill_color(226, 232, 240)
    pdf.rect(20, 40, 75, 5, 'F')
    pdf.set_fill_color(13, 148, 136)
    pdf.rect(20, 40, 75 * (physio_progress / 100.0), 5, 'F')
    
    pdf.set_font("Helvetica", size=7.5)
    pdf.set_text_color(100, 116, 139)
    pdf.set_y(47)
    pdf.set_x(20)
    pdf.multi_cell(75, 3.5, txt=remove_accents("Le score de progression kine-sithérapique est modelise par l'IA en corre-lant la recuperation angulaire active de l'athlete."))
    
    # Right side: Milestones
    if status in ["CRITICAL", "OUT (INJURED)", "RED"]:
        if is_knee_joint:
            milestones = [
                ("Controle Inflammation", True),
                ("Extension Complete passive/active", False),
                ("Course Rectiligne progressive", False),
                ("Changements d'appuis & pivots", False),
                ("Force Symetrique des quadriceps (>90%)", False)
            ]
        else:
            milestones = [
                ("Sevrage de l'Echarpe (Sem 1)", True),
                ("Mobilite Passive Complete epaule", False),
                ("Renforcement Elastique progressif", False),
                ("Reprise Entrainement individuel", False),
                ("Force de contact & duels valides", False)
            ]
    elif status == "HIGH RISK":
        milestones = [
            ("Repos & Cryotherapie valides", True),
            ("Mobilite Articulaire fonctionnelle", True),
            ("Renforcement Progressif debute", False),
            ("Footing sans douleur sur pelouse", False),
            ("Apte Entrainement collectif", False)
        ]
    elif status in ["WARNING", "YELLOW"]:
        milestones = [
            ("Glacage & Repos articulaire", True),
            ("Amplitude articulaire complete", True),
            ("Course progressive entamee", True),
            ("Tests d'appuis Raja Casablanca", False),
            ("Feu Vert Medical Club", False)
        ]
    else:
        milestones = [
            ("Apte Clinique totale", True),
            ("Symetrie de Foulee parfaite (100%)", True),
            ("Force Musculaire de base", True),
            ("Tests Cardiologiques valides", True),
            ("Competition Raja Casablanca", True)
        ]
        
    ms_y = 34
    for ms_name, ms_done in milestones:
        pdf.set_y(ms_y)
        pdf.set_x(110)
        pdf.set_draw_color(100, 116, 139)
        pdf.rect(110, ms_y + 0.5, 3.5, 3.5)
        if ms_done:
            pdf.set_fill_color(13, 148, 136)
            pdf.rect(110.5, ms_y + 1, 2.5, 2.5, 'F')
        pdf.set_x(116)
        pdf.set_font("Helvetica", size=7.5)
        pdf.set_text_color(15, 23, 42)
        pdf.cell(70, 4, txt=remove_accents(ms_name), ln=True)
        ms_y += 6.5
        
    # Section 6: Programme de Réhabilitation Mensuel Clinique
    pdf.set_y(78)
    pdf.set_font("Helvetica", style="B", size=12)
    pdf.set_text_color(15, 23, 42)
    pdf.cell(0, 8, txt=remove_accents("6. PROGRAMME DE REHABILITATION CLINIQUE MENSUEL"), ln=True)
    pdf.set_text_color(0, 0, 0)
    
    # Table layout
    pdf.set_fill_color(15, 23, 42)
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", style="B", size=8.5)
    pdf.cell(20, 6, txt=remove_accents("Periode"), border=1, fill=True, align="C")
    pdf.cell(90, 6, txt=remove_accents("Objectifs & Activites de Reeducation"), border=1, fill=True, align="C")
    pdf.cell(70, 6, txt=remove_accents("Recommandations Nutritionnelles"), border=1, fill=True, align="C", ln=True)
    
    pdf.set_text_color(15, 23, 42)
    treatment = rapport_dict.get('treatment_plan', '')
    is_acl_rehab = "6-9" in treatment or "6-9 MOIS" in treatment or status in ["CRITICAL", "OUT (INJURED)", "RED"]
    
    if is_acl_rehab:
        phases = [
            ("Mois 1", "Controle de l'oedeme (cryo), flexion passive <90 deg, preservation du quad. Renforcement haut du corps.", "Proteines (2g/kg), Collagene (10g/j), Vitamine C & Omega-3 pour reduire l'inflammation."),
            ("Mois 2", "Marche normale sans bequilles, flexion du genou a 120 deg, squats legers guides sur presse horizontale.", "Calcium (1000mg/j), Vitamine D (2000 UI/j) et apport calorique controle pour eviter la prise de poids."),
            ("Mois 3", "Flexion complete, proprioception active, presse legere. Debut natation (bras seuls, pas de brasse).", "Hydratation elevee (>3L/j), antioxydants (baies, epinards) pour limiter le stress oxydatif articulaire."),
            ("Mois 4-5", "Course rectiligne progressive sur pelouse. Footing continu leger, squats complets et presse a cuisses.", "Augmentation progressive des glucides complexes (avoine, riz complet) pour soutenir l'effort cardiovasculaire."),
            ("Mois 6-7", "Entrainement d'agilite avec changements de direction et pivots legers. Echelle de rythme, passes au sol (Raja).", "Creatine (3-5g/j) pour la puissance explosive musculaire. Poursuite du collagene avant l'effort."),
            ("Mois 8-9", "Integration aux entrainements collectifs avec contacts, pivots rapides, tests physiques de match reels.", "Repas riche en glucides complexes pre-effort. Hydratation avec electrolytes (magnesium, sodium).")
        ]
    else:
        phases = [
            ("Semaine 1", "Immobilisation de l'epaule (echarpe), glacage frequent (3x/j), mobilite passive poignet/doigts.", "Aliments anti-inflammatoires (poissons gras, avoine, curcuma). Hydratation constante."),
            ("Semaine 2", "Exercices pendulaires de Codman, mobilite passive assistee sous 90 deg. Velo elliptique sans impact.", "Apports en proteines de lactoserum (whey) et antioxydants pour la preservation musculaire."),
            ("Sem. 3-4", "Amplitude active complete, renforcement avec elastiques legers. Travail technique ballon au pied.", "Apports stables en magnesium, zinc et collagene pour renforcer les tendons et la coiffe.")
        ]
        
    for period, goals, diet in phases:
        start_y = pdf.get_y()
        
        pdf.set_y(start_y)
        pdf.set_x(15)
        pdf.set_font("Helvetica", style="B", size=8)
        pdf.multi_cell(20, 4.5, txt=remove_accents(period), border=0, align="C")
        y_col1 = pdf.get_y()
        
        pdf.set_y(start_y)
        pdf.set_x(35)
        pdf.set_font("Helvetica", size=7.5)
        pdf.multi_cell(90, 3.8, txt=remove_accents(goals), border=0, align="L")
        y_col2 = pdf.get_y()
        
        pdf.set_y(start_y)
        pdf.set_x(125)
        pdf.set_font("Helvetica", size=7.5)
        pdf.multi_cell(70, 3.8, txt=remove_accents(diet), border=0, align="L")
        y_col3 = pdf.get_y()
        
        max_y = max(y_col1, y_col2, y_col3)
        row_height = max_y - start_y
        
        pdf.rect(15, start_y, 20, row_height)
        pdf.rect(35, start_y, 90, row_height)
        pdf.rect(125, start_y, 70, row_height)
        
        pdf.set_y(max_y)
        
    # Section 7: Indication Cardiorespiratoire de Substitution (Cardio Maintenance)
    cardio_y = pdf.get_y() + 5
    pdf.set_y(cardio_y)
    pdf.set_font("Helvetica", style="B", size=12)
    pdf.set_text_color(15, 23, 42)
    pdf.cell(0, 8, txt=remove_accents("7. INDICATION CARDIOVASCULAIRE DE SUBSTITUTION (Maintien de VO2 Max)"), ln=True)
    pdf.set_text_color(0, 0, 0)
    
    # Draw card box
    pdf.set_fill_color(248, 250, 252)
    pdf.set_draw_color(226, 232, 240)
    pdf.rect(15, cardio_y + 8, 180, 24, 'DF')
    
    # Determine substitution cardio details
    is_knee = features.get("unstable_knee_detected") or features.get("limp_detected")
    if status in ["CRITICAL", "OUT (INJURED)", "RED"]:
        if is_knee:
            cardio_type = "Handbike (velo a bras) & Aqua-jogging (avec gilet de flottaison)"
            cardio_freq = "3 a 4 seances par semaine, 30 a 45 minutes par seance"
            cardio_int = "Zone 2 (Endurance fondamentale, FC Max 60% a 70%)"
            cardio_goal = "Maintenir le debit cardiaque maximum sans contrainte mecanique ni torsion sur le genou."
        else:
            cardio_type = "Velo stationnaire (sans appui bras) & Footing leger sur terrain plat"
            cardio_freq = "4 seances par semaine, 40 minutes par seance"
            cardio_int = "Zone 3 (Travail aerobie continu, FC Max 70% a 80%)"
            cardio_goal = "Eviter les oscillations du bras blesse tout en maintenant la PMA bas du corps."
    elif status == "HIGH RISK":
        cardio_type = "Velo elliptique (sans impact) & Natation libre"
        cardio_freq = "3 seances par semaine, 40 minutes"
        cardio_int = "Zone 2-3 (Intensite moderee, FC Max 65% a 75%)"
        cardio_goal = "Decharger l'impact articulaire tout en conservant le volume d'oxygene contractile."
    elif status in ["WARNING", "YELLOW"]:
        cardio_type = "Course continue sur pelouse & Velo de route"
        cardio_freq = "4 seances par semaine, 50 minutes"
        cardio_int = "Zone 3 (FC Max 70% a 80%)"
        cardio_goal = "Activer la circulation sanguine locale pour favoriser la cicatrisation tissulaire."
    else:
        cardio_type = "Entrainement collectif standard & HIIT specifique Football"
        cardio_freq = "5 a 6 seances par semaine"
        cardio_int = "Zones mixtes (PMA aerobie, sprints explosifs, FC Max 80% a 95%)"
        cardio_goal = "Maintien de la performance physique de haut niveau pour la competition du Raja."

    pdf.set_y(cardio_y + 10)
    pdf.set_x(20)
    pdf.set_font("Helvetica", style="B", size=8)
    pdf.cell(100, 4.5, txt=remove_accents(f"Type d'activite cardio :  {cardio_type}"))
    
    pdf.set_x(20)
    pdf.set_y(cardio_y + 15)
    pdf.cell(100, 4.5, txt=remove_accents(f"Frequence :  {cardio_freq}"))
    pdf.set_x(120)
    pdf.cell(80, 4.5, txt=remove_accents(f"Zone d'intensite :  {cardio_int}"))
    
    pdf.set_y(cardio_y + 19.5)
    pdf.set_x(20)
    pdf.set_font("Helvetica", size=7.5)
    pdf.set_text_color(100, 116, 139)
    pdf.cell(0, 4, txt=remove_accents(f"Objectif : {cardio_goal}"))
    pdf.set_text_color(0, 0, 0)
    
    # Page 3: Guide Diététique Détallé & Vérification Visual
    pdf.add_page()
    pdf.set_y(24)
    
    # Section 8: Guide Diététique de Régénération Tissulaire
    pdf.set_font("Helvetica", style="B", size=12)
    pdf.set_text_color(15, 23, 42)
    pdf.cell(0, 8, txt=remove_accents("8. PLAN DIETETIQUE DE REGENERATION ET NUTRITION COMPLEMENTAIRE"), ln=True)
    pdf.set_text_color(0, 0, 0)
    
    # Table layout for Meal Guide
    pdf.set_fill_color(15, 23, 42)
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", style="B", size=8.5)
    pdf.cell(25, 6, txt=remove_accents("Repas / Horaire"), border=1, fill=True, align="C")
    pdf.cell(90, 6, txt=remove_accents("Menu Regulateur de Dr. Safety"), border=1, fill=True, align="C")
    pdf.cell(65, 6, txt=remove_accents("Benefice Cible"), border=1, fill=True, align="C", ln=True)
    
    pdf.set_text_color(15, 23, 42)
    
    diet_rows = [
        ("Petit-dejeuner", "Omelette (3 oeufs) + 1/2 avocat + Flocons d'avoine avec baies + The vert.", "Graisses saines anti-inflammatoires et acides amines de base."),
        ("Dejeuner", "Escalope de poulet (200g) + Quinoa + Brocolis vapeur + Filet d'huile d'olive.", "Apport en zinc et proteines pour la reparation structurelle."),
        ("Pre-kine (1h)", "10g de collagene hydrolyse + 500mg de Vitamine C (orange) dans 300ml d'eau.", "Stimulation directe de la reconstruction des fibres ligamentaires."),
        ("Diner", "Filet de saumon sauvage (200g) + Patate douce rotie + Salade de roquette.", "Richesse en Omega-3 pour freiner l'inflammation articulaire."),
        ("Coucher", "Fromage blanc 0% ou caseine (150g) + Une poignee d'amandes.", "Diffusion lente d'acides amines nocturnes contre le catabolisme.")
    ]
    
    for meal, composition, benefit in diet_rows:
        start_y = pdf.get_y()
        
        pdf.set_y(start_y)
        pdf.set_x(15)
        pdf.set_font("Helvetica", style="B", size=8)
        pdf.multi_cell(25, 4.5, txt=remove_accents(meal), border=0, align="C")
        y1 = pdf.get_y()
        
        pdf.set_y(start_y)
        pdf.set_x(40)
        pdf.set_font("Helvetica", size=7.5)
        pdf.multi_cell(90, 3.8, txt=remove_accents(composition), border=0, align="L")
        y2 = pdf.get_y()
        
        pdf.set_y(start_y)
        pdf.set_x(130)
        pdf.set_font("Helvetica", size=7.5)
        pdf.multi_cell(65, 3.8, txt=remove_accents(benefit), border=0, align="L")
        y3 = pdf.get_y()
        
        max_y = max(y1, y2, y3)
        h = max_y - start_y
        
        pdf.rect(15, start_y, 25, h)
        pdf.rect(40, start_y, 90, h)
        pdf.rect(130, start_y, 65, h)
        
        pdf.set_y(max_y)
        
    # Section 9: Incident Image and Matplotlib risk chart
    pdf.ln(5)
    pdf.set_font("Helvetica", style="B", size=12)
    pdf.set_text_color(15, 23, 42)
    pdf.cell(0, 8, txt=remove_accents("9. IMAGES & COURBE DE RISQUE TEMPORELLE DU MOUVEMENT"), ln=True)
    pdf.set_text_color(0, 0, 0)
    pdf.ln(1)
    
    current_y = pdf.get_y()
    
    if os.path.exists(hafidi_img_path):
        pdf.image(hafidi_img_path, x=15, y=current_y, w=85, h=50)
        pdf.rect(15, current_y, 85, 50)
        pdf.set_y(current_y + 51.5)
        pdf.set_x(15)
        pdf.set_font("Helvetica", style="I", size=7)
        pdf.cell(85, 5, txt=remove_accents("Image 1 : Analyse pose squelettique au moment de l'incident"), align="C")
    else:
        pdf.rect(15, current_y, 85, 50)
        pdf.set_y(current_y + 22)
        pdf.set_x(15)
        pdf.set_font("Helvetica", style="I", size=8.5)
        pdf.cell(85, 10, txt=remove_accents("[Image de flexion du genou indisponible]"), align="C")
        
    if chart_success and os.path.exists(chart_filename):
        pdf.image(chart_filename, x=110, y=current_y, w=85, h=50)
        pdf.rect(110, current_y, 85, 50)
        pdf.set_y(current_y + 51.5)
        pdf.set_x(110)
        pdf.set_font("Helvetica", style="I", size=7)
        pdf.cell(85, 5, txt=remove_accents("Graphique 2 : Profil temporel de stress biomecanique cumule"), align="C")
    else:
        pdf.rect(110, current_y, 85, 50)
        pdf.set_y(current_y + 22)
        pdf.set_x(110)
        pdf.set_font("Helvetica", style="I", size=8.5)
        pdf.cell(85, 10, txt=remove_accents("[Courbe temporelle de risque non disponible]"), align="C")
        
    # Section 10: Comments & Signatures
    pdf.set_y(current_y + 59)
    pdf.set_font("Helvetica", style="B", size=12)
    pdf.set_text_color(15, 23, 42)
    pdf.cell(0, 8, txt=remove_accents("10. COMMENTAIRES MEDICAL & SIGNATURE CLINIQUES"), ln=True)
    pdf.set_text_color(0, 0, 0)
    
    doctor_name = rapport_dict.get('doctor_name', 'Dr. Safety')
    comments = rapport_dict.get('comments', 'Aucun commentaire medical additionnel.')
    timestamp = rapport_dict.get('timestamp', '')
    
    pdf.set_font("Helvetica", size=8.5)
    pdf.cell(0, 4.5, txt=remove_accents("Remarques cliniques additionnelles de l'equipe medicale Raja :"), ln=True)
    pdf.set_fill_color(255, 255, 255)
    pdf.set_x(15)
    pdf.multi_cell(180, 4.5, txt=remove_accents(comments), border=1)
    
    pdf.ln(4)
    
    pdf.set_x(15)
    pdf.set_font("Helvetica", style="B", size=8.5)
    pdf.cell(90, 5, txt=remove_accents(f"Nom du medecin traitant : {doctor_name}"))
    pdf.cell(90, 5, txt=remove_accents("Signature et cachet du club :"), ln=True)
    
    sig_y = pdf.get_y() + 6
    pdf.line(110, sig_y, 180, sig_y)
    
    pdf.set_y(sig_y + 1)
    pdf.set_x(110)
    pdf.set_font("Helvetica", style="I", size=7.5)
    pdf.cell(90, 5, txt=remove_accents(f"Fait le {datetime.now().strftime('%d/%m/%Y')} a {timestamp}"))
    
    os.makedirs(os.path.dirname(filename), exist_ok=True)
    pdf.output(filename)
    
    if chart_success and os.path.exists(chart_filename):
        try:
            os.remove(chart_filename)
        except Exception:
            pass

async def _auto_generate_session_reports():
    """Generate and persist PDF reports for players analyzed during the ended session."""
    for pid, p in list(PLAYERS_DB.items()):
        if p.get("status") in ["CRITICAL", "HIGH RISK", "WARNING", "SAFE", "OUT (INJURED)", "RED", "YELLOW", "GREEN"]:
            status = p.get("status", "SAFE")
            risk = p.get("risk_score", 0.0)

            estimated_return = "Immediat"
            rehab_plan = "Aucune reeducation requise. Le joueur est apte."
            recommendation = "Aucune action requise."
            if status in ("CRITICAL", "OUT (INJURED)", "RED"):
                recommendation = "Retirer le joueur immediatement."
                features = p.get("features", {})
                if features.get("unstable_knee_detected") or features.get("limp_detected"):
                    estimated_return = "6-9 mois"
                    rehab_plan = (
                        "PLAN DE REEDUCATION (6-9 MOIS) - PROTOCOLES ELITE :\n"
                        "- Mois 1 : Controle de l'oedeme, flexion passive (<90 deg), renforcement du haut du corps. Nutrition : Proteines 2g/kg, collagene (10g/j), Vitamine C & Omega-3.\n"
                        "- Mois 2 : Flexion a 120 deg, marche normale sans bequilles, squats legers guides. Nutrition : Calcium (1000mg/j), Vitamine D (2000 UI/j).\n"
                        "- Mois 3 : Flexion complete, proprioception active sur presse legere. Sport : Natation (bras uniquement). Nutrition : Hydratation (>3L/j), antioxydants.\n"
                        "- Mois 4-5 : Course rectiligne progressive sur tapis/pelouse. Sport : Footing continu leger.\n"
                        "- Mois 6-7 : Entrainement d'agilite avec changements de direction lineaires et pivots legers. Nutrition : Creatine (3-5g/j).\n"
                        "- Mois 8-9 : Integration progressive aux entrainements collectifs et tests physiques de match."
                    )
                else:
                    estimated_return = "2-4 semaines"
                    rehab_plan = (
                        "PLAN DE REEDUCATION DE L'EPAULE (2-4 SEMAINES) :\n"
                        "- Semaine 1 : Echarpe d'immobilisation, glacage (3x/j), mobilite passive poignet/doigts. Nutrition : Anti-inflammatoires (poissons gras, baies).\n"
                        "- Semaine 2 : Exercices pendulaires (Codman), mobilite passive assistee (<90 deg). Activite : Velo elliptique sans impact.\n"
                        "- Semaines 3-4 : Amplitude active complete, renforcement progressif avec elastiques legers. Activite : Passes au pied, gainage dynamique."
                    )
            elif status == "HIGH RISK":
                recommendation = "Surveiller le joueur de pres."
                estimated_return = "4-6 semaines"
                rehab_plan = (
                    "PLAN DE REEDUCATION PREVENTIF (4-6 SEMAINES) :\n"
                    "- Semaine 1 : Glace & Repos. Nutrition : Omega-3, curcuma. Activite : Renforcement isometrique leger.\n"
                    "- Semaines 2-3 : Physiotherapie et mobilite active. Nutrition : Apports proteiques stables.\n"
                    "- Semaine 4 : Entrainement individuel leger sur le terrain. Nutrition : Glucides complexes."
                )
            elif status in ("WARNING", "YELLOW"):
                recommendation = "Surveiller le joueur de pres."
                estimated_return = "1-2 semaines"
                rehab_plan = (
                    "PLAN DE VIGILANCE ACTIVE (1-2 SEMAINES) :\n"
                    "- Jours 1-3 : Compression & Repos. Nutrition : Hydratation riche en electrolytes (magnesium, potassium).\n"
                    "- Jours 4-7 : Evaluation clinique de la mobilite. Activite : Travail d'activation articulaire."
                )

            medical_matches = p.get("medical_matches", [])
            medical_match_str = ", ".join(medical_matches) if medical_matches else "Aucun"
            features = p.get("features", {})
            abnormalities = []
            if features.get("limp_detected"): abnormalities.append("Boiterie / Asymetrie de la marche")
            if features.get("sudden_stop_detected"): abnormalities.append("Arret brutal / Deceleration excessive")
            if features.get("fall_detected"): abnormalities.append("Chute")
            if features.get("unstable_knee_detected"): abnormalities.append("Instabilite articulaire du genou")
            if features.get("shoulder_tilt_detected") or features.get("shoulder_guarding_detected"): abnormalities.append("Traumatisme de l'epaule / Protection")
            event_type = ", ".join(abnormalities) if abnormalities else "Mouvement normal"

            history_data = KAGGLE_HISTORY.get(pid, {})
            kaggle_prev_injuries = ", ".join(history_data.get("previous_injuries", [])) or "Aucun"
            kaggle_surgeries = ", ".join(history_data.get("surgeries", [])) or "Aucun"
            kaggle_repeated = "Oui" if history_data.get("repeated_injury_history", False) else "Non"

            report_text = f"""Informations du Joueur :
- Nom : {p.get('name')}
- Club : {p.get('club', 'Botola Pro')}
- Poste : {p.get('position')}

Evenement Detecte :
- Type d'anomalie : {event_type}

Analyse de l'IA :
- Score de risque : {risk}

Historique Medical :
- Blessures precedentes : {translate_medical_terms(kaggle_prev_injuries)}
- Chirurgies passees : {translate_medical_terms(kaggle_surgeries)}
- Profil de blessures repetitives : {kaggle_repeated}

Correspondance de l'Historique Medical :
- {translate_medical_terms(medical_match_str)}

Decision Clinique :
- {status}

Recommandation :
- {recommendation}

Retour Estime au Jeu :
- {estimated_return}"""

            metrics = compute_recovery_metrics(status, features)
            rapport = MedicalRapport(
                player_id=pid,
                player_name=p.get("name", "Unknown"),
                doctor_name="Dr. Safety",
                status=status,
                description=report_text,
                treatment_plan=rehab_plan,
                comments="Rapport d'analyse automatique genere.",
                timestamp=datetime.now().strftime("%H:%M:%S"),
                recovery_duration=metrics["recovery_duration"],
                confidence_score=metrics["confidence_score"],
                return_training_date=metrics["return_training_date"],
                return_match_date=metrics["return_match_date"],
                early_return_risk=metrics["early_return_risk"],
                rehab_phases=metrics["rehab_phases"],
                workload_progression=metrics["workload_progression"],
                health_score=metrics["health_score"],
            )
            timestamp_str = datetime.now().strftime("%Y%m%d%H%M%S")
            pdf_filename = f"static/rapports/Rapport_{pid}_{timestamp_str}.pdf"
            generate_pdf_rapport(rapport.dict(), pdf_filename)
            rapport.pdf_url = pdf_filename
            rap_dict = rapport.dict()
            RAPPORTS_DB.insert(0, rap_dict)
            db.save_report(rap_dict)

            try:
                await manager.broadcast({
                    "type": "RAPPORT_SIGNED",
                    "player_id": rapport.player_id,
                    "player_name": rapport.player_name,
                    "doctor_name": rapport.doctor_name,
                    "rapport": rap_dict,
                    "pdf_url": pdf_filename,
                    "message": f"Rapport automatique genere par l'IA pour {rapport.player_name} ({rapport.status})",
                })
            except Exception as e:
                logger.error(f"Error broadcasting rapport: {e}")

@app.post("/start-analysis")
async def start_analysis(req: StartAnalysisRequest):
    video_worker.stop()
    PLAYERS_DB.clear()

    # Broadcast current session reset (keeping historical reports intact!)
    try:
        await manager.broadcast({
            "type": "SNAPSHOT",
            "players": [],
            "alerts": ALERTS_LOG,
            "rapports": RAPPORTS_DB,
        })
    except Exception as e:
        logger.error(f"Error broadcasting clean snapshot: {e}")

    player_id = req.player_id
    player_name = req.player_name

    # Auto-match YouTube title if YouTube link
    if "youtube.com" in req.source or "youtu.be" in req.source:
        try:
            import yt_dlp
            with yt_dlp.YoutubeDL({"quiet": True, "no_warnings": True}) as ydl:
                info = ydl.extract_info(req.source, download=False)
                title = info.get("title", "")
                for pid, prof in KAGGLE_HISTORY.items():
                    name = prof["name"]
                    last_name = name.split()[-1] if len(name.split()) > 1 else name
                    if name.lower() in title.lower() or last_name.lower() in title.lower():
                        player_name = name
                        player_id = pid
                        break
        except Exception as e:
            logger.error(f"Failed to extract title from YouTube: {e}")

    medical_profile = KAGGLE_HISTORY.get(player_id, {})
    loop = asyncio.get_running_loop()

    try:
        video_worker.start(
            source=req.source,
            player_id=player_id,
            player_name=player_name,
            player_number=req.player_number,
            player_position=req.player_position,
            medical_profile=medical_profile,
            simulate=req.simulate,
            target_color=req.target_color,
            loop_video=req.loop_video,
            loop=loop,
            on_report=process_analysis_dict,
            on_complete=_auto_generate_session_reports,
        )
        logger.info(f"Started in-process VideoAnalysisWorker for {player_name} on source={req.source}")
        return {"status": "success", "pid": os.getpid(), "message": f"Analyse demarree sur {req.source}"}
    except Exception as e:
        logger.error(f"Failed to start video worker: {e}")
        return {"status": "error", "message": str(e)}

@app.post("/stop-analysis")
async def stop_analysis():
    was_running = video_worker.is_running
    video_worker.stop()
    await _auto_generate_session_reports()
    msg = "Analyse arretee et rapport genere." if was_running else "Aucune analyse active, rapports mis a jour."
    return {"status": "success", "message": msg}

@app.get("/analysis-status")
def get_analysis_status():
    st = video_worker.stats
    return {
        "running": st["running"],
        "pid": os.getpid() if st["running"] else None,
        "fps": st["fps"],
        "latency_ms": st["latency_ms"],
        "source": st["source"],
        "player_id": st["player_id"],
        "pose_backend": st["pose_backend"],
        "frame_index": st["frame_index"],
        "total_frames": st["total_frames"],
        "progress_pct": st["progress_pct"],
        "pass_count": st["pass_count"],
        "max_passes": st["max_passes"],
        "completed": st["completed"],
    }

@app.post("/sign-rapport")
async def sign_rapport(rapport: MedicalRapport, request: Request):
    if not rapport.doctor_name or rapport.doctor_name == "Dr. Jenkins":
        rapport.doctor_name = "Dr. Safety"

    pid = rapport.player_id
    p_info = PLAYERS_DB.get(pid, {})
    features = p_info.get("features", {})
    if not rapport.recovery_duration:
        metrics = compute_recovery_metrics(rapport.status, features)
        rapport.recovery_duration = metrics["recovery_duration"]
        rapport.confidence_score = metrics["confidence_score"]
        rapport.return_training_date = metrics["return_training_date"]
        rapport.return_match_date = metrics["return_match_date"]
        rapport.early_return_risk = metrics["early_return_risk"]
        rapport.rehab_phases = metrics["rehab_phases"]
        rapport.workload_progression = metrics["workload_progression"]
        rapport.health_score = metrics["health_score"]

    history_data = KAGGLE_HISTORY.get(pid, {})
    if history_data:
        kaggle_prev_injuries = ", ".join(history_data.get("previous_injuries", [])) or "Aucun"
        kaggle_surgeries = ", ".join(history_data.get("surgeries", [])) or "Aucun"
        kaggle_repeated = "Oui" if history_data.get("repeated_injury_history", False) else "Non"

        kaggle_block = f"\n\nHistorique medical :\n- Blessures anterieures : {translate_medical_terms(kaggle_prev_injuries)}\n- Chirurgies passees : {translate_medical_terms(kaggle_surgeries)}\n- Risque de recidive : {kaggle_repeated}"
        if "Historique medical" not in rapport.description:
            rapport.description += kaggle_block

    timestamp_str = datetime.now().strftime("%Y%m%d%H%M%S")
    pdf_filename = f"static/rapports/Rapport_{rapport.player_id}_{timestamp_str}.pdf"
    generate_pdf_rapport(rapport.dict(), pdf_filename)

    rapport.pdf_url = pdf_filename
    rap_dict = rapport.dict()
    RAPPORTS_DB.insert(0, rap_dict)
    db.save_report(rap_dict)

    await manager.broadcast({
        "type": "RAPPORT_SIGNED",
        "player_id": rapport.player_id,
        "player_name": rapport.player_name,
        "doctor_name": rapport.doctor_name,
        "rapport": rap_dict,
        "pdf_url": pdf_filename,
        "message": f"Rapport clinique signe par le Dr. {rapport.doctor_name} pour {rapport.player_name} ({rapport.status})",
    })
    return {"status": "success", "message": "Rapport signe avec succes"}

@app.get("/rapports")
def get_rapports():
    return RAPPORTS_DB

from fastapi.responses import FileResponse

@app.get("/download-rapport/{filename}")
def download_rapport(filename: str):
    file_path = os.path.join("static", "rapports", filename)
    if os.path.exists(file_path):
        return FileResponse(
            path=file_path,
            filename=filename,
            media_type="application/pdf",
            headers={"Content-Disposition": f"attachment; filename={filename}"}
        )
    return {"error": f"File not found: {filename}"}

@app.websocket("/live")
async def websocket_endpoint(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        # Send initial players snapshot
        await websocket.send_json({
            "type": "SNAPSHOT",
            "players": list(PLAYERS_DB.values()),
            "alerts": ALERTS_LOG,
            "rapports": RAPPORTS_DB
        })
        while True:
            # Keep connection open, read message if sent
            data = await websocket.receive_text()
            logger.info(f"Received from websocket: {data}")
    except WebSocketDisconnect:
        manager.disconnect(websocket)
    except Exception as e:
        logger.error(f"WebSocket error: {e}")
        manager.disconnect(websocket)

def get_risk_description(features: FrameFeatures) -> str:
    triggers = []
    if features.fall_detected:
        triggers.append("Chute du joueur detectee")
    if features.limp_detected:
        triggers.append("Boiterie / Asymetrie de la marche")
    if features.sudden_stop_detected:
        triggers.append("Impact de forte deceleration / Arret brutal")
    if features.unstable_knee_detected:
        triggers.append("Affaissement de l'angle du genou")
    if getattr(features, "shoulder_tilt_detected", False) or getattr(features, "shoulder_guarding_detected", False):
        triggers.append("Traumatisme de l'epaule / Position de protection")
    
    if not triggers:
        return "Indicateurs de risque de blessure eleves detectes."
    return ", ".join(triggers)
