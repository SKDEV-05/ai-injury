import asyncio
import os
import sys

import httpx

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from main import app


def _req(method: str, path: str, **kwargs):
    async def _call():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as client:
            return await client.request(method, path, **kwargs)

    return asyncio.run(_call())


def test_root_and_catalog_endpoints():
    res = _req("GET", "/")
    assert res.status_code == 200

    cat = _req("GET", "/players/catalog")
    assert cat.status_code == 200
    players = cat.json()
    assert len(players) >= 20
    names = {p["name"] for p in players}
    assert "Abdelilah Hafidi" in names
    assert "Mahmoud Benhalib" in names


def test_presets_endpoint():
    res = _req("GET", "/presets")
    assert res.status_code == 200
    presets = res.json()
    assert len(presets) >= 1
    assert any(p["id"] == "hafidi_acl" for p in presets)


def test_simulation_start_and_stop_lifecycle():
    async def _lifecycle():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as client:
            res = await client.post(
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

            await asyncio.sleep(0.6)
            status = await client.get("/analysis-status")
            assert status.status_code == 200
            assert status.json()["running"] is True

            stop = await client.post("/stop-analysis")
            assert stop.status_code == 200
            assert stop.json()["status"] == "success"

            status_after = await client.get("/analysis-status")
            assert status_after.status_code == 200
            assert status_after.json()["running"] is False

    asyncio.run(_lifecycle())
