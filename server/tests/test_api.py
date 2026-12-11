import json

import pytest

from conftest import make_user
from jarvis import llm


# ------------------------------------------------------------------ core (as an approved user)
def test_health_and_auth_required(c):
    h = c.get("/api/health").json()
    assert h["auth_configured"] and h["admin_configured"]
    assert c.get("/api/today").status_code == 401
    assert c.get("/api/today", headers={"Authorization": "Bearer nope"}).status_code == 401


def test_new_user_starts_empty_and_plans(c, H):
    me = c.get("/api/auth/me", headers=H).json()
    assert me["onboarded"] is False and me["user"]["role"] == "user"
    assert c.get("/api/routine", headers=H).json()["routine"] == []
    assert c.get("/api/today", headers=H).status_code == 200
    plan = c.get("/api/plan?days=7", headers=H).json()
    assert any(n["kind"] == "nightly_review" for n in plan["nudges"])


def test_task_crud_and_block_done(c, H):
    t = c.post("/api/tasks", headers=H, json={"title": "Dentist", "when": "kal subah 9 baje"}).json()
    assert t["due"].endswith("+05:00") and "T09:00" in t["due"]
    assert c.patch(f"/api/tasks/{t['id']}", headers=H, json={"status": "done"}).json()["status"] == "done"
    assert c.post("/api/tasks", headers=H, json={"title": "x", "when": "blah blah"}).status_code == 400
    nb = c.post("/api/routine", headers=H, json={"day": "daily", "title": "Gym", "start": "20:00", "end": "21:00"}).json()
    assert nb["day"] == "Daily"
    assert c.post(f"/api/routine/{nb['id']}/done", headers=H, json={"date": "2026-12-14"}).json()["done"]
    assert c.post("/api/routine", headers=H, json={"day": "Mon", "title": "x", "start": "21:00", "end": "20:00"}).status_code == 400


def test_agent_offline_fallback_creates_proposal_then_confirm(c, H):
    r = c.post("/api/agent", headers=H, json={"text": "kal shaam 6 baje gym jana hai"}).json()
    assert r["offline"] and len(r["proposals"]) == 1
    p = r["proposals"][0]
    assert p["kind"] == "add_task" and "6:00 PM" in p["summary"]
    assert c.get("/api/tasks", headers=H).json()["tasks"] == []
    assert c.post(f"/api/proposals/{p['id']}/confirm", headers=H).json()["ok"]
    tasks = c.get("/api/tasks", headers=H).json()["tasks"]
    assert len(tasks) == 1 and "T18:00" in tasks[0]["due"]
    assert c.post(f"/api/proposals/{p['id']}/confirm", headers=H).status_code == 404


def test_agent_with_tool_calls(c, admin, monkeypatch):
    H = admin  # admin uses the server's keys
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
    assert [p["kind"] for p in r["proposals"]] == ["add_routine_block"]
    assert r["actions"][0]["tool"] == "remember"
    assert "error" in [m for m in seen[-1] if m["role"] == "tool"][2]["content"]
    assert "NOW:" in seen[0][0]["content"] and "REST OF WEEK:" in seen[0][0]["content"]
    c.post(f"/api/proposals/{r['proposals'][0]['id']}/confirm", headers=H)
    gyms = [b for b in c.get("/api/routine", headers=H).json()["routine"] if b["title"] == "Gym"]
    assert {b["day"] for b in gyms} == {"Monday", "Wednesday"}


def test_voice_rejects_empty_recording(c, H):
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


# ------------------------------------------------------------------ accounts & approval
def test_signup_pending_until_admin_approves(c, admin):
    r = c.post("/api/auth/signup", json={"email": "Sara@Example.com", "password": "password123", "name": "Sara"}).json()
    assert r["user"]["status"] == "pending" and "token" not in r
    login = c.post("/api/auth/login", json={"email": "sara@example.com", "password": "password123"})
    assert login.status_code == 403 and "review" in login.json()["detail"]
    pending = c.get("/api/admin/users?status=pending", headers=admin).json()
    assert pending["pending"] == 1 and pending["users"][0]["email"] == "sara@example.com"
    c.post(f"/api/admin/users/{r['user']['id']}/status", headers=admin, json={"status": "active"})
    ok = c.post("/api/auth/login", json={"email": "sara@example.com", "password": "password123"})
    assert ok.status_code == 200 and ok.json()["token"]


