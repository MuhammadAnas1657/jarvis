"""Learning cards: things Anas wants to learn, each with a step-by-step roadmap.

- Cards are kept in a sequence (`order`). `arrange()` asks the LLM for the best
  learning order (prerequisites first) and a one-line reason per card; without an
  LLM it falls back to level (beginner -> advanced) then creation time.
- `generate_roadmap()` asks the LLM for 5-10 concrete steps; without an LLM it
  creates a clearly labelled template the user can edit.
- The "step of the day" is the first undone step of the first active card. It shows
  on the Today screen, gets a reminder at learning_time, and appears in the nightly audit.
"""

from __future__ import annotations

import json
from datetime import timedelta
from typing import Any, Dict, List, Optional, Tuple

from jarvis import llm, repo
from jarvis.context import uid
from jarvis.db import clean, get_db, new_id

LEVELS = {"beginner": 0, "intermediate": 1, "advanced": 2}

TEMPLATE_STEPS = [
    "Understand the basics: one good intro video or article",
    "Write notes on the core concepts",
    "Build a small example yourself",
    "Do 5-10 practice exercises",
    "Build a mini project",
    "Revise and explain it to someone",
]


def _q(extra: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    q = {"uid": uid()}
    if extra:
        q.update(extra)
    return q


def _with_progress(card: Dict[str, Any]) -> Dict[str, Any]:
    steps = card.get("steps", [])
    done = sum(1 for s in steps if s.get("done"))
    card["progress"] = {"done": done, "total": len(steps), "percent": round(100 * done / len(steps)) if steps else 0}
    return card


def list_cards() -> List[Dict[str, Any]]:
    cards = [_with_progress(clean(c)) for c in get_db().learning.find(_q())]
    return sorted(cards, key=lambda c: (c.get("status") == "done", c.get("order", 0)))


def get_card(card_id: str) -> Optional[Dict[str, Any]]:
    c = get_db().learning.find_one(_q({"_id": card_id}))
    return _with_progress(clean(c)) if c else None


def add_card(title: str, notes: str = "", level: str = "beginner", steps: Optional[List[str]] = None) -> Dict[str, Any]:
    title = (title or "").strip()[:120]
    if not title:
        raise ValueError("Please enter a card title.")
    last = list(get_db().learning.find(_q()).sort("order", -1).limit(1))
    doc = {"_id": new_id(), "uid": uid(), "title": title, "notes": (notes or "").strip()[:2000],
           "level": level if level in LEVELS else "beginner", "status": "active",
           "order": (last[0]["order"] + 1) if last else 0, "reason": "",
           "steps": [{"id": new_id(), "title": s.strip()[:160], "done": False} for s in (steps or []) if s.strip()],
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
    if sets:
        get_db().learning.update_one(_q({"_id": card_id}), {"$set": sets})
    return get_card(card_id)


def delete_card(card_id: str) -> bool:
    return get_db().learning.delete_one(_q({"_id": card_id})).deleted_count > 0


def add_step(card_id: str, title: str) -> Optional[Dict[str, Any]]:
    title = (title or "").strip()[:160]
    if not title:
        raise ValueError("Please enter a step.")
    get_db().learning.update_one(_q({"_id": card_id}), {"$push": {"steps": {"id": new_id(), "title": title, "done": False}}})
    return get_card(card_id)


def set_step(card_id: str, step_id: str, done: Optional[bool] = None, title: Optional[str] = None) -> Optional[Dict[str, Any]]:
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


def next_step() -> Optional[Tuple[Dict[str, Any], Dict[str, Any]]]:
    for c in list_cards():
        if c.get("status") != "active":
            continue
        for s in c.get("steps", []):
            if not s.get("done"):
                return c, s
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
    listing = "\n".join(f"- id={c['id']} | {c['title']} | level={c['level']} | notes={c['notes'][:200]}" for c in cards)
    data = _ask_json(
        "You order learning topics so that prerequisites come first and momentum is kept. "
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


def generate_roadmap(card_id: str, replace: bool = False) -> Dict[str, Any]:
    card = get_card(card_id)
    if not card:
        raise ValueError("Card not found.")
    if card["steps"] and not replace:
        return {"card": card, "by": "existing"}
    data = _ask_json(
        "You design short, practical learning roadmaps. Reply only JSON: "
        '{"steps": ["...", "..."]} with 5 to 10 concrete steps, each under 12 words, in simple English, '
        "ordered from first to last, each doable in one or two study sessions.",
        f"Topic: {card['title']}\nLevel: {card['level']}\nNotes: {card['notes']}",
    )
    steps = [str(s).strip() for s in (data or {}).get("steps", []) if str(s).strip()][:10]
    by = "ai"
    if len(steps) < 3:
        steps, by = TEMPLATE_STEPS, "template"
    get_db().learning.update_one(_q({"_id": card_id}), {"$set": {
        "steps": [{"id": new_id(), "title": s[:160], "done": False} for s in steps], "status": "active"}})
    return {"card": get_card(card_id), "by": by}
