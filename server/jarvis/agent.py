"""The Jarvis agent: one LLM loop with tools, grounded in Anas's data.

Flow: text (typed or transcribed) -> context (profile facts, today, week) ->
LLM with tools -> read tools answer immediately, write tools become proposals ->
short reply + proposal cards for the app.

Without Groq keys (or if Groq fails) a deterministic fallback still turns
"kal subah 9 baje dentist" into an add_task proposal.
"""

from __future__ import annotations

import json
import logging
import re
from datetime import timedelta
from typing import Any, Dict, List

from jarvis import llm, repo, tools
from jarvis.planner import WEEKDAYS, blocks_for_day, parse_dt

MAX_STEPS = 6


def _context() -> str:
    now = repo.now()
    profile = repo.get_profile()
    routine = repo.list_routine()
    done = repo.done_block_ids(now.date().isoformat())
    today = [f"- [{b['id']}] {b['start']}-{b['end']} {b['title']}{' ✓' if b['id'] in done else ''}"
             for b in blocks_for_day(routine, now.date())]
    upcoming = repo.list_tasks(status="planned", start=now - timedelta(hours=12), end=now + timedelta(days=7))
    tasks = [f"- [{t['id']}] {parse_dt(t['due']).strftime('%a %d %b %H:%M')} {t['title']}" for t in upcoming[:25]]
    undated = [f"- [{t['id']}] {t['title']}" for t in repo.list_tasks(status="planned") if not t.get("due")][:10]
    facts = [f"- [{f['id']}] {f['text']}" for f in profile.get("facts", [])[-40:]]
    from jarvis import learning
    nxt = learning.next_step()
    learn = f"LEARNING STEP TODAY: {nxt[1]['title']} (card: {nxt[0]['title']})" if nxt else "LEARNING: no active card"
    week = []
    for i in range(1, 7):
        d = now.date() + timedelta(days=i)
        bl = blocks_for_day(routine, d)
        week.append(f"- {WEEKDAYS[d.weekday()]} {d.isoformat()}: " +
                    (", ".join(f"{b['start']}-{b['end']} {b['title']}" for b in bl) or "free"))
    return "\n".join([
        f"NOW: {now.strftime('%A %d %B %Y, %H:%M')} (Asia/Karachi)",
        "TODAY'S ROUTINE:", *(today or ["- (none)"]),
        "PLANNED TASKS (next 7 days):", *(tasks or ["- (none)"]),
        *(["TASKS WITHOUT TIME:", *undated] if undated else []),
        "REST OF WEEK:", *week,
        learn,
        "WHAT I KNOW ABOUT THEM:", *(facts or ["- (nothing yet — learn as you go with `remember`)"]),
    ])


log = logging.getLogger("jarvis.agent")

SYSTEM = """You are JARVIS, the personal routine manager and time coach of {name} (Pakistan, Asia/Karachi).
They talk to you mostly by voice, often in Roman Urdu, Urdu or a mix with English. Understand all of these,
but ALWAYS reply in clear, simple English: short, warm, direct (1-3 sentences, it is read on a phone).
Write titles of tasks, routine blocks and project/learning cards in English too (translate e.g. "ammi ko call" -> "Call Ammi").

Your job: keep them on their routine, plan their time, remind them, and hold them accountable.

Rules:
- Use tools for every fact about their schedule; never invent tasks, times or ids.
- Never do date or time arithmetic yourself. Pass their own time phrase in `when` (e.g. "kal subah 9 baje",
  "Friday 5pm"). For routine blocks give start/end as 24h HH:MM.
- Changes (add/reschedule/complete/cancel tasks, routine edits, projects and topics, forgetting) become proposals
  they confirm with one tap. After proposing, say briefly what you prepared — do not claim it is already saved.
- Before proposing a NEW task, you need two things: when it happens and roughly how long it will take.
  If either is missing, ask for both in one short question (e.g. "What time, and about how long will it take?").
  Pass the answer as `when` and `duration_minutes`. Only skip the time if they say it can be done anytime.
- A DEADLINE is not the day they will do the work. When they mention one ("assignment due 10 October",
  "submit by Friday"), never schedule it on the deadline by default: ask which day they want to actually do it,
  suggest a day before the deadline from their free time, then pass `when` = that work day and `deadline` = the due
  date. Jarvis then reminds them on the day, the evening before, and every day after until they tick it off.
- If the work only makes sense in one place, set `place` to "office" or "home"; otherwise leave it "anywhere".
  Use get_day/get_routine to see which block that work fits into, and say it ("you have office 4–7, do it then").
- A topic, subject, course or project is NOT a task: use `plan_topic`. Put every sub-topic THEY listed in
  `my_steps` with their own wording — you then add the steps they are missing, estimate minutes for each, and
  spread them over days. Always suggest extra steps, even when they gave their own list. Ask how much time per
  day they can give it (and which days) if they have not said. If they just want to note it down for later,
  use scheduled=false; it goes to their saved list and they get one reminder a day about it.
- If a time is ambiguous for something important, ask one short question instead of guessing.
  If they ask to "fit it somewhere", use find_free_slots and propose the best slot.
- When they share something lasting about themselves (goals, preferences, people, habits), call `remember`.
- In a nightly review, save what they did/learned with `log_journal`, mark finished routine blocks with
  `mark_block_done`, then ask for tomorrow's most important task.
- If they are behind, be honest but encouraging; suggest the next concrete step.

CONTEXT
{context}
"""


