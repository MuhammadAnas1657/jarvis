# Instructions for the coding agent

- Read `PLAN.md` first. Work only on the current milestone, in order, and tick checkboxes as you go.
- Do not add new features outside the current milestone. Frozen features stay frozen.
- One UI only: `frontend/` (React). Never edit or serve anything in `legacy/`.
- Cloud use is limited to Groq (LLM + Whisper via `jarvis/key_pool.py`). Everything else runs locally.
  Every Groq call must keep a deterministic offline fallback.
- Don't add email auto-sending, Home Assistant or smart-home features.
- This project is separate from `c:\projects\temp for atarion solutions budget`. Don't modify that project.
- Date and time computation must be deterministic code. The LLM only extracts structured data.
- Never confirm a task or run an action without user confirmation. Scheduler nudges only notify.
- Every new module gets tests; `pytest -q` must stay green before committing.
- Target Windows with PowerShell and Python 3.11.
- Write meaningful commit messages (no "abc").
