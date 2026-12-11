# Notes for coding agents

- Product: Android-first routine manager. Multi-user with admin approval (ADMIN_EMAIL). Asia/Karachi time.
- Stack is fixed: `web/` React+Vite+Capacitor (Android only), `server/` FastAPI on Vercel, MongoDB Atlas.
  No other servers, databases, queues or background processes.
- Reminders are scheduled on the phone from `/api/plan`. Never add server-side timers.
- Date/time math only in `server/jarvis/timeparse.py` / `planner.py`. The LLM extracts, code computes.
- Agent write-actions must stay proposals that the user confirms (`tools.py`). Record-only tools are
  limited to remember / log_journal / mark_block_done.
- Every endpoint except health, app info, signup and login requires a session (JWT). All user data
  carries `uid` and every query filters on it (`jarvis/context.py`, `repo.py`) — never query without it.
- Only the admin uses the server's GROQ_API_KEYS; other users bring their own key (encrypted).
- Keep tests green: `cd server && python -m pytest -q`; `cd web && npm run build`.
- UI language: Roman Urdu, sentence case, short. Design tokens live in `web/src/styles.css`.
