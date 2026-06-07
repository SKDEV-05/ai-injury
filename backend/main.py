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
    if features.limp_detected: descs.append("Asymetrie de la marche / Boiterie")
    if features.fall_detected: descs.append("Chute detectee")
    if features.sudden_stop_detected: descs.append("Arret brutal detecte")
    return ", ".join(descs) if descs else "Mouvement normal"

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

def generate_pdf_rapport(rapport_dict, filename):
    pdf = PremiumPDF()
    pdf.add_page()
    
    # 1. Premium Header Banner
    pdf.set_fill_color(15, 23, 42) # Slate 900
    pdf.rect(0, 0, 210, 35, 'F')
    
    # Teal color bar
    pdf.set_fill_color(13, 148, 136) # Teal 600
    pdf.rect(0, 35, 210, 3, 'F')
    
    # Title
    pdf.set_y(8)
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", style="B", size=18)
    pdf.cell(0, 10, txt=remove_accents("RAPPORT MEDICAL SAFETY"), ln=True, align="C")
    
    # Subtitle
    pdf.set_font("Helvetica", style="I", size=10)
    pdf.set_text_color(13, 148, 136) # Teal 600
    pdf.cell(0, 6, txt=remove_accents("Evaluation Biomecanique de la Pose & Reeducation Sportive"), ln=True, align="C")
    
    pdf.set_text_color(0, 0, 0)
    pdf.set_y(44)
    
    # 2. Patient / Athlete Profile Card
    pdf.set_font("Helvetica", style="B", size=12)
    pdf.set_text_color(15, 23, 42) # Slate 900
    pdf.cell(0, 8, txt=remove_accents("1. INFORMATIONS GENERALES DE L'ATHLETE"), ln=True)
    pdf.set_text_color(0, 0, 0)
    
    # Draw grey card box for details
    pdf.set_fill_color(248, 250, 252) # Slate 50
    pdf.set_draw_color(226, 232, 240) # Slate 200
    pdf.rect(15, 52, 180, 28, 'DF')
    
    pdf.set_y(54)
    pdf.set_font("Helvetica", style="B", size=9)
    pdf.set_x(20)
    pdf.cell(85, 6, txt=remove_accents(f"NOM DE L'ATHLETE :  {rapport_dict.get('player_name')}"))
    pdf.cell(85, 6, txt=remove_accents(f"IDENTIFIANT UNIQUE :  {rapport_dict.get('player_id')}"), ln=True)
    
    pdf.set_x(20)
    pid = rapport_dict.get('player_id')
    p_info = PLAYERS_DB.get(pid, {})
    position = p_info.get("position", "Milieu de terrain")
    pdf.cell(85, 6, txt=remove_accents(f"POSTE SUR LE TERRAIN :  {position}"))
    pdf.cell(85, 6, txt=remove_accents(f"SPORT / CLUB DIRECT :  Football / Raja Casablanca"), ln=True)
    
    # Status Banner
    pdf.set_x(20)
    status = rapport_dict.get('status', 'UNKNOWN')
    status_label = f"STATUT CLINIQUE :  {status}"
    pdf.cell(85, 8, txt=remove_accents(status_label))
    
    # Draw colored badge next to it
    status_y = pdf.get_y() + 1.5
    if status in ["CRITICAL", "OUT (INJURED)", "RED"]:
        pdf.set_fill_color(239, 68, 68) # Red 500
        pdf.set_text_color(255, 255, 255)
        pdf.rect(135, status_y, 45, 5, 'F')
        pdf.set_y(status_y - 1.5)
        pdf.set_x(135)
        pdf.set_font("Helvetica", style="B", size=8)
        pdf.cell(45, 8, txt=remove_accents("URGENCE MEDICALE"), align="C", ln=True)
    elif status in ["HIGH RISK", "WARNING", "YELLOW"]:
        pdf.set_fill_color(245, 158, 11) # Orange 500
        pdf.set_text_color(255, 255, 255)
        pdf.rect(135, status_y, 45, 5, 'F')
        pdf.set_y(status_y - 1.5)
        pdf.set_x(135)
        pdf.set_font("Helvetica", style="B", size=8)
        pdf.cell(45, 8, txt=remove_accents("VIGILANCE ACCRUE"), align="C", ln=True)
    else:
        pdf.set_fill_color(16, 185, 129) # Emerald 500
        pdf.set_text_color(255, 255, 255)
        pdf.rect(135, status_y, 45, 5, 'F')
        pdf.set_y(status_y - 1.5)
        pdf.set_x(135)
        pdf.set_font("Helvetica", style="B", size=8)
        pdf.cell(45, 8, txt=remove_accents("APTE AU JEU"), align="C", ln=True)
        
    pdf.set_text_color(0, 0, 0)
    pdf.set_y(84)
    
    # 3. Medical History Section (Kaggle Dataset)
    history_data = KAGGLE_HISTORY.get(pid, {})
    if history_data:
        pdf.set_font("Helvetica", style="B", size=12)
        pdf.set_text_color(15, 23, 42) # Slate 900
        pdf.cell(0, 8, txt=remove_accents("2. HISTORIQUE DES BLESSURES DE L'ATHLETE (Base Kaggle)"), ln=True)
        pdf.set_text_color(0, 0, 0)
        
        pdf.set_fill_color(248, 250, 252) # Slate 50
        pdf.rect(15, 92, 180, 22, 'DF')
        
        pdf.set_y(94)
        pdf.set_font("Helvetica", size=9)
        prev_injuries = ", ".join(history_data.get("previous_injuries", [])) or "Aucune"
        surgeries = ", ".join(history_data.get("surgeries", [])) or "Aucune"
        repeated = "Oui" if str(history_data.get("repeated_injury_history", "False")).lower() == "true" else "Non"
        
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
        
        pdf.set_y(118)
    else:
        pdf.set_y(84)
        
    # 4. Clinical Biomechanical Pose Analysis
    pdf.set_font("Helvetica", style="B", size=12)
    pdf.set_text_color(15, 23, 42) # Slate 900
    pdf.cell(0, 8, txt=remove_accents("3. ANALYSE BIOMECANIQUE DES MOUVEMENTS (IA)"), ln=True)
    pdf.set_text_color(0, 0, 0)
    
    pdf.set_font("Helvetica", size=9)
    description = rapport_dict.get('description', '')
    if "Kaggle Football Injuries History:" in description:
        description = description.split("Kaggle Football Injuries History:")[0].strip()
    
    pdf.set_fill_color(255, 255, 255)
    pdf.set_x(15)
    pdf.multi_cell(180, 5, txt=remove_accents(description), border=1)
    
    # 5. Program Page
    pdf.add_page()
    pdf.set_y(24)
    
    pdf.set_font("Helvetica", style="B", size=12)
    pdf.set_text_color(15, 23, 42) # Slate 900
    pdf.cell(0, 8, txt=remove_accents("4. PROGRAMME DE REHABILITATION MENSUEL CLINIQUE"), ln=True)
    pdf.set_text_color(0, 0, 0)
    
    # Table layout for recovery program
    # Header of table
    pdf.set_fill_color(30, 41, 59) # Slate 800
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", style="B", size=9)
    pdf.cell(20, 7, txt=remove_accents("Periode"), border=1, fill=True, align="C")
    pdf.cell(90, 7, txt=remove_accents("Objectifs & Activites de Reeducation"), border=1, fill=True, align="C")
    pdf.cell(70, 7, txt=remove_accents("Recommandations Nutritionnelles"), border=1, fill=True, align="C", ln=True)
    
    pdf.set_text_color(0, 0, 0)
    
    treatment = rapport_dict.get('treatment_plan', '')
    is_acl_rehab = "6-9" in treatment or "6-9 MOIS" in treatment or status in ["CRITICAL", "OUT (INJURED)", "RED"]
    
    if is_acl_rehab:
        phases = [
            ("Mois 1", 
             "Controle de l'oedeme (cryo), flexion passive <90 deg, preservation du quad. Renforcement haut du corps.", 
             "Proteines (2g/kg), Collagene (10g/j), Vitamine C & Omega-3 pour reduire l'inflammation."),
            ("Mois 2", 
             "Marche normale sans bequilles, flexion du genou a 120 deg, squats legers guides sur presse horizontale.", 
             "Calcium (1000mg/j), Vitamine D (2000 UI/j) et apport calorique controle pour eviter la prise de poids."),
            ("Mois 3", 
             "Flexion complete, proprioception active, presse legere. Debut natation (bras seuls, pas de brasse).", 
             "Hydratation elevee (>3L/j), antioxydants (baies, epinards) pour limiter le stress oxydatif articulaire."),
            ("Mois 4-5", 
             "Course rectiligne progressive sur pelouse. Footing continu leger, squats complets et presse a cuisses.", 
             "Augmentation progressive des glucides complexes (avoine, riz complet) pour soutenir l'effort cardiovasculaire."),
            ("Mois 6-7", 
             "Entrainement d'agilite avec changements de direction et pivots legers. Echelle de rythme, passes au sol (Raja).", 
             "Creatine (3-5g/j) pour la puissance explosive musculaire. Poursuite du collagene avant l'effort."),
            ("Mois 8-9", 
             "Integration aux entrainements collectifs avec contacts, pivots rapides, tests physiques de match reels.", 
             "Repas riche en glucides complexes pre-effort. Hydratation avec electrolytes (magnesium, sodium).")
        ]
    else:
        phases = [
            ("Semaine 1", 
             "Immobilisation de l'epaule (echarpe), glacage frequent (3x/j), mobilite passive poignet/doigts.", 
             "Aliments anti-inflammatoires (poissons gras, avoine, curcuma). Hydratation constante."),
            ("Semaine 2", 
             "Exercices pendulaires de Codman, mobilite passive assistee sous 90 deg. Velo elliptique sans impact.", 
             "Apports en proteines de lactoserum (whey) et antioxydants pour la preservation musculaire."),
            ("Sem. 3-4", 
             "Amplitude active complete, renforcement avec elastiques legers. Travail technique ballon au pied.", 
             "Apports stables en magnesium, zinc et collagene pour renforcer les tendons et la coiffe.")
        ]
        
    for period, goals, diet in phases:
        start_y = pdf.get_y()
        
        pdf.set_y(start_y)
        pdf.set_x(15)
        pdf.set_font("Helvetica", style="B", size=8)
        pdf.multi_cell(20, 5, txt=remove_accents(period), border=0, align="C")
        y_col1 = pdf.get_y()
        
        pdf.set_y(start_y)
        pdf.set_x(35)
        pdf.set_font("Helvetica", size=7.5)
        pdf.multi_cell(90, 4, txt=remove_accents(goals), border=0, align="L")
        y_col2 = pdf.get_y()
        
        pdf.set_y(start_y)
        pdf.set_x(125)
        pdf.set_font("Helvetica", size=7.5)
        pdf.multi_cell(70, 4, txt=remove_accents(diet), border=0, align="L")
        y_col3 = pdf.get_y()
        
        max_y = max(y_col1, y_col2, y_col3)
        row_height = max_y - start_y
        
        pdf.rect(15, start_y, 20, row_height)
        pdf.rect(35, start_y, 90, row_height)
        pdf.rect(125, start_y, 70, row_height)
        
        pdf.set_y(max_y)
        
    pdf.ln(5)
    
    # 5. Nutrition Guide Panel
    pdf.set_font("Helvetica", style="B", size=12)
    pdf.set_text_color(15, 23, 42) # Slate 900
    pdf.cell(0, 8, txt=remove_accents("5. DIRECTIVES DE NUTRITION ET COMPLEMENTATION CIBLEE"), ln=True)
    pdf.set_text_color(0, 0, 0)
    
    pdf.set_fill_color(240, 253, 250) # Light Teal 50
    pdf.set_draw_color(13, 148, 136) # Teal 600
    pdf.rect(15, pdf.get_y(), 180, 32, 'DF')
    
    nutrition_y = pdf.get_y() + 2
    pdf.set_y(nutrition_y)
    pdf.set_font("Helvetica", style="B", size=8)
    pdf.set_text_color(13, 148, 136) # Teal
    pdf.set_x(20)
    pdf.cell(0, 5, txt=remove_accents("RECOMMANDATIONS DIETETIQUES CLES POUR ACCELERER LA REGENERATION TISSULAIRE :"), ln=True)
    pdf.set_text_color(0, 0, 0)
    pdf.set_font("Helvetica", size=7.5)
    pdf.set_x(20)
    pdf.cell(0, 4, txt=remove_accents("- ENERGIE ET CALORIES : Controle de l'apport en adequation avec la depense pour eviter le surpoids sur l'articulation."), ln=True)
    pdf.set_x(20)
    pdf.cell(0, 4, txt=remove_accents("- MACRONUTRIMENTS : 2g/kg de proteines de haute valeur biologique (whey, oeufs, dinde) repartis sur la journee."), ln=True)
    pdf.set_x(20)
    pdf.cell(0, 4, txt=remove_accents("- COLLAGENE ACTIF : 10g de peptides de collagene hydrolyse avec 500mg de Vitamine C pris 1h avant la reeducation."), ln=True)
    pdf.set_x(20)
    pdf.cell(0, 4, txt=remove_accents("- APPORTS DE SOUTIEN : Omega-3 (EPA/DHA 2g/j), Calcium (1000mg) et Vitamine D3 (2000 UI/j) pour stimuler la greffe osseuse."), ln=True)
    
    pdf.ln(6)
    
    # 6. Specific Sport Details Section (Football - Raja Casablanca)
    pdf.set_y(pdf.get_y() + 4)
    pdf.set_font("Helvetica", style="B", size=12)
    pdf.set_text_color(15, 23, 42) # Slate 900
    pdf.cell(0, 8, txt=remove_accents("6. PHASES DE TRANSITION DU FOOTBALL (RAJA CASABLANCA)"), ln=True)
    pdf.set_text_color(0, 0, 0)
    
    pdf.set_font("Helvetica", size=8)
    pdf.set_x(15)
    sport_desc = (
        "Reintegration progressive sur les terrains d'entrainement de l'equipe du Raja Casablanca. "
        "Les exercices specifiques au football comprennent : travail d'echelle d'agilite, manipulation du ballon a "
        "l'arret puis en footing rectiligne (Mois 4-5). Puis pivots legers et changements d'appuis (Mois 6-7). "
        "Enfin, integration des sauts, passes a longue distance, acceleration et contacts lors de duels en match (Mois 8-9) "
        "sous condition d'une asymetrie musculaire quad / ischio inferieure a 10% lors des tests de force."
    )
    pdf.multi_cell(180, 4, txt=remove_accents(sport_desc))
    
    # 7. Images page
    pdf.add_page()
    pdf.set_y(24)
    
    pdf.set_font("Helvetica", style="B", size=12)
    pdf.set_text_color(15, 23, 42) # Slate 900
    pdf.cell(0, 8, txt=remove_accents("7. IMAGES ET GRAPHIQUE CLINIQUE TEMPOREL DE L'INCIDENT"), ln=True)
    pdf.set_text_color(0, 0, 0)
    pdf.ln(2)
    
    current_y = pdf.get_y()
    base_dir = os.path.dirname(os.path.abspath(__file__))
    hafidi_img_path = os.path.join(base_dir, "hafidi_injury_image.png")
    
    player_history = []
    if pid in PLAYERS_DB:
        player_history = PLAYERS_DB[pid].get('history', [])
        
    chart_filename = f"static/rapports/chart_{pid}_{datetime.now().strftime('%Y%m%d%H%M%S')}.png"
    chart_success = generate_injury_chart(player_history, chart_filename)
    
    if os.path.exists(hafidi_img_path):
        pdf.image(hafidi_img_path, x=15, y=current_y, w=85, h=55)
        pdf.rect(15, current_y, 85, 55)
        pdf.set_y(current_y + 57)
        pdf.set_x(15)
        pdf.set_font("Helvetica", style="I", size=7.5)
        pdf.cell(85, 5, txt=remove_accents("Image 1 : Anomalie de flexion et instabilite articulaire du genou"), align="C")
    else:
        pdf.rect(15, current_y, 85, 55)
        pdf.set_y(current_y + 25)
        pdf.set_x(15)
        pdf.set_font("Helvetica", style="I", size=8.5)
        pdf.cell(85, 10, txt=remove_accents("[Image de flexion du genou indisponible]"), align="C")
        
    if chart_success and os.path.exists(chart_filename):
        pdf.image(chart_filename, x=110, y=current_y, w=85, h=55)
        pdf.rect(110, current_y, 85, 55)
        pdf.set_y(current_y + 57)
        pdf.set_x(110)
        pdf.set_font("Helvetica", style="I", size=7.5)
        pdf.cell(85, 5, txt=remove_accents("Graphique 2 : Chronologie de la charge et du score de risque"), align="C")
    else:
        pdf.rect(110, current_y, 85, 55)
        pdf.set_y(current_y + 25)
        pdf.set_x(110)
        pdf.set_font("Helvetica", style="I", size=8.5)
        pdf.cell(85, 10, txt=remove_accents("[Courbe temporelle de risque non disponible]"), align="C")
        
    # Signature Section
    pdf.set_y(current_y + 68)
    pdf.set_font("Helvetica", style="B", size=12)
    pdf.set_text_color(15, 23, 42) # Slate 900
    pdf.cell(0, 8, txt=remove_accents("8. COMMENTAIRES CLINIQUE ET VALIDATION MEDICALE"), ln=True)
    pdf.set_text_color(0, 0, 0)
    
    doctor_name = rapport_dict.get('doctor_name', 'AI System')
    comments = rapport_dict.get('comments', 'Aucun commentaire medical additionnel.')
    timestamp = rapport_dict.get('timestamp', '')
    
    pdf.set_font("Helvetica", size=9)
    pdf.cell(0, 5, txt=remove_accents("Remarques du medecin traitant du Raja Casablanca :"), ln=True)
    pdf.set_fill_color(255, 255, 255)
    pdf.set_x(15)
    pdf.multi_cell(180, 5, txt=remove_accents(comments), border=1)
    
    pdf.ln(5)
    
    pdf.set_x(15)
    pdf.set_font("Helvetica", style="B", size=9)
    pdf.cell(90, 5, txt=remove_accents(f"Nom du medecin traitant : {doctor_name}"))
    pdf.cell(90, 5, txt=remove_accents("Signature et cachet du club :"), ln=True)
    
    sig_y = pdf.get_y() + 8
    pdf.line(110, sig_y, 180, sig_y)
    
    pdf.set_y(sig_y + 2)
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
            estimated_return = "Immediat"
            rehab_plan = "Aucune reeducation requise. Le joueur est apte."
            recommendation = "Aucune action requise."
            if status == "CRITICAL" or status == "OUT (INJURED)" or status == "RED":
                recommendation = "Retirer le joueur immediatement."
                # Check for knee joint injury vs shoulder
                features = p.get("features", {})
                if features.get("unstable_knee_detected") or features.get("limp_detected"):
                    estimated_return = "6-9 mois"
                    rehab_plan = (
                        "PLAN DE REEDUCATION (6-9 MOIS) - FOOTBALL (RAJA) :\n"
                        "- Mois 1 : Controle de l'oedeme, flexion passive (<90 deg), renforcement du haut du corps. Nutrition : Proteines 2g/kg, collagene (10g/j), Vitamine C & Omega-3 (anti-inflammatoire).\n"
                        "- Mois 2 : Flexion a 120 deg, marche normale sans bequilles, squats legers guides. Nutrition : Calcium (1000mg/j), Vitamine D (2000 UI/j), apport calorique controle.\n"
                        "- Mois 3 : Flexion complete, proprioception active sur presse legere. Sport : Natation (bras uniquement, pas de brasse). Nutrition : Hydratation elevee (>3L/j), antioxydants (baies, epinards).\n"
                        "- Mois 4-5 : Course rectiligne progressive sur tapis/pelouse. Sport : Footing continu leger et presse a cuisses. Nutrition : Augmentation des glucides complexes (riz, avoine) pour l'effort.\n"
                        "- Mois 6-7 : Entrainement d'agilite avec changements de direction lineaires et pivots legers. Sport : Echelle de rythme, passes au sol sur le terrain du Raja. Nutrition : Creatine (3-5g/j).\n"
                        "- Mois 8-9 : Integration progressive aux entrainements collectifs et tests physiques de match. Sport : Duels avec contact et match d'entrainement. Nutrition : Repas riche en glucides pre-effort."
                    )
                else:
                    estimated_return = "2-4 semaines"
                    rehab_plan = (
                        "PLAN DE REEDUCATION DE L'EPAULE (2-4 SEMAINES) :\n"
                        "- Semaine 1 : Echarpe d'immobilisation de l'epaule, glacage (3x/j), mobilite passive poignet/doigts. Nutrition : Aliments anti-inflammatoires (poissons gras, avoine, baies).\n"
                        "- Semaine 2 : Exercices pendulaires (Codman), mobilite passive assistee (<90 deg). Nutrition : Whey proteine, antioxydants. Activite : Velo elliptique sans impact.\n"
                        "- Semaines 3-4 : Amplitude active complete, renforcement progressif avec elastiques legers. Nutrition : Magnesium, hydratation reguliere. Activite : Passes au pied, gainage dynamique."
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
            elif status == "WARNING" or status == "YELLOW":
                recommendation = "Surveiller le joueur de pres."
                estimated_return = "1-2 semaines"
                rehab_plan = (
                    "PLAN DE VIGILANCE ACTIVE (1-2 SEMAINES) :\n"
                    "- Jours 1-3 : Compression & Repos. Nutrition : Hydratation riche en electrolytes (magnesium, potassium).\n"
                    "- Jours 4-7 : Evaluation clinique de la mobilite. Activite : Travail d'activation articulaire."
                )

            medical_matches = p.get("medical_matches", [])
            medical_match_str = ", ".join(medical_matches) if medical_matches else "None"
            
            features = p.get("features", {})
            abnormalities = []
            if features.get("limp_detected"): abnormalities.append("Boiterie / Asymetrie de la marche")
            if features.get("sudden_stop_detected"): abnormalities.append("Arret brutal / Deceleration excessive")
            if features.get("fall_detected"): abnormalities.append("Chute")
            if features.get("unstable_knee_detected"): abnormalities.append("Instabilite articulaire du genou")
            if features.get("shoulder_tilt_detected") or features.get("shoulder_guarding_detected"): abnormalities.append("Traumatisme de l'epaule / Protection")
            
            event_type = ", ".join(abnormalities) if abnormalities else "Mouvement normal"
            
            # Lookup Kaggle database
            history_data = KAGGLE_HISTORY.get(pid, {})
            kaggle_prev_injuries = ", ".join(history_data.get("previous_injuries", [])) or "Aucun"
            kaggle_surgeries = ", ".join(history_data.get("surgeries", [])) or "Aucun"
            kaggle_repeated = "Oui" if str(history_data.get("repeated_injury_history", "False")).lower() == "true" else "Non"

            report_text = f"""Informations du Joueur :
- Nom : {p.get('name')}
- Poste : {p.get('position')}

Evenement Detecte :
- Type d'anomalie : {event_type}

Analyse de l'IA :
- Score de risque : {risk}

Historique des Blessures Kaggle :
- Blessures precedentes : {translate_medical_terms(kaggle_prev_injuries)}
- Chirurgies passees : {translate_medical_terms(kaggle_surgeries)}
- Profil de blessures repetitives : {translate_medical_terms(kaggle_repeated)}

Correspondance de l'Historique Medical :
- {translate_medical_terms(medical_match_str)}

Decision Clinique :
- {status}

Recommandation :
- {recommendation}

Retour Estime au Jeu :
- {estimated_return}"""

            rapport = MedicalRapport(
                player_id=pid,
                player_name=p.get("name", "Unknown"),
                doctor_name="AI System",
                status=status,
                description=report_text,
                treatment_plan=rehab_plan,
                comments=f"Rapport d'analyse automatique genere.",
                timestamp=datetime.now().strftime("%H:%M:%S")
            )
            timestamp_str = datetime.now().strftime("%Y%m%d%H%M%S")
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
                    "message": f"Rapport automatique genere par l'IA pour {rapport.player_name} ({rapport.status})"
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
        
        kaggle_block = f"\n\nHistorique medical Kaggle :\n- Blessures anterieures : {translate_medical_terms(kaggle_prev_injuries)}\n- Chirurgies passees : {translate_medical_terms(kaggle_surgeries)}\n- Risque de recidive : {translate_medical_terms(kaggle_repeated)}"
        if "Historique medical Kaggle" not in rapport.description:
            rapport.description += kaggle_block

    # Generate PDF
    timestamp_str = datetime.now().strftime("%Y%m%d%H%M%S")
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
        "message": f"Rapport clinique signe par le Dr. {rapport.doctor_name} pour {rapport.player_name} ({rapport.status})"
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
