"""Routine scheduler: the proactive engine that keeps Anas on his routine.

Runs inside the FastAPI process (started from the web lifespan). Every tick it
asks a pure, deterministic planner which nudges are due right now, sends each
one once (ntfy push to phone + WebSocket event to any open dashboard), and
records it in ``scheduler_log`` so restarts never re-send the same nudge.

Nudges never execute actions or confirm tasks; they only notify. This keeps the
confirm-first rule from AGENTS.md intact.

Nudge kinds:
  morning_plan    once a day: today's routine blocks, confirmed tasks, pending reviews
  block_start     N minutes before each of today's routine blocks
  task_due        N minutes before a *confirmed* task's due time
  midday_checkin  afternoon check-in on blocks done so far
  nightly_review  end-of-day score + "What I learned today" prompt
  weekly_review   once a week summary of routine completion
"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass, field, asdict
from datetime import date, datetime, timedelta
from typing import Any, Awaitable, Callable, Dict, Iterable, List, Optional

import requests

from jarvis.timeparse import DEFAULT_TIMEZONE

logger = logging.getLogger(__name__)

WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


@dataclass
class SchedulerSettings:
    enabled: bool = True
    tick_seconds: int = 30
    morning_plan: str = "06:30"
    block_lead_minutes: int = 10
    task_lead_minutes: int = 10
    midday_checkin: str = "14:00"
    nightly_review: str = "22:30"
    weekly_review_day: str = "Sunday"
    weekly_review_time: str = "21:00"
    # How late a nudge may still be sent (e.g. after the PC wakes from sleep).
    late_grace_minutes: int = 20
    daily_grace_minutes: int = 180

    @classmethod
    def from_dict(cls, data: Optional[Dict[str, Any]]) -> "SchedulerSettings":
        data = dict(data or {})
        weekly = data.pop("weekly_review", None) or {}
        if isinstance(weekly, dict):
            data.setdefault("weekly_review_day", weekly.get("day", cls.weekly_review_day))
            data.setdefault("weekly_review_time", weekly.get("time", cls.weekly_review_time))
        known = {k: v for k, v in data.items() if k in cls.__dataclass_fields__}
        return cls(**known)


@dataclass
class Nudge:
    key: str            # unique per occurrence, used for de-duplication
    kind: str
    title: str
    body: str
    fire_at: datetime
    priority: str = "default"   # ntfy priority: min | low | default | high | urgent
    data: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        d = asdict(self)
        d["fire_at"] = self.fire_at.isoformat()
        return d


# ---------------------------------------------------------------------------
# Pure planning (deterministic, no I/O) — easy to test
# ---------------------------------------------------------------------------

def _at(day: date, hhmm: str) -> datetime:
    h, m = (int(x) for x in str(hhmm).strip()[:5].split(":"))
    return datetime(day.year, day.month, day.day, h, m, tzinfo=DEFAULT_TIMEZONE)


def _fmt(hhmm: str) -> str:
    try:
        return _at(date.today(), hhmm).strftime("%I:%M %p").lstrip("0")
    except Exception:
        return str(hhmm)


def _parse_due(value: Any) -> Optional[datetime]:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(str(value))
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=DEFAULT_TIMEZONE)
    return dt.astimezone(DEFAULT_TIMEZONE)


def plan_day(
    day: date,
    settings: SchedulerSettings,
    routine_blocks: List[Dict[str, Any]],
    tasks: List[Dict[str, Any]],
    completions: List[Dict[str, Any]],
    pending_review_count: int = 0,
    week_stats: Optional[Dict[str, Any]] = None,
) -> List[Nudge]:
    """Return every nudge that should fire on ``day``, sorted by time."""
    ds = day.isoformat()
    weekday = WEEKDAYS[day.weekday()]
    blocks = sorted(
        [b for b in routine_blocks if b.get("start_time")],
        key=lambda b: str(b.get("start_time")),
    )
    done_ids = {int(c["routine_id"]) for c in completions if str(c.get("date_str")) == ds}
    day_tasks = []
    for t in tasks:
        due = _parse_due(t.get("due_datetime"))
        if due and due.date() == day and t.get("status") in ("confirmed", "scheduled"):
            day_tasks.append((due, t))
    day_tasks.sort(key=lambda x: x[0])

    nudges: List[Nudge] = []

    # 1. Morning plan
    lines = [f"{weekday} ka plan:"]
    for b in blocks:
        lines.append(f"• {_fmt(b['start_time'])}–{_fmt(b.get('end_time') or b['start_time'])} {b.get('title', '')}")
    for due, t in day_tasks:
        lines.append(f"• {due.strftime('%I:%M %p').lstrip('0')} {t.get('title', '')}")
    if len(lines) == 1:
        lines.append("Aaj koi fixed block ya task nahi. Free din ko plan karo.")
    if pending_review_count:
        lines.append(f"{pending_review_count} task(s) aapke confirm hone ka intezar kar rahe hain.")
    nudges.append(Nudge(
        key=f"morning_plan:{ds}", kind="morning_plan", title="Good morning Anas — aaj ka plan",
        body="\n".join(lines), fire_at=_at(day, settings.morning_plan), priority="high",
    ))

    # 2. Before each routine block
    for b in blocks:
        start = _at(day, b["start_time"])
        nudges.append(Nudge(
            key=f"block_start:{ds}:{b.get('id')}", kind="block_start",
            title=f"{settings.block_lead_minutes} min mein: {b.get('title', 'next block')}",
            body=f"{_fmt(b['start_time'])}–{_fmt(b.get('end_time') or b['start_time'])} {b.get('title', '')}. Tayyar ho jao.",
            fire_at=start - timedelta(minutes=settings.block_lead_minutes),
            data={"routine_id": b.get("id")},
        ))

    # 3. Before each confirmed task
    for due, t in day_tasks:
        nudges.append(Nudge(
            key=f"task_due:{t.get('id')}:{due.isoformat()}", kind="task_due",
            title=f"Reminder: {t.get('title', 'task')}",
            body=f"{due.strftime('%I:%M %p').lstrip('0')} par: {t.get('title', '')}",
            fire_at=due - timedelta(minutes=settings.task_lead_minutes), priority="high",
            data={"task_id": t.get("id")},
        ))

    # 4. Mid-day check-in (only counts blocks that should have started by then)
    checkin_at = _at(day, settings.midday_checkin)
    started = [b for b in blocks if _at(day, b["start_time"]) <= checkin_at]
    if started:
        done = sum(1 for b in started if int(b.get("id", -1)) in done_ids)
        nudges.append(Nudge(
            key=f"midday_checkin:{ds}", kind="midday_checkin", title="Check-in: din kaisa ja raha hai?",
            body=f"Ab tak {len(started)} blocks mein se {done} complete mark hue. Dashboard par update kar do.",
            fire_at=checkin_at,
        ))

    # 5. Nightly review
    done_blocks = sum(1 for b in blocks if int(b.get("id", -1)) in done_ids)
    nudges.append(Nudge(
        key=f"nightly_review:{ds}", kind="nightly_review", title="Raat ka review",
        body=(
            f"Routine: {done_blocks}/{len(blocks)} blocks complete. "
            f"Tasks aaj: {len(day_tasks)}. "
            "2 minute nikal kar likho: aaj kya seekha, aur kal ka sab se zaroori kaam kya hai?"
        ),
        fire_at=_at(day, settings.nightly_review), priority="high",
    ))

    # 6. Weekly review
    if weekday.lower() == settings.weekly_review_day.lower():
        stats = week_stats or {}
        nudges.append(Nudge(
            key=f"weekly_review:{ds}", kind="weekly_review", title="Weekly review",
            body=(
                f"Is hafte routine completion: {stats.get('done', 0)}/{stats.get('total', 0)} blocks "
                f"({stats.get('percent', 0)}%). Agle hafte ke 3 goals set karo."
            ),
            fire_at=_at(day, settings.weekly_review_time),
        ))

    nudges.sort(key=lambda n: n.fire_at)
    return nudges


def due_nudges(now: datetime, planned: Iterable[Nudge], sent_keys: set, settings: SchedulerSettings) -> List[Nudge]:
    """Nudges whose time has come, not yet sent, and not too stale to be useful."""
    out = []
    for n in planned:
        if n.key in sent_keys or n.fire_at > now:
            continue
        grace = settings.daily_grace_minutes if n.kind in ("morning_plan", "nightly_review", "weekly_review") else settings.late_grace_minutes
        if now - n.fire_at <= timedelta(minutes=grace):
            out.append(n)
    return out


# ---------------------------------------------------------------------------
# Runtime: store access, sending, loop
# ---------------------------------------------------------------------------

PublishFn = Callable[[str, Optional[str], Optional[Dict[str, Any]]], Awaitable[None]]


class RoutineScheduler:
    def __init__(self, store, settings: SchedulerSettings, ntfy_url: str = "", ntfy_topic: str = "",
                 publish: Optional[PublishFn] = None, sender: Optional[Callable[[Nudge], bool]] = None):
        self.store = store
        self.settings = settings
        self.ntfy_url = (ntfy_url or "").rstrip("/")
        self.ntfy_topic = ntfy_topic or ""
        self.publish = publish
        self.sender = sender or self._send_ntfy
        self._task: Optional[asyncio.Task] = None
        self._ensure_table()

    # -- persistence -------------------------------------------------------
    def _ensure_table(self) -> None:
        self.store._execute_write(
            "CREATE TABLE IF NOT EXISTS scheduler_log (key TEXT PRIMARY KEY, kind TEXT, sent_at TEXT NOT NULL, delivered INTEGER DEFAULT 0)"
        )

    def _sent_keys(self, day: date) -> set:
        # Every nudge key embeds the date it belongs to, so match on that.
        rows = self.store._fetch_all("SELECT key FROM scheduler_log WHERE key LIKE ?", (f"%{day.isoformat()}%",))
        return {r["key"] for r in rows}

    def _mark_sent(self, n: Nudge, delivered: bool) -> None:
        self.store._execute_write(
            "INSERT INTO scheduler_log (key, kind, sent_at, delivered) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO NOTHING",
            (n.key, n.kind, datetime.now(DEFAULT_TIMEZONE).isoformat(), 1 if delivered else 0),
        )

    def recent_log(self, limit: int = 30) -> List[Dict[str, Any]]:
        return self.store._fetch_all("SELECT * FROM scheduler_log ORDER BY sent_at DESC LIMIT ?", (int(limit),))

    # -- planning from store ----------------------------------------------
    def _week_stats(self, day: date) -> Dict[str, Any]:
        total = done = 0
        for i in range(7):
            d = day - timedelta(days=i)
            blocks = self.store.list_weekly_routine(WEEKDAYS[d.weekday()])
            ids = {int(b["id"]) for b in blocks if b.get("id") is not None}
            comp = {int(c["routine_id"]) for c in self.store.list_routine_completions(d.isoformat())}
            total += len(ids)
            done += len(ids & comp)
        return {"total": total, "done": done, "percent": round(100 * done / total) if total else 0}

    def plan_for(self, day: date) -> List[Nudge]:
        weekday = WEEKDAYS[day.weekday()]
        week_stats = self._week_stats(day) if weekday.lower() == self.settings.weekly_review_day.lower() else None
        return plan_day(
            day,
            self.settings,
            routine_blocks=self.store.list_weekly_routine(weekday),
            tasks=self.store.get_today_tasks(day),
            completions=self.store.list_routine_completions(day.isoformat()),
            pending_review_count=len(self.store.get_pending_tasks()),
            week_stats=week_stats,
        )

    # -- sending -------------------------------------------------------------
    def _send_ntfy(self, n: Nudge) -> bool:
        if not self.ntfy_url or not self.ntfy_topic:
            return False
        try:
            r = requests.post(
                f"{self.ntfy_url}/{self.ntfy_topic}",
                data=n.body.encode("utf-8"),
                headers={"Title": n.title.encode("utf-8").decode("latin-1", "ignore"), "Priority": n.priority, "Tags": n.kind},
                timeout=5,
            )
            return r.status_code < 300
        except Exception as exc:
            logger.info("ntfy push failed (%s): %s", n.kind, exc)
            return False

    async def tick(self, now: Optional[datetime] = None) -> List[Nudge]:
        if not self.settings.enabled:
            return []
        now = now or datetime.now(DEFAULT_TIMEZONE)
        planned = self.plan_for(now.date())
        fired = due_nudges(now, planned, self._sent_keys(now.date()), self.settings)
        for n in fired:
            delivered = await asyncio.to_thread(self.sender, n)
            self._mark_sent(n, delivered)
            if n.kind == "task_due" and n.data.get("task_id") is not None:
                try:
                    self.store._execute_write("UPDATE tasks SET notified = 1 WHERE id = ?", (int(n.data["task_id"]),))
                except Exception:
                    pass
            if self.publish:
                try:
                    await self.publish("nudge", n.kind, n.to_dict())
                except Exception as exc:
                    logger.debug("nudge publish failed: %s", exc)
        return fired

    async def _loop(self) -> None:
        while True:
            try:
                await self.tick()
            except Exception as exc:  # never let the loop die
                logger.warning("scheduler tick failed: %s", exc)
            await asyncio.sleep(max(5, int(self.settings.tick_seconds)))

    def start(self) -> None:
        if self.settings.enabled and self._task is None:
            self._task = asyncio.create_task(self._loop())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):
                pass
            self._task = None