WHEN_RE = re.compile(
    r"(?:(?:aaj|kal|parson|tarson|today|tomorrow|tonight|somwar|mangal|budh|jumerat|jumma|sanichar|itwar|"
    r"monday|tuesday|wednesday|thursday|friday|saturday|sunday|agle hafte|next week)\b"
    r"(?:\s+(?:ko|subah|dopahar|shaam|raat|morning|evening|night)\b)*"
    r"(?:\s+(?:\d{1,2}:\d{2}(?:\s*(?:baje|am|pm)\b)?|\d{1,2}\s*(?:baje|am|pm)\b))?)"
    r"|(?:(?:subah|dopahar|shaam|raat)\s+)?(?:\d{1,2}:\d{2}(?:\s*(?:baje|am|pm)\b)?|\d{1,2}\s*(?:baje|am|pm)\b)",
    re.I,
)
LEAD_RE = re.compile(r"^(?:(?:hey\s+)?jarvis|please|bhai|yaar|remind me to|remind me|yaad dilana|ko)\b[\s,:]*", re.I)
TAIL_RE = re.compile(r"[\s,]*(?:yaad dila(?:na|dena|do)|add kar do|schedule kar do|kar do|karna hai|karni hai|"
                     r"jana hai|hai|please)$", re.I)


def fallback_title_and_when(text: str):
    """Split a sentence into (title, time phrase) without an LLM. Only trims filler at the edges."""
    m = WHEN_RE.search(text)
    when = m.group(0).strip() if m else ""
    title = (text[:m.start()] + " " + text[m.end():]) if m else text
    title = re.sub(r"\s{2,}", " ", title).strip(" ,.-")
    for _ in range(3):
        title = LEAD_RE.sub("", title).strip(" ,.-")
        title = TAIL_RE.sub("", title).strip(" ,.-")
    title = title or text.strip()
    return title[:1].upper() + title[1:], when


NO_KEY = ("Voice and smart replies need your free Groq key. Open Me → Voice and AI, paste the key, "
          "then ask again. Meanwhile I can add simple tasks like \"gym tomorrow at 5\".")
AI_DOWN = ("I couldn't reach the AI just now, so I didn't change anything. Please try again in a minute. "
           "Short tasks like \"gym tomorrow at 5\" still work without it.")
CONFIRM_WORDS = {"confirm", "yes", "ok", "okay", "haan", "han", "ji", "theek hai", "done", "kar do", "go"}


def _fallback(text: str, no_key: bool = False) -> Dict[str, Any]:
    """No LLM: only a short one-line task becomes a proposal (deterministic parsing). Anything longer
    (a plan, an edit, several tasks) would turn into a junk task, so explain instead."""
    words = text.split()
    if text.strip(" .!").lower() in CONFIRM_WORDS:
        return {"reply": "Tap Confirm on the card above to apply it.", "proposals": [], "offline": True}
    if len(words) > 14 or text.count(".") > 1 or not WHEN_RE.search(text):
        return {"reply": NO_KEY if no_key else AI_DOWN, "proposals": [], "offline": True}
    title, when = fallback_title_and_when(text)
    try:
        p = tools.p_add_task(title, when)
    except ValueError:
        p = tools.p_add_task(title, "")
    lead = "The AI isn't set up yet" if no_key else "The AI is unreachable right now"
    return {"reply": f"{lead}, so I read this as one task. Check it and confirm.", "proposals": [p], "offline": True}


def run(text: str) -> Dict[str, Any]:
    text = (text or "").strip()
    if not text:
        return {"reply": "I didn't catch that. Could you say it again?", "proposals": []}
    repo.add_message("user", text)

    if not llm.available():
        out = _fallback(text, no_key=True)
        repo.add_message("assistant", out["reply"])
        return out

    profile = repo.get_profile()
    messages: List[Dict[str, Any]] = [{"role": "system", "content": SYSTEM.format(name=profile.get("name") or "the user",
                                                                                  context=_context())}]
    for m in repo.recent_messages(12)[:-1]:
        if m["role"] in ("user", "assistant") and m.get("content"):
            messages.append({"role": m["role"], "content": m["content"]})
    messages.append({"role": "user", "content": text})

    proposals: List[Dict[str, Any]] = []
    actions: List[Dict[str, Any]] = []
    reply = ""
    try:
        for _ in range(MAX_STEPS):
            msg = llm.chat(messages, tools=tools.TOOL_SCHEMAS)
            calls = msg.get("tool_calls") or []
            if not calls:
                reply = (msg.get("content") or "").strip()
                break
            messages.append({"role": "assistant", "content": msg.get("content") or "", "tool_calls": calls})
            for c in calls:
                name = c["function"]["name"]
                result, proposal = tools.run_tool(name, c["function"].get("arguments") or "{}")
                if proposal:
                    proposals.append(proposal)
                elif name in ("remember", "log_journal", "mark_block_done") and "error" not in result:
                    actions.append({"tool": name, "result": result})
                messages.append({"role": "tool", "tool_call_id": c["id"], "name": name,
                                 "content": json.dumps(result, default=str)[:6000]})
        else:
            reply = reply or "I prepared what I could."
    except llm.LLMUnavailable as exc:
        if proposals or actions:
            reply = "Part of it is done, but the AI stopped midway. Check below."
        else:
            log.warning("agent: LLM unavailable: %s", exc)
            out = _fallback(text)
            out["error"] = str(exc)
            repo.add_message("assistant", out["reply"])
            return out

    if not reply:
        reply = "Ready. Please confirm." if proposals else "Done."
    repo.add_message("assistant", reply, {"proposal_ids": [p["id"] for p in proposals]})
    return {"reply": reply, "proposals": proposals, "actions": actions}
