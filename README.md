# Jarvis

Anas's personal routine manager for Android. Plan the day, get nudged on time, talk to it in
Roman Urdu or English, and review the day at night.

```
web/      React app (Vite + TypeScript) — also the Android app via Capacitor (web/android)
server/   Python FastAPI API + the agent (Groq LLM with tools), deployed on Vercel at /api
          MongoDB Atlas is the only database
```

## How it works

- **Reminders live on the phone.** The app asks `/api/plan` for the next 7 days of nudges
  (morning plan, 10 min before each routine block and task, check-in, night review, weekly review)
  and schedules them as Android local notifications. They fire on time without internet and
  without any always-on server. The app re-syncs whenever something changes or it is opened.
- **The agent** (`server/jarvis/agent.py`) reads your routine, tasks and remembered facts, and uses
  tools to look things up or prepare changes. Every change (add / move / finish task, routine edits)
  becomes a card you confirm with one tap. Only notes (facts, journal, block done) save directly.
- **Time math is deterministic** (`server/jarvis/timeparse.py`): "kal subah 9 baje", "parson shaam 5",
  "agle hafte jumma". The LLM never computes dates.
- Without Groq keys the app still works: typed sentences become task proposals by rules.

## Deploy on Vercel

1. Import this GitHub repo in Vercel (it uses `vercel.json` "services": `web` + `api`).
2. Project → Settings → Environment Variables:
   - `MONGODB_URI` — Atlas connection string (db `jarvis`)
   - `JARVIS_TOKEN` — a long random secret (`python -c "import secrets;print(secrets.token_urlsafe(32))"`)
   - `GROQ_API_KEYS` — comma-separated Groq keys
3. MongoDB Atlas → Network Access must allow Vercel (Vercel has no fixed IPs on Hobby,
   so this means `0.0.0.0/0`; the DB user/password is what protects the data).
4. Deploy, then open `https://<your-app>.vercel.app/api/health` — expect `"auth_configured": true`.

## Install on Android

GitHub → Actions → **Android APK** → Run workflow (optionally paste your Vercel URL) →
download the `jarvis-apk` artifact → install `app-debug.apk` on the phone
(allow "install unknown apps"). First launch: enter the Vercel URL + `JARVIS_TOKEN`.
Allow notifications, "Alarms & reminders", and the microphone when asked.

## Local development

```bash
cd server && pip install -r requirements-dev.txt
MONGODB_URI=mongomock:// JARVIS_TOKEN=dev uvicorn jarvis.main:app --reload --port 8000
cd web && npm install && npm run dev        # http://localhost:5173 (proxies /api)
python -m pytest -q                          # in server/
```
Android: `cd web && npm run android:sync && npm run android:open` (needs Node 24, JDK 21, Android Studio).

## API (all need `Authorization: Bearer <JARVIS_TOKEN>` except health)

`GET /api/health` · `GET /api/today?date=` · `GET /api/plan?days=7` · `POST /api/agent {text}` ·
`POST /api/voice (audio)` · `POST /api/proposals/{id}/confirm|reject` · `GET|POST|PATCH|DELETE /api/tasks` ·
`GET|POST|PATCH|DELETE /api/routine` · `POST /api/routine/{id}/done` · `GET|PATCH /api/profile` ·
docs at `/api/docs`.
