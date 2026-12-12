"""
SQLite Persistence Layer for Athlete Shield (Dr. Safety)
Stores players catalog, injury alerts, and signed medical reports across server restarts.
"""

from __future__ import annotations

import json
import os
import sqlite3
from contextlib import contextmanager
from typing import Any, Dict, Generator, List, Optional

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "safety.db")


@contextmanager
def get_conn() -> Generator[sqlite3.Connection, None, None]:
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS alerts (
                id TEXT PRIMARY KEY,
                player_id TEXT NOT NULL,
                player_name TEXT NOT NULL,
                risk_score REAL NOT NULL,
                status TEXT NOT NULL,
                timestamp TEXT NOT NULL,
                description TEXT NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS reports (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                player_id TEXT NOT NULL,
                player_name TEXT NOT NULL,
                doctor_name TEXT NOT NULL,
                status TEXT NOT NULL,
                description TEXT NOT NULL,
                treatment_plan TEXT NOT NULL,
                comments TEXT NOT NULL,
                timestamp TEXT NOT NULL,
                pdf_url TEXT,
                recovery_duration TEXT DEFAULT '',
                confidence_score INTEGER DEFAULT 0,
                return_training_date TEXT DEFAULT '',
                return_match_date TEXT DEFAULT '',
                early_return_risk TEXT DEFAULT '',
                rehab_phases TEXT DEFAULT '',
                workload_progression TEXT DEFAULT '',
                health_score INTEGER DEFAULT 100,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS custom_players (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                club TEXT DEFAULT 'Botola Pro',
                jersey_number INTEGER DEFAULT 0,
                position TEXT DEFAULT 'Milieu',
                previous_injuries TEXT DEFAULT '[]',
                surgeries TEXT DEFAULT '[]',
                repeated_injury_history INTEGER DEFAULT 0
            );
            """
        )


def save_alert(alert: Dict[str, Any]) -> None:
    with get_conn() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO alerts (id, player_id, player_name, risk_score, status, timestamp, description)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                alert["id"],
                alert["player_id"],
                alert["player_name"],
                float(alert["risk_score"]),
                alert["status"],
                alert["timestamp"],
                alert["description"],
            ),
        )


def list_alerts(limit: int = 100) -> List[Dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, player_id, player_name, risk_score, status, timestamp, description FROM alerts ORDER BY created_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
        return [dict(r) for r in rows]


def clear_alerts() -> None:
    with get_conn() as conn:
        conn.execute("DELETE FROM alerts")


def save_report(report: Dict[str, Any]) -> None:
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO reports (
                player_id, player_name, doctor_name, status, description, treatment_plan,
                comments, timestamp, pdf_url, recovery_duration, confidence_score,
                return_training_date, return_match_date, early_return_risk,
                rehab_phases, workload_progression, health_score
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                report["player_id"],
                report["player_name"],
                report["doctor_name"],
                report["status"],
                report["description"],
                report["treatment_plan"],
                report["comments"],
                report["timestamp"],
                report.get("pdf_url"),
                report.get("recovery_duration", ""),
                int(report.get("confidence_score", 0)),
                report.get("return_training_date", ""),
                report.get("return_match_date", ""),
                report.get("early_return_risk", ""),
                report.get("rehab_phases", ""),
                report.get("workload_progression", ""),
                int(report.get("health_score", 100)),
            ),
        )


def list_reports(limit: int = 100) -> List[Dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT player_id, player_name, doctor_name, status, description, treatment_plan,
                   comments, timestamp, pdf_url, recovery_duration, confidence_score,
                   return_training_date, return_match_date, early_return_risk,
                   rehab_phases, workload_progression, health_score
            FROM reports ORDER BY id DESC LIMIT ?
            """,
            (limit,),
        ).fetchall()
        return [dict(r) for r in rows]


def upsert_custom_player(player: Dict[str, Any]) -> None:
    with get_conn() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO custom_players (
                id, name, club, jersey_number, position, previous_injuries, surgeries, repeated_injury_history
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                player["id"],
                player["name"],
                player.get("club", "Botola Pro"),
                int(player.get("jersey_number", 0)),
                player.get("position", "Milieu"),
                json.dumps(player.get("previous_injuries", [])),
                json.dumps(player.get("surgeries", [])),
                1 if player.get("repeated_injury_history", False) else 0,
            ),
        )


def list_custom_players() -> List[Dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM custom_players").fetchall()
        out = []
        for r in rows:
            out.append(
                {
                    "id": r["id"],
                    "name": r["name"],
                    "club": r["club"],
                    "jersey_number": r["jersey_number"],
                    "position": r["position"],
                    "previous_injuries": json.loads(r["previous_injuries"]),
                    "surgeries": json.loads(r["surgeries"]),
                    "repeated_injury_history": bool(r["repeated_injury_history"]),
                }
            )
        return out
