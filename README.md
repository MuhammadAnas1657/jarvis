# Jarvis

A routine manager for Android and the web. Plan the day, get nudged on time, talk to it in
Roman Urdu or English, audit the day at night, and follow a step-by-step learning roadmap.

**Accounts.** Anyone can sign up; new accounts wait for the admin (`ADMIN_EMAIL`) to approve them
in the Users screen. The admin's app shows a notification when someone is waiting. The admin uses
the server's Groq keys; other users add their own free Groq key in Settings (stored encrypted).
Every user's data is separate.

**Screens.** Landing page → Login / Signup → Onboarding (about you, day times, weekly routine,
goals + learning topics, theme) → Dashboard: Aaj (timeline), Routine, Audit (nightly), Seekhna
(learning cards + roadmaps), Settings (6 themes, reminders, learning schedule, Groq key, password,
mobile app download), Users (admin).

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
   - `JWT_SECRET` — long random secret, 32+ chars (`python -c "import secrets;print(secrets.token_urlsafe(48))"`)
   - `ADMIN_EMAIL` — the admin's email; sign up with it first (it is approved automatically)
   - `GROQ_API_KEYS` — comma-separated Groq keys, used only for the admin's account
3. MongoDB Atlas → Network Access must allow Vercel (Vercel has no fixed IPs on Hobby,
   so this means `0.0.0.0/0`; the DB user/password is what protects the data).
4. Deploy, then open `https://<your-app>.vercel.app/api/health` — expect `"auth_configured": true`
   and `"admin_configured": true`.

## Install on Android

Every push to `main` that touches `web/` builds the APK and publishes it as the latest GitHub
Release (`jarvis.apk`); the website's "Mobile app download" button links there. You can also run
GitHub → Actions → **Android APK** manually. Install it (allow "install unknown apps"), log in,
and allow notifications, "Alarms & reminders" and the microphone when asked. The app talks to
`https://jarvis-jet-seven-56.vercel.app` (change with the repo variable `JARVIS_SERVER_URL`).

## Reminders that ring like an alarm

On Android, task, routine-block and learning reminders use a small native plugin
(`web/android/app/src/main/java/com/anas/jarvis/JarvisAlarmPlugin.java`): they are armed with
`AlarmManager.setAlarmClock`, ring with the phone's alarm sound and vibration until **Stop** or
**Snooze**, and open a full-screen ringing screen over the lock screen. Check-ins and reviews stay
normal notifications. Settings → Reminders and alarms has the on/off switch, snooze length and a
test alarm. Alarms are re-armed after a reboot or an app update.

## Voice and AI keys

Every account, the admin included, can paste its own free Groq key in Settings → Voice and AI (or
right in the Talk sheet when voice has no key). The key is checked with Groq and stored encrypted.
The admin also falls back to `GROQ_API_KEYS` on the server when that is set.

## Updates

Every push to `main` that changes `web/` builds a signed APK ("Jarvis build N") and publishes it
as the latest GitHub Release. The installed app checks `/api/app` on start, on resume and every
30 minutes; when a newer build exists it shows **Update available → Download update**. Android
installs it over the current app because every build is signed with the same key
(`ANDROID_KEYSTORE_B64` / `ANDROID_KEYSTORE_PASSWORD` repository secrets). Personal data is never
touched: routine, tasks, audits and learning live in MongoDB, and the app keeps its local storage.
Open browser tabs show **Reload now** when a newer web version is deployed.

## Local development

```bash
cd server && pip install -r requirements-dev.txt
MONGODB_URI=mongomock:// JWT_SECRET=dev-secret-dev-secret-dev-secret-123 ADMIN_EMAIL=you@example.com \
  uvicorn jarvis.main:app --reload --port 8000
cd web && npm install && npm run dev        # http://localhost:5173 (proxies /api)
python -m pytest -q                          # in server/
```
Android: `cd web && npm run android:sync && npm run android:open` (needs Node 24, JDK 21, Android Studio).

## API

Public: `GET /api/health`, `GET /api/app`, `POST /api/auth/signup`, `POST /api/auth/login`.
Everything else needs `Authorization: Bearer <token from login>`: auth/me, password, groq-key,
onboarding, today, plan, agent, voice, proposals, tasks, routine, audit, audits, learning
(cards, steps, arrange, roadmap, reorder), profile; admin: `/api/admin/users`. Docs at `/api/docs`.
