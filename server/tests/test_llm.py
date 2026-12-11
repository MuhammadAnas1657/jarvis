"""Groq retires models: chat must move on to the next model instead of failing."""
import json

from jarvis import llm


class R:
    def __init__(self, status, body):
        self.status_code, self._b = status, body
        self.text = json.dumps(body)
        self.headers = {}
        self.ok = status < 400

    def json(self):
        return self._b


def test_chat_skips_retired_model(monkeypatch):
    llm._gone.clear()
    monkeypatch.setattr(llm, "_keys", lambda: ["gsk_test"])
    seen = []

    def post(url, headers=None, json=None, **kw):
        seen.append(json["model"])
        if json["model"] == "openai/gpt-oss-120b":
            return R(400, {"error": {"message": "The model has been decommissioned", "code": "model_decommissioned"}})
        return R(200, {"choices": [{"message": {"role": "assistant", "content": "hi", "reasoning": "…"}}]})

    monkeypatch.setattr(llm.requests, "post", post)
    assert llm.chat([{"role": "user", "content": "x"}]) == {"role": "assistant", "content": "hi"}
    assert seen == ["openai/gpt-oss-120b", "qwen/qwen3.6-27b"]
    llm.chat([{"role": "user", "content": "x"}])  # the retired one is not tried again
    assert seen[-1] == "qwen/qwen3.6-27b" and seen.count("openai/gpt-oss-120b") == 1
    llm._gone.clear()


def test_offline_fallback_does_not_make_junk_tasks(c, H):
    long = ("Hey Jarvis, I will write a task for Saturday. Number one is learning JavaScript for two hours. "
            "Number two is my course. I will complete my assignment.")
    out = c.post("/api/agent", headers=H, json={"text": long}).json()
    assert out["proposals"] == [] and "Groq key" in out["reply"]
    assert c.post("/api/agent", headers=H, json={"text": "Confirm"}).json()["proposals"] == []
    assert len(c.post("/api/agent", headers=H, json={"text": "gym tomorrow at 5"}).json()["proposals"]) == 1
