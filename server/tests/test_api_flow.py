"""1막 흐름을 HTTP로: 가입 → 접속 → 이벤트 스트림(00:00 편지, 02:22) → 밤 끝."""

import json

import pytest
from fastapi.testclient import TestClient

from app.content import load_content
from app.content.loader import default_content_dir
from app.game import EventRunner, PuzzleJudge, SessionStore
from app.main import create_app


@pytest.fixture
def client():
    content = load_content(default_content_dir())
    app = create_app()
    app.state.content = content
    app.state.sessions = SessionStore(content)
    app.state.events = EventRunner(content)
    app.state.puzzle = PuzzleJudge(content, app.state.events)
    app.state.clock_scale = 20000.0  # 실제 1ms가 게임 20분 가까이 흐른다
    app.state.events_interval = 0
    return TestClient(app)


def _start(client):
    res = client.post("/api/sessions", json={})
    assert res.status_code == 201
    body = res.json()
    h = {"X-Session-Token": body["token"]}
    base = f"/api/sessions/{body['session_id']}"
    assert body["state"]["screen"] == "member_check"
    return base, h


def _play_in(client, base, h):
    act = client.post(
        f"{base}/actions", headers=h, json={"type": "signup", "real_name": "김철수", "handle": "철수★"}
    )
    assert act.status_code == 200
    act = client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": "main_menu"})
    assert act.json()["accepted"]


def test_state_requires_valid_token(client):
    base, h = _start(client)
    assert client.get(f"{base}/state", headers={"X-Session-Token": "bad"}).status_code == 401
    assert client.get("/api/sessions/nope/state", headers=h).status_code == 404


def test_signup_then_connect_and_wrong_move(client):
    base, h = _start(client)
    assert (
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": "club"}).status_code == 409
    )
    _play_in(client, base, h)
    state = client.get(f"{base}/state", headers=h).json()
    assert state["connected"] and state["screen"] == "main_menu" and "real_name" not in json.dumps(state)


def test_event_stream_plays_whole_night(client):
    base, h = _start(client)
    _play_in(client, base, h)
    for screen in ("club", "chat_room"):  # 밤은 대화방에 앉은 뒤부터 흐른다
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": screen})
    events = []
    with client.stream("GET", f"{base}/events", headers=h) as res:
        for line in res.iter_lines():
            if line.startswith("data: "):
                events.append(json.loads(line[6:]))
    steps = [e.get("step", e["type"]) for e in events]
    assert "letter" in steps and steps.count("chat") == 2  # HGXWCH, 02:22
    assert steps.index("letter") < steps.index("fx_ramp")
    assert events[-1] == {
        "type": "state_patch",
        "patch": {"connected": False, "game_clock": events[-1]["patch"]["game_clock"]},
    }
    state = client.get(f"{base}/state", headers=h).json()
    assert not state["connected"] and state["letters"] == ["v1"]
    assert {c["id"] for c in state["clues"]} >= {"c_letter_v1", "c_entity_first"}
    assert state["countdown_seconds"] is not None


def test_move_to_club_after_connect(client):
    base, h = _start(client)
    _play_in(client, base, h)
    assert (
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": "club"}).status_code == 200
    )


def test_password_action_rejected_before_area_open(client):
    base, h = _start(client)
    _play_in(client, base, h)
    res = client.post(
        f"{base}/actions", headers=h, json={"type": "password", "target": "homepage_secret", "value": "1004"}
    )
    assert res.status_code == 200 and res.json() == {
        "accepted": False,
        "events": [],
        "post": None,
        "log": None,
    }


def test_healthz_and_cors(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", "https://a.example, https://b.example")
    c = TestClient(create_app())
    assert c.get("/healthz").json() == {"status": "ok"}
    r = c.options(
        "/api/sessions",
        headers={"Origin": "https://b.example", "Access-Control-Request-Method": "POST"},
    )
    assert r.headers["access-control-allow-origin"] == "https://b.example"
    r = c.options(
        "/api/sessions",
        headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"},
    )
    assert "access-control-allow-origin" not in r.headers


def _session(client, base, h):
    sid = base.rsplit("/", 1)[1]
    return client.app.state.sessions.get(sid, h["X-Session-Token"])


def _finish_night(client, base, h):
    """밤 끝까지 시계를 보내고 남은 이벤트를 흘려보낸다."""
    s = _session(client, base, h)
    s.clock.set_time(s.clock.night.end)
    client.app.state.events.poll(s)


def test_quit_before_222_is_interrupted_by_222(client):
    base, h = _start(client)
    _play_in(client, base, h)
    res = client.post(f"{base}/advance", headers=h)
    assert res.status_code == 409 and res.json()["detail"] == "quit_interrupted"
    s = _session(client, base, h)
    assert s.connected and "ev_222" in s.events_running | s.events_done
    assert s.clock.now.strftime("%H:%M") == "02:22"


def test_advance_after_night_end_returns_monologue(client):
    base, h = _start(client)
    _play_in(client, base, h)
    before = client.get(f"{base}/state", headers=h).json()
    _finish_night(client, base, h)
    res = client.post(f"{base}/advance", headers=h)
    assert res.status_code == 200
    body = res.json()
    assert body["state"]["night"] != before["night"]
    assert body["state"]["connected"] is False and body["state"]["screen"] == "modem"
    assert "ev_night_end_1" in _session(client, base, h).events_done
    assert body["monologue"] == ["행운의 편지라니. 고등학교 때 받아본 것 같기도 하고."]
    assert client.post(f"{base}/advance", headers={"X-Session-Token": "bad"}).status_code == 401


def test_advance_walks_every_night_then_409_on_last(client):
    base, h = _start(client)
    _play_in(client, base, h)
    for _ in range(20):
        _finish_night(client, base, h)
        res = client.post(f"{base}/advance", headers=h)
        if res.status_code == 409:
            assert res.json()["detail"] == "last_night"
            return
        assert res.status_code == 200, res.json()
        back = client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": "main_menu"})
        assert back.status_code == 200 and back.json()["accepted"]
    raise AssertionError("마지막 밤에서 409가 나오지 않았다")
