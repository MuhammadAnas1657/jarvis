"""FastAPI app, deployed on Vercel as the `api` service (all paths under /api).

Every route except /api/health and /api/auth/{signup,login} needs
`Authorization: Bearer <session token>` from /api/auth/login.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional, Union

from fastapi import Depends, FastAPI, File, Header, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from jarvis import agent, audit, auth, learning, llm, repo, tools
from jarvis.config import get_settings
from jarvis.context import CurrentUser, set_user, user
from jarvis.planner import (PLACES, THEMES, WEEKDAYS, blocks_for_day, free_slots, plan_day, tasks_for_block,
                            tasks_for_day)

app = FastAPI(title="Jarvis API", version="3.0.0", docs_url="/api/docs", openapi_url="/api/openapi.json")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

MAX_AUDIO_BYTES = 4 * 1024 * 1024  # Vercel request bodies are limited (~4.5 MB)


@app.exception_handler(auth.AuthError)
async def _auth_error(_req: Request, exc: auth.AuthError):
    return JSONResponse({"detail": exc.message}, status_code=exc.status)


@app.exception_handler(Exception)
async def _unhandled(_req: Request, exc: Exception):
    name = type(exc).__name__
    if "ServerSelection" in name or "AutoReconnect" in name or "NetworkTimeout" in name:
        return JSONResponse({"detail": "Couldn't reach the database. Please try again shortly."}, status_code=503)
    return JSONResponse({"detail": "Something went wrong on the server. Please try again."}, status_code=500)


async def current_user(authorization: str = Header(default="")) -> CurrentUser:
    u = auth.resolve(authorization.removeprefix("Bearer ").strip())
    set_user(u)  # async dependency: the value is visible to the (threadpool) endpoint
    return u


async def admin_user(u: CurrentUser = Depends(current_user)) -> CurrentUser:
    if not u.is_admin:
        raise HTTPException(403, "Admins only")
    return u


Auth = [Depends(current_user)]


def _bad(exc: Exception):
    raise HTTPException(400, str(exc))


# ------------------------------------------------------------------ models
class SignupIn(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=128)
    name: str = Field(max_length=60)
    reason: str = Field(default="", max_length=300)


class LoginIn(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=128)


class PasswordIn(BaseModel):
    old: str
    new: str = Field(max_length=128)


class GroqKeyIn(BaseModel):
    key: str = Field(max_length=200)


class OnbBlock(BaseModel):
    days: List[str]
    title: str = Field(max_length=120)
    start: str
    end: str
    category: str = "personal"
    place: str = "anywhere"


class OnboardingIn(BaseModel):
    name: str = Field(max_length=60)
    occupation: str = Field(default="", max_length=40)
    city: str = Field(default="", max_length=60)
    wake_time: str = "06:00"
    sleep_time: str = "23:00"
    blocks: List[OnbBlock] = []
    goals: List[str] = []
    learning: List[str] = []
    learning_minutes: int = 45
    learning_time: str = "21:00"
    theme: str = "jarvis"


class AgentIn(BaseModel):
    text: str = Field(min_length=1, max_length=4000)


class TaskIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    when: Optional[str] = None       # the day/time to DO it
    deadline: Optional[str] = None   # when it must be finished (can be later)
    duration_minutes: int = Field(default=30, ge=5, le=720)
    priority: str = "normal"
    place: str = "anywhere"
    card_id: Optional[str] = None
    notes: str = ""


class TaskPatch(BaseModel):
    title: Optional[str] = None
    when: Optional[str] = None
    anytime: bool = False            # true clears the time (an "anytime" task)
    deadline: Optional[str] = None
    no_deadline: bool = False
    duration_minutes: Optional[int] = Field(default=None, ge=5, le=720)
    status: Optional[str] = None
    notes: Optional[str] = None
    priority: Optional[str] = None
    place: Optional[str] = None
    card_id: Optional[str] = None


class BlockIn(BaseModel):
    day: str
    title: str = Field(min_length=1, max_length=120)
    start: str
    end: str
    category: str = "personal"
    place: str = "anywhere"


class BlockPatch(BaseModel):
    day: Optional[str] = None
    title: Optional[str] = None
    start: Optional[str] = None
    end: Optional[str] = None
    category: Optional[str] = None
    place: Optional[str] = None


class DoneIn(BaseModel):
    date: Optional[str] = None
    done: bool = True


class SettingsIn(BaseModel):
    name: Optional[str] = None
    settings: Dict[str, Any] = {}


class FactIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)


class StatusIn(BaseModel):
    status: str


class AuditAnswer(BaseModel):
    kind: str
    id: str
    status: str


class AuditIn(BaseModel):
    date: Optional[str] = None
    answers: List[AuditAnswer] = []
    learned: str = Field(default="", max_length=2000)
    tomorrow_top: str = Field(default="", max_length=200)
    mood: Optional[int] = None


class CardPlan(BaseModel):
    minutes_per_day: Optional[int] = Field(default=None, ge=15, le=600)
    days: Optional[List[str]] = None


class CardStepIn(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    minutes: Optional[int] = Field(default=None, ge=5, le=600)
    mine: bool = True


class CardIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    notes: str = Field(default="", max_length=2000)
    level: str = "beginner"
    steps: List[Union[str, CardStepIn]] = []   # the user's own sub-topics, or an accepted suggestion
    kind: str = "learning"           # "learning" or "project"
    scheduled: bool = True           # False = saved for later (backlog)
    deadline: Optional[str] = None
    place: str = "anywhere"
    plan: Optional[CardPlan] = None
    auto_roadmap: bool = True


class CardPatch(BaseModel):
    title: Optional[str] = None
    notes: Optional[str] = None
    level: Optional[str] = None
    status: Optional[str] = None
    kind: Optional[str] = None
    scheduled: Optional[bool] = None
    deadline: Optional[str] = None
    place: Optional[str] = None
    plan: Optional[CardPlan] = None


class SuggestIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    kind: str = "learning"
    level: str = "beginner"
    notes: str = Field(default="", max_length=2000)
    steps: List[str] = []


class ScheduleIn(BaseModel):
    start: Optional[str] = None


class StepIn(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    minutes: Optional[int] = Field(default=None, ge=5, le=600)
    day: Optional[str] = None


class StepPatch(BaseModel):
    done: Optional[bool] = None
    title: Optional[str] = None
    minutes: Optional[int] = Field(default=None, ge=5, le=600)
    day: Optional[str] = None


class ReorderIn(BaseModel):
    ids: List[str]


# ------------------------------------------------------------------ public
@app.get("/api/health")
def health():
    s = get_settings()
    return {"ok": True, "auth_configured": bool(s.jwt_secret), "admin_configured": bool(s.admin_email),
            "llm": bool(s.groq_keys), "db_configured": bool(s.mongodb_uri), "time": repo.now().isoformat()}


_release_cache: Dict[str, Any] = {"at": 0.0, "data": None}


def latest_release() -> Optional[Dict[str, Any]]:
    """Newest published APK (GitHub Releases), cached for 10 minutes per server instance."""
    import time
    import requests
    if time.time() - _release_cache["at"] < 600:
        return _release_cache["data"]
    data = None
    try:
        r = requests.get(f"https://api.github.com/repos/{get_settings().github_repo}/releases/latest",
                         headers={"Accept": "application/vnd.github+json"}, timeout=6)
        if r.ok:
            j = r.json()
            tag = str(j.get("tag_name", ""))
            build = int(tag.split("-")[-1]) if tag.split("-")[-1].isdigit() else 0
            asset = next((a for a in j.get("assets", []) if a.get("name", "").endswith(".apk")), None)
            data = {"build": build, "name": j.get("name") or tag, "notes": (j.get("body") or "")[:1500],
                    "published_at": j.get("published_at"),
                    "apk_url": asset["browser_download_url"] if asset else get_settings().apk_url,
                    "size": asset.get("size") if asset else None}
    except Exception:
        data = _release_cache["data"]
    _release_cache.update(at=time.time(), data=data)
    return data


@app.get("/api/app")
def app_info():
    """Version info for the update banner: the latest Android build and the deployed web version."""
    import os
    s = get_settings()
    return {"apk_url": s.apk_url, "themes": THEMES, "places": PLACES, "android": latest_release(),
            "web_version": (os.environ.get("VERCEL_GIT_COMMIT_SHA") or "")[:7] or None}


@app.post("/api/auth/signup")
def signup(body: SignupIn):
    u = auth.signup(body.email, body.password, body.name, body.reason)
    if u["status"] == "active":
        return {"user": u, "token": auth.issue_token(u["id"]),
                "message": "Admin account created."}
    return {"user": u, "message": "Account created and under review. You can log in as soon as it is approved."}


@app.post("/api/auth/login")
def login(body: LoginIn):
    return auth.login(body.email, body.password)


@app.get("/api/auth/me", dependencies=Auth)
def me():
    u = auth.get_user(user().uid)
    p = repo.get_profile()
    return {"user": auth.public_user(u), "onboarded": bool(p.get("onboarded")), "name": p.get("name") or u["name"],
            "settings": p["settings"], "llm": llm.available()}


@app.post("/api/auth/password", dependencies=Auth)
def change_password(body: PasswordIn):
    return {"token": auth.change_password(user().uid, body.old, body.new)}


@app.put("/api/auth/groq-key", dependencies=Auth)
def set_groq_key(body: GroqKeyIn):
    key = body.key.strip()
    if llm.check_key(key) is False:
        raise HTTPException(400, "Groq didn't accept this key. Copy it again from console.groq.com → API Keys.")
    auth.set_groq_key(user().uid, key)
    return {"ok": True}


@app.delete("/api/auth/groq-key", dependencies=Auth)
def delete_groq_key():
    auth.set_groq_key(user().uid, None)
    return {"ok": True}


# ------------------------------------------------------------------ onboarding
@app.post("/api/onboarding", dependencies=Auth)
def onboarding(body: OnboardingIn):
    try:
        repo._hhmm(body.wake_time), repo._hhmm(body.sleep_time), repo._hhmm(body.learning_time)
        for b in body.blocks:
            for d in b.days:
                repo.add_block(d, b.title, b.start, b.end, b.category, b.place)
    except ValueError as exc:
        _bad(exc)
    wake = repo._hhmm(body.wake_time)
    sleep = repo._hhmm(body.sleep_time)
    sh, sm = map(int, sleep.split(":"))
    review = f"{(sh * 60 + sm - 30) // 60 % 24:02d}:{(sh * 60 + sm - 30) % 60:02d}"
    repo.update_settings({"theme": body.theme if body.theme in THEMES else "jarvis", "wake_time": wake,
                          "sleep_time": sleep, "morning_plan": wake, "nightly_review": review,
                          "learning_minutes": max(10, min(int(body.learning_minutes), 240)),
                          "learning_time": repo._hhmm(body.learning_time)})
    for g in body.goals[:10]:
        if g.strip():
            repo.add_fact(f"Goal: {g.strip()}")
    if body.occupation.strip():
        repo.add_fact(f"Occupation: {body.occupation.strip()}")
    if body.city.strip():
        repo.add_fact(f"City: {body.city.strip()}")
    for t in body.learning[:10]:
        if t.strip():
            card = learning.add_card(t.strip())
            learning.generate_roadmap(card["id"])
    repo.update_profile_fields(name=body.name.strip() or user().name, onboarded=True,
                               onboarded_at=repo.now().isoformat())
    return {"ok": True, "profile": repo.get_profile()}


# ------------------------------------------------------------------ admin
@app.get("/api/admin/users", dependencies=[Depends(admin_user)])
def admin_users(status: Optional[str] = None):
    users = auth.list_users(status)
    return {"users": users, "pending": sum(1 for u in auth.list_users("pending"))}


@app.post("/api/admin/users/{user_id}/status", dependencies=[Depends(admin_user)])
def admin_set_status(user_id: str, body: StatusIn):
    return auth.set_status(user_id, body.status)


# ------------------------------------------------------------------ today / plan
def _day(d: date) -> Dict[str, Any]:
    routine = repo.list_routine()
    planned = repo.list_tasks(status="planned")
    s = repo.get_profile()["settings"]
    done_ids = repo.done_block_ids(d.isoformat())
    start = datetime(d.year, d.month, d.day, tzinfo=repo.now().tzinfo)
    done = repo.list_tasks(status="done", start=start, end=start + timedelta(days=1))
    # Finished tasks stay on their day (ticked) so they can be unticked until the day is over.
    on_day = tasks_for_day(planned + [dict(t, status="planned") for t in done], d)
    done_set = {t["id"] for t in done}
    loose = [t for t in planned if not t.get("due")]
    return {
        "date": d.isoformat(),
        "weekday": WEEKDAYS[d.weekday()],
        # `here` = loose tasks that can actually be done in that block (office work in the office…)
        "blocks": [dict(b, done=b["id"] in done_ids,
                        here=[{"id": t["id"], "title": t["title"], "place": t.get("place", "anywhere"),
                               "deadline": t.get("deadline"), "duration_minutes": t.get("duration_minutes", 30)}
                              for t in tasks_for_block(loose, b)])
                   for b in blocks_for_day(routine, d)],
        "tasks": [dict(t, status="done" if t["id"] in done_set else "planned") for t in on_day],
        "done_tasks": done,
        "free_slots": free_slots(d, routine, planned + done, wake=s["wake_time"], sleep=s["sleep_time"]),
    }


@app.get("/api/today", dependencies=Auth)
def today(date_: Optional[str] = Query(default=None, alias="date")):
    try:
        d = tools.resolve_date(date_) if date_ else repo.now().date()
    except ValueError as exc:
        _bad(exc)
    out = _day(d)
    now = repo.now()
    out["now"] = now.isoformat()
    out["proposals"] = repo.list_proposals()
    today_iso = now.date().isoformat()
    out["inbox"] = [t for t in repo.list_tasks(status="planned") if not t.get("due")]
    if d == now.date():  # anytime tasks ticked today stay visible until midnight
        out["inbox"] += [t for t in repo.list_tasks(status="done")
                         if not t.get("due") and (t.get("done_at") or "")[:10] == today_iso]
    out["overdue"] = repo.list_tasks(status="planned", end=now - timedelta(minutes=5))
    out["work"] = learning.steps_for_day(d)
    out["work_overdue"] = learning.overdue_steps(d) if d == now.date() else []
    out["backlog"] = [{"id": c["id"], "title": c["title"], "kind": c["kind"], "notes": c["notes"][:160],
                       "steps": c["progress"]["total"]} for c in learning.backlog()]
    nxt = learning.next_step(d)
    out["learning"] = {"card": nxt[0]["title"], "card_id": nxt[0]["id"], "step": nxt[1]["title"],
                       "step_id": nxt[1]["id"]} if nxt else None
    out["learning_done"] = learning.steps_done_on(d) if d == now.date() else []
    out["audit_done"] = bool(audit.get(d)["saved"])
    return out


@app.get("/api/plan", dependencies=Auth)
def plan(days: int = 7):
    """Nudges for the next `days` days; the phone schedules them as local notifications."""
    days = max(1, min(int(days), 14))
    now = repo.now()
    profile = repo.get_profile()
    routine, tasks = repo.list_routine(), repo.list_tasks(status="planned")
    nxt = learning.next_step()
    step = nxt[1]["title"] if nxt else None
    backlog = len(learning.backlog())
    out: List[Dict[str, Any]] = []
    for i in range(days):
        d = now.date() + timedelta(days=i)
        ws = repo.week_stats(d) if WEEKDAYS[d.weekday()].lower() == str(profile["settings"]["weekly_review_day"]).lower() else None
        for n in plan_day(d, routine, tasks, settings=profile["settings"], owner=profile.get("name") or "",
                          week_stats=ws, learning_step=step, backlog=backlog):
            if n.at > now:
                out.append(n.to_dict())
    return {"generated_at": now.isoformat(), "days": days, "nudges": out}


# ------------------------------------------------------------------ agent
@app.post("/api/agent", dependencies=Auth)
def agent_text(body: AgentIn):
    return agent.run(body.text)


@app.post("/api/voice", dependencies=Auth)
async def agent_voice(audio: UploadFile = File(...)):
    data = await audio.read()
    if len(data) < 1000:
        raise HTTPException(400, "The recording is empty. Check the microphone permission and speak a little longer.")
    if len(data) > MAX_AUDIO_BYTES:
        raise HTTPException(413, "The recording is too long (max ~2 min).")
    if not llm.available():
        raise HTTPException(503, "Add your Groq key in Settings to use voice. You can type for now.")
    try:
        text = llm.transcribe(data, audio.filename or "voice.webm", audio.content_type or "audio/webm")
    except llm.LLMUnavailable as exc:
        raise HTTPException(502, f"Transcription fail: {exc}")
    if not text:
        return {"transcript": "", "reply": "I couldn't understand the audio. Try again?", "proposals": []}
    out = agent.run(text)
    out["transcript"] = text
    return out


@app.get("/api/messages", dependencies=Auth)
def messages(limit: int = 30):
    return {"messages": repo.recent_messages(min(limit, 100))}


@app.delete("/api/messages", dependencies=Auth)
def clear_messages():
    repo.clear_messages()
    return {"ok": True}


# ------------------------------------------------------------------ proposals
@app.get("/api/proposals", dependencies=Auth)
def proposals():
    return {"proposals": repo.list_proposals()}


@app.post("/api/proposals/{pid}/confirm", dependencies=Auth)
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


@app.post("/api/proposals/{pid}/reject", dependencies=Auth)
def reject(pid: str):
    p = repo.get_proposal(pid)
    if not p or p["status"] != "pending":
        raise HTTPException(404, "Proposal not pending")
    repo.set_proposal_status(pid, "rejected")
    return {"ok": True}


# ------------------------------------------------------------------ tasks
@app.get("/api/tasks", dependencies=Auth)
def get_tasks(status: Optional[str] = None):
    return {"tasks": repo.list_tasks(status=status)}


@app.post("/api/tasks", dependencies=Auth)
def create_task(body: TaskIn):
    try:
        due = tools.resolve_datetime(body.when)[0] if body.when else None
        dl = tools.resolve_datetime(body.deadline)[0] if body.deadline else None
    except ValueError as exc:
        _bad(exc)
    return repo.add_task(body.title, due, body.duration_minutes, body.priority, body.notes,
                         deadline=dl, place=body.place, card_id=body.card_id or "")


@app.patch("/api/tasks/{task_id}", dependencies=Auth)
def patch_task(task_id: str, body: TaskPatch):
    if not repo.get_task(task_id):
        raise HTTPException(404, "Task not found")
    try:
        due = tools.resolve_datetime(body.when)[0] if body.when else None
        dl = tools.resolve_datetime(body.deadline)[0] if body.deadline else None
    except ValueError as exc:
        _bad(exc)
    if body.anytime:
        due = ""
    if body.no_deadline:
        dl = ""
    return repo.update_task(task_id, title=body.title, due=due, deadline=dl, status=body.status, notes=body.notes,
                            priority=body.priority, duration_minutes=body.duration_minutes, place=body.place,
                            card_id=body.card_id)


@app.delete("/api/tasks/{task_id}", dependencies=Auth)
def remove_task(task_id: str):
    return {"ok": repo.delete_task(task_id)}


# ------------------------------------------------------------------ routine
@app.get("/api/routine", dependencies=Auth)
def routine():
    return {"routine": repo.list_routine(), "days": WEEKDAYS}


@app.post("/api/routine", dependencies=Auth)
def create_block(body: BlockIn):
    try:
        return repo.add_block(body.day, body.title, body.start, body.end, body.category, body.place)
    except ValueError as exc:
        _bad(exc)


@app.patch("/api/routine/{block_id}", dependencies=Auth)
def patch_block(block_id: str, body: BlockPatch):
    try:
        b = repo.update_block(block_id, **body.model_dump())
    except ValueError as exc:
        _bad(exc)
    if not b:
        raise HTTPException(404, "Block not found")
    return b


@app.delete("/api/routine/{block_id}", dependencies=Auth)
def remove_block(block_id: str):
    return {"ok": repo.delete_block(block_id)}


@app.post("/api/routine/{block_id}/done", dependencies=Auth)
def block_done(block_id: str, body: DoneIn):
    d = body.date or repo.now().date().isoformat()
    try:
        repo.set_block_done(block_id, d, body.done)
    except ValueError as exc:
        raise HTTPException(404, str(exc))
    return {"ok": True, "date": d, "done": body.done}


# ------------------------------------------------------------------ audit
@app.get("/api/audit", dependencies=Auth)
def get_audit(date_: Optional[str] = Query(default=None, alias="date")):
    d = date.fromisoformat(date_) if date_ else repo.now().date()
    return audit.get(d)


@app.post("/api/audit", dependencies=Auth)
def post_audit(body: AuditIn):
    d = date.fromisoformat(body.date) if body.date else repo.now().date()
    if d > repo.now().date():
        raise HTTPException(400, "You can't audit a future day.")
    return audit.submit(d, [a.model_dump() for a in body.answers], body.learned, body.tomorrow_top, body.mood)


@app.get("/api/audits", dependencies=Auth)
def audits(limit: int = 14):
    return {"audits": audit.history(min(limit, 60)), "streak": audit.streak(repo.now().date())}


# ------------------------------------------------------------------ learning
@app.get("/api/learning", dependencies=Auth)
def learning_list(kind: Optional[str] = None):
    nxt = learning.next_step()
    return {"cards": learning.list_cards(kind), "week": learning.week_progress(),
            "backlog": [c["id"] for c in learning.backlog()],
            "next": {"card_id": nxt[0]["id"], "step_id": nxt[1]["id"]} if nxt else None}


@app.post("/api/learning/suggest", dependencies=Auth)
def learning_suggest(body: SuggestIn):
    """Preview the steps Jarvis would suggest for a topic, before the card is created."""
    return learning.suggest_steps(body.title, body.kind, body.level, body.notes, body.steps)


@app.post("/api/learning", dependencies=Auth)
def learning_add(body: CardIn):
    try:
        steps = [st if isinstance(st, str) else st.model_dump() for st in body.steps]
        card = learning.add_card(body.title, body.notes, body.level, steps, kind=body.kind,
                                 scheduled=body.scheduled, deadline=body.deadline, place=body.place,
                                 plan=body.plan.model_dump() if body.plan else None)
    except ValueError as exc:
        _bad(exc)
    out: Dict[str, Any] = {"card": card, "roadmap_by": None}
    if body.auto_roadmap:
        # Always suggest: the user's own sub-topics are kept, the missing ones are added.
        r = learning.generate_roadmap(card["id"], replace=True)
        out.update({"card": r["card"], "roadmap_by": r["by"], "note": r.get("note"), "schedule": r.get("schedule")})
    elif body.scheduled and card["steps"]:
        out["schedule"] = learning.schedule_steps(card["id"])
        out["card"] = out["schedule"]["card"]
    return out


@app.post("/api/learning/{card_id}/schedule", dependencies=Auth)
def learning_schedule(card_id: str, body: ScheduleIn):
    """Put this card's remaining steps on real days (from today, or from a day you pick)."""
    try:
        start = date.fromisoformat(body.start) if body.start else None
        return learning.schedule_steps(card_id, start)
    except ValueError as exc:
        raise HTTPException(404, str(exc))


