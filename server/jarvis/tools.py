"""Agent tools.

Read tools run immediately. Write tools never touch the data directly: they
create a *proposal* the user confirms with one tap (or "haan"). Exceptions that
only record information: remember (facts about Anas), log_journal, mark_block_done.

All date/time math is deterministic (timeparse); the LLM passes the user's own
time phrase ("kal subah 9 baje", "Friday 5pm") or an ISO datetime.
"""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta
from typing import Any, Callable, Dict, List, Optional, Tuple

from jarvis import repo
from jarvis.config import TZ
from jarvis.planner import WEEKDAYS, blocks_for_day, fmt12, free_slots, parse_dt, tasks_for_day
from jarvis.timeparse import _parse_target_date, parse_time_with_analysis


# ------------------------------------------------------------ helpers
def resolve_date(text: Optional[str], base: Optional[datetime] = None) -> date:
    base = base or repo.now()
    if not text or not str(text).strip():
        return base.date()
    t = str(text).strip()
    try:
        return date.fromisoformat(t[:10])
    except ValueError:
        pass
    d, matched = _parse_target_date(t.lower(), base)
    if matched:
        return d
    raise ValueError(f"Couldn't understand the date: '{text}'")


def resolve_datetime(text: str, base: Optional[datetime] = None) -> Tuple[datetime, Optional[str]]:
    """Returns (datetime, note). note is set when a default time was assumed."""
    base = base or repo.now()
    t = str(text or "").strip()
    if not t:
        raise ValueError("Time missing")
    dt = parse_dt(t) if t[:4].isdigit() and "-" in t[:8] else None
    if dt:
        return dt, None
    dt, analysis = parse_time_with_analysis(t, base_dt=base)
    if dt is None:
        raise ValueError(f"Couldn't understand the time: '{text}'. Ask the user for the exact day/time.")
    return dt.astimezone(TZ), analysis.get("clarification")


def _slots(d: date, routine, tasks):
    st = repo.get_profile()["settings"]
    return free_slots(d, routine, tasks, wake=st["wake_time"], sleep=st["sleep_time"])


def _day_view(d: date) -> Dict[str, Any]:
    routine = repo.list_routine()
    tasks = repo.list_tasks(status="planned")
    done = repo.done_block_ids(d.isoformat())
    return {
        "date": d.isoformat(),
        "weekday": WEEKDAYS[d.weekday()],
        "routine": [{"id": b["id"], "title": b["title"], "start": b["start"], "end": b["end"],
                     "done": b["id"] in done} for b in blocks_for_day(routine, d)],
        "tasks": [{"id": t["id"], "title": t["title"], "due": t["due"], "priority": t["priority"]}
                  for t in tasks_for_day(tasks, d)],
        "free_slots": _slots(d, routine, tasks),
    }


# ------------------------------------------------------------ read tools
def t_get_day(date_text: str = "") -> Dict[str, Any]:
    return _day_view(resolve_date(date_text))


def t_find_free_slots(date_text: str = "", minutes: int = 30) -> Dict[str, Any]:
    d = resolve_date(date_text)
    slots = [s for s in _slots(d, repo.list_routine(), repo.list_tasks(status="planned")) if s["minutes"] >= int(minutes)]
    return {"date": d.isoformat(), "weekday": WEEKDAYS[d.weekday()], "slots": slots}


def t_list_tasks(include_done: bool = False) -> Dict[str, Any]:
    tasks = repo.list_tasks() if include_done else repo.list_tasks(status="planned")
    return {"tasks": [{"id": t["id"], "title": t["title"], "due": t["due"], "status": t["status"],
                       "priority": t["priority"]} for t in tasks[:50]]}


def t_get_routine(day: str = "") -> Dict[str, Any]:
    blocks = repo.list_routine(day or None)
    return {"routine": [{"id": b["id"], "day": b["day"], "title": b["title"], "start": b["start"], "end": b["end"]}
                        for b in blocks]}


def t_get_learning() -> Dict[str, Any]:
    from jarvis import learning
    return {"cards": [{"id": c["id"], "title": c["title"], "status": c["status"], "progress": c["progress"],
                       "next_steps": [x["title"] for x in c["steps"] if not x["done"]][:3]} for c in learning.list_cards()]}


# ------------------------------------------------------------ write tools -> proposals
def p_add_learning_card(title: str, notes: str = "", level: str = "beginner") -> Dict[str, Any]:
    return repo.add_proposal("add_learning_card", {"title": title, "notes": notes, "level": level},
                             f"New learning card: {title} (roadmap is created automatically)")


def p_add_task(title: str, when: str = "", duration_minutes: int = 30, priority: str = "normal",
               notes: str = "") -> Dict[str, Any]:
    due, note = resolve_datetime(when) if when else (None, None)
    summary = f"Task: {title}" + (f" — {due.strftime('%a %d %b')}, {fmt12(due)}" if due else " (no time)")
    if note:
        summary += f" ({note})"
    return repo.add_proposal("add_task", {"title": title, "due": due.isoformat() if due else None,
                                          "duration_minutes": duration_minutes, "priority": priority,
                                          "notes": notes}, summary)


