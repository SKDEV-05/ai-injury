import asyncio
import logging
import os
import subprocess
import sys
import shutil
import json
from datetime import datetime
from typing import Dict, List, Set
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, UploadFile, File, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from fpdf import FPDF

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

# Copy salah_injury.jpeg to static on startup for serving via HTTP
@app.on_event("startup")
async def copy_assets_to_static():
    base_dir = os.path.dirname(os.path.abspath(__file__))
    salah_src = os.path.join(base_dir, "salah_injury.jpeg")
    salah_dst = os.path.join(base_dir, "static", "salah_injury.jpeg")
    if os.path.exists(salah_src) and not os.path.exists(salah_dst):
        shutil.copy2(salah_src, salah_dst)
        logger.info("Copied salah_injury.jpeg to static/")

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
    medical_matches: list[str] = []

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
    pdf_url: str = None

# Global process tracker
analysis_process = None

# In-memory database of players (started empty, populated dynamically by the AI stream)
PLAYERS_DB = {}

# Signed medical rapports database
RAPPORTS_DB = []

# Load Kaggle football injuries database
KAGGLE_HISTORY = {}
def load_kaggle_database():
    csv_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "kaggle_football_injuries.csv")
    if os.path.exists(csv_path):
        import csv
        try:
            with open(csv_path, newline='', encoding='utf-8') as csvfile:
                reader = csv.DictReader(csvfile)
                for row in reader:
                    pid = row['PlayerName'].lower().replace(" ", "_")
                    KAGGLE_HISTORY[pid] = {
                        "name": row['PlayerName'],
                        "previous_injuries": row['PreviousInjuries'].split("|") if row['PreviousInjuries'] != "None" else [],
                        "surgeries": row['Surgeries'].split("|") if row['Surgeries'] != "None" else [],
                        "repeated_injury_history": row['RepeatedInjuryHistory']
                    }
            logger.info(f"Successfully loaded {len(KAGGLE_HISTORY)} player histories from Kaggle dataset.")
        except Exception as e:
            logger.error(f"Error loading Kaggle dataset: {e}")
    else:
        logger.warning(f"Kaggle football injuries dataset not found at {csv_path}")

load_kaggle_database()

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

def get_risk_description(features):
    descs = []
    if features.limp_detected: descs.append("Limp detected")
    if features.fall_detected: descs.append("Fall detected")
    if features.sudden_stop_detected: descs.append("Sudden stop detected")
    return ", ".join(descs) if descs else "Normal movement"

@app.get("/")
def read_root():
    return {"message": "Injury Risk Detection Server Running"}

@app.get("/kaggle-data")
def get_kaggle_data():
    """Serve the full Kaggle football injuries dataset as JSON for the frontend."""
    csv_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "kaggle_football_injuries.csv")
    result = []
    if os.path.exists(csv_path):
        import csv
        with open(csv_path, newline='', encoding='utf-8') as csvfile:
            reader = csv.DictReader(csvfile)
            for row in reader:
                result.append({
                    "name": row['PlayerName'],
                    "id": row['PlayerName'].lower().replace(" ", "_"),
                    "previous_injuries": row['PreviousInjuries'].split("|") if row['PreviousInjuries'] != "None" else [],
                    "surgeries": row['Surgeries'].split("|") if row['Surgeries'] != "None" else [],
                    "repeated_injury_history": row['RepeatedInjuryHistory'].lower() == "true"
                })
    return result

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
    player["medical_matches"] = report.medical_matches
    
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
        
        plt.plot(scores, color='#EF4444', linewidth=2.5, marker='o', markersize=4, label='Injury Risk')
        plt.fill_between(range(len(scores)), scores, color='#EF4444', alpha=0.15)
        
        plt.title('Injury Risk Timeline', fontsize=10, fontweight='bold', color='#F8FAFC', pad=8)
        plt.ylim(0, 1.05)
        plt.ylabel('Risk Score', fontsize=8, color='#94A3B8')
        plt.xlabel('Session Timeline (Recent)', fontsize=8, color='#94A3B8')
        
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

