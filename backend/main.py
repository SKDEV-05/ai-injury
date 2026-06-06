import asyncio
import logging
import os
import subprocess
import sys
import shutil
from datetime import datetime
from typing import Dict, List, Set
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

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
app.mount("/static", StaticFiles(directory="static"), name="static")

# Pydantic models for request validation
class FrameFeatures(BaseModel):
    knee_angle_left: float
    knee_angle_right: float
    ankle_angle_left: float
    ankle_angle_right: float
    speed: float
    imbalance: float
    limp_detected: bool
    sudden_stop_detected: bool
    fall_detected: bool
    unstable_knee_detected: bool
    shoulder_tilt_detected: bool = False
    shoulder_guarding_detected: bool = False

class AnalysisReport(BaseModel):
    player_id: str
    player_name: str = None
    player_number: int = 0
    player_position: str = "Unknown"
    risk_score: float
    status: str
    timestamp: str
    features: FrameFeatures

class CustomEvent(BaseModel):
    player_id: str
    risk_score: float
    status: str
    event_type: str  # e.g., "limp", "fall", "sudden_stop", "normal"
    description: str

class StartAnalysisRequest(BaseModel):
    source: str
    player_id: str = "P001"
    player_name: str = "Alex Rivera"
    player_number: int = 10
    player_position: str = "Midfielder"
    simulate: bool = False

class MedicalRapport(BaseModel):
    player_id: str
    player_name: str
    doctor_name: str
    status: str
    description: str
    treatment_plan: str
    comments: str
    timestamp: str

# Global process tracker
analysis_process = None

# In-memory database of players (started empty, populated dynamically by the AI stream)
PLAYERS_DB = {}

# Signed medical rapports database
RAPPORTS_DB = []

# Alert buffer for UI log
ALERTS_LOG = []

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

@app.get("/")
def read_root():
    return {"message": "Injury Risk Detection Server Running"}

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

