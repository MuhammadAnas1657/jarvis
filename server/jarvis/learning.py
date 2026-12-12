"""Work cards: projects and learning topics, each with a step-by-step roadmap.

- A card is a project ("Client dashboard") or a learning topic ("React"). Both work
  the same way: a title, the user's own sub-topics, and steps.
- `plan_steps()` asks the LLM to order the user's own sub-topics, add the steps it
  thinks are missing, and estimate minutes for each; `schedule_steps()` then spreads
  them over real days (minutes per day and which weekdays, from the card's plan), and
  pulls the days in when the card has a deadline. Without an LLM a labelled template
  is used so the user can still edit it.
- A card is either scheduled (its steps sit on days) or in the backlog: saved for
  later, shown on Today and nudged once a day.
- `arrange()` asks the LLM for the best order of the cards themselves.
"""

from __future__ import annotations

import json
from datetime import date, timedelta
from typing import Any, Dict, List, Optional, Tuple

from jarvis import llm, repo
from jarvis.context import uid
from jarvis.db import clean, get_db, new_id
from jarvis.planner import WEEKDAYS, parse_dt

LEVELS = {"beginner": 0, "intermediate": 1, "advanced": 2}
KINDS = ("learning", "project")
DEFAULT_PROJECT_MINUTES = 60

TEMPLATE_STEPS = {
    "learning": [
        ("Understand the basics: one good intro video or article", 45),
        ("Write notes on the core concepts", 45),
        ("Build a small example yourself", 60),
        ("Do 5-10 practice exercises", 60),
        ("Build a mini project", 90),
        ("Revise and explain it to someone", 30),
    ],
    "project": [
        ("Write down what done looks like", 30),
        ("Break the work into parts and pick the order", 30),
        ("Build the first part end to end", 90),
        ("Build the rest, one part at a time", 120),
        ("Test it and fix what breaks", 60),
        ("Finish, hand over and write a short note", 45),
    ],
}


def _as_steps(items: Optional[List[Any]], default_minutes: int) -> List[Dict[str, Any]]:
    """Accept plain titles ("Read chapter 3") or {title, minutes, mine} from an accepted suggestion."""
    out = []
    for it in items or []:
        d = {"title": str(it).strip(), "minutes": default_minutes, "mine": True} if isinstance(it, str) else dict(it)
        title = str(d.get("title") or "").strip()[:160]
        if not title:
            continue
        try:
            mins = max(5, min(int(d.get("minutes") or default_minutes), 600))
        except (TypeError, ValueError):
            mins = default_minutes
        out.append({"id": new_id(), "title": title, "minutes": mins, "day": None, "done": False,
                    "mine": bool(d.get("mine", True))})
    return out


def _plan_defaults(kind: str) -> Dict[str, Any]:
    st = repo.get_profile()["settings"]
    if kind == "project":
        return {"minutes_per_day": DEFAULT_PROJECT_MINUTES, "days": list(WEEKDAYS)}
    return {"minutes_per_day": int(st.get("learning_minutes") or 45),
            "days": list(st.get("learning_days") or WEEKDAYS)}


def _norm_plan(plan: Optional[Dict[str, Any]], kind: str) -> Dict[str, Any]:
    out = _plan_defaults(kind)
    if plan:
        if plan.get("minutes_per_day"):
            out["minutes_per_day"] = max(15, min(int(plan["minutes_per_day"]), 600))
        days = [d for d in (plan.get("days") or []) if d in WEEKDAYS]
        if days:
            out["days"] = days
    return out


