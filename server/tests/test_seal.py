"""브라우저에 맡기는 진행 상황: 서버가 쉬었다 깨어나도 같은 판을 이어 간다. 읽거나 고칠 수 없다."""

import base64

import pytest
from fastapi.testclient import TestClient
from test_persist import content, played  # noqa: F401

from app.ai import NpcDialogue, RuleValidator
from app.api.models import CreateSessionResponse
from app.game import SessionStore
from app.game.persist import dumps
from app.game.seal import SessionSealer
from app.llm.fake import FakeProvider
from app.main import create_app

KEY = "k" * 40


def client_for(content, sealer):  # noqa: F811
    app = create_app()
    app.state.content = content
    app.state.sessions = SessionStore(content)
    app.state.sealer = sealer
    app.state.dialogue = None
    return TestClient(app), app.state.sessions


def test_restart_and_restore_resumes_the_same_game(content) -> None:  # noqa: F811
    c, store = client_for(content, SessionSealer(KEY))
    s = played(content, store)
    h = {"X-Session-Token": s.token}
    blob = c.post(f"/api/sessions/{s.session_id}/save", headers=h).json()["blob"]
    assert "김철수" not in base64.urlsafe_b64decode(blob).decode("utf-8", "ignore")
    print("blob chars", len(blob))

    c2, store2 = client_for(content, SessionSealer(KEY))  # 껐다 켠 서버
    assert c2.get(f"/api/sessions/{s.session_id}/state", headers=h).status_code == 404
    res = c2.post("/api/sessions/restore", json={"blob": blob})
    assert res.status_code == 200
    back = CreateSessionResponse.model_validate(res.json())
    assert (back.session_id, back.token) == (s.session_id, s.token)
    assert back.state.game_clock == s.clock.iso()
    assert back.state.connected and back.state.screen == "chat_room"  # 끊겼던 요청을 그대로 다시 보내도 된다
    assert c2.get(f"/api/sessions/{s.session_id}/state", headers=h).status_code == 200
    # 404를 받았던 말을 되돌린 뒤 그대로 다시 보낸다
    fake = FakeProvider(["안 나와야 함"])
    c2.app.state.dialogue = NpcDialogue(content, fake, RuleValidator())
    msg = {"channel": "room", "text": "저 왔어요", "client_msg_id": "again1"}
    sent = c2.post(f"/api/sessions/{s.session_id}/messages", headers=h, json=msg)
    assert sent.status_code == 200 and "data:" in sent.text


def test_live_game_wins_over_an_older_blob(content) -> None:  # noqa: F811
    c, store = client_for(content, SessionSealer(KEY))
    s = played(content, store)
    blob = SessionSealer(KEY).seal(s)
    s.clues.add("c_letter_v1")
    c.post("/api/sessions/restore", json={"blob": blob})
    assert store.get(s.session_id, s.token) is s


def test_tampered_foreign_old_and_missing_are_refused(content) -> None:  # noqa: F811
    now = [1000.0]
    sealer = SessionSealer(KEY, ttl_sec=60, now=lambda: now[0])
    c, store = client_for(content, sealer)
    blob = sealer.seal(played(content, store))
    store._sessions.clear()
    flipped = blob[:50] + ("A" if blob[50] != "A" else "B") + blob[51:]
    other = SessionSealer("z" * 40).seal(played(content, SessionStore(content)))
    for bad in (flipped, other, "가나다", "abc", blob[:30]):
        res = c.post("/api/sessions/restore", json={"blob": bad})
        assert (res.status_code, res.json()["code"]) == (422, "save_invalid")
    now[0] += 61
    assert c.post("/api/sessions/restore", json={"blob": blob}).status_code == 422


def test_nothing_to_keep_before_signup_after_ending_or_when_off(content) -> None:  # noqa: F811
    c, store = client_for(content, SessionSealer(KEY))
    fresh = store.create()
    path, h = f"/api/sessions/{fresh.session_id}/save", {"X-Session-Token": fresh.token}
    assert c.post(path, headers=h).json() == {"blob": None}
    done = played(content, store)
    done.ending = "A"
    assert SessionSealer(KEY).seal(done) is None
    c, store = client_for(content, None)
    s = played(content, store)
    res = c.post(f"/api/sessions/{s.session_id}/save", headers={"X-Session-Token": s.token})
    assert res.json() == {"blob": None}
    assert c.post("/api/sessions/restore", json={"blob": "abcd"}).status_code == 422


def test_short_key_is_refused_and_no_key_is_off() -> None:
    assert SessionSealer.from_env({}) is None
    with pytest.raises(ValueError):
        SessionSealer.from_env({"SESSION_SEAL_KEY": "short"})


def test_calls_are_kept_but_the_address_is_not(content) -> None:  # noqa: F811
    s = played(content, SessionStore(content))
    s.calls_by_act = {1: 3}
    s.source = "203.0.113.9"
    sealer = SessionSealer(KEY)
    back = sealer.unseal(sealer.seal(s), SessionStore(content).new_clock)
    assert back.calls_by_act == {1: 3} and back.source is None
    assert "203.0.113.9" not in dumps(s)
