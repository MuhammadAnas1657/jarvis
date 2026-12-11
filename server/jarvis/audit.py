"""Nightly audit: go through the day's routine blocks, tasks and learning step, mark each
done / partial / missed / tomorrow, write what was learned and tomorrow's top task.

Submitting applies the answers (tasks marked done, moved to tomorrow, blocks marked,
learning step ticked), saves a score, and keeps a streak of consecutive audited days.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional

from jarvis import learning, repo
from jarvis.config import TZ
from jarvis.context import uid
from jarvis.db import clean, get_db, new_id
from jarvis.planner import WEEKDAYS, at_time, blocks_for_day, parse_dt

STATUSES = ("done", "partial", "missed", "tomorrow")


def items_for(d: date) -> List[Dict[str, Any]]:
    ds = d.isoformat()
    done_blocks = repo.done_block_ids(ds)
    items: List[Dict[str, Any]] = []
    for b in blocks_for_day(repo.list_routine(), d):
        items.append({"kind": "block", "id": b["id"], "title": b["title"], "time": b["start"],
                      "status": "done" if b["id"] in done_blocks else None})
    start = datetime(d.year, d.month, d.day, tzinfo=TZ)
    for t in repo.list_tasks(start=start, end=start + timedelta(days=1)):
        if t["status"] == "cancelled":
            continue
        items.append({"kind": "task", "id": t["id"], "title": t["title"], "time": parse_dt(t["due"]).strftime("%H:%M"),
                      "status": "done" if t["status"] == "done" else None})
    # overdue tasks from earlier days still open
    for t in repo.list_tasks(status="planned", end=start):
        items.append({"kind": "task", "id": t["id"], "title": t["title"], "time": None, "overdue": True, "status": None})
    nxt = learning.next_step()
    settings = repo.get_profile()["settings"]
    if nxt and WEEKDAYS[d.weekday()] in (settings.get("learning_days") or WEEKDAYS):
        card, step = nxt
        items.append({"kind": "learning", "id": f"{card['id']}:{step['id']}", "title": step["title"],
                      "card": card["title"], "time": settings.get("learning_time"), "status": None})
    return items


def get(d: date) -> Dict[str, Any]:
    saved = clean(get_db().audits.find_one({"uid": uid(), "date": d.isoformat()}))
    return {"date": d.isoformat(), "weekday": WEEKDAYS[d.weekday()], "items": items_for(d), "saved": saved,
            "streak": streak(d)}


def _tomorrow_dt(due_iso: Optional[str], d: date) -> datetime:
    old = parse_dt(due_iso) if due_iso else None
    nxt = d + timedelta(days=1)
    return at_time(nxt, old.strftime("%H:%M") if old else "09:00")


def submit(d: date, answers: List[Dict[str, Any]], learned: str = "", tomorrow_top: str = "",
           mood: Optional[int] = None) -> Dict[str, Any]:
    ds = d.isoformat()
    known = {(i["kind"], i["id"]): i for i in items_for(d)}
    applied: List[Dict[str, Any]] = []
    counts = {s: 0 for s in STATUSES}
    for a in answers:
        kind, iid, status = a.get("kind"), a.get("id"), a.get("status")
        item = known.get((kind, iid))
        if not item or status not in STATUSES:
            continue
        counts[status] += 1
        if kind == "block":
            repo.set_block_done(iid, ds, status == "done")
        elif kind == "task":
            task = repo.get_task(iid)
            if status == "done":
                repo.update_task(iid, status="done")
            elif status == "tomorrow" and task:
                repo.update_task(iid, due=_tomorrow_dt(task.get("due"), d), status="planned")
        elif kind == "learning":
            card_id, step_id = iid.split(":", 1)
            if status == "done":
                learning.set_step(card_id, step_id, done=True)
        applied.append({"kind": kind, "id": iid, "title": item["title"], "status": status})

    total = sum(counts.values())
    score = round(100 * (counts["done"] + 0.5 * counts["partial"]) / total) if total else 0
    if learned.strip():
        repo.add_journal(learned.strip(), ds)
    top_task = None
    if tomorrow_top.strip():
        top_task = repo.add_task(tomorrow_top.strip(), at_time(d + timedelta(days=1), "09:00"), priority="high",
                                 notes="Tomorrow's top priority (from your audit)")
    doc = {"uid": uid(), "date": ds, "items": applied, "counts": counts, "score": score,
           "learned": learned.strip()[:2000], "tomorrow_top": tomorrow_top.strip()[:200],
           "mood": int(mood) if mood else None, "at": repo.now().isoformat()}
    existing = get_db().audits.find_one({"uid": uid(), "date": ds})
    if existing:
        get_db().audits.update_one({"_id": existing["_id"]}, {"$set": doc})
        doc["_id"] = existing["_id"]
    else:
        doc["_id"] = new_id()
        get_db().audits.insert_one(doc)
    out = clean(doc)
    out["streak"] = streak(d)
    out["top_task"] = top_task
    return out


def streak(d: date) -> int:
    dates = {a["date"] for a in get_db().audits.find({"uid": uid()}, {"date": 1})}
    n, cur = 0, d if d.isoformat() in dates else d - timedelta(days=1)
    while cur.isoformat() in dates:
        n += 1
        cur -= timedelta(days=1)
    return n


def history(limit: int = 14) -> List[Dict[str, Any]]:
    return [clean(a) for a in get_db().audits.find({"uid": uid()}).sort("date", -1).limit(limit)]
