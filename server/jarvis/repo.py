"""All MongoDB reads/writes for user data. Every document carries `uid`, and every
query filters on the current user's uid (jarvis.context), so data never mixes.

Collections (db "jarvis"):
users        accounts (see auth.py)
profile      one doc per user {_id: uid, name, settings{}, facts[], onboarding{}}
routine      weekly blocks {uid, day: Monday..Sunday|Daily, title, start, end, category, place}
tasks        {uid, title, due iso (the day/time to DO it), deadline iso (when it must be finished),
              duration_minutes, priority, place, card_id, step_id, notes, status planned|done|cancelled}
completions  {uid, block_id, date}
journal      {uid, date, text, at}
proposals    agent write-actions waiting for confirmation
messages     chat history
audits       nightly audits {uid, date, items[], score, learned, tomorrow_top, mood}
learning     work cards: projects and learning topics {uid, kind, title, notes, level, order,
              scheduled, deadline, place, plan{minutes_per_day, days[]}, steps[{minutes, day, done}]}
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional

from jarvis.config import TZ
from jarvis.context import uid
from jarvis.db import clean, get_db, new_id
from jarvis.planner import PLACES, WEEKDAYS, merged_settings

# Anas's original routine. Used only when migrating his pre-accounts data, never for new users.
DEFAULT_ROUTINE = [
    ("Monday", "University", "07:00", "16:00", "university"),
    ("Monday", "Office", "16:00", "19:00", "office"),
    ("Monday", "Commute & dinner", "19:00", "20:00", "personal"),
    ("Tuesday", "University", "07:00", "16:00", "university"),
    ("Tuesday", "Office", "16:00", "19:00", "office"),
    ("Tuesday", "Commute & dinner", "19:00", "20:00", "personal"),
    ("Wednesday", "University", "07:00", "16:00", "university"),
    ("Wednesday", "Office", "16:00", "19:00", "office"),
    ("Wednesday", "Commute & dinner", "19:00", "20:00", "personal"),
    ("Thursday", "Office (full day)", "09:00", "18:00", "office"),
    ("Friday", "Office (full day)", "09:00", "18:00", "office"),
    ("Saturday", "Work from home", "10:00", "18:00", "work"),
    ("Sunday", "Work from home", "10:00", "18:00", "work"),
]

USER_COLLECTIONS = ["routine", "tasks", "completions", "journal", "proposals", "messages", "audits", "learning"]


def now() -> datetime:
    return datetime.now(TZ)


def _q(extra: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    q = {"uid": uid()}
    if extra:
        q.update(extra)
    return q


def _norm_day(day: str) -> str:
    d = str(day).strip().capitalize()
    if d.lower() in ("daily", "everyday", "roz", "har din"):
        return "Daily"
    for w in WEEKDAYS:
        if len(d) >= 2 and w.lower().startswith(d.lower()[:3]):
            return w
    raise ValueError(f"Unknown day: {day}")


def _place(value: Any) -> str:
    v = str(value or "anywhere").strip().lower()
    return v if v in PLACES else "anywhere"


def _hhmm(value: str) -> str:
    h, m = str(value).strip()[:5].split(":")
    h, m = int(h), int(m)
    if not (0 <= h < 24 and 0 <= m < 60):
        raise ValueError(f"Bad time: {value}")
    return f"{h:02d}:{m:02d}"


# ---------------------------------------------------------------- profile
def _profile_doc() -> Dict[str, Any]:
    db = get_db()
    doc = db.profile.find_one({"_id": uid()})
    if not doc:
        doc = {"_id": uid(), "name": "", "settings": {}, "facts": [], "onboarded": False,
               "created_at": now().isoformat()}
        db.profile.insert_one(doc)
    return doc


def get_profile() -> Dict[str, Any]:
    doc = _profile_doc()
    out = clean(doc)
    out["settings"] = merged_settings(doc.get("settings"))
    return out


def update_profile_fields(**fields) -> Dict[str, Any]:
    _profile_doc()
    sets = {k: v for k, v in fields.items() if v is not None}
    if sets:
        get_db().profile.update_one({"_id": uid()}, {"$set": sets})
    return get_profile()


def update_settings(changes: Dict[str, Any]) -> Dict[str, Any]:
    _profile_doc()
    allowed = set(merged_settings(None).keys())
    sets = {f"settings.{k}": v for k, v in changes.items() if k in allowed}
    if sets:
        get_db().profile.update_one({"_id": uid()}, {"$set": sets})
    return get_profile()


def add_fact(text: str) -> Dict[str, Any]:
    _profile_doc()
    fact = {"id": new_id(), "text": text.strip(), "at": now().isoformat()}
    get_db().profile.update_one({"_id": uid()}, {"$push": {"facts": fact}})
    return fact


def remove_fact(fact_id: str) -> bool:
    res = get_db().profile.update_one({"_id": uid()}, {"$pull": {"facts": {"id": fact_id}}})
    return res.modified_count > 0


def migrate_legacy_data(owner_uid: str) -> int:
    """Give pre-accounts data (no uid; profile _id "me") to the admin. Idempotent."""
    db = get_db()
    moved = 0
    for name in USER_COLLECTIONS:
        moved += db[name].update_many({"uid": {"$exists": False}}, {"$set": {"uid": owner_uid}}).modified_count
    legacy = db.profile.find_one({"_id": "me"})
    if legacy:
        legacy.pop("_id")
        legacy["onboarded"] = True
        if not db.profile.find_one({"_id": owner_uid}):
            db.profile.insert_one({"_id": owner_uid, **legacy})
        db.profile.delete_one({"_id": "me"})
        moved += 1
    return moved


# ---------------------------------------------------------------- routine
def list_routine(day: Optional[str] = None) -> List[Dict[str, Any]]:
    q = _q({"day": {"$in": [_norm_day(day), "Daily"]}}) if day else _q()
    docs = [clean(d) for d in get_db().routine.find(q)]
    order = {d: i for i, d in enumerate(WEEKDAYS + ["Daily"])}
    return sorted(docs, key=lambda b: (order.get(b["day"], 9), b["start"]))


def add_block(day: str, title: str, start: str, end: str, category: str = "personal",
              place: str = "anywhere") -> Dict[str, Any]:
    doc = {"_id": new_id(), "uid": uid(), "day": _norm_day(day), "title": title.strip()[:120], "start": _hhmm(start),
           "end": _hhmm(end), "category": category or "personal", "place": _place(place)}
    if doc["end"] <= doc["start"]:
        raise ValueError("End time must be after start time")
    get_db().routine.insert_one(doc)
    return clean(doc)


def update_block(block_id: str, **changes) -> Optional[Dict[str, Any]]:
    sets = {}
    for k, v in changes.items():
        if v is None:
            continue
        if k == "day":
            sets[k] = _norm_day(v)
        elif k in ("start", "end"):
            sets[k] = _hhmm(v)
        elif k == "place":
            sets[k] = _place(v)
        elif k in ("title", "category"):
            sets[k] = str(v).strip()
    if sets:
        get_db().routine.update_one(_q({"_id": block_id}), {"$set": sets})
    return clean(get_db().routine.find_one(_q({"_id": block_id})))


def delete_block(block_id: str) -> bool:
    return get_db().routine.delete_one(_q({"_id": block_id})).deleted_count > 0


def set_block_done(block_id: str, day: str, done: bool = True) -> None:
    db = get_db()
    if not db.routine.find_one(_q({"_id": block_id})):
        raise ValueError("Block not found")
    if done:
        db.completions.update_one(_q({"block_id": block_id, "date": day}),
                                  {"$set": {"uid": uid(), "block_id": block_id, "date": day, "at": now().isoformat()}},
                                  upsert=True)
    else:
        db.completions.delete_one(_q({"block_id": block_id, "date": day}))


def done_block_ids(day: str) -> set:
    return {c["block_id"] for c in get_db().completions.find(_q({"date": day}))}


def week_stats(end_day: date) -> Dict[str, Any]:
    from jarvis.planner import blocks_for_day
    routine = list_routine()
    total = done = 0
    for i in range(7):
        d = end_day - timedelta(days=i)
        ids = {b["id"] for b in blocks_for_day(routine, d)}
        total += len(ids)
        done += len(ids & done_block_ids(d.isoformat()))
    return {"total": total, "done": done, "percent": round(100 * done / total) if total else 0}


# ---------------------------------------------------------------- tasks
def list_tasks(status: Optional[str] = None, start: Optional[datetime] = None,
               end: Optional[datetime] = None) -> List[Dict[str, Any]]:
    q: Dict[str, Any] = _q()
    if status:
        q["status"] = status
    if start or end:
        q["due"] = {}
        if start:
            q["due"]["$gte"] = start.isoformat()
        if end:
            q["due"]["$lt"] = end.isoformat()
    docs = [clean(d) for d in get_db().tasks.find(q)]
    return sorted(docs, key=lambda t: t.get("due") or "9999")


def get_task(task_id: str) -> Optional[Dict[str, Any]]:
    return clean(get_db().tasks.find_one(_q({"_id": task_id})))


def add_task(title: str, due: Optional[datetime], duration_minutes: int = 30, priority: str = "normal",
             notes: str = "", deadline: Optional[datetime] = None, place: str = "anywhere",
             card_id: str = "", step_id: str = "") -> Dict[str, Any]:
    doc = {"_id": new_id(), "uid": uid(), "title": title.strip()[:200],
           "due": due.astimezone(TZ).isoformat() if due else None,
           "deadline": deadline.astimezone(TZ).isoformat() if deadline else None,
           "duration_minutes": max(5, min(int(duration_minutes or 30), 720)),
           "priority": priority if priority in ("normal", "high") else "normal",
           "place": _place(place), "card_id": card_id or None, "step_id": step_id or None,
           "notes": notes or "", "status": "planned", "created_at": now().isoformat()}
    get_db().tasks.insert_one(doc)
    return clean(doc)


def update_task(task_id: str, **changes) -> Optional[Dict[str, Any]]:
    sets = {}
    for k, v in changes.items():
        if v is None:
            continue
        if k in ("due", "deadline"):
            sets[k] = v.astimezone(TZ).isoformat() if isinstance(v, datetime) else (v or None)
        elif k == "status" and v in ("planned", "done", "cancelled"):
            sets["status"] = v
            sets["done_at"] = now().isoformat() if v == "done" else None
        elif k == "duration_minutes":
            sets[k] = max(5, min(int(v), 720))
        elif k == "place":
            sets[k] = _place(v)
        elif k in ("title", "notes", "priority", "card_id", "step_id"):
            sets[k] = v
    if sets:
        get_db().tasks.update_one(_q({"_id": task_id}), {"$set": sets})
    return get_task(task_id)


def delete_task(task_id: str) -> bool:
    return get_db().tasks.delete_one(_q({"_id": task_id})).deleted_count > 0


# ---------------------------------------------------------------- journal
def add_journal(text: str, day: Optional[str] = None) -> Dict[str, Any]:
    doc = {"_id": new_id(), "uid": uid(), "date": day or now().date().isoformat(), "text": text.strip(),
           "at": now().isoformat()}
    get_db().journal.insert_one(doc)
    return clean(doc)


def list_journal(limit: int = 30) -> List[Dict[str, Any]]:
    return [clean(d) for d in get_db().journal.find(_q()).sort("at", -1).limit(limit)]


# ---------------------------------------------------------------- proposals
def add_proposal(kind: str, args: Dict[str, Any], summary: str) -> Dict[str, Any]:
    doc = {"_id": new_id(), "uid": uid(), "kind": kind, "args": args, "summary": summary, "status": "pending",
           "created_at": now().isoformat()}
    get_db().proposals.insert_one(doc)
    return clean(doc)


def list_proposals(status: str = "pending") -> List[Dict[str, Any]]:
    return [clean(d) for d in get_db().proposals.find(_q({"status": status})).sort("created_at", 1)]


def get_proposal(pid: str) -> Optional[Dict[str, Any]]:
    return clean(get_db().proposals.find_one(_q({"_id": pid})))


def set_proposal_status(pid: str, status: str, result: Any = None) -> None:
    get_db().proposals.update_one(_q({"_id": pid}), {"$set": {"status": status, "result": result,
                                                              "resolved_at": now().isoformat()}})


# ---------------------------------------------------------------- messages
def add_message(role: str, content: str, extra: Optional[Dict[str, Any]] = None) -> None:
    doc = {"_id": new_id(), "uid": uid(), "role": role, "content": content, "at": now().isoformat()}
    if extra:
        doc.update(extra)
    get_db().messages.insert_one(doc)


def recent_messages(limit: int = 12) -> List[Dict[str, Any]]:
    docs = list(get_db().messages.find(_q()).sort("at", -1).limit(limit))
    return [clean(d) for d in reversed(docs)]


def clear_messages() -> None:
    get_db().messages.delete_many(_q())
