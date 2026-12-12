"""Deterministic nudge planner. Pure functions, no I/O.

The phone asks /api/plan for the next days' nudges and schedules them as local
Android notifications, so reminders fire on time even without internet and
without any always-on server.
"""

from __future__ import annotations

import zlib
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional

from jarvis.config import TZ

WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

DEFAULT_SETTINGS: Dict[str, Any] = {
    "morning_plan": "06:30",
    "block_lead_minutes": 10,
    "task_lead_minutes": 10,
    "midday_checkin": "14:00",
    "nightly_review": "22:30",
    "weekly_review_day": "Sunday",
    "weekly_review_time": "21:00",
    "nudges_enabled": True,
    "theme": "jarvis",
    "wake_time": "06:00",
    "sleep_time": "23:00",
    "learning_minutes": 45,
    "learning_time": "21:00",
    "learning_days": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
    "task_preview_time": "20:00",   # "tomorrow you planned ..." reminder, the evening before
    "chase_time": "09:00",          # daily reminder for work that slipped, until it is ticked
    "backlog_time": "20:30",        # daily reminder about saved-but-not-scheduled work
    "backlog_nudge": True,
}

# Where work can be done. A task fits a block when the places match, or the task can be done anywhere.
PLACES = ["anywhere", "home", "office"]
PLACE_LABEL = {"home": "at home", "office": "at the office", "anywhere": "anywhere"}

THEMES = ["sage", "jarvis", "ultron", "cyber", "techy", "daylight"]


@dataclass
class Nudge:
    key: str
    kind: str
    title: str
    body: str
    at: datetime
    data: Dict[str, Any] = field(default_factory=dict)

    @property
    def notification_id(self) -> int:
        # Android notification ids must be 32-bit ints; keep them positive and stable.
        return zlib.crc32(self.key.encode()) & 0x7FFFFFFF

    def to_dict(self) -> Dict[str, Any]:
        d = asdict(self)
        d["at"] = self.at.isoformat()
        d["id"] = self.notification_id
        return d


def merged_settings(settings: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    out = dict(DEFAULT_SETTINGS)
    out.update({k: v for k, v in (settings or {}).items() if v is not None})
    return out


def at_time(day: date, hhmm: str) -> datetime:
    h, m = (int(x) for x in str(hhmm).strip()[:5].split(":"))
    return datetime(day.year, day.month, day.day, h, m, tzinfo=TZ)


def fmt12(value) -> str:
    dt = value if isinstance(value, datetime) else at_time(date(2000, 1, 1), value)
    return dt.strftime("%I:%M %p").lstrip("0")


def blocks_for_day(routine: List[Dict[str, Any]], day: date) -> List[Dict[str, Any]]:
    name = WEEKDAYS[day.weekday()].lower()
    out = [b for b in routine if str(b.get("day", "")).lower() in (name, "daily")]
    return sorted(out, key=lambda b: str(b.get("start", "")))


def parse_dt(value: Any) -> Optional[datetime]:
    if not value:
        return None
    if isinstance(value, datetime):
        dt = value
    else:
        try:
            dt = datetime.fromisoformat(str(value))
        except ValueError:
            return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=TZ)
    return dt.astimezone(TZ)


def _mins(m: int) -> str:
    h, r = divmod(m, 60)
    return f"{m} min" if not h else (f"{h} h" if not r else f"{h} h {r} min")


def fits_place(task_place: str, block_place: str) -> bool:
    tp, bp = (task_place or "anywhere"), (block_place or "anywhere")
    return bp != "anywhere" and tp in (bp, "anywhere")


def tasks_for_block(tasks: List[Dict[str, Any]], block: Dict[str, Any], limit: int = 4) -> List[Dict[str, Any]]:
    """Loose tasks (no fixed time) that can be done during this block: same place first, then
    anywhere-tasks; nearest deadline and high priority come first."""
    fit = [t for t in tasks if not t.get("due") and t.get("status", "planned") == "planned"
           and fits_place(t.get("place"), block.get("place"))]
    fit.sort(key=lambda t: ((t.get("place") or "anywhere") == "anywhere",
                            t.get("deadline") or "9999", t.get("priority") != "high",
                            t.get("created_at") or ""))
    return fit[:limit]


