"""Who is making this request. Set once per request by the auth dependency in main.py.

Every repo function reads the user id from here, so one user can never read or
write another user's data, even if an id from someone else is guessed.
"""

from __future__ import annotations

from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import List, Optional


@dataclass
class CurrentUser:
    uid: str
    email: str = ""
    name: str = ""
    is_admin: bool = False
    groq_keys: List[str] = field(default_factory=list)


_current: ContextVar[Optional[CurrentUser]] = ContextVar("jarvis_current_user", default=None)


def set_user(user: Optional[CurrentUser]):
    return _current.set(user)


def reset_user(token) -> None:
    _current.reset(token)


def user() -> CurrentUser:
    u = _current.get()
    if u is None:
        raise RuntimeError("No user in context")
    return u


def uid() -> str:
    return user().uid
