# Notes for coding agents

- Product: Android-first personal routine manager for one user (Anas, Asia/Karachi). Keep it simple.
- Stack is fixed: `web/` React+Vite+Capacitor (Android only), `server/` FastAPI on Vercel, MongoDB Atlas.
  No other servers, databases, queues or background processes.
- Reminders are scheduled on the phone from `/api/plan`. Never add server-side timers.
- Date/time math only in `server/jarvis/timeparse.py` / `planner.py`. The LLM extracts, code computes.
- Agent write-actions must stay proposals that the user confirms (`tools.py`). Record-only tools are
  limited to remember / log_journal / mark_block_done.
- Every endpoint except `/api/health` requires the bearer token.
- Keep tests green: `cd server && python -m pytest -q`; `cd web && npm run build`.
- UI language: Roman Urdu, sentence case, short. Design tokens live in `web/src/styles.css`.