def overdue_tasks(tasks: List[Dict[str, Any]], day: date) -> List[Dict[str, Any]]:
    """Planned work whose day has passed. Jarvis keeps reminding until it is ticked."""
    out = []
    for t in tasks:
        if t.get("status", "planned") != "planned":
            continue
        due = parse_dt(t.get("due"))
        if due and due.date() < day:
            out.append(t)
    return sorted(out, key=lambda t: (t.get("deadline") or "9999", parse_dt(t["due"])))


def deadline_note(task: Dict[str, Any], day: Optional[date] = None) -> str:
    dl = parse_dt(task.get("deadline"))
    if not dl:
        return ""
    left = (dl.date() - (day or dl.date())).days if day else None
    when = dl.strftime("%a %d %b")
    if left is None:
        return f"deadline {when}"
    if left < 0:
        return f"deadline was {when}"
    return f"deadline {when}" + (" — today" if left == 0 else f" — {left} day{'s' if left > 1 else ''} left")


def tasks_for_day(tasks: List[Dict[str, Any]], day: date) -> List[Dict[str, Any]]:
    out = []
    for t in tasks:
        due = parse_dt(t.get("due"))
        if due and due.date() == day and t.get("status", "planned") == "planned":
            out.append(t)
    return sorted(out, key=lambda t: parse_dt(t["due"]))