@app.patch("/api/learning/{card_id}", dependencies=Auth)
def learning_patch(card_id: str, body: CardPatch):
    changes = body.model_dump()
    if body.plan:
        changes["plan"] = body.plan.model_dump()
    c = learning.update_card(card_id, **changes)
    if not c:
        raise HTTPException(404, "Card not found")
    return c


@app.delete("/api/learning/{card_id}", dependencies=Auth)
def learning_delete(card_id: str):
    return {"ok": learning.delete_card(card_id)}


@app.post("/api/learning/arrange", dependencies=Auth)
def learning_arrange():
    return learning.arrange()


@app.post("/api/learning/reorder", dependencies=Auth)
def learning_reorder(body: ReorderIn):
    return {"cards": learning.reorder(body.ids)}


@app.post("/api/learning/{card_id}/roadmap", dependencies=Auth)
def learning_roadmap(card_id: str, replace: bool = False):
    try:
        return learning.generate_roadmap(card_id, replace=replace)
    except ValueError as exc:
        raise HTTPException(404, str(exc))


@app.post("/api/learning/{card_id}/steps", dependencies=Auth)
def learning_add_step(card_id: str, body: StepIn):
    try:
        c = learning.add_step(card_id, body.title, body.minutes, body.day)
    except ValueError as exc:
        _bad(exc)
    if not c:
        raise HTTPException(404, "Card not found")
    return c


