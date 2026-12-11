"""Tests for the proactive routine scheduler (jarvis/scheduler.py)."""

import asyncio
from datetime import date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

import jarvis.web as web_module
from jarvis.scheduler import RoutineScheduler, SchedulerSettings, due_nudges, plan_day
from jarvis.store import ReminderStore
from jarvis.timeparse import DEFAULT_TIMEZONE

MONDAY = date(2026, 12, 14)
SUNDAY = date(2026, 12, 13)
BLOCKS = [
    {"id": 1, "title": "University", "start_time": "07:00", "end_time": "16:00"},
    {"id": 2, "title": "Office", "start_time": "16:00", "end_time": "19:00"},
]


def at(d, hh, mm=0):
    return datetime(d.year, d.month, d.day, hh, mm, tzinfo=DEFAULT_TIMEZONE)


def test_plan_day_contains_core_nudges():
    s = SchedulerSettings()
    task = {"id": 9, "title": "Dentist", "status": "confirmed", "due_datetime": at(MONDAY, 20).isoformat()}
    nudges = plan_day(MONDAY, s, BLOCKS, [task], completions=[{"routine_id": 1, "date_str": MONDAY.isoformat()}],
                      pending_review_count=2)
    kinds = [n.kind for n in nudges]
    assert kinds.count("block_start") == 2
    assert {"morning_plan", "task_due", "midday_checkin", "nightly_review"} <= set(kinds)
    assert "weekly_review" not in kinds  # Monday
    morning = next(n for n in nudges if n.kind == "morning_plan")
    assert "University" in morning.body and "Dentist" in morning.body and "2 task" in morning.body
    office = next(n for n in nudges if n.key == f"block_start:{MONDAY}:2")
    assert office.fire_at == at(MONDAY, 15, 50)
    nightly = next(n for n in nudges if n.kind == "nightly_review")
    assert "1/2 blocks" in nightly.body
    assert [n.fire_at for n in nudges] == sorted(n.fire_at for n in nudges)


def test_unconfirmed_tasks_never_nudge():
    task = {"id": 3, "title": "Maybe", "status": "pending_review", "due_datetime": at(MONDAY, 12).isoformat()}
    nudges = plan_day(MONDAY, SchedulerSettings(), [], [task], [])
    assert not any(n.kind == "task_due" for n in nudges)


def test_weekly_review_only_on_configured_day():
    s = SchedulerSettings.from_dict({"weekly_review": {"day": "Sunday", "time": "21:00"}})
    nudges = plan_day(SUNDAY, s, [], [], [], week_stats={"done": 5, "total": 10, "percent": 50})
    weekly = [n for n in nudges if n.kind == "weekly_review"]
    assert len(weekly) == 1 and "50%" in weekly[0].body


def test_due_nudges_dedup_and_grace():
    s = SchedulerSettings()
    nudges = plan_day(MONDAY, s, BLOCKS, [], [])
    # 06:55 -> University block nudge (06:50) and morning plan (06:30) due
    fired = due_nudges(at(MONDAY, 6, 55), nudges, set(), s)
    assert {n.kind for n in fired} == {"morning_plan", "block_start"}
    # already sent -> nothing again
    assert due_nudges(at(MONDAY, 6, 56), nudges, {n.key for n in fired}, s) == []
    # block nudge too stale after the grace window, morning plan still OK
    late = due_nudges(at(MONDAY, 8, 0), nudges, set(), s)
    assert [n.kind for n in late] == ["morning_plan"]


def test_runtime_tick_sends_once_and_persists(tmp_path):
    store = ReminderStore(db_path=str(tmp_path / "sched.db"))
    store.add_routine_block(day_of_week="Monday", title="Gym", start_time="18:00", end_time="19:00")
    sent = []
    sched = RoutineScheduler(store, SchedulerSettings(), sender=lambda n: sent.append(n) or True)
    first = asyncio.run(sched.tick(at(MONDAY, 17, 52)))
    assert [n.kind for n in first] == ["block_start"]
    # A fresh scheduler (simulated restart) must not resend
    sched2 = RoutineScheduler(store, SchedulerSettings(), sender=lambda n: sent.append(n) or True)
    assert asyncio.run(sched2.tick(at(MONDAY, 17, 53))) == []
    assert len(sent) == 1
    assert sched2.recent_log()[0]["kind"] == "block_start"


def test_disabled_scheduler_does_nothing(tmp_path):
    store = ReminderStore(db_path=str(tmp_path / "off.db"))
    sched = RoutineScheduler(store, SchedulerSettings(enabled=False), sender=lambda n: True)
    assert asyncio.run(sched.tick(at(MONDAY, 22, 31))) == []


def test_scheduler_api(tmp_path, monkeypatch):
    store = ReminderStore(db_path=str(tmp_path / "api.db"))
    monkeypatch.setattr(web_module, "store", store)
    monkeypatch.setattr(web_module, "routine_scheduler",
                        RoutineScheduler(store, SchedulerSettings(), sender=lambda n: False))
    client = TestClient(web_module.app)
    res = client.get("/api/scheduler/today")
    assert res.status_code == 200
    kinds = {n["kind"] for n in res.json()["nudges"]}
    assert "morning_plan" in kinds and "nightly_review" in kinds
    assert client.post("/api/scheduler/test").json()["delivered_to_ntfy"] is False
    assert client.get("/api/scheduler/log").status_code == 200
