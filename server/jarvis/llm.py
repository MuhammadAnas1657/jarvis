"""Groq client (OpenAI-compatible) with key rotation.

Keys come from the GROQ_API_KEYS env var (comma separated). On a 429 the key is
cooled down and the next one is tried. Serverless instances are short-lived, so
the cooldown map is per-instance and best-effort; we also start from a random key.
"""

from __future__ import annotations

import random
import time
from typing import Any, Dict, List, Optional

import requests

from jarvis.config import get_settings

_cooldown: Dict[str, float] = {}
_gone: set = set()  # chat models Groq says are retired


class LLMUnavailable(RuntimeError):
    pass


class LLMBadRequest(LLMUnavailable):
    """Groq answered 4xx for this request (bad model, unsupported option…), not a key problem."""

    def __init__(self, status: int, text: str):
        super().__init__(f"Groq error {status}: {text[:300]}")
        self.status = status
        self.text = text


def _user_keys() -> List[str]:
    """The user's own saved key; the admin also falls back to the server keys (GROQ_API_KEYS)."""
    from jarvis.context import _current
    u = _current.get()
    return list(u.groq_keys) if u is not None else list(get_settings().groq_keys)


def _keys() -> List[str]:
    keys = _user_keys()
    if not keys:
        return []
    start = random.randrange(len(keys))
    ordered = keys[start:] + keys[:start]
    t = time.time()
    fresh = [k for k in ordered if _cooldown.get(k, 0) <= t]
    return fresh or ordered


def available() -> bool:
    return bool(_user_keys())


def check_key(key: str) -> Optional[bool]:
    """True if Groq accepts the key, False if it rejects it, None if Groq could not be reached."""
    try:
        r = requests.get(f"{get_settings().groq_base_url}/models", headers={"Authorization": f"Bearer {key}"}, timeout=8)
    except requests.RequestException:
        return None
    if r.status_code in (401, 403):
        return False
    return True if r.ok else None


def _request(method_path: str, *, json_body=None, files=None, data=None, timeout=45) -> Dict[str, Any]:
    s = get_settings()
    keys = _keys()
    if not keys:
        raise LLMUnavailable("No GROQ_API_KEYS configured")
    last_err: Optional[str] = None
    for key in keys[:8]:
        try:
            r = requests.post(f"{s.groq_base_url}/{method_path}", headers={"Authorization": f"Bearer {key}"},
                              json=json_body, files=files, data=data, timeout=timeout)
        except requests.RequestException as exc:
            last_err = str(exc)
            continue
        if r.status_code == 429:
            retry = r.headers.get("retry-after")
            _cooldown[key] = time.time() + (float(retry) if retry and retry.replace(".", "").isdigit() else 60)
            last_err = "rate limited"
            continue
        if r.status_code in (401, 403):
            _cooldown[key] = time.time() + 3600
            last_err = f"key rejected ({r.status_code})"
            continue
        if r.status_code >= 500:
            last_err = f"Groq error {r.status_code}"
            continue
        if r.status_code >= 400:
            raise LLMBadRequest(r.status_code, r.text)
        return r.json()
    raise LLMUnavailable(last_err or "All keys failed")


def chat(messages: List[Dict[str, Any]], tools: Optional[List[Dict[str, Any]]] = None,
         temperature: float = 0.2, json_mode: bool = False) -> Dict[str, Any]:
    """Returns the assistant message dict ({content, tool_calls?})."""
    s = get_settings()
    models = [s.llm_model] + [m for m in s.llm_fallbacks if m != s.llm_model]
    use_json = json_mode
    last: Optional[LLMBadRequest] = None
    for model in models:
        if model in _gone:
            continue
        for _attempt in range(3):
            body: Dict[str, Any] = {"model": model, "messages": messages, "temperature": temperature}
            if model.startswith("openai/gpt-oss"):
                body["reasoning_effort"] = "low"  # quick answers; planning does not need long thinking
            if use_json:
                body["response_format"] = {"type": "json_object"}
            if tools:
                body["tools"] = tools
                body["tool_choice"] = "auto"
            try:
                data = _request("chat/completions", json_body=body)
                msg = data["choices"][0]["message"]
                msg.pop("reasoning", None)
                return msg
            except LLMBadRequest as exc:
                last = exc
                low = exc.text.lower()
                if exc.status == 404 or "decommission" in low or "model_not_found" in low or "does not exist" in low:
                    _gone.add(model)  # retired: never ask for it again in this process
                    break
                if use_json and "response_format" in low:
                    use_json = False  # this model has no JSON mode; the prompt still asks for JSON
                    continue
                if "tool_use_failed" in low or "failed to call a function" in low:
                    continue  # the model wrote a broken tool call; ask again
                raise
    raise last or LLMUnavailable("No Groq chat model is available")


def transcribe(audio: bytes, filename: str = "voice.webm", mime: str = "audio/webm") -> str:
    prompt = ("Roman Urdu, Urdu and English mix. Words: kal, aaj, parson, subah, dopahar, shaam, raat, baje, "
              "gym, office, university, deadline, meeting, routine.")
    data = _request(
        "audio/transcriptions",
        files={"file": (filename, audio, mime)},
        data={"model": get_settings().stt_model, "prompt": prompt, "response_format": "json", "temperature": "0"},
        timeout=60,
    )
    return (data.get("text") or "").strip()