@app.patch("/api/learning/{card_id}/steps/{step_id}", dependencies=Auth)
def learning_set_step(card_id: str, step_id: str, body: StepPatch):
    c = learning.set_step(card_id, step_id, body.done, body.title, body.minutes, body.day)
    if not c:
        raise HTTPException(404, "Card not found")
    return c


@app.delete("/api/learning/{card_id}/steps/{step_id}", dependencies=Auth)
def learning_delete_step(card_id: str, step_id: str):
    return learning.delete_step(card_id, step_id)


# ------------------------------------------------------------------ profile / memory / journal
@app.get("/api/profile", dependencies=Auth)
def profile():
    p = repo.get_profile()
    p["journal"] = repo.list_journal(20)
    p["week"] = repo.week_stats(repo.now().date())
    p["streak"] = audit.streak(repo.now().date())
    return p


@app.patch("/api/profile", dependencies=Auth)
def patch_profile(body: SettingsIn):
    s = dict(body.settings or {})
    if "theme" in s and s["theme"] not in THEMES:
        _bad(ValueError("Unknown theme"))
    if body.name:
        repo.update_profile_fields(name=body.name.strip()[:60])
    return repo.update_settings(s)


@app.post("/api/profile/facts", dependencies=Auth)
def add_fact(body: FactIn):
    return repo.add_fact(body.text)


@app.delete("/api/profile/facts/{fact_id}", dependencies=Auth)
def delete_fact(fact_id: str):
    return {"ok": repo.remove_fact(fact_id)}
