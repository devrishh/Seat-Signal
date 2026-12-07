import io
import json
import urllib.error
from backend import chat as C

GOOD = json.dumps(dict(candidates=[dict(content=dict(parts=[dict(text=json.dumps(dict(
    intent="help", start="", end="", place="", mode="bus", time="", day="none", ask="none", page="none", lang="en")))]))])).encode()


class R(io.BytesIO):
    def __enter__(self): return self
    def __exit__(self, *a): return False


def fake(calls, fail):
    def urlopen(req, timeout=0):
        m = req.full_url.split("/models/")[1].split(":")[0]
        calls.append(m)
        assert ("thinkingConfig" in json.loads(req.data)["generationConfig"]) == (m == C.MODEL), "fallback model rejects thinkingBudget"
        if m in fail:
            raise urllib.error.HTTPError(req.full_url, 503, "high demand", {}, io.BytesIO(b"{}"))
        return R(GOOD)
    return urlopen


def test_overloaded_model_falls_back_to_the_next(monkeypatch):
    calls = []
    monkeypatch.setattr(C.urllib.request, "urlopen", fake(calls, {C.MODEL}))
    out = C.Chat("k").ask([{"role": "user", "content": "hello there"}])
    assert out["intent"] == "help" and calls == [C.MODEL, C.FALLBACK]


def test_all_models_down_still_raises(monkeypatch):
    import pytest
    monkeypatch.setattr(C.urllib.request, "urlopen", fake([], {C.MODEL, C.FALLBACK}))
    with pytest.raises(urllib.error.HTTPError):
        C.Chat("k").ask([{"role": "user", "content": "hello again"}])


def test_fallback_gets_a_second_try(monkeypatch):
    calls = []
    def urlopen(req, timeout=0):
        calls.append(req.full_url.split("/models/")[1].split(":")[0])
        if len(calls) < 3:
            raise urllib.error.HTTPError(req.full_url, 503, "high demand", {}, io.BytesIO(b"{}"))
        return R(GOOD)
    monkeypatch.setattr(C.urllib.request, "urlopen", urlopen)
    assert C.Chat("k").ask([{"role": "user", "content": "third time lucky"}])["intent"] == "help"
    assert calls == [C.MODEL, C.FALLBACK, C.FALLBACK]


NV = json.dumps(dict(choices=[dict(message=dict(content='Sure! ```json\n{"intent": "page", "page": "crowd_map", "lang": "en"}\n```'))])).encode()


def both_down(nv_calls, nv_fail=False):
    def urlopen(req, timeout=0):
        if "nvidia.com" in req.full_url:
            nv_calls.append(json.loads(req.data))
            if nv_fail:
                raise urllib.error.HTTPError(req.full_url, 500, "down", {}, io.BytesIO(b"{}"))
            assert req.get_header("Authorization") == "Bearer nv"
            return R(NV)
        raise urllib.error.HTTPError(req.full_url, 503, "high demand", {}, io.BytesIO(b"{}"))
    return urlopen


def test_nvidia_answers_when_every_gemini_try_fails(monkeypatch):
    calls = []
    monkeypatch.setattr(C.urllib.request, "urlopen", both_down(calls))
    out = C.Chat("k", "nv").ask([{"role": "user", "content": "show me the crowd map please"}], trip={"start": "CP", "end": "Saket"})
    assert out["intent"] == "page" and out["page"] == "crowd_map" and out["lang"] == "en"
    body = calls[0]
    assert body["model"] == C.NV_MODEL and body["messages"][0]["role"] == "system" and body["messages"][-1] == dict(role="user", content="show me the crowd map please")
    assert "JSON" in body["messages"][0]["content"] and "Saket" in body["messages"][0]["content"]


def test_without_an_nvidia_key_the_gemini_error_still_raises(monkeypatch):
    import pytest
    monkeypatch.setattr(C.urllib.request, "urlopen", both_down([]))
    with pytest.raises(urllib.error.HTTPError):
        C.Chat("k").ask([{"role": "user", "content": "no backup key here"}])


def test_nvidia_failing_too_raises(monkeypatch):
    import pytest
    monkeypatch.setattr(C.urllib.request, "urlopen", both_down([], nv_fail=True))
    with pytest.raises(urllib.error.HTTPError):
        C.Chat("k", "nv").ask([{"role": "user", "content": "everything is down"}])
