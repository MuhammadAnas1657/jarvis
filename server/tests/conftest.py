import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ["MONGODB_URI"] = "mongomock://"
os.environ["JWT_SECRET"] = "test-secret-0123456789abcdef-0123456789"
os.environ["ADMIN_EMAIL"] = "anas@example.com"
os.environ["GROQ_API_KEYS"] = ""

import mongomock  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from jarvis import db  # noqa: E402
from jarvis.main import app  # noqa: E402


@pytest.fixture(autouse=True)
def fresh_db():
    db.set_db(mongomock.MongoClient()["jarvis_test"])
    yield
    db.set_db(None)


@pytest.fixture
def c():
    return TestClient(app)


def make_user(c, email, name="User", approve_with=None, password="password123"):
    """Sign up; if approve_with (admin headers) is given, approve and log in. Returns auth headers."""
    r = c.post("/api/auth/signup", json={"email": email, "password": password, "name": name})
    assert r.status_code == 200, r.text
    body = r.json()
    if body.get("token"):
        return {"Authorization": f"Bearer {body['token']}"}
    if approve_with:
        c.post(f"/api/admin/users/{body['user']['id']}/status", headers=approve_with, json={"status": "active"})
        tok = c.post("/api/auth/login", json={"email": email, "password": password}).json()["token"]
        return {"Authorization": f"Bearer {tok}"}
    return None


@pytest.fixture
def admin(c):
    return make_user(c, "anas@example.com", "Anas")


@pytest.fixture
def H(c, admin):
    """Headers of a normal approved user (most tests run as this user)."""
    return make_user(c, "ali@example.com", "Ali", approve_with=admin)