def p_reschedule_task(task_id: str, when: str) -> Dict[str, Any]:
    task = repo.get_task(task_id)
    if not task:
        raise ValueError("Task id not found. Call list_tasks first.")
    due, _ = resolve_datetime(when)
    return repo.add_proposal("reschedule_task", {"task_id": task_id, "due": due.isoformat()},
                             f"Move '{task['title']}' to {due.strftime('%a %d %b')}, {fmt12(due)}")


def p_complete_task(task_id: str) -> Dict[str, Any]:
    task = repo.get_task(task_id)
    if not task:
        raise ValueError("Task id not found.")
    return repo.add_proposal("complete_task", {"task_id": task_id}, f"Mark '{task['title']}' as done")


def p_cancel_task(task_id: str) -> Dict[str, Any]:
    task = repo.get_task(task_id)
    if not task:
        raise ValueError("Task id not found.")
    return repo.add_proposal("cancel_task", {"task_id": task_id}, f"Cancel '{task['title']}'")


def p_add_routine_block(day: str, title: str, start: str, end: str, category: str = "personal") -> Dict[str, Any]:
    days = [d.strip() for d in str(day).replace("/", ",").split(",") if d.strip()]
    norm = [repo._norm_day(d) for d in days]
    repo._hhmm(start), repo._hhmm(end)
    return repo.add_proposal("add_routine_block", {"days": norm, "title": title, "start": start, "end": end,
                                                   "category": category},
                             f"Routine: {title} — {', '.join(norm)} {fmt12(repo._hhmm(start))}–{fmt12(repo._hhmm(end))}")


def p_update_routine_block(block_id: str, title: str = None, start: str = None, end: str = None,
                           day: str = None) -> Dict[str, Any]:
    blocks = {b["id"]: b for b in repo.list_routine()}
    if block_id not in blocks:
        raise ValueError("Block id not found. Call get_routine first.")
    b = blocks[block_id]
    changes = {k: v for k, v in {"title": title, "start": start, "end": end, "day": day}.items() if v}
    desc = ", ".join(f"{k}: {v}" for k, v in changes.items())
    return repo.add_proposal("update_routine_block", {"block_id": block_id, **changes},
                             f"Change routine '{b['title']}' ({b['day']}): {desc}")


def p_remove_routine_block(block_id: str) -> Dict[str, Any]:
    blocks = {b["id"]: b for b in repo.list_routine()}
    if block_id not in blocks:
        raise ValueError("Block id not found.")
    b = blocks[block_id]
    return repo.add_proposal("remove_routine_block", {"block_id": block_id},
                             f"Remove from routine: {b['title']} ({b['day']} {fmt12(b['start'])})")


def p_forget(fact_id: str) -> Dict[str, Any]:
    facts = {f["id"]: f for f in repo.get_profile().get("facts", [])}
    if fact_id not in facts:
        raise ValueError("Fact id not found.")
    return repo.add_proposal("forget", {"fact_id": fact_id}, f"Forget: {facts[fact_id]['text']}")


# ------------------------------------------------------------ record-only tools (no confirmation)
def r_remember(fact: str) -> Dict[str, Any]:
    return {"saved": repo.add_fact(fact)}


def r_log_journal(text: str, date_text: str = "") -> Dict[str, Any]:
    return {"saved": repo.add_journal(text, resolve_date(date_text).isoformat())}


def r_mark_block_done(block_id: str, date_text: str = "", done: bool = True) -> Dict[str, Any]:
    d = resolve_date(date_text)
    repo.set_block_done(block_id, d.isoformat(), bool(done))
    return {"block_id": block_id, "date": d.isoformat(), "done": bool(done)}


# ------------------------------------------------------------ apply confirmed proposals
def apply_proposal(p: Dict[str, Any]) -> Any:
    a, k = p["args"], p["kind"]
    if k == "add_task":
        return repo.add_task(a["title"], parse_dt(a.get("due")), a.get("duration_minutes", 30),
                             a.get("priority", "normal"), a.get("notes", ""))
    if k == "reschedule_task":
        return repo.update_task(a["task_id"], due=parse_dt(a["due"]), status="planned")
    if k == "complete_task":
        return repo.update_task(a["task_id"], status="done")
    if k == "cancel_task":
        return repo.update_task(a["task_id"], status="cancelled")
    if k == "add_routine_block":
        return [repo.add_block(d, a["title"], a["start"], a["end"], a.get("category", "personal")) for d in a["days"]]
    if k == "update_routine_block":
        bid = a["block_id"]
        return repo.update_block(bid, **{x: a.get(x) for x in ("title", "start", "end", "day")})
    if k == "remove_routine_block":
        return repo.delete_block(a["block_id"])
    if k == "forget":
        return repo.remove_fact(a["fact_id"])
    if k == "add_learning_card":
        from jarvis import learning
        card = learning.add_card(a["title"], a.get("notes", ""), a.get("level", "beginner"))
        return learning.generate_roadmap(card["id"])["card"]
    raise ValueError(f"Unknown proposal kind {k}")


