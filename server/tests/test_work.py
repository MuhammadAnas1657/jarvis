"""Projects and learning topics, deadlines, places and the backlog.

No LLM in tests, so step suggestions come from the template; the shape is the same.
"""
from datetime import date, timedelta

TODAY = date.today()
D = TODAY.isoformat()


def card(c, H, title="Thesis", **kw):
    body = {"title": title, **kw}
    return c.post("/api/learning", headers=H, json=body).json()


def test_my_subtopics_are_kept_and_jarvis_adds_its_own(c, H):
    mine = ["Read the Chapter 3 papers", "Write the method section"]
    out = card(c, H, "Thesis", kind="project", steps=mine)
    steps = out["card"]["steps"]
    titles = [s["title"] for s in steps]
    assert titles[:0] == []  # order is Jarvis's, but every one of the user's steps survives
    for m in mine:
        assert m in titles
    assert [s for s in steps if not s["mine"]], "Jarvis must suggest extra steps too"
    assert all(s["minutes"] >= 5 for s in steps), "every step carries an estimate"
    assert all(s["day"] for s in steps), "every step lands on a real day"


def test_steps_spread_over_days_and_pull_in_for_a_deadline(c, H):
    out = card(c, H, "React", steps=["A", "B", "C"], plan={"minutes_per_day": 60})
    days = sorted({s["day"] for s in out["card"]["steps"]})
    assert len(days) > 1 and days[0] == D, "starts today and spreads forward"

    soon = (TODAY + timedelta(days=1)).isoformat()
    tight = card(c, H, "Crash course", steps=["A", "B", "C"], deadline=soon, plan={"minutes_per_day": 30})
    last = max(s["day"] for s in tight["card"]["steps"])
    assert last <= soon, "a deadline makes Jarvis fit more into each day"
    assert tight["schedule"]["squeezed"] and tight["schedule"]["minutes_per_day"] > 30


def test_card_steps_show_on_today_and_can_be_unticked(c, H):
    out = card(c, H, "React", steps=["Read the docs"], plan={"minutes_per_day": 600})
    cid = out["card"]["id"]
    sid = [s for s in out["card"]["steps"] if s["day"] == D][0]["id"]
    day = c.get("/api/today", headers=H).json()
    assert sid in [w["step_id"] for w in day["work"]]

    c.patch(f"/api/learning/{cid}/steps/{sid}", headers=H, json={"done": True})
    mine = [w for w in c.get("/api/today", headers=H).json()["work"] if w["step_id"] == sid]
    assert mine and mine[0]["done"], "a finished step stays on the day, ticked"
    c.patch(f"/api/learning/{cid}/steps/{sid}", headers=H, json={"done": False})
    assert not [w for w in c.get("/api/today", headers=H).json()["work"] if w["step_id"] == sid][0]["done"]


def test_backlog_is_saved_without_days_and_nudged_daily(c, H):
    out = card(c, H, "Learn Rust", scheduled=False)
    assert all(not s["day"] for s in out["card"]["steps"]), "nothing is scheduled yet"
    today = c.get("/api/today", headers=H).json()
    assert [b["title"] for b in today["backlog"]] == ["Learn Rust"]
    assert not today["work"], "backlog does not clutter the day"
    kinds = {n["kind"] for n in c.get("/api/plan", headers=H).json()["nudges"]}
    assert "backlog" in kinds

    cid = out["card"]["id"]
    r = c.post(f"/api/learning/{cid}/schedule", headers=H, json={}).json()
    assert r["days"] and all(s["day"] for s in r["card"]["steps"])
    assert not c.get("/api/today", headers=H).json()["backlog"]


def test_deadline_is_separate_from_the_day_the_work_happens(c, H):
    deadline = (TODAY + timedelta(days=6)).isoformat()
    work_day = (TODAY + timedelta(days=2)).isoformat()
    t = c.post("/api/tasks", headers=H, json={"title": "Assignment", "when": f"{work_day} 17:00",
                                              "deadline": deadline, "duration_minutes": 90}).json()
    assert t["due"][:10] == work_day and t["deadline"][:10] == deadline

    nudges = c.get("/api/plan", headers=H, params={"days": 10}).json()["nudges"]
    due = [n for n in nudges if n["kind"] == "task_due"]
    assert due and "deadline" in due[0]["body"]
    preview = [n for n in nudges if n["kind"] == "task_preview"]
    assert preview and preview[0]["at"][:10] == (TODAY + timedelta(days=1)).isoformat(), "reminded the evening before"
    chase = [n for n in nudges if n["kind"] == "task_chase"]
    assert len(chase) >= 3, "then every day until it is ticked"
    assert all(n["at"][:10] > work_day for n in chase)

    c.patch(f"/api/tasks/{t['id']}", headers=H, json={"status": "done"})
    assert not [n for n in c.get("/api/plan", headers=H, params={"days": 10}).json()["nudges"] if n["kind"] == "task_chase"]


def test_office_tasks_surface_in_the_office_block(c, H):
    c.post("/api/routine", headers=H, json={"day": "Daily", "title": "Office", "start": "09:00", "end": "17:00",
                                            "category": "office", "place": "office"})
    c.post("/api/routine", headers=H, json={"day": "Daily", "title": "Evening", "start": "19:00", "end": "21:00",
                                            "category": "personal", "place": "home"})
    c.post("/api/tasks", headers=H, json={"title": "Send the invoice", "place": "office"})
    c.post("/api/tasks", headers=H, json={"title": "Fix the sink", "place": "home"})

    blocks = {b["title"]: [x["title"] for x in b["here"]] for b in c.get("/api/today", headers=H).json()["blocks"]}
    assert blocks["Office"] == ["Send the invoice"]
    assert blocks["Evening"] == ["Fix the sink"]

    body = [n["body"] for n in c.get("/api/plan", headers=H).json()["nudges"] if n["kind"] == "block_start"]
    assert any("Send the invoice" in b for b in body)
