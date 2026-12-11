"""MongoDB access. One client per process (reused across Vercel invocations).

MONGODB_URI=mongomock:// gives an in-memory database (tests / offline dev).
"""

from __future__ import annotations

import uuid
from typing import Optional

from jarvis.config import get_settings

_client = None
_db = None


def get_db():
    global _client, _db
    if _db is not None:
        return _db
    s = get_settings()
    if not s.mongodb_uri:
        raise RuntimeError("MONGODB_URI is not set")
    if s.mongodb_uri.startswith("mongomock://"):
        import mongomock
        _client = mongomock.MongoClient()
    else:
        from pymongo import MongoClient
        _client = MongoClient(s.mongodb_uri, serverSelectionTimeoutMS=8000, appname="jarvis")
    _db = _client[s.mongodb_db]
    return _db


def set_db(db) -> None:
    """Swap the database (used by tests)."""
    global _db
    _db = db


def new_id() -> str:
    return uuid.uuid4().hex[:12]


def clean(doc: Optional[dict]) -> Optional[dict]:
    """Mongo doc -> JSON-friendly dict with `id` instead of `_id`."""
    if doc is None:
        return None
    out = dict(doc)
    out["id"] = str(out.pop("_id"))
    return out
