import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ["MONGODB_URI"] = "mongomock://"
os.environ["JARVIS_TOKEN"] = "test-token"
os.environ["GROQ_API_KEYS"] = ""

import mongomock  # noqa: E402
import pytest  # noqa: E402

from jarvis import db  # noqa: E402


@pytest.fixture(autouse=True)
def fresh_db():
    db.set_db(mongomock.MongoClient()["jarvis_test"])
    yield
    db.set_db(None)
