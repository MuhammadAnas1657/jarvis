"""FastAPI app. Deployed on Vercel as the `api` service (all paths under /api).

Auth: single user. Every /api route except /api/health needs
`Authorization: Bearer <JARVIS_TOKEN>`. If JARVIS_TOKEN is not set the API refuses
to serve data, so a fresh public deployment never leaks anything.
"""

from __future__ import annotations

import hmac
from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional

from fastapi import Depends, FastAPI, File, Header, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from jarvis import agent, llm, repo, tools
from jarvis.config import get_settings
from jarvis.planner import WEEKDAYS, blocks_for_day, free_slots, plan_day, tasks_for_day

app = FastAPI(title="Jarvis API", version="2.0.0", docs_url="/api/docs", openapi_url="/api/openapi.json")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

MAX_AUDIO_BYTES = 4 * 1024 * 1024  # Vercel request bodies are limited (~4.5 MB)


def auth(authorization: str = Header(default="")) -> None:
    token = get_settings().app_token
    if not token:
        raise HTTPException(503, "Server not configured: set JARVIS_TOKEN")
    given = authorization.removeprefix("Bearer ").strip()
    if not hmac.compare_digest(given, token):
        raise HTTPException(401, "Wrong token")
    repo.ensure_seeded()


# ------------------------------------------------------------------ models
class AgentIn(BaseModel):
    text: str = Field(min_length=1, max_length=4000)


class TaskIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    when: Optional[str] = None
    duration_minutes: int = 30
    priority: str = "normal"
    notes: str = ""


class TaskPatch(BaseModel):
    title: Optional[str] = None
    when: Optional[str] = None
    status: Optional[str] = None
    notes: Optional[str] = None
    priority: Optional[str] = None


class BlockIn(BaseModel):
    day: str
    title: str = Field(min_length=1, max_length=120)
    start: str
    end: str
    category: str = "personal"


class BlockPatch(BaseModel):
    day: Optional[str] = None
    title: Optional[str] = None
    start: Optional[str] = None
    end: Optional[str] = None
    category: Optional[str] = None


class DoneIn(BaseModel):
    date: Optional[str] = None
    done: bool = True


class SettingsIn(BaseModel):
    name: Optional[str] = None
    settings: Dict[str, Any] = {}


class FactIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)


def _bad(exc: Exception):
    raise HTTPException(400, str(exc))


# ------------------------------------------------------------------ health
@app.get("/api/health")
def health():
    s = get_settings()
    return {"ok": True, "auth_configured": bool(s.app_token), "llm": llm.available(),
            "db_configured": bool(s.mongodb_uri), "time": repo.now().isoformat()}


# ------------------------------------------------------------------ today / plan
def _day(d: date) -> Dict[str, Any]:
    routine = repo.list_routine()
    planned = repo.list_tasks(status="planned")
    done_ids = repo.done_block_ids(d.isoformat())
    start = datetime(d.year, d.month, d.day, tzinfo=repo.now().tzinfo)
    done_tasks = [t for t in repo.list_tasks(status="done", start=start, end=start + timedelta(days=1))]
    return {
        "date": d.isoformat(),
        "weekday": WEEKDAYS[d.weekday()],
        "blocks": [dict(b, done=b["id"] in done_ids) for b in blocks_for_day(routine, d)],
        "tasks": tasks_for_day(planned, d),
        "done_tasks": done_tasks,
        "free_slots": free_slots(d, routine, planned),
    }


@app.get("/api/today", dependencies=[Depends(auth)])
def today(date_: Optional[str] = Query(default=None, alias="date")):
    try:
        d = tools.resolve_date(date_) if date_ else repo.now().date()
    except ValueError as exc:
        _bad(exc)
    out = _day(d)
    out["now"] = repo.now().isoformat()
    out["proposals"] = repo.list_proposals()
    out["inbox"] = [t for t in repo.list_tasks(status="planned") if not t.get("due")]
    out["overdue"] = [t for t in repo.list_tasks(status="planned", end=repo.now() - timedelta(minutes=5))]
    return out


@app.get("/api/plan", dependencies=[Depends(auth)])
def plan(days: int = 7):
    """Nudges for the next `days` days; the phone schedules them as local notifications."""
    days = max(1, min(int(days), 14))
    now = repo.now()
    profile = repo.get_profile()
    routine, tasks = repo.list_routine(), repo.list_tasks(status="planned")
    out: List[Dict[str, Any]] = []
    for i in range(days):
        d = now.date() + timedelta(days=i)
        ws = repo.week_stats(d) if WEEKDAYS[d.weekday()].lower() == str(profile["settings"]["weekly_review_day"]).lower() else None
        for n in plan_day(d, routine, tasks, settings=profile["settings"], owner=profile.get("name", "Anas"), week_stats=ws):
            if n.at > now:
                out.append(n.to_dict())
    return {"generated_at": now.isoformat(), "days": days, "nudges": out}


# ------------------------------------------------------------------ agent
@app.post("/api/agent", dependencies=[Depends(auth)])
def agent_text(body: AgentIn):
    return agent.run(body.text)


