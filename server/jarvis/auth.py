"""Accounts: signup -> pending review -> admin approves -> user can log in.

- Passwords: bcrypt.
- Sessions: JWT (HS256, JWT_SECRET), 30 days. The user's status is re-checked on every
  request, so rejecting/disabling someone takes effect immediately.
- Admin: the account whose email equals ADMIN_EMAIL. It is approved on signup and
  receives the pre-accounts data.
- Groq keys: the admin uses the server's GROQ_API_KEYS. Everyone else stores their own
  key, encrypted at rest (Fernet, key derived from JWT_SECRET).
- Brute force: 8 failed logins for an email within 15 minutes locks it for 15 minutes.
"""

from __future__ import annotations

import base64
import hashlib
import re
import time
from datetime import timedelta
from typing import List, Any, Dict, Optional

import bcrypt
import jwt
from cryptography.fernet import Fernet, InvalidToken

from jarvis import repo
from jarvis.config import get_settings
from jarvis.context import CurrentUser
from jarvis.db import clean, get_db, new_id

EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[a-z]{2,}$", re.I)
TOKEN_DAYS = 30
MAX_FAILS = 8
LOCK_MINUTES = 15


class AuthError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def _secret() -> str:
    s = get_settings().jwt_secret
    if not s or len(s) < 32:
        raise AuthError(503, "Server not configured: set JWT_SECRET")
    return s


def _fernet() -> Fernet:
    key = base64.urlsafe_b64encode(hashlib.sha256(("groq-key:" + _secret()).encode()).digest())
    return Fernet(key)


def norm_email(email: str) -> str:
    return (email or "").strip().lower()


def is_admin_email(email: str) -> bool:
    admin = norm_email(get_settings().admin_email)
    return bool(admin) and norm_email(email) == admin


def public_user(u: Dict[str, Any]) -> Dict[str, Any]:
    return {"id": u["_id"] if "_id" in u else u["id"], "email": u["email"], "name": u.get("name", ""),
            "status": u["status"], "role": u.get("role", "user"), "created_at": u.get("created_at"),
            "has_groq_key": bool(u.get("groq_key_enc"))}


# ------------------------------------------------------------------ signup / login
def signup(email: str, password: str, name: str, reason: str = "") -> Dict[str, Any]:
    email = norm_email(email)
    name = (name or "").strip()[:60]
    if not EMAIL_RE.match(email):
        raise AuthError(400, "That email doesn't look right.")
    if len(password or "") < 8:
        raise AuthError(400, "Password must be at least 8 characters.")
    if len(password) > 128:
        raise AuthError(400, "Password is too long.")
    if not name:
        raise AuthError(400, "Please enter your name.")
    db = get_db()
    if db.users.find_one({"email": email}):
        raise AuthError(409, "An account with this email already exists.")
    admin = is_admin_email(email)
    doc = {
        "_id": new_id(), "email": email, "name": name,
        "pw_hash": bcrypt.hashpw(password.encode(), bcrypt.gensalt(rounds=12)).decode(),
        "status": "active" if admin else "pending", "role": "admin" if admin else "user",
        "reason": (reason or "").strip()[:300], "created_at": repo.now().isoformat(),
    }
    db.users.insert_one(doc)
    if admin:
        repo.migrate_legacy_data(doc["_id"])
    return public_user(doc)


def _locked(email: str) -> bool:
    since = repo.now() - timedelta(minutes=LOCK_MINUTES)
    fails = get_db().login_fails.count_documents({"email": email, "at": {"$gte": since.isoformat()}})
    return fails >= MAX_FAILS


def login(email: str, password: str) -> Dict[str, Any]:
    email = norm_email(email)
    db = get_db()
    if _locked(email):
        raise AuthError(429, f"Too many failed attempts. Try again in {LOCK_MINUTES} minutes.")
    u = db.users.find_one({"email": email})
    ok = bool(u) and bcrypt.checkpw((password or "").encode(), u["pw_hash"].encode())
    if not ok:
        db.login_fails.insert_one({"email": email, "at": repo.now().isoformat()})
        raise AuthError(401, "Wrong email or password.")
    db.login_fails.delete_many({"email": email})
    if u["status"] == "pending":
        raise AuthError(403, "Your account is under review. You can log in as soon as it is approved.")
    if u["status"] != "active":
        raise AuthError(403, "This account was not approved.")
    if is_admin_email(email) and u.get("role") != "admin":  # ADMIN_EMAIL set after signup
        db.users.update_one({"_id": u["_id"]}, {"$set": {"role": "admin"}})
        u["role"] = "admin"
    if u.get("role") == "admin":
        repo.migrate_legacy_data(u["_id"])
    return {"token": issue_token(u["_id"]), "user": public_user(u)}


