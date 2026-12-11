import json

import pytest
from fastapi.testclient import TestClient

from jarvis import llm
from jarvis.main import app

H = {"Authorization": "Bearer test-token"}


@pytest.fixture
def c():
    return TestClient(app)


def test_health_and_auth(c, monkeypatch):
    assert c.get("/api/health").json()["auth_configured"] is True
    assert c.get("/api/today").status_code == 401
    assert c.get("/api/today", headers={"Authorization": "Bearer nope"}).status_code == 401
    monkeypatch.setenv("JARVIS_TOKEN", "")
    assert c.get("/api/today", headers=H).status_code == 503


def test_today_seeds_routine_and_plan(c):
    r = c.get("/api/today", headers=H).json()
    assert r["weekday"] and isinstance(r["blocks"], list)
    routine = c.get("/api/routine", headers=H).json()["routine"]
    assert len(routine) == 13
    plan = c.get("/api/plan?days=7", headers=H).json()
    kinds = {n["kind"] for n in plan["nudges"]}
    assert "block_start" in kinds and "nightly_review" in kinds
    assert all(isinstance(n["id"], int) for n in plan["nudges"])


def test_task_crud_and_block_done(c):
    t = c.post("/api/tasks", headers=H, json={"title": "Dentist", "when": "kal subah 9 baje"}).json()
    assert t["due"].endswith("+05:00") and "T09:00" in t["due"]
    assert c.patch(f"/api/tasks/{t['id']}", headers=H, json={"status": "done"}).json()["status"] == "done"
    assert c.post("/api/tasks", headers=H, json={"title": "x", "when": "blah blah"}).status_code == 400
    block = c.get("/api/routine", headers=H).json()["routine"][0]
    assert c.post(f"/api/routine/{block['id']}/done", headers=H, json={"date": "2026-12-14"}).json()["done"]
    nb = c.post("/api/routine", headers=H, json={"day": "daily", "title": "Gym", "start": "20:00", "end": "21:00"}).json()
    assert nb["day"] == "Daily"
    assert c.post("/api/routine", headers=H, json={"day": "Mon", "title": "x", "start": "21:00", "end": "20:00"}).status_code == 400


def test_agent_offline_fallback_creates_proposal_then_confirm(c):
    r = c.post("/api/agent", headers=H, json={"text": "kal shaam 6 baje gym jana hai"}).json()
    assert r["offline"] and len(r["proposals"]) == 1
    p = r["proposals"][0]
    assert p["kind"] == "add_task" and "6:00 PM" in p["summary"]
    assert c.get("/api/tasks", headers=H).json()["tasks"] == []  # nothing saved before confirm
    assert c.post(f"/api/proposals/{p['id']}/confirm", headers=H).json()["ok"]
    tasks = c.get("/api/tasks", headers=H).json()["tasks"]
    assert len(tasks) == 1 and "T18:00" in tasks[0]["due"]
    assert c.post(f"/api/proposals/{p['id']}/confirm", headers=H).status_code == 404


def test_agent_with_tool_calls(c, monkeypatch):
    monkeypatch.setattr(llm, "available", lambda: True)
    script = iter([
        {"content": "", "tool_calls": [
            {"id": "1", "function": {"name": "remember", "arguments": json.dumps({"fact": "Gym evenings prefer karta hai"})}},
            {"id": "2", "function": {"name": "add_routine_block", "arguments": json.dumps(
                {"day": "Monday, Wednesday", "title": "Gym", "start": "20:00", "end": "21:00"})}},
            {"id": "3", "function": {"name": "add_task", "arguments": json.dumps({"title": "Report", "when": "gibberish"})}},
        ]},
        {"content": "Gym Monday aur Wednesday 8 baje tayyar hai — confirm kar dein."},
    ])
    seen = []
    monkeypatch.setattr(llm, "chat", lambda messages, tools=None, **k: seen.append(messages) or next(script))
    r = c.post("/api/agent", headers=H, json={"text": "Mon Wed raat 8 baje gym routine mein daal do"}).json()
    assert "Gym" in r["reply"]
    assert [p["kind"] for p in r["proposals"]] == ["add_routine_block"]
    assert r["actions"][0]["tool"] == "remember"
    tool_msgs = [m for m in seen[-1] if m["role"] == "tool"]
    assert "error" in tool_msgs[2]["content"]  # bad time is reported back to the model, not saved
    system = seen[0][0]["content"]
    assert "NOW:" in system and "REST OF WEEK:" in system and "University" in system
    c.post(f"/api/proposals/{r['proposals'][0]['id']}/confirm", headers=H)
    gyms = [b for b in c.get("/api/routine", headers=H).json()["routine"] if b["title"] == "Gym"]
    assert {b["day"] for b in gyms} == {"Monday", "Wednesday"}
    facts = c.get("/api/profile", headers=H).json()["facts"]
    assert facts[0]["text"].startswith("Gym")


def test_voice_rejects_empty_recording(c):
    r = c.post("/api/voice", headers=H, files={"audio": ("v.webm", b"x" * 26, "audio/webm")})
    assert r.status_code == 400


@pytest.mark.parametrize("text,title,when", [
    ("aaj shaam 7:30 ammi ko call karni hai", "Ammi ko call", "aaj shaam 7:30"),
    ("kal subah 9 baje dentist appointment", "Dentist appointment", "kal subah 9 baje"),
    ("parson 5pm client meeting", "Client meeting", "parson 5pm"),
    ("jarvis remind me to pay the bill friday 6 pm", "Pay the bill", "friday 6 pm"),
    ("gym jana hai shaam 6 baje", "Gym", "shaam 6 baje"),
    ("passport form bharna", "Passport form bharna", ""),
])
def test_offline_title_and_time_split(text, title, when):
    from jarvis.agent import fallback_title_and_when
    assert fallback_title_and_when(text) == (title, when)
