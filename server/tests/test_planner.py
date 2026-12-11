from datetime import date, datetime

from jarvis.config import TZ
from jarvis.planner import free_slots, plan_day

MON = date(2026, 12, 14)
SUN = date(2026, 12, 13)
ROUTINE = [
    {"id": "u", "day": "Monday", "title": "University", "start": "07:00", "end": "16:00"},
    {"id": "o", "day": "Monday", "title": "Office", "start": "16:00", "end": "19:00"},
    {"id": "w", "day": "Daily", "title": "Walk", "start": "21:00", "end": "21:30"},
]


def test_plan_day_core_nudges():
    task = {"id": "t1", "title": "Dentist", "status": "planned", "due": datetime(2026, 12, 14, 20, 0, tzinfo=TZ).isoformat()}
    n = plan_day(MON, ROUTINE, [task])
    kinds = [x.kind for x in n]
    assert kinds.count("block_start") == 3  # includes Daily block
    assert {"morning_plan", "task_due", "midday_checkin", "nightly_review"} <= set(kinds)
    assert "weekly_review" not in kinds
    office = next(x for x in n if x.key == "block:2026-12-14:o")
    assert office.at.hour == 15 and office.at.minute == 50
    assert [x.at for x in n] == sorted(x.at for x in n)
    ids = [x.notification_id for x in n]
    assert len(set(ids)) == len(ids) and all(0 < i < 2**31 for i in ids)


def test_done_and_cancelled_tasks_not_nudged():
    tasks = [{"id": "a", "title": "x", "status": "done", "due": datetime(2026, 12, 14, 12, tzinfo=TZ).isoformat()}]
    assert not any(x.kind == "task_due" for x in plan_day(MON, ROUTINE, tasks))


def test_weekly_review_and_disable():
    n = plan_day(SUN, ROUTINE, [], week_stats={"done": 3, "total": 4, "percent": 75})
    assert any(x.kind == "weekly_review" and "75%" in x.body for x in n)
    assert plan_day(SUN, ROUTINE, [], settings={"nudges_enabled": False}) == []


def test_free_slots_monday():
    slots = free_slots(MON, ROUTINE, [])
    assert slots[0] == {"start": "06:00", "end": "07:00", "minutes": 60}
    assert {"start": "19:00", "end": "21:00", "minutes": 120} in slots
    assert {"start": "21:30", "end": "23:00", "minutes": 90} in slots