# ------------------------------------------------------------ registry + JSON schemas
def _schema(name: str, desc: str, props: Dict[str, Any], required: List[str]) -> Dict[str, Any]:
    return {"type": "function", "function": {"name": name, "description": desc,
            "parameters": {"type": "object", "properties": props, "required": required}}}


S = {"type": "string"}
WHEN = {"type": "string", "description": "User's own time phrase, e.g. 'kal subah 9 baje', 'Friday 5pm', 'aaj shaam 6 baje', or ISO datetime"}
DATE = {"type": "string", "description": "Day phrase: 'aaj', 'kal', 'Friday', or YYYY-MM-DD. Empty = today"}

REGISTRY: Dict[str, Tuple[Callable[..., Any], Dict[str, Any]]] = {
    "get_day": (t_get_day, _schema("get_day", "Routine blocks, planned tasks and free slots for one day.", {"date_text": DATE}, [])),
    "find_free_slots": (t_find_free_slots, _schema("find_free_slots", "Free time slots on a day (outside routine and tasks).",
                                                   {"date_text": DATE, "minutes": {"type": "integer"}}, [])),
    "list_tasks": (t_list_tasks, _schema("list_tasks", "List tasks (planned by default).", {"include_done": {"type": "boolean"}}, [])),
    "get_routine": (t_get_routine, _schema("get_routine", "Weekly routine blocks (optionally for one weekday).", {"day": S}, [])),
    "add_task": (p_add_task, _schema("add_task", "Propose a new task/reminder. Needs user confirmation.",
                                     {"title": S, "when": WHEN, "duration_minutes": {"type": "integer"},
                                      "priority": {"type": "string", "enum": ["normal", "high"]}, "notes": S}, ["title"])),
    "reschedule_task": (p_reschedule_task, _schema("reschedule_task", "Propose moving a task to a new time.",
                                                   {"task_id": S, "when": WHEN}, ["task_id", "when"])),
    "complete_task": (p_complete_task, _schema("complete_task", "Propose marking a task done.", {"task_id": S}, ["task_id"])),
    "cancel_task": (p_cancel_task, _schema("cancel_task", "Propose cancelling a task.", {"task_id": S}, ["task_id"])),
    "add_routine_block": (p_add_routine_block, _schema(
        "add_routine_block", "Propose a recurring weekly routine block. day: weekday name(s) comma separated, or 'Daily'.",
        {"day": S, "title": S, "start": {"type": "string", "description": "HH:MM 24h"},
         "end": {"type": "string", "description": "HH:MM 24h"}, "category": S}, ["day", "title", "start", "end"])),
    "update_routine_block": (p_update_routine_block, _schema(
        "update_routine_block", "Propose changing a routine block.",
        {"block_id": S, "title": S, "start": S, "end": S, "day": S}, ["block_id"])),
    "remove_routine_block": (p_remove_routine_block, _schema("remove_routine_block", "Propose deleting a routine block.",
                                                             {"block_id": S}, ["block_id"])),
    "get_learning": (t_get_learning, _schema("get_learning", "His learning cards (topics), progress and next steps.", {}, [])),
    "add_learning_card": (p_add_learning_card, _schema(
        "add_learning_card", "Propose a new learning topic card; a step roadmap is generated on confirm.",
        {"title": S, "notes": S, "level": {"type": "string", "enum": ["beginner", "intermediate", "advanced"]}}, ["title"])),
    "forget": (p_forget, _schema("forget", "Propose deleting a remembered fact.", {"fact_id": S}, ["fact_id"])),
    "remember": (r_remember, _schema("remember", "Save a lasting fact about the user (preferences, goals, people, habits). No confirmation needed.",
                                     {"fact": S}, ["fact"])),
    "log_journal": (r_log_journal, _schema("log_journal", "Save what the user did/learned/felt today (nightly review). No confirmation needed.",
                                           {"text": S, "date_text": DATE}, ["text"])),
    "mark_block_done": (r_mark_block_done, _schema("mark_block_done", "Mark a routine block as done (or not) for a day.",
                                                   {"block_id": S, "date_text": DATE, "done": {"type": "boolean"}}, ["block_id"])),
}

TOOL_SCHEMAS = [schema for _, schema in REGISTRY.values()]


def run_tool(name: str, raw_args: Any) -> Tuple[Dict[str, Any], Optional[Dict[str, Any]]]:
    """Returns (result_for_llm, proposal_or_None)."""
    if name not in REGISTRY:
        return {"error": f"unknown tool {name}"}, None
    fn, _ = REGISTRY[name]
    try:
        args = json.loads(raw_args) if isinstance(raw_args, str) else dict(raw_args or {})
        result = fn(**{k: v for k, v in args.items() if v is not None})
    except TypeError as exc:
        return {"error": f"bad arguments: {exc}"}, None
    except ValueError as exc:
        return {"error": str(exc)}, None
    if isinstance(result, dict) and result.get("status") == "pending" and "kind" in result:
        return {"proposal_created": True, "summary": result["summary"],
                "note": "Waiting for the user's confirmation tap."}, result
    return result, None