def issue_token(user_id: str) -> str:
    now = int(time.time())
    return jwt.encode({"sub": user_id, "iat": now, "exp": now + TOKEN_DAYS * 86400}, _secret(), algorithm="HS256")


def resolve(token: str) -> CurrentUser:
    """Bearer token -> active user. Raises AuthError otherwise."""
    if not token:
        raise AuthError(401, "Please log in.")
    try:
        claims = jwt.decode(token, _secret(), algorithms=["HS256"])
    except jwt.ExpiredSignatureError:
        raise AuthError(401, "Your session expired. Please log in again.")
    except jwt.InvalidTokenError:
        raise AuthError(401, "Please log in.")
    u = get_db().users.find_one({"_id": claims.get("sub")})
    if not u or u["status"] != "active":
        raise AuthError(401, "This account is not active.")
    if u.get("pw_changed_at") and claims.get("iat", 0) < u["pw_changed_at"]:
        raise AuthError(401, "Your password was changed. Please log in again.")
    is_admin = u.get("role") == "admin"
    keys: List[str] = []
    if u.get("groq_key_enc"):
        try:
            keys = [_fernet().decrypt(u["groq_key_enc"].encode()).decode()]
        except InvalidToken:
            keys = []
    if is_admin:  # the admin's own key first, then the server pool (GROQ_API_KEYS)
        keys += [k for k in get_settings().groq_keys if k not in keys]
    return CurrentUser(uid=u["_id"], email=u["email"], name=u.get("name", ""), is_admin=is_admin, groq_keys=keys)


def change_password(user_id: str, old: str, new: str) -> str:
    u = get_db().users.find_one({"_id": user_id})
    if not u or not bcrypt.checkpw((old or "").encode(), u["pw_hash"].encode()):
        raise AuthError(400, "Current password is wrong.")
    if len(new or "") < 8:
        raise AuthError(400, "New password must be at least 8 characters.")
    stamp = int(time.time())
    get_db().users.update_one({"_id": user_id}, {"$set": {
        "pw_hash": bcrypt.hashpw(new.encode(), bcrypt.gensalt(rounds=12)).decode(), "pw_changed_at": stamp}})
    return issue_token(user_id)


# ------------------------------------------------------------------ own Groq key
def set_groq_key(user_id: str, key: Optional[str]) -> None:
    if key is None:
        get_db().users.update_one({"_id": user_id}, {"$unset": {"groq_key_enc": ""}})
        return
    key = key.strip()
    if not re.fullmatch(r"gsk_[A-Za-z0-9]{20,}", key):
        raise AuthError(400, "That doesn't look like a Groq key (it starts with gsk_).")
    enc = _fernet().encrypt(key.encode()).decode()
    get_db().users.update_one({"_id": user_id}, {"$set": {"groq_key_enc": enc}})


# ------------------------------------------------------------------ admin
def list_users(status: Optional[str] = None):
    q = {"status": status} if status else {}
    out = []
    for u in get_db().users.find(q).sort("created_at", -1):
        d = public_user(u)
        d["reason"] = u.get("reason", "")
        out.append(d)
    return out


def set_status(user_id: str, status: str) -> Dict[str, Any]:
    if status not in ("active", "rejected", "disabled"):
        raise AuthError(400, "Bad status")
    u = get_db().users.find_one({"_id": user_id})
    if not u:
        raise AuthError(404, "User not found")
    if u.get("role") == "admin":
        raise AuthError(400, "The admin's status can't be changed")
    get_db().users.update_one({"_id": user_id}, {"$set": {"status": status, "reviewed_at": repo.now().isoformat()}})
    u["status"] = status
    return public_user(u)


def get_user(user_id: str) -> Optional[Dict[str, Any]]:
    return clean(get_db().users.find_one({"_id": user_id}))
