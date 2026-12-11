from datetime import date, timedelta

from jarvis import repo


def _today(c, H):
    return c.get("/api/today", headers=H).json()["date"]


def test_learning_card_gets_template_roadmap_without_ai(c, H):
    r = c.post("/api/learning", headers=H, json={"title": "React", "notes": "hooks tak"}).json()
    assert r["roadmap_by"] == "template" and len(r["card"]["steps"]) >= 5
    card = r["card"]
    step = card["steps"][0]
    upd = c.patch(f"/api/learning/{card['id']}/steps/{step['id']}", headers=H, json={"done": True}).json()
    assert upd["progress"]["done"] == 1 and upd["progress"]["percent"] > 0
    lst = c.get("/api/learning", headers=H).json()
    assert lst["next"]["step_id"] == card["steps"][1]["id"]
    assert lst["week"]["steps_done"] == 1 and lst["week"]["target_minutes"] == 45 * 7


def test_arrange_orders_beginner_first_without_ai(c, H):
    c.post("/api/learning", headers=H, json={"title": "System design", "level": "advanced", "auto_roadmap": False})
    c.post("/api/learning", headers=H, json={"title": "Python basics", "level": "beginner", "auto_roadmap": False})
    c.post("/api/learning", headers=H, json={"title": "Django", "level": "intermediate", "auto_roadmap": False})
    r = c.post("/api/learning/arrange", headers=H).json()
    assert r["by"] == "rules"
    assert [x["title"] for x in r["cards"]] == ["Python basics", "Django", "System design"]
    ids = [x["id"] for x in r["cards"]][::-1]
    assert [x["title"] for x in c.post("/api/learning/reorder", headers=H, json={"ids": ids}).json()["cards"]][0] == "System design"


def test_arrange_uses_ai_when_available(c, H, monkeypatch):
    from jarvis import learning, llm
    a = c.post("/api/learning", headers=H, json={"title": "A", "auto_roadmap": False}).json()["card"]
    b = c.post("/api/learning", headers=H, json={"title": "B", "auto_roadmap": False}).json()["card"]
    monkeypatch.setattr(llm, "available", lambda: True)
    monkeypatch.setattr(llm, "chat", lambda *x, **k: {"content": f'{{"order": ["{b["id"]}", "{a["id"]}"], "reasons": {{"{b["id"]}": "B pehle"}}}}'})
    r = c.post("/api/learning/arrange", headers=H).json()
    assert r["by"] == "ai" and r["cards"][0]["title"] == "B" and r["cards"][0]["reason"] == "B pehle"


def test_nightly_audit_applies_answers_and_streak(c, H):
    today = _today(c, H)
    d = date.fromisoformat(today)
    wd = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][d.weekday()]
    blk = c.post("/api/routine", headers=H, json={"day": wd, "title": "Office", "start": "09:00", "end": "17:00"}).json()
    t1 = c.post("/api/tasks", headers=H, json={"title": "Report bhejna", "when": f"{today}T11:00:00+05:00"}).json()
    t2 = c.post("/api/tasks", headers=H, json={"title": "Bank jana", "when": f"{today}T15:00:00+05:00"}).json()
    card = c.post("/api/learning", headers=H, json={"title": "SQL"}).json()["card"]

    a = c.get("/api/audit", headers=H).json()
    kinds = {(i["kind"], i["title"]) for i in a["items"]}
    assert ("block", "Office") in kinds and ("task", "Report bhejna") in kinds and ("task", "Bank jana") in kinds
    learn = next(i for i in a["items"] if i["kind"] == "learning")
    assert a["saved"] is None and a["streak"] == 0

    r = c.post("/api/audit", headers=H, json={"answers": [
        {"kind": "block", "id": blk["id"], "status": "done"},
        {"kind": "task", "id": t1["id"], "status": "done"},
        {"kind": "task", "id": t2["id"], "status": "tomorrow"},
        {"kind": "learning", "id": learn["id"], "status": "partial"},
        {"kind": "task", "id": "not-mine", "status": "done"},
    ], "learned": "SQL joins samjhe", "tomorrow_top": "Client ko proposal bhejna", "mood": 4}).json()
    assert r["counts"] == {"done": 2, "partial": 1, "missed": 0, "tomorrow": 1}
    assert r["score"] == round(100 * 2.5 / 4) and r["streak"] == 1

    tasks = {t["title"]: t for t in c.get("/api/tasks", headers=H).json()["tasks"]}
    assert tasks["Report bhejna"]["status"] == "done"
    tomorrow = (d + timedelta(days=1)).isoformat()
    assert tasks["Bank jana"]["due"].startswith(f"{tomorrow}T15:00")
    assert tasks["Client ko proposal bhejna"]["priority"] == "high"
    assert c.get("/api/today", headers=H).json()["audit_done"] is True
    assert c.get("/api/today", headers=H).json()["blocks"][0]["done"] is True
    journal = c.get("/api/profile", headers=H).json()["journal"]
    assert journal[0]["text"] == "SQL joins samjhe"
    # learning step was only partial -> still the next step
    assert c.get("/api/learning", headers=H).json()["next"]["step_id"] == card["steps"][0]["id"]
    # resubmitting the same day updates instead of duplicating
    c.post("/api/audit", headers=H, json={"answers": [{"kind": "block", "id": blk["id"], "status": "missed"}]})
    assert len(c.get("/api/audits", headers=H).json()["audits"]) == 1


def test_audit_cannot_be_for_future(c, H):
    future = (date.fromisoformat(_today(c, H)) + timedelta(days=2)).isoformat()
    assert c.post("/api/audit", headers=H, json={"date": future, "answers": []}).status_code == 400


def test_plan_includes_learning_nudge(c, H):
    c.post("/api/learning", headers=H, json={"title": "Go language"})
    nudges = c.get("/api/plan?days=2", headers=H).json()["nudges"]
    assert any(n["kind"] == "learning" and "Today's step" in n["body"] for n in nudges)
