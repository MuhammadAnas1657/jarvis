# Jarvis — Personal Routine Buddy (single source of truth)

Read this and `AGENTS.md` before changing anything. Owner: Anas (`Asia/Karachi`).

## Goal (one sentence)
Jarvis keeps Anas on his routine: **plan the day → nudge on time → check in → review at night → review the week.**
Everything else (business engine, course quiz, PC control, APK, CalDAV) is secondary and frozen until the core loop
works end-to-end every day.

## Architecture
```
frontend/ (React + Vite + TS, PWA)  ──HTTP/WS──>  backend/main.py -> jarvis/web.py (FastAPI)
                                                    ├── jarvis/scheduler.py   proactive nudges (runs inside the server)
                                                    ├── jarvis/store.py       PostgreSQL (DATABASE_URL) or SQLite fallback
                                                    ├── jarvis/timeparse.py   deterministic Roman-Urdu/English time math
                                                    ├── jarvis/extract.py     LLM -> structured tasks (+ rule fallback)
                                                    ├── jarvis/routine_audit.py  core vs overflow against weekly routine
                                                    └── jarvis/key_pool.py    Groq pool (LLM + Whisper), offline fallback
Phone: ntfy app subscribed to config.yaml `ntfy.topic` (pushes work even when the browser is closed)
APK:   GitHub Actions `.github/workflows/build-apk.yml` wraps frontend/dist with Capacitor (mobile/)
legacy/: old UIs and scripts kept for reference only. Not served, not maintained.
```

## Run (Windows, PowerShell)
```powershell
# backend
cd c:\projects\jarvis\backend; .\venv\Scripts\activate; uvicorn main:app --reload --port 8000
# frontend (dev)          -> http://localhost:3000
cd c:\projects\jarvis\frontend; npm run dev
# or build once and open  -> http://localhost:8000
npm run build
# tests
cd c:\projects\jarvis; py -3.11 -m pytest -q
```

## The daily loop (what the scheduler does)
| Time (config.yaml `scheduler`) | Nudge | Source |
|---|---|---|
| 06:30 | Morning plan: today's routine blocks + confirmed tasks + pending reviews | weekly_routine, tasks |
| block start − 10 min | "10 min mein: <block>" | weekly_routine |
| task due − 10 min | Reminder for **confirmed** tasks only | tasks |
| 14:00 | Check-in: blocks completed so far | routine_completions |
| 22:30 | Nightly review: score + "aaj kya seekha / kal ka top kaam" | routine_completions, tasks |
| Sunday 21:00 | Weekly review: routine completion % | routine_completions |

Each nudge is sent once (de-duplicated in `scheduler_log`, safe across restarts), late nudges are dropped after a grace
window. API: `GET /api/scheduler/today`, `GET /api/scheduler/log`, `POST /api/scheduler/test`.
Disable with env `JARVIS_SCHEDULER=off` or `scheduler.enabled: false`.

## Roadmap (do in order, tick as you go)

### Milestone 1 — Core loop works every day  ← current
- [x] Single UI (React `frontend/`); legacy UIs moved to `legacy/`.
- [x] Backend serves the React build (`/`, `/sw.js`, manifest, workbox) with no route shadowing.
- [x] `jarvis/scheduler.py` + tests: morning plan, block/task nudges, check-in, nightly + weekly review.
- [x] Test suite green (57 passed).
- [ ] Set up ntfy on phone (`ntfy.url: https://ntfy.sh`, private topic) and confirm `POST /api/scheduler/test` arrives.
- [ ] Frontend: show today's nudges timeline (`/api/scheduler/today`) and a toast on the `nudge` WebSocket event.
- [ ] Frontend: one-tap "done" for routine blocks so check-in/nightly numbers are real.
- [ ] Fix browser voice capture (inbox has many 16–26 byte empty .webm recordings → recorder sends no audio).
- [ ] Use it for 7 days; adjust times in `config.yaml`.

### Milestone 2 — Make reviews useful
- [ ] Nightly review form in UI → `course_audit` (learning note + recall quiz next morning).
- [ ] Streaks + weekly report page.
- [ ] Morning plan suggests where pending tasks fit in free slots (`routine_audit`), still confirm-first.

### Milestone 3 — Cleanup
- [ ] Split `web.py` (1.6k lines) into routers: tasks, routine, scheduler, voice, chat, business.
- [ ] Remove duplicate route aliases (`/reminders`, `/api/reminders`, `/api/tasks`) once frontend uses one.
- [ ] Split `store.py` by domain.

### Frozen (exists, not extended until Milestone 1 is done)
Business engine, small-task buddy, PC control actions, CalDAV, Piper TTS, Ollama profiles, APK features, themes.

## Already built (history)
Phases 0–4 of the old plan are done: PostgreSQL store with SQLite fallback, Groq key pool, Roman-Urdu time parser,
confirm-first task flow, briefing/TTS, wake-up alarm, PC actions whitelist, routine/course/business audits, React PWA,
Capacitor APK workflow. Old plan docs: `docs/archive/`.
