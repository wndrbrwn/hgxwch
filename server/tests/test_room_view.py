"""대화방 인원 표시 (SessionState.room, state_patch {room}). 규칙 11 상태에선 표시가 한 명 많다."""

import pytest
from fastapi.testclient import TestClient

from app.ai import BbsIndex
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import EventRunner, PuzzleJudge, SessionStore
from app.game.tells import TellUnlocker
from app.main import create_app


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


def _in_room(content):
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    s.connect()
    s.move("club")
    s.move("chat_room")
    return s


def test_room_only_in_chat_room(content):
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    s.connect()
    assert s.to_state().room is None
    s.move("club")
    assert s.room_view() is None and s.room_patch() == []
    s.move("chat_room")
    view = s.to_state().room
    assert view is not None and view.room_id == "room3"
    assert view.members == ["철수"] and view.displayed_count == 1


def test_members_follow_joins_and_phantom_adds_one(content):
    s = _in_room(content)
    s.live.room |= {"출근중", "별사탕"}
    view = s.room_view()
    assert view.members == ["철수", "별사탕", "출근중"]  # 플레이어가 맨 앞
    assert view.displayed_count == 3
    s.rule_state.phantom_active = True
    assert s.room_view().displayed_count == 4  # 목록은 그대로, 표시만 +1
    assert len(s.room_view().members) == 3


def test_patch_only_when_changed(content):
    s = _in_room(content)
    (first,) = s.room_patch()
    assert first.patch.room.members == ["철수"]
    assert s.room_patch() == []  # 그대로면 다시 보내지 않는다
    s.live.room.add("출근중")
    (joined,) = s.room_patch()
    assert joined.patch.room.displayed_count == 2
    s.live.room.discard("출근중")
    (left,) = s.room_patch()
    assert left.patch.room.displayed_count == 1
    s.rule_state.phantom_active = True
    (phantom,) = s.room_patch()
    assert phantom.patch.room.displayed_count == 2


def test_returning_from_letter_resends_room(content):
    s = _in_room(content)
    s.room_patch()
    s.move("letter")
    assert s.room_patch() == []
    s.move("chat_room")
    assert len(s.room_patch()) == 1


@pytest.fixture
def client(content):
    app = create_app()
    app.state.content = content
    app.state.sessions = SessionStore(content)
    app.state.events = EventRunner(content)
    app.state.puzzle = PuzzleJudge(content, app.state.events)
    app.state.bbs = BbsIndex(content.bbs)
    app.state.tells = TellUnlocker(content)
    app.state.clock_scale = 0.0
    app.state.events_interval = 0
    return TestClient(app)


def test_http_state_and_move_carry_room(client):
    body = client.post("/api/sessions", json={}).json()
    h = {"X-Session-Token": body["token"]}
    base = f"/api/sessions/{body['session_id']}"
    act = {"type": "signup", "real_name": "김철수", "handle": "철수"}
    assert client.post(f"{base}/actions", headers=h, json=act).status_code == 200
    for screen in ("main_menu", "club"):
        client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": screen})
    assert client.get(f"{base}/state", headers=h).json()["room"] is None
    res = client.post(f"{base}/actions", headers=h, json={"type": "move", "screen": "chat_room"}).json()
    patches = [
        e["patch"]["room"] for e in res["events"] if e["type"] == "state_patch" and "room" in e["patch"]
    ]
    assert patches and patches[-1]["members"][0] == "철수"
    room = client.get(f"{base}/state", headers=h).json()["room"]
    assert room["room_id"] == "room3" and room["displayed_count"] == len(room["members"])