@app.post("/analyze")
async def analyze_frame(report: AnalysisReport):
    player_id = report.player_id
    if player_id not in PLAYERS_DB:
        # If new player, initialize with dynamic details
        PLAYERS_DB[player_id] = {
            "id": player_id,
            "name": report.player_name or f"Player {player_id}",
            "position": report.player_position or "Unknown",
            "number": report.player_number or 0,
            "status": "GREEN",
            "risk_score": 0.0,
            "history": [],
            "features": {}
        }
    
    player = PLAYERS_DB[player_id]
    old_status = player.get("status", "GREEN")
    player["risk_score"] = report.risk_score
    player["status"] = report.status
    player["features"] = report.features.dict()
    
    # Store injury image URL if RED, CRITICAL, or OUT (INJURED) risk is detected
    if report.status in ["RED", "CRITICAL", "OUT (INJURED)"]:
        player["injury_image_url"] = f"http://localhost:8050/static/injury_{player_id}.jpg?t={int(datetime.utcnow().timestamp())}"
    
    # Append to history, maintain size limit
    history_entry = {
        "timestamp": report.timestamp,
        "risk_score": report.risk_score,
        "status": report.status
    }
    player["history"].append(history_entry)
    if len(player["history"]) > 50:
        player["history"].pop(0)

    # Broadcast update via WebSockets
    payload = {
        "type": "PLAYER_UPDATE",
        "player_id": player_id,
        "data": player
    }
    await manager.broadcast(payload)

    # If critical / red / out, AND there is a status transition, add to alerts log and broadcast alert
    if report.status in ["RED", "CRITICAL", "OUT (INJURED)"] and report.status != old_status:
        alert_entry = {
            "id": f"A{int(datetime.utcnow().timestamp())}",
            "player_id": player_id,
            "player_name": player["name"],
            "risk_score": report.risk_score,
            "status": report.status,
            "timestamp": report.timestamp,
            "description": get_risk_description(report.features)
        }
        ALERTS_LOG.insert(0, alert_entry)
        if len(ALERTS_LOG) > 100:
            ALERTS_LOG.pop()

        alert_payload = {
            "type": "INJURY_ALERT",
            "alert": alert_entry
        }
        await manager.broadcast(alert_payload)

    return {"status": "success", "player_status": report.status, "risk_score": report.risk_score}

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
        player["injury_image_url"] = f"http://localhost:8050/static/injury_{player_id}.jpg?t={int(datetime.utcnow().timestamp())}"
        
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
            cv2.putText(dummy_img, "ATHLETE SHIELD: LOCK ACTIVE", (15, 32), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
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
    os.makedirs("static", exist_ok=True)
    file_path = os.path.join("static", "uploaded_video.mp4")
    try:
        with open(file_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
        logger.info(f"Successfully uploaded video: {file.filename} saved to {file_path}")
        return {"status": "success", "filePath": file_path, "filename": file.filename}
    except Exception as e:
        logger.error(f"Failed to save uploaded video: {e}")
        return {"status": "error", "message": str(e)}

@app.post("/start-analysis")
async def start_analysis(req: StartAnalysisRequest):
    global analysis_process
    
    # Terminate any running process
    if analysis_process and analysis_process.poll() is None:
        logger.info("Terminating existing pose analyzer process...")
        try:
            analysis_process.terminate()
            analysis_process.wait(timeout=2)
        except Exception as e:
            logger.error(f"Error terminating process: {e}")
            try:
                analysis_process.kill()
            except Exception:
                pass
        analysis_process = None

    # Clear memory databases
    PLAYERS_DB.clear()
    ALERTS_LOG.clear()
    RAPPORTS_DB.clear()

    # Clear old image files in static directory
    static_dir = "static"
    if os.path.exists(static_dir):
        for filename in os.listdir(static_dir):
            if filename.endswith(".jpg") or filename.endswith(".png"):
                file_path = os.path.join(static_dir, filename)
                try:
                    os.unlink(file_path)
                    logger.info(f"Deleted old image file: {file_path}")
                except Exception as e:
                    logger.error(f"Error deleting file {file_path}: {e}")

    # Broadcast clean snapshot to all clients to clear their states immediately
    try:
        await manager.broadcast({
            "type": "SNAPSHOT",
            "players": [],
            "alerts": [],
            "rapports": []
        })
    except Exception as e:
        logger.error(f"Error broadcasting clean snapshot: {e}")

    # Start new process with complete customized details
    env = os.environ.copy()
    env["CAMERA_SOURCE"] = req.source
    env["PLAYER_ID"] = req.player_id
    env["PLAYER_NAME"] = req.player_name
    env["PLAYER_NUMBER"] = str(req.player_number)
    env["PLAYER_POSITION"] = req.player_position
    env["SIMULATE"] = "true" if req.simulate else "false"
    
    if req.source.lower() == "camera":
        env["CAMERA_SOURCE"] = "0"
        
    script_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "pose_analyzer.py")
    
    try:
        analysis_process = subprocess.Popen(
            [sys.executable, script_path],
            env=env,
            cwd=os.path.dirname(os.path.abspath(__file__))
        )
        logger.info(f"Started pose analyzer subprocess PID: {analysis_process.pid} on source: {req.source}")
        return {"status": "success", "pid": analysis_process.pid, "message": f"Started analysis on {req.source}"}
    except Exception as e:
        logger.error(f"Failed to start pose analyzer: {e}")
        return {"status": "error", "message": str(e)}

@app.post("/stop-analysis")
async def stop_analysis():
    global analysis_process
    
    # Auto-generate a rapport for the active player when analysis stops
    import datetime
    for pid, p in PLAYERS_DB.items():
        if p.get("status") in ["OUT (INJURED)", "CRITICAL", "RED", "YELLOW", "GREEN"]:
            # Auto generate rapport
            desc = f"Auto-generated clinical summary post-analysis for {p.get('player_name')}."
            if p.get("status") in ["OUT (INJURED)", "CRITICAL"]:
                desc = f"Severe biomechanical abnormality detected during analysis. Player flagged as {p.get('status')}."
            
            rapport = MedicalRapport(
                player_id=pid,
                player_name=p.get("player_name", "Unknown"),
                doctor_name="AI System",
                status=p.get("status", "Unknown"),
                description=desc,
                treatment_plan="Pending clinical review by medical staff.",
                comments="Analysis stopped. Risk score was: " + str(p.get("risk_score", 0)),
                timestamp=datetime.datetime.now().strftime("%H:%M:%S")
            )
            RAPPORTS_DB.append(rapport.dict())
            
            try:
                await manager.broadcast({
                    "type": "RAPPORT_SIGNED",
                    "player_id": rapport.player_id,
                    "player_name": rapport.player_name,
                    "doctor_name": rapport.doctor_name,
                    "rapport": rapport.dict(),
                    "message": f"Auto-Rapport Generated by AI System for {rapport.player_name} ({rapport.status})"
                })
            except Exception as e:
                logger.error(f"Error broadcasting rapport: {e}")

    if analysis_process and analysis_process.poll() is None:
        logger.info("Stopping analysis process...")
        try:
            analysis_process.terminate()
            analysis_process.wait(timeout=2)
            msg = "Analysis stopped and rapport auto-generated."
        except Exception as e:
            logger.error(f"Error terminating process: {e}")
            try:
                analysis_process.kill()
            except Exception:
                pass
            msg = "Analysis process force-killed."
        analysis_process = None
        return {"status": "success", "message": msg}
    return {"status": "success", "message": "No active analysis process running, but reports generated."}

@app.get("/analysis-status")
def get_analysis_status():
    global analysis_process
    is_running = analysis_process is not None and analysis_process.poll() is None
    pid = analysis_process.pid if is_running else None
    return {"running": is_running, "pid": pid}

@app.post("/sign-rapport")
async def sign_rapport(rapport: MedicalRapport):
    RAPPORTS_DB.append(rapport.dict())
    
    # Broadcast to all clients
    await manager.broadcast({
        "type": "RAPPORT_SIGNED",
        "player_id": rapport.player_id,
        "player_name": rapport.player_name,
        "doctor_name": rapport.doctor_name,
        "rapport": rapport.dict(),
        "message": f"Clinical Rapport Signed by Dr. {rapport.doctor_name} for {rapport.player_name} ({rapport.status})"
    })
    return {"status": "success", "message": "Rapport signed successfully"}

@app.get("/rapports")
def get_rapports():
    return RAPPORTS_DB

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
        triggers.append("Player Fall Detected")
    if features.limp_detected:
        triggers.append("Limping gait pattern")
    if features.sudden_stop_detected:
        triggers.append("High-deceleration impact")
    if features.unstable_knee_detected:
        triggers.append("Knee angle collapse")
    if getattr(features, "shoulder_tilt_detected", False) or getattr(features, "shoulder_guarding_detected", False):
        triggers.append("Shoulder trauma / pain guarding")
    
    if not triggers:
        return "Elevated injury risk metrics detected."
    return ", ".join(triggers)