def test_signup_validation_and_duplicates(c, admin):
    assert c.post("/api/auth/signup", json={"email": "bad", "password": "password123", "name": "x"}).status_code == 400
    assert c.post("/api/auth/signup", json={"email": "a@b.co", "password": "short", "name": "x"}).status_code == 400
    assert c.post("/api/auth/signup", json={"email": "anas@example.com", "password": "password123", "name": "x"}).status_code == 409


def test_non_admin_cannot_use_admin_routes(c, H):
    assert c.get("/api/admin/users", headers=H).status_code == 403


def test_rejected_or_disabled_user_loses_access(c, admin):
    H2 = make_user(c, "zed@example.com", "Zed", approve_with=admin)
    assert c.get("/api/today", headers=H2).status_code == 200
    zid = c.get("/api/auth/me", headers=H2).json()["user"]["id"]
    c.post(f"/api/admin/users/{zid}/status", headers=admin, json={"status": "disabled"})
    assert c.get("/api/today", headers=H2).status_code == 401


def test_login_lockout_after_many_failures(c, H):
    for _ in range(8):
        assert c.post("/api/auth/login", json={"email": "ali@example.com", "password": "wrong-pass"}).status_code == 401
    r = c.post("/api/auth/login", json={"email": "ali@example.com", "password": "password123"})
    assert r.status_code == 429


def test_users_cannot_see_each_others_data(c, admin, H):
    H2 = make_user(c, "bob@example.com", "Bob", approve_with=admin)
    t = c.post("/api/tasks", headers=H, json={"title": "Ali secret", "when": "kal 5pm"}).json()
    b = c.post("/api/routine", headers=H, json={"day": "Monday", "title": "Ali gym", "start": "08:00", "end": "09:00"}).json()
    assert c.get("/api/tasks", headers=H2).json()["tasks"] == []
    assert c.get("/api/routine", headers=H2).json()["routine"] == []
    assert c.patch(f"/api/tasks/{t['id']}", headers=H2, json={"status": "done"}).status_code == 404
    assert c.delete(f"/api/routine/{b['id']}", headers=H2).json()["ok"] is False
    assert c.post(f"/api/routine/{b['id']}/done", headers=H2, json={}).status_code == 404
    assert c.get("/api/tasks", headers=H).json()["tasks"][0]["status"] == "planned"


def test_legacy_single_user_data_moves_to_admin(c):
    from jarvis.db import get_db
    get_db().routine.insert_one({"_id": "old1", "day": "Friday", "title": "Office", "start": "09:00", "end": "18:00"})
    get_db().profile.insert_one({"_id": "me", "name": "Anas", "settings": {"theme": "jarvis"}, "facts": []})
    A = make_user(c, "anas@example.com", "Anas")
    assert [b["title"] for b in c.get("/api/routine", headers=A).json()["routine"]] == ["Office"]
    me = c.get("/api/auth/me", headers=A).json()
    assert me["onboarded"] is True and me["settings"]["theme"] == "jarvis" and me["user"]["role"] == "admin"


def test_own_groq_key_for_everyone(c, admin, H, monkeypatch):
    from jarvis import llm
    monkeypatch.setattr(llm, "check_key", lambda k: None if "c" * 40 in k else ("x" * 40 not in k))
    assert c.get("/api/auth/me", headers=H).json()["llm"] is False
    assert c.put("/api/auth/groq-key", headers=H, json={"key": "not-a-key"}).status_code == 400
    assert c.put("/api/auth/groq-key", headers=H, json={"key": "gsk_" + "a" * 40}).json()["ok"]
    assert c.get("/api/auth/me", headers=H).json()["llm"] is True
    from jarvis.db import get_db
    stored = get_db().users.find_one({"email": "ali@example.com"})["groq_key_enc"]
    assert "gsk_" not in stored  # encrypted at rest
    # Groq rejects the key -> clear message; Groq unreachable -> saved anyway
    assert "didn't accept" in c.put("/api/auth/groq-key", headers=H, json={"key": "gsk_" + "x" * 40}).json()["detail"]
    assert c.put("/api/auth/groq-key", headers=H, json={"key": "gsk_" + "c" * 40}).json()["ok"]
    # the admin (no server keys here) can add a personal key too
    assert c.get("/api/auth/me", headers=admin).json()["llm"] is False
    assert c.put("/api/auth/groq-key", headers=admin, json={"key": "gsk_" + "b" * 40}).json()["ok"]
    assert c.get("/api/auth/me", headers=admin).json()["llm"] is True