def free_slots(day: date, routine: List[Dict[str, Any]], tasks: List[Dict[str, Any]],
               wake: str = "06:00", sleep: str = "23:00", min_minutes: int = 30) -> List[Dict[str, str]]:
    """Gaps between routine blocks and planned tasks inside the waking day."""
    busy = []
    for b in blocks_for_day(routine, day):
        busy.append((at_time(day, b["start"]), at_time(day, b.get("end") or b["start"])))
    for t in tasks_for_day(tasks, day):
        start = parse_dt(t["due"])
        busy.append((start, start + timedelta(minutes=int(t.get("duration_minutes") or 30))))
    busy.sort()
    cursor, end_of_day = at_time(day, wake), at_time(day, sleep)
    slots = []
    for s, e in busy + [(end_of_day, end_of_day)]:
        if s > cursor and (s - cursor) >= timedelta(minutes=min_minutes):
            slots.append({"start": cursor.strftime("%H:%M"), "end": min(s, end_of_day).strftime("%H:%M"),
                          "minutes": int((min(s, end_of_day) - cursor).total_seconds() // 60)})
        cursor = max(cursor, e)
        if cursor >= end_of_day:
            break
    return [x for x in slots if x["minutes"] >= min_minutes]


def plan_day(day: date, routine: List[Dict[str, Any]], tasks: List[Dict[str, Any]],
             done_block_ids: Optional[set] = None, settings: Optional[Dict[str, Any]] = None,
             owner: str = "Anas", week_stats: Optional[Dict[str, Any]] = None,
             learning_step: Optional[str] = None, backlog: int = 0) -> List[Nudge]:
    s = merged_settings(settings)
    if not s.get("nudges_enabled", True):
        return []
    ds = day.isoformat()
    weekday = WEEKDAYS[day.weekday()]
    blocks = blocks_for_day(routine, day)
    day_tasks = tasks_for_day(tasks, day)
    done = done_block_ids or set()
    nudges: List[Nudge] = []

    lines = []
    for b in blocks:
        lines.append(f"{fmt12(b['start'])} {b.get('title', '')}")
    for t in day_tasks:
        lines.append(f"{fmt12(parse_dt(t['due']))} {t.get('title', '')}")
    body = " · ".join(lines) if lines else "No fixed blocks today. Plan your day."
    nudges.append(Nudge(f"morning:{ds}", "morning_plan", f"Good morning{', ' + owner if owner else ''}: your {weekday} plan", body,
                        at_time(day, s["morning_plan"])))

    lead_b = int(s["block_lead_minutes"])
    for b in blocks:
        body_b = f"{fmt12(b['start'])}–{fmt12(b.get('end') or b['start'])}. Get ready."
        here = tasks_for_block(tasks, b, limit=3)
        if here:  # what can actually be done in this block, by place
            body_b += " In this block: " + ", ".join(t.get("title", "") for t in here) + "."
        nudges.append(Nudge(
            f"block:{ds}:{b.get('id')}", "block_start", f"In {lead_b} min: {b.get('title', '')}",
            body_b, at_time(day, b["start"]) - timedelta(minutes=lead_b), {"block_id": b.get("id")}))

    lead_t = int(s["task_lead_minutes"])
    for t in day_tasks:
        due = parse_dt(t["due"])
        note = deadline_note(t, day)
        body_t = f"At {fmt12(due)}, about {_mins(int(t.get('duration_minutes') or 30))}"
        if note:
            body_t += f" ({note})"
        nudges.append(Nudge(
            f"task:{t.get('id')}:{due.isoformat()}", "task_due", t.get("title", "Task"),
            body_t + (f". {t['notes']}" if t.get("notes") else ""),
            due - timedelta(minutes=lead_t), {"task_id": t.get("id")}))

    # The evening before: what is planned for tomorrow (so a deadline never arrives as a surprise).
    tomorrow = day + timedelta(days=1)
    ahead = tasks_for_day(tasks, tomorrow)
    if ahead:
        head = ahead[0]
        extra = f" (+{len(ahead) - 1} more)" if len(ahead) > 1 else ""
        note = deadline_note(head, tomorrow)
        nudges.append(Nudge(
            f"preview:{ds}", "task_preview", f"Tomorrow: {head.get('title', '')}{extra}",
            f"{fmt12(parse_dt(head['due']))}" + (f", {note}" if note else "") + ". Still good for tomorrow?",
            at_time(day, s["task_preview_time"]), {"task_id": head.get("id")}))

    # Work that slipped: a reminder every day until it is ticked.
    for t in overdue_tasks(tasks, day)[:5]:
        due = parse_dt(t["due"])
        late = (day - due.date()).days
        note = deadline_note(t, day)
        nudges.append(Nudge(
            f"chase:{t.get('id')}:{ds}", "task_chase", f"Still pending: {t.get('title', '')}",
            f"Planned for {due.strftime('%a %d %b')}, {late} day{'s' if late > 1 else ''} ago"
            + (f". {note.capitalize()}" if note else "") + ". Do it today or move it.",
            at_time(day, s["chase_time"]), {"task_id": t.get("id")}))

    checkin = at_time(day, s["midday_checkin"])
    started = [b for b in blocks if at_time(day, b["start"]) <= checkin]
    if started:
        nudges.append(Nudge(f"checkin:{ds}", "midday_checkin", "Check-in: how is your day going?",
                            "Mark the blocks you finished, or just tell Jarvis.", checkin))

    if learning_step and weekday in (s.get("learning_days") or WEEKDAYS):
        nudges.append(Nudge(f"learn:{ds}", "learning", f"Learning time ({int(s['learning_minutes'])} min)",
                            f"Today's step: {learning_step}", at_time(day, s["learning_time"])))

    if backlog and s.get("backlog_nudge", True):
        nudges.append(Nudge(f"backlog:{ds}", "backlog",
                            f"{backlog} thing{'s' if backlog > 1 else ''} saved, not scheduled",
                            "Projects and topics you wanted to start. Pick one and give it a day.",
                            at_time(day, s["backlog_time"])))

    nudges.append(Nudge(f"night:{ds}", "nightly_review", "Nightly audit (2 min)",
                        "What got done, what slipped, what moves to tomorrow? Tap to audit your day.",
                        at_time(day, s["nightly_review"])))

    if weekday.lower() == str(s["weekly_review_day"]).lower():
        ws = week_stats or {}
        nudges.append(Nudge(f"week:{ds}", "weekly_review", "Weekly review",
                            f"This week: {ws.get('done', 0)}/{ws.get('total', 0)} routine blocks ({ws.get('percent', 0)}%). "
                            "Set 3 goals for next week.", at_time(day, s["weekly_review_time"])))

    nudges.sort(key=lambda n: n.at)
    return nudges