@app.post("/api/voice", dependencies=[Depends(auth)])
async def agent_voice(audio: UploadFile = File(...)):
    data = await audio.read()
    if len(data) < 1000:
        raise HTTPException(400, "Recording khaali hai — mic permission check karein aur thora lamba bolein.")
    if len(data) > MAX_AUDIO_BYTES:
        raise HTTPException(413, "Recording bohat lambi hai (max ~2 min).")
    if not llm.available():
        raise HTTPException(503, "Voice ke liye GROQ_API_KEYS set karein. Abhi type kar dein.")
    try:
        text = llm.transcribe(data, audio.filename or "voice.webm", audio.content_type or "audio/webm")
    except llm.LLMUnavailable as exc:
        raise HTTPException(502, f"Transcription fail: {exc}")
    if not text:
        return {"transcript": "", "reply": "Awaaz samajh nahi aayi — dobara bolein?", "proposals": []}
    out = agent.run(text)
    out["transcript"] = text
    return out


@app.get("/api/messages", dependencies=[Depends(auth)])
def messages(limit: int = 30):
    return {"messages": repo.recent_messages(min(limit, 100))}


@app.delete("/api/messages", dependencies=[Depends(auth)])
def clear_messages():
    repo.clear_messages()
    return {"ok": True}


# ------------------------------------------------------------------ proposals
@app.get("/api/proposals", dependencies=[Depends(auth)])
def proposals():
    return {"proposals": repo.list_proposals()}


@app.post("/api/proposals/{pid}/confirm", dependencies=[Depends(auth)])
def confirm(pid: str):
    p = repo.get_proposal(pid)
    if not p or p["status"] != "pending":
        raise HTTPException(404, "Proposal not pending")
    try:
        result = tools.apply_proposal(p)
    except (ValueError, KeyError) as exc:
        repo.set_proposal_status(pid, "failed", str(exc))
        _bad(exc)
    repo.set_proposal_status(pid, "applied")
    return {"ok": True, "result": result}


@app.post("/api/proposals/{pid}/reject", dependencies=[Depends(auth)])
def reject(pid: str):
    p = repo.get_proposal(pid)
    if not p or p["status"] != "pending":
        raise HTTPException(404, "Proposal not pending")
    repo.set_proposal_status(pid, "rejected")
    return {"ok": True}


# ------------------------------------------------------------------ tasks (direct UI actions = user's own action)
@app.get("/api/tasks", dependencies=[Depends(auth)])
def get_tasks(status: Optional[str] = None):
    return {"tasks": repo.list_tasks(status=status)}


@app.post("/api/tasks", dependencies=[Depends(auth)])
def create_task(body: TaskIn):
    try:
        due = tools.resolve_datetime(body.when)[0] if body.when else None
    except ValueError as exc:
        _bad(exc)
    return repo.add_task(body.title, due, body.duration_minutes, body.priority, body.notes)


@app.patch("/api/tasks/{task_id}", dependencies=[Depends(auth)])
def patch_task(task_id: str, body: TaskPatch):
    if not repo.get_task(task_id):
        raise HTTPException(404, "Task not found")
    try:
        due = tools.resolve_datetime(body.when)[0] if body.when else None
    except ValueError as exc:
        _bad(exc)
    return repo.update_task(task_id, title=body.title, due=due, status=body.status, notes=body.notes,
                            priority=body.priority)


@app.delete("/api/tasks/{task_id}", dependencies=[Depends(auth)])
def remove_task(task_id: str):
    return {"ok": repo.delete_task(task_id)}


# ------------------------------------------------------------------ routine
@app.get("/api/routine", dependencies=[Depends(auth)])
def routine():
    return {"routine": repo.list_routine(), "days": WEEKDAYS}


@app.post("/api/routine", dependencies=[Depends(auth)])
def create_block(body: BlockIn):
    try:
        return repo.add_block(body.day, body.title, body.start, body.end, body.category)
    except ValueError as exc:
        _bad(exc)


@app.patch("/api/routine/{block_id}", dependencies=[Depends(auth)])
def patch_block(block_id: str, body: BlockPatch):
    try:
        b = repo.update_block(block_id, **body.model_dump())
    except ValueError as exc:
        _bad(exc)
    if not b:
        raise HTTPException(404, "Block not found")
    return b


@app.delete("/api/routine/{block_id}", dependencies=[Depends(auth)])
def remove_block(block_id: str):
    return {"ok": repo.delete_block(block_id)}


@app.post("/api/routine/{block_id}/done", dependencies=[Depends(auth)])
def block_done(block_id: str, body: DoneIn):
    d = body.date or repo.now().date().isoformat()
    repo.set_block_done(block_id, d, body.done)
    return {"ok": True, "date": d, "done": body.done}


# ------------------------------------------------------------------ profile / memory / journal
@app.get("/api/profile", dependencies=[Depends(auth)])
def profile():
    p = repo.get_profile()
    p["journal"] = repo.list_journal(20)
    p["week"] = repo.week_stats(repo.now().date())
    return p


@app.patch("/api/profile", dependencies=[Depends(auth)])
def patch_profile(body: SettingsIn):
    if body.name:
        repo.get_profile()
        from jarvis.db import get_db
        get_db().profile.update_one({"_id": "me"}, {"$set": {"name": body.name.strip()[:40]}})
    return repo.update_settings(body.settings or {})


@app.post("/api/profile/facts", dependencies=[Depends(auth)])
def add_fact(body: FactIn):
    return repo.add_fact(body.text)


@app.delete("/api/profile/facts/{fact_id}", dependencies=[Depends(auth)])
def delete_fact(fact_id: str):
    return {"ok": repo.remove_fact(fact_id)}