def test_ticked_tasks_stay_on_their_day_and_can_be_unticked(c, H):
    from jarvis import repo
    d = repo.now().date().isoformat()
    t = c.post("/api/tasks", headers=H, json={"title": "Call Ammi", "when": f"{d} 23:50", "duration_minutes": 45}).json()
    assert t["duration_minutes"] == 45
    any_ = c.post("/api/tasks", headers=H, json={"title": "Buy milk"}).json()
    for x in (t, any_):
        c.patch(f"/api/tasks/{x['id']}", headers=H, json={"status": "done"})
    day = c.get("/api/today", headers=H).json()
    assert [(x["title"], x["status"]) for x in day["tasks"]] == [("Call Ammi", "done")]
    assert ("Buy milk", "done") in [(x["title"], x["status"]) for x in day["inbox"]]
    c.patch(f"/api/tasks/{t['id']}", headers=H, json={"status": "planned"})
    day = c.get("/api/today", headers=H).json()
    assert day["tasks"][0]["status"] == "planned" and day["tasks"][0].get("done_at") is None
    # edit: new length, then make it an anytime task
    assert c.patch(f"/api/tasks/{t['id']}", headers=H, json={"duration_minutes": 90}).json()["duration_minutes"] == 90
    assert c.patch(f"/api/tasks/{t['id']}", headers=H, json={"anytime": True}).json()["due"] is None


def test_change_password_invalidates_old_sessions(c, H):
    r = c.post("/api/auth/password", headers=H, json={"old": "password123", "new": "newpassword456"})
    new_h = {"Authorization": f"Bearer {r.json()['token']}"}
    assert c.get("/api/today", headers=new_h).status_code == 200
    assert c.post("/api/auth/login", json={"email": "ali@example.com", "password": "newpassword456"}).status_code == 200


# ------------------------------------------------------------------ onboarding
def test_onboarding_builds_routine_settings_and_learning(c, H):
    r = c.post("/api/onboarding", headers=H, json={
        "name": "Ali Khan", "occupation": "student", "city": "Lahore", "wake_time": "06:30", "sleep_time": "23:30",
        "blocks": [{"days": ["Monday", "Wednesday"], "title": "University", "start": "08:00", "end": "14:00",
                    "category": "university"}],
        "goals": ["FYP khatam karna"], "learning": ["Python", "Django"], "learning_minutes": 60,
        "learning_time": "21:30", "theme": "ultron"})
    assert r.status_code == 200
    me = c.get("/api/auth/me", headers=H).json()
    assert me["onboarded"] and me["name"] == "Ali Khan"
    s = me["settings"]
    assert s["theme"] == "ultron" and s["morning_plan"] == "06:30" and s["nightly_review"] == "23:00"
    assert len(c.get("/api/routine", headers=H).json()["routine"]) == 2
    cards = c.get("/api/learning", headers=H).json()["cards"]
    assert [x["title"] for x in cards] == ["Python", "Django"]
    assert all(len(x["steps"]) >= 3 for x in cards)  # every onboarding topic gets a roadmap
    assert c.get("/api/today", headers=H).json()["learning"]["card"] == "Python"
    facts = [f["text"] for f in c.get("/api/profile", headers=H).json()["facts"]]
    assert "Goal: FYP khatam karna" in facts


def test_theme_must_be_known(c, H):
    assert c.patch("/api/profile", headers=H, json={"settings": {"theme": "cyber"}}).json()["settings"]["theme"] == "cyber"
    assert c.patch("/api/profile", headers=H, json={"settings": {"theme": "pink"}}).status_code == 400


def test_app_info_reports_latest_android_build(c, monkeypatch):
    import jarvis.main as m

    class R:
        ok = True
        def json(self):
            return {"tag_name": "apk-17", "name": "Jarvis build 17", "body": "English UI and hex logo",
                    "published_at": "2026-12-11T10:00:00Z",
                    "assets": [{"name": "jarvis.apk", "browser_download_url": "https://example.com/jarvis.apk", "size": 5000000}]}

    import requests
    monkeypatch.setattr(requests, "get", lambda *a, **k: R())
    m._release_cache.update(at=0.0, data=None)
    monkeypatch.setenv("VERCEL_GIT_COMMIT_SHA", "abcdef1234567")
    info = c.get("/api/app").json()
    assert info["android"]["build"] == 17 and info["android"]["apk_url"].endswith("jarvis.apk")
    assert info["android"]["notes"].startswith("English UI") and info["web_version"] == "abcdef1"
    m._release_cache.update(at=0.0, data=None)