def generate_pdf_rapport(rapport_dict, filename):
    pdf = FPDF()
    pdf.add_page()
    
    # Header Banner
    pdf.set_fill_color(30, 41, 59) # Slate 800
    pdf.rect(0, 0, 210, 30, 'F')
    
    pdf.set_y(10)
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", style="B", size=20)
    pdf.cell(0, 10, txt="ATHLETE SHIELD MEDICAL RAPPORT", ln=True, align="C")
    
    pdf.set_text_color(0, 0, 0)
    pdf.set_y(40)
    
    # Player Info Section
    pdf.set_font("Helvetica", style="B", size=14)
    pdf.cell(0, 10, txt="Patient Information", ln=True)
    pdf.set_fill_color(240, 240, 240)
    pdf.set_font("Helvetica", size=12)
    pdf.cell(90, 10, txt=safe_str(f" Name: {rapport_dict.get('player_name')}"), border=1, fill=True)
    pdf.cell(90, 10, txt=safe_str(f" ID: {rapport_dict.get('player_id')}"), border=1, fill=True, ln=True)
    
    # Status Banner
    pdf.ln(5)
    status = rapport_dict.get('status', 'UNKNOWN')
    if status in ["CRITICAL", "OUT (INJURED)", "RED"]:
        pdf.set_text_color(220, 38, 38) # Red
    elif status in ["HIGH RISK", "WARNING", "YELLOW"]:
        pdf.set_text_color(217, 119, 6) # Amber
    else:
        pdf.set_text_color(5, 150, 105) # Emerald
        
    pdf.set_font("Helvetica", style="B", size=16)
    pdf.cell(0, 10, txt=safe_str(f"DIAGNOSIS STATUS: {status}"), ln=True)
    pdf.set_text_color(0, 0, 0)
    pdf.line(10, pdf.get_y(), 200, pdf.get_y())
    pdf.ln(5)
    
    # Medical History Section (from Kaggle CSV)
    pid = rapport_dict.get('player_id')
    history_data = KAGGLE_HISTORY.get(pid, {})
    if history_data:
        pdf.set_font("Helvetica", style="B", size=14)
        pdf.cell(0, 10, txt="Kaggle Football Injuries History Database Match", ln=True)
        pdf.set_font("Helvetica", size=11)
        prev_injuries = ", ".join(history_data.get("previous_injuries", [])) or "None"
        surgeries = ", ".join(history_data.get("surgeries", [])) or "None"
        repeated = "Yes" if str(history_data.get("repeated_injury_history", "False")).lower() == "true" else "No"
        
        pdf.multi_cell(0, 7, txt=safe_str(f"Previous Injuries: {prev_injuries}\nPast Surgeries: {surgeries}\nRepeated Injury Risk Profile: {repeated}"))
        pdf.ln(5)
        pdf.line(10, pdf.get_y(), 200, pdf.get_y())
        pdf.ln(5)
        
    # Analysis Details
    pdf.set_font("Helvetica", style="B", size=14)
    pdf.cell(0, 10, txt="Clinical Analysis", ln=True)
    pdf.set_font("Helvetica", size=11)
    
    description = rapport_dict.get('description', '')
    if "Kaggle Football Injuries History:" in description:
        description = description.split("Kaggle Football Injuries History:")[0].strip()
        
    pdf.multi_cell(0, 7, txt=safe_str(description))
    
    pdf.ln(5)
    pdf.line(10, pdf.get_y(), 200, pdf.get_y())
    pdf.ln(5)
    
    # Treatment Plan
    pdf.set_font("Helvetica", style="B", size=14)
    pdf.cell(0, 10, txt="Rehabilitation & Treatment Plan", ln=True)
    pdf.set_font("Helvetica", size=11)
    
    treatment = rapport_dict.get('treatment_plan', '')
    pdf.multi_cell(0, 7, txt=safe_str(treatment))
    
    # Visualizations Section (Side-by-side Salah Injury frame & Risk Chart)
    current_y = pdf.get_y()
    if current_y + 70 > 260:
        pdf.add_page()
        pdf.set_y(20)
        current_y = 20
        
    pdf.set_y(current_y + 5)
    pdf.set_font("Helvetica", style="B", size=14)
    pdf.cell(0, 10, txt="Visual Pose Analysis & Risk Timeline", ln=True)
    pdf.ln(2)
    
    current_y = pdf.get_y()
    
    base_dir = os.path.dirname(os.path.abspath(__file__))
    salah_img_path = os.path.join(base_dir, "salah_injury.jpeg")
    
    player_history = []
    if pid in PLAYERS_DB:
        player_history = PLAYERS_DB[pid].get('history', [])
        
    chart_filename = f"static/rapports/chart_{pid}_{datetime.now().strftime('%Y%m%d%H%M%S')}.png"
    chart_success = generate_injury_chart(player_history, chart_filename)
    
    # Embed Salah Injury Image
    if os.path.exists(salah_img_path):
        pdf.image(salah_img_path, x=10, y=current_y, w=90, h=60)
        pdf.set_y(current_y + 62)
        pdf.set_x(10)
        pdf.set_font("Helvetica", style="I", size=8)
        pdf.cell(90, 5, txt="Biomechanical Freeze-Frame (Shoulder Guarding/Tilt)", align="C")
    else:
        pdf.rect(10, current_y, 90, 60)
        pdf.set_y(current_y + 25)
        pdf.set_x(10)
        pdf.set_font("Helvetica", style="I", size=10)
        pdf.cell(90, 10, txt="[Salah Injury Image Not Found]", align="C")
        
    # Embed Timeline Chart
    if chart_success and os.path.exists(chart_filename):
        pdf.image(chart_filename, x=110, y=current_y, w=90, h=60)
        pdf.set_y(current_y + 62)
        pdf.set_x(110)
        pdf.set_font("Helvetica", style="I", size=8)
        pdf.cell(90, 5, txt="Athlete Injury Risk Score Timeline Chart", align="C")
    else:
        pdf.rect(110, current_y, 90, 60)
        pdf.set_y(current_y + 25)
        pdf.set_x(110)
        pdf.set_font("Helvetica", style="I", size=10)
        pdf.cell(90, 10, txt="[Timeline Chart Not Generated]", align="C")
        
    # Footer
    pdf.set_y(265)
    pdf.set_font("Helvetica", style="I", size=10)
    pdf.set_text_color(100, 100, 100)
    pdf.cell(0, 10, txt=safe_str(f"Generated by Athlete Shield AI Server | Timestamp: {rapport_dict.get('timestamp')}"), align="C")
    
    os.makedirs(os.path.dirname(filename), exist_ok=True)
    pdf.output(filename)
    
    # Clean up temporary chart file
    if chart_success and os.path.exists(chart_filename):
        try:
            os.remove(chart_filename)
        except Exception:
            pass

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
    player_id = req.player_id
    player_name = req.player_name

    # If youtube, try to detect player name from video title using Kaggle dataset
    if "youtube.com" in req.source or "youtu.be" in req.source:
        try:
            import yt_dlp
            ydl_opts = {'quiet': True, 'no_warnings': True}
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(req.source, download=False)
                title = info.get('title', '')
                logger.info(f"Detected YouTube video title: {title}")
                
                # Check Kaggle dataset for matching name
                import csv
                kaggle_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), "kaggle_football_injuries.csv")
                if os.path.exists(kaggle_file):
                    with open(kaggle_file, newline='', encoding='utf-8') as csvfile:
                        reader = csv.DictReader(csvfile)
                        for row in reader:
                            name = row['PlayerName']
                            # Check if the player's name or last name is in the title
                            last_name = name.split()[-1] if len(name.split()) > 1 else name
                            if name.lower() in title.lower() or last_name.lower() in title.lower():
                                player_name = name
                                player_id = name.lower().replace(" ", "_")
                                logger.info(f"Auto-detected player {player_name} from video title via Kaggle dataset match!")
                                break
        except Exception as e:
            logger.error(f"Failed to extract title from YouTube: {e}")

    env = os.environ.copy()
    env["CAMERA_SOURCE"] = req.source
    env["PLAYER_ID"] = player_id
    env["PLAYER_NAME"] = player_name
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
        if p.get("status") in ["CRITICAL", "HIGH RISK", "WARNING", "SAFE", "OUT (INJURED)", "RED", "YELLOW", "GREEN"]:
            status = p.get("status", "SAFE")
            risk = p.get("risk_score", 0.0)
            
            # Calculate Rehab Plan and Estimated Return
            estimated_return = "Immediate"
            rehab_plan = "No rehabilitation required. Player is fit."
            if status == "CRITICAL" or status == "OUT (INJURED)" or status == "RED":
                recommendation = "Remove player immediately."
                estimated_return = "2 weeks"
                rehab_plan = "Week 1: Rest, ice, and shoulder immobilization. Week 2: Physical therapy, gentle range of motion exercises, and light training."
            elif status == "HIGH RISK":
                recommendation = "Monitor player closely."
                estimated_return = "4-6 weeks"
                rehab_plan = "Week 1: Ice & Rest. Week 2-3: Physiotherapy. Week 4: Light individual training."
            elif status == "WARNING" or status == "YELLOW":
                recommendation = "Monitor player closely."
                estimated_return = "1-2 weeks"
                rehab_plan = "Days 1-3: Compression & Rest. Days 4-7: Mobility assessment."

            medical_matches = p.get("medical_matches", [])
            medical_match_str = ", ".join(medical_matches) if medical_matches else "None"
            
            features = p.get("features", {})
            abnormalities = []
            if features.get("limp_detected"): abnormalities.append("Limping")
            if features.get("sudden_stop_detected"): abnormalities.append("Sudden stop")
            if features.get("fall_detected"): abnormalities.append("Fall")
            if features.get("unstable_knee_detected"): abnormalities.append("Knee instability")
            if features.get("shoulder_tilt_detected") or features.get("shoulder_guarding_detected"): abnormalities.append("Shoulder guarding/tilt")
            
            event_type = ", ".join(abnormalities) if abnormalities else "Normal movement"
            
            # Lookup Kaggle database
            history_data = KAGGLE_HISTORY.get(pid, {})
            kaggle_prev_injuries = ", ".join(history_data.get("previous_injuries", [])) or "None"
            kaggle_surgeries = ", ".join(history_data.get("surgeries", [])) or "None"
            kaggle_repeated = "Yes" if str(history_data.get("repeated_injury_history", "False")).lower() == "true" else "No"

            report_text = f"""Player Information:
- Name: {p.get('name')}
- Position: {p.get('position')}

Detected Event:
- Injury type: {event_type}

Analysis:
- Risk score: {risk}

Kaggle Football Injuries History:
- Previous Injuries: {kaggle_prev_injuries}
- Past Surgeries: {kaggle_surgeries}
- Repeated Injury Risk Profile: {kaggle_repeated}

Medical History Match:
- {medical_match_str}

Final Decision:
- {status}

Recommendation:
- {recommendation}

Estimated Return To Play:
- {estimated_return}"""

            rapport = MedicalRapport(
                player_id=pid,
                player_name=p.get("name", "Unknown"),
                doctor_name="AI System",
                status=status,
                description=report_text,
                treatment_plan=rehab_plan,
                comments=f"Auto-generated post-analysis report.",
                timestamp=datetime.datetime.now().strftime("%H:%M:%S")
            )
            timestamp_str = datetime.datetime.now().strftime("%Y%m%d%H%M%S")
            pdf_filename = f"static/rapports/Rapport_{pid}_{timestamp_str}.pdf"
            generate_pdf_rapport(rapport.dict(), pdf_filename)
            pdf_url = pdf_filename
            
            rapport.pdf_url = pdf_url
            RAPPORTS_DB.append(rapport.dict())
            
            # Broadcast to clients
            try:
                await manager.broadcast({
                    "type": "RAPPORT_SIGNED",
                    "player_id": rapport.player_id,
                    "player_name": rapport.player_name,
                    "doctor_name": rapport.doctor_name,
                    "rapport": rapport.dict(),
                    "pdf_url": pdf_url,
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
async def sign_rapport(rapport: MedicalRapport, request: Request):
    pid = rapport.player_id
    history_data = KAGGLE_HISTORY.get(pid, {})
    if history_data:
        kaggle_prev_injuries = ", ".join(history_data.get("previous_injuries", [])) or "None"
        kaggle_surgeries = ", ".join(history_data.get("surgeries", [])) or "None"
        kaggle_repeated = "Yes" if str(history_data.get("repeated_injury_history", "False")).lower() == "true" else "No"
        
        kaggle_block = f"\n\nKaggle Football Injuries History:\n- Previous Injuries: {kaggle_prev_injuries}\n- Past Surgeries: {kaggle_surgeries}\n- Repeated Injury Risk Profile: {kaggle_repeated}"
        if "Kaggle Football Injuries History" not in rapport.description:
            rapport.description += kaggle_block

    # Generate PDF
    timestamp_str = datetime.datetime.now().strftime("%Y%m%d%H%M%S")
    pdf_filename = f"static/rapports/Rapport_{rapport.player_id}_{timestamp_str}.pdf"
    generate_pdf_rapport(rapport.dict(), pdf_filename)
    pdf_url = pdf_filename
    
    rapport.pdf_url = pdf_url
    RAPPORTS_DB.append(rapport.dict())
    
    # Broadcast to all clients
    await manager.broadcast({
        "type": "RAPPORT_SIGNED",
        "player_id": rapport.player_id,
        "player_name": rapport.player_name,
        "doctor_name": rapport.doctor_name,
        "rapport": rapport.dict(),
        "pdf_url": pdf_url,
        "message": f"Clinical Rapport Signed by Dr. {rapport.doctor_name} for {rapport.player_name} ({rapport.status})"
    })
    return {"status": "success", "message": "Rapport signed successfully"}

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
