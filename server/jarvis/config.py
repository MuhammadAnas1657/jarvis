"""Settings, read only from environment variables (Vercel env vars or a local .env)."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import List

from jarvis.timeparse import DEFAULT_TIMEZONE

TZ = DEFAULT_TIMEZONE


def _load_dotenv() -> None:
    """Tiny .env loader for local development (never overrides real env vars)."""
    for candidate in (Path.cwd() / ".env", Path(__file__).resolve().parents[2] / ".env"):
        if not candidate.is_file():
            continue
        for line in candidate.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            os.environ.setdefault(key.strip(), val.strip().strip('"').strip("'"))


_load_dotenv()


def _split_keys(raw: str) -> List[str]:
    return [k.strip() for k in raw.replace("\n", ",").split(",") if k.strip()]


@dataclass
class Settings:
    mongodb_uri: str = field(default_factory=lambda: os.environ.get("MONGODB_URI", ""))
    mongodb_db: str = field(default_factory=lambda: os.environ.get("MONGODB_DB", "jarvis"))
    jwt_secret: str = field(default_factory=lambda: os.environ.get("JWT_SECRET", ""))
    admin_email: str = field(default_factory=lambda: os.environ.get("ADMIN_EMAIL", ""))
    public_url: str = field(default_factory=lambda: os.environ.get("JARVIS_PUBLIC_URL", ""))
    github_repo: str = field(default_factory=lambda: os.environ.get("JARVIS_GITHUB_REPO", "MuhammadAnas1657/jarvis"))
    apk_url: str = field(default_factory=lambda: os.environ.get(
        "JARVIS_APK_URL", "https://github.com/MuhammadAnas1657/jarvis/releases/latest/download/jarvis.apk"))
    groq_keys: List[str] = field(default_factory=lambda: _split_keys(os.environ.get("GROQ_API_KEYS", "")))
    groq_base_url: str = field(default_factory=lambda: os.environ.get("GROQ_BASE_URL", "https://api.groq.com/openai/v1"))
    # Groq retires models often (llama-3.3-70b-versatile was shut down on 16 Aug 2026), so chat tries
    # these in order and moves on when Groq says a model is gone.
    llm_model: str = field(default_factory=lambda: os.environ.get("GROQ_LLM_MODEL", "openai/gpt-oss-120b"))
    llm_fallbacks: List[str] = field(default_factory=lambda: _split_keys(os.environ.get(
        "GROQ_LLM_FALLBACKS", "qwen/qwen3.6-27b,openai/gpt-oss-20b")))
    stt_model: str = field(default_factory=lambda: os.environ.get("GROQ_STT_MODEL", "whisper-large-v3-turbo"))
    owner_name: str = field(default_factory=lambda: os.environ.get("JARVIS_OWNER", "Anas"))


def get_settings() -> Settings:
    return Settings()
