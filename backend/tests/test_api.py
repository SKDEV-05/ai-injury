import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient
from main import app

client = TestClient(app)


def test_root_and_catalog_endpoints():
    res = client.get("/")
    assert res.status_code == 200

    cat = client.get("/players/catalog")
    assert cat.status_code == 200
    players = cat.json()
    assert len(players) >= 20
    names = {p["name"] for p in players}
    assert "Abdelilah Hafidi" in names
    assert "Mahmoud Benhalib" in names


def test_presets_endpoint():
    res = client.get("/presets")
    assert res.status_code == 200
    presets = res.json()
    assert len(presets) >= 1
    assert any(p["id"] == "hafidi_acl" for p in presets)


def test_simulation_start_and_stop_lifecycle():
    res = client.post(
        "/start-analysis",
        json={
            "source": "simulation",
            "player_id": "abdelilah_hafidi",
            "player_name": "Abdelilah Hafidi",
            "player_number": 18,
            "player_position": "Milieu Offensif",
            "club": "Raja Club Athletic",
            "simulate": True,
            "loop_video": False,
        },
    )
    assert res.status_code == 200
    assert res.json()["status"] == "success"

    time.sleep(0.7)
    status = client.get("/analysis-status")
    assert status.status_code == 200
    assert status.json()["running"] is True

    stop = client.post("/stop-analysis")
    assert stop.status_code == 200
    assert stop.json()["status"] == "success"

    status_after = client.get("/analysis-status")
    assert status_after.json()["running"] is False