def _q(extra: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    q = {"uid": uid()}
    if extra:
        q.update(extra)
    return q


def _with_progress(card: Dict[str, Any]) -> Dict[str, Any]:
    card.setdefault("kind", "learning")
    card.setdefault("scheduled", True)
    card.setdefault("place", "anywhere")
    card["plan"] = _norm_plan(card.get("plan"), card["kind"])
    steps = card.get("steps", [])
    for st in steps:
        st.setdefault("minutes", card["plan"]["minutes_per_day"])
        st.setdefault("day", None)
    done = sum(1 for s in steps if s.get("done"))
    left = [s for s in steps if not s.get("done")]
    card["progress"] = {"done": done, "total": len(steps), "percent": round(100 * done / len(steps)) if steps else 0,
                        "minutes_left": sum(int(s.get("minutes") or 0) for s in left),
                        "last_day": max((s.get("day") or "" for s in left), default="") or None}
    return card


def list_cards(kind: Optional[str] = None) -> List[Dict[str, Any]]:
    q = _q({"kind": kind} if kind == "project" else ({"kind": {"$ne": "project"}} if kind == "learning" else None))
    cards = [_with_progress(clean(c)) for c in get_db().learning.find(q)]
    return sorted(cards, key=lambda c: (c.get("status") == "done", not c.get("scheduled", True), c.get("order", 0)))


def backlog() -> List[Dict[str, Any]]:
    """Saved for later: things the user wants to do but has not put on any day yet."""
    return [c for c in list_cards() if not c.get("scheduled", True) and c.get("status") != "done"]


def get_card(card_id: str) -> Optional[Dict[str, Any]]:
    c = get_db().learning.find_one(_q({"_id": card_id}))
    return _with_progress(clean(c)) if c else None


def add_card(title: str, notes: str = "", level: str = "beginner", steps: Optional[List[str]] = None,
             kind: str = "learning", scheduled: bool = True, deadline: Optional[str] = None,
             place: str = "anywhere", plan: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    title = (title or "").strip()[:120]
    if not title:
        raise ValueError("Please enter a title.")
    kind = kind if kind in KINDS else "learning"
    last = list(get_db().learning.find(_q()).sort("order", -1).limit(1))
    mins = _norm_plan(plan, kind)["minutes_per_day"]
    doc = {"_id": new_id(), "uid": uid(), "kind": kind, "title": title, "notes": (notes or "").strip()[:2000],
           "level": level if level in LEVELS else "beginner", "status": "active",
           "scheduled": bool(scheduled), "deadline": deadline or None, "place": repo._place(place),
           "plan": _norm_plan(plan, kind),
           "order": (last[0]["order"] + 1) if last else 0, "reason": "",
           "steps": _as_steps(steps, mins),
           "created_at": repo.now().isoformat()}
    get_db().learning.insert_one(doc)
    return _with_progress(clean(doc))


def update_card(card_id: str, **changes) -> Optional[Dict[str, Any]]:
    sets = {}
    for k in ("title", "notes"):
        if changes.get(k) is not None:
            sets[k] = str(changes[k]).strip()[:2000 if k == "notes" else 120]
    if changes.get("level") in LEVELS:
        sets["level"] = changes["level"]
    if changes.get("status") in ("active", "paused", "done"):
        sets["status"] = changes["status"]
    if changes.get("kind") in KINDS:
        sets["kind"] = changes["kind"]
    if changes.get("scheduled") is not None:
        sets["scheduled"] = bool(changes["scheduled"])
    if changes.get("place") is not None:
        sets["place"] = repo._place(changes["place"])
    if "deadline" in changes and changes["deadline"] is not None:
        sets["deadline"] = str(changes["deadline"])[:25] or None
    if changes.get("plan"):
        cur = get_card(card_id)
        sets["plan"] = _norm_plan(changes["plan"], (cur or {}).get("kind", "learning"))
    if sets:
        get_db().learning.update_one(_q({"_id": card_id}), {"$set": sets})
    return get_card(card_id)


def delete_card(card_id: str) -> bool:
    return get_db().learning.delete_one(_q({"_id": card_id})).deleted_count > 0


def add_step(card_id: str, title: str, minutes: Optional[int] = None, day: Optional[str] = None) -> Optional[Dict[str, Any]]:
    title = (title or "").strip()[:160]
    if not title:
        raise ValueError("Please enter a step.")
    card = get_card(card_id)
    if not card:
        return None
    step = {"id": new_id(), "title": title, "minutes": max(5, min(int(minutes or card["plan"]["minutes_per_day"]), 600)),
            "day": day or None, "done": False, "mine": True}
    get_db().learning.update_one(_q({"_id": card_id}), {"$push": {"steps": step}})
    return get_card(card_id)


def set_step(card_id: str, step_id: str, done: Optional[bool] = None, title: Optional[str] = None,
             minutes: Optional[int] = None, day: Optional[str] = None) -> Optional[Dict[str, Any]]:
    card = get_db().learning.find_one(_q({"_id": card_id}))
    if not card:
        return None
    for s in card.get("steps", []):
        if s["id"] == step_id:
            if done is not None:
                s["done"] = bool(done)
                s["done_at"] = repo.now().isoformat() if done else None
            if title:
                s["title"] = title.strip()[:160]
            if minutes is not None:
                s["minutes"] = max(5, min(int(minutes), 600))
            if day is not None:
                s["day"] = day or None
    sets: Dict[str, Any] = {"steps": card["steps"]}
    if card["steps"] and all(s["done"] for s in card["steps"]):
        sets["status"] = "done"
    elif card.get("status") == "done":
        sets["status"] = "active"
    get_db().learning.update_one(_q({"_id": card_id}), {"$set": sets})
    return get_card(card_id)


def delete_step(card_id: str, step_id: str) -> Optional[Dict[str, Any]]:
    get_db().learning.update_one(_q({"_id": card_id}), {"$pull": {"steps": {"id": step_id}}})
    return get_card(card_id)


def reorder(ids: List[str]) -> List[Dict[str, Any]]:
    for i, cid in enumerate(ids):
        get_db().learning.update_one(_q({"_id": cid}), {"$set": {"order": i}})
    return list_cards()


def steps_done_on(day) -> List[Dict[str, Any]]:
    """Learning steps ticked on `day` (so Today can show them ticked, and untick them)."""
    iso = day.isoformat()
    out = []
    for c in list_cards():
        for s in c.get("steps", []):
            if s.get("done") and (s.get("done_at") or "")[:10] == iso:
                out.append({"card": c["title"], "card_id": c["id"], "step": s["title"], "step_id": s["id"]})
    return out


def steps_for_day(day: date) -> List[Dict[str, Any]]:
    """Every step planned for this day, across all cards (done ones included, so they can be unticked)."""
    iso = day.isoformat()
    out = []
    for c in list_cards():
        if c.get("status") == "done" or not c.get("scheduled", True):
            continue
        for st in c.get("steps", []):
            if st.get("day") == iso or (st.get("done") and (st.get("done_at") or "")[:10] == iso):
                out.append({"card": c["title"], "card_id": c["id"], "kind": c["kind"], "place": c.get("place", "anywhere"),
                            "step": st["title"], "step_id": st["id"], "minutes": int(st.get("minutes") or 30),
                            "done": bool(st.get("done")), "day": st.get("day")})
    return sorted(out, key=lambda x: (x["done"], x["kind"] != "project", x["card"]))


def overdue_steps(day: date) -> List[Dict[str, Any]]:
    """Steps whose planned day has passed and that are still not done."""
    iso = day.isoformat()
    out = []
    for c in list_cards():
        if c.get("status") == "done" or not c.get("scheduled", True):
            continue
        for st in c.get("steps", []):
            if not st.get("done") and st.get("day") and st["day"] < iso:
                out.append({"card": c["title"], "card_id": c["id"], "kind": c["kind"], "step": st["title"],
                            "step_id": st["id"], "minutes": int(st.get("minutes") or 30), "day": st["day"]})
    return sorted(out, key=lambda x: x["day"])


def next_step(day: Optional[date] = None) -> Optional[Tuple[Dict[str, Any], Dict[str, Any]]]:
    """The step to do now: today's scheduled one first, then the oldest one left behind,
    then simply the next one in order."""
    today = (day or repo.now().date()).isoformat()
    active = [c for c in list_cards() if c.get("status") == "active" and c.get("scheduled", True)]
    for want in (lambda st: st.get("day") == today, lambda st: st.get("day") and st["day"] < today,
                 lambda st: True):
        for c in active:
            for st in c.get("steps", []):
                if not st.get("done") and want(st):
                    return c, st
    return None


def week_progress() -> Dict[str, Any]:
    since = (repo.now() - timedelta(days=7)).isoformat()
    done = 0
    for c in get_db().learning.find(_q()):
        done += sum(1 for s in c.get("steps", []) if s.get("done") and (s.get("done_at") or "") >= since)
    settings = repo.get_profile()["settings"]
    days = len(settings.get("learning_days") or [])
    return {"steps_done": done, "target_minutes": int(settings.get("learning_minutes", 45)) * days,
            "days_per_week": days, "minutes_per_day": int(settings.get("learning_minutes", 45))}


def schedule_steps(card_id: str, start: Optional[date] = None) -> Dict[str, Any]:
    """Give every unfinished step a real day: fill each allowed weekday up to the card's
    minutes-per-day budget. With a deadline, the budget grows so the work still lands in time."""
    card = get_card(card_id)
    if not card:
        raise ValueError("Card not found.")
    steps = card.get("steps", [])
    todo = [st for st in steps if not st.get("done")]
    if not todo:
        return {"card": card, "days": 0}

    plan = card["plan"]
    days = plan["days"] or WEEKDAYS
    budget = plan["minutes_per_day"]
    begin = start or repo.now().date()

    deadline = parse_dt(card.get("deadline"))
    limit = deadline.date() if deadline else None
    squeezed = False
    if limit:
        usable = sum(1 for i in range(max(0, (limit - begin).days) + 1)
                     if WEEKDAYS[(begin + timedelta(days=i)).weekday()] in days)
        needed = sum(int(st.get("minutes") or 30) for st in todo)
        if usable > 0 and needed > usable * budget:
            budget = min(600, -(-needed // usable))  # round up: enough to finish in time
            squeezed = True

    day, used, assigned = begin, 0, 0
    for st in todo:
        mins = int(st.get("minutes") or 30)
        for _ in range(400):
            if WEEKDAYS[day.weekday()] in days and (used == 0 or used + mins <= budget):
                break
            if limit and day >= limit:
                break  # rather pile the rest on the deadline day than schedule past it
            day, used = day + timedelta(days=1), 0
        st["day"] = day.isoformat()
        used += mins
        assigned += 1
    get_db().learning.update_one(_q({"_id": card_id}), {"$set": {"steps": steps, "scheduled": True}})
    out = get_card(card_id)
    return {"card": out, "days": assigned, "squeezed": squeezed, "minutes_per_day": budget,
            "last_day": out["progress"]["last_day"],
            "late": bool(deadline and out["progress"]["last_day"] and out["progress"]["last_day"] > deadline.date().isoformat())}


# ------------------------------------------------------------------ AI helpers
def _ask_json(system: str, user: str) -> Optional[Dict[str, Any]]:
    if not llm.available():
        return None
    try:
        msg = llm.chat([{"role": "system", "content": system}, {"role": "user", "content": user}],
                       temperature=0.2, json_mode=True)
        raw = (msg.get("content") or "{}").strip()
        start, end = raw.find("{"), raw.rfind("}")  # tolerate ```json fences or a sentence around it
        return json.loads(raw[start:end + 1] if start != -1 and end > start else raw)
    except (llm.LLMUnavailable, ValueError, KeyError):
        return None


def arrange() -> Dict[str, Any]:
    cards = [c for c in list_cards() if c.get("status") != "done"]
    if not cards:
        return {"cards": list_cards(), "by": "none"}
    listing = "\n".join(f"- id={c['id']} | {c['kind']} | {c['title']} | level={c['level']} | notes={c['notes'][:200]}"
                        for c in cards)
    data = _ask_json(
        "You order someone's projects and learning topics so that prerequisites come first, "
        "deadlines are respected and momentum is kept. "
        'Reply only JSON: {"order": [ids...], "reasons": {"<id>": "<one short English reason>"}}. Use every id exactly once.',
        f"Topics:\n{listing}",
    )
    ids = [c["id"] for c in cards]
    by = "ai"
    if not data or sorted(data.get("order", [])) != sorted(ids):
        by = "rules"
        cards.sort(key=lambda c: (LEVELS.get(c["level"], 0), c.get("created_at", "")))
        ordered, reasons = [c["id"] for c in cards], {c["id"]: f"{c['level'].capitalize()} level" for c in cards}
    else:
        ordered, reasons = data["order"], data.get("reasons") or {}
    for i, cid in enumerate(ordered):
        get_db().learning.update_one(_q({"_id": cid}), {"$set": {"order": i, "reason": str(reasons.get(cid, ""))[:200]}})
    return {"cards": list_cards(), "by": by}


def suggest_steps(title: str, kind: str = "learning", level: str = "beginner", notes: str = "",
                  mine: Optional[List[str]] = None) -> Dict[str, Any]:
    """Ask the AI for the full step list: the user's own sub-topics kept and ordered, the missing
    ones added, and an estimate in minutes for each. Falls back to a template."""
    mine = [m.strip() for m in (mine or []) if m.strip()][:20]
    what = "project" if kind == "project" else "learning topic"
    own = "\n".join(f"- {m}" for m in mine) or "(none — suggest the whole plan)"
    data = _ask_json(
        f"You plan a {what} as a short, practical list of steps. Reply only JSON: "
        '{"steps": [{"title": "...", "minutes": 45, "mine": true}], "note": "<one short line>"}. '
        "Rules: keep every step the user already wrote, with the same wording, and set mine=true for those. "
        "Add the steps they are missing (set mine=false), including the obvious first and last ones. "
        "Put them in the order they should be done. 4 to 12 steps in total, each under 12 words, simple English. "
        "minutes is your honest estimate of focused work for that step, between 15 and 240.",
        f"{what.capitalize()}: {title}\nLevel: {level}\nNotes: {notes}\nSteps the user already wrote:\n{own}",
    )
    raw = (data or {}).get("steps") or []
    steps: List[Dict[str, Any]] = []
    for item in raw[:12]:
        t = str(item.get("title") if isinstance(item, dict) else item).strip()[:160]
        if not t:
            continue
        m = (item.get("minutes") if isinstance(item, dict) else None) or 45
        try:
            m = max(15, min(int(m), 240))
        except (TypeError, ValueError):
            m = 45
        steps.append({"title": t, "minutes": m, "mine": t.lower() in {x.lower() for x in mine}})
    by = "ai"
    if len(steps) < 3:
        by = "template"
        have = {x.lower() for x in mine}
        steps = [{"title": m, "minutes": 45, "mine": True} for m in mine]
        steps += [{"title": t, "minutes": m, "mine": False}
                  for t, m in TEMPLATE_STEPS.get(kind, TEMPLATE_STEPS["learning"]) if t.lower() not in have]
    return {"steps": steps, "by": by, "note": str((data or {}).get("note") or "")[:200]}


def generate_roadmap(card_id: str, replace: bool = False, schedule: bool = True) -> Dict[str, Any]:
    """Suggest the steps for a card (keeping the user's own) and put them on days."""
    card = get_card(card_id)
    if not card:
        raise ValueError("Card not found.")
    existing = card.get("steps", [])
    if existing and not replace:
        out = schedule_steps(card_id) if schedule and not any(st.get("day") for st in existing) else {"card": card}
        return {"card": out["card"], "by": "existing"}

    mine = [st["title"] for st in existing if st.get("mine", True) and not st.get("done")]
    sug = suggest_steps(card["title"], card["kind"], card["level"], card["notes"], mine)
    old = {st["title"].lower(): st for st in existing}
    steps = []
    for item in sug["steps"]:
        prev = old.get(item["title"].lower())
        steps.append({"id": prev["id"] if prev else new_id(), "title": item["title"], "minutes": item["minutes"],
                      "day": None, "done": bool(prev and prev.get("done")),
                      "done_at": (prev or {}).get("done_at"), "mine": item["mine"]})
    get_db().learning.update_one(_q({"_id": card_id}), {"$set": {"steps": steps, "status": "active"}})
    if schedule and card.get("scheduled", True):
        res = schedule_steps(card_id)
        return {"card": res["card"], "by": sug["by"], "note": sug["note"], "schedule": res}
    return {"card": get_card(card_id), "by": sug["by"], "note": sug["note"]}
