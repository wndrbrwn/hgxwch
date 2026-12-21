"""누리넷 서버 로그 뷰어: 1997년 12월만 비어 있다."""

import pytest
from fastapi.testclient import TestClient

from app.content import load_content
from app.content.loader import default_content_dir
from app.game import SessionStore
from app.game.server_logs import connections, view_server_logs
from app.main import create_app


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


def _session(content, act: int):
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    while s.act < act:
        s.advance_night()
    return s


def test_closed_before_act3(content):
    s = _session(content, 2)
    assert view_server_logs(content, s, None) == (None, [])
    assert view_server_logs(content, s, "1997-12") == (None, [])
    assert "c_log_gap" not in s.clues


def test_list_shows_only_december_1997_empty(content):
    s = _session(content, 3)
    view, steps = view_server_logs(content, s, None)
    assert steps == [] and view.opened is None
    months = {m.month: m.connections for m in view.months}
    assert next(iter(months)) == "1997-01" and list(months)[-1] == "1999-12"
    assert [m for m, n in months.items() if n == 0] == ["1997-12"]
    assert "c_log_gap" not in s.clues  # 목록만 보고는 단서가 없다


def test_opening_the_gap_gives_clue_once(content):
    s = _session(content, 3)
    view, steps = view_server_logs(content, s, "1997-12")
    assert view.opened == "1997-12"
    assert [x.clue_id for x in steps] == ["c_log_gap"] and "c_log_gap" in s.clues
    assert view_server_logs(content, s, "1997-12")[1] == []


def test_other_month_and_out_of_range(content):
    s = _session(content, 3)
    view, steps = view_server_logs(content, s, "1997-11")
    assert steps == [] and view.opened == "1997-11"
    assert view_server_logs(content, s, "2000-01") == (None, [])


def test_counts_are_stable():
    assert connections("1998-03") == connections("1998-03") > 0
    assert connections("1997-12") == 0


def test_action_endpoint():
    with TestClient(create_app()) as client:
        r = client.post("/api/sessions", json={}).json()
        sid, h = r["session_id"], {"X-Session-Token": r["token"]}
        url = f"/api/sessions/{sid}/actions"
        assert client.post(url, json={"type": "view_server_logs"}, headers=h).json()["accepted"] is False
        bad = client.post(url, json={"type": "view_server_logs", "month": "97-12"}, headers=h)
        assert bad.status_code == 422

        s = client.app.state.sessions.get(sid, r["token"])
        s.signup("김철수", "철수")
        while s.act < 3:
            s.advance_night()
        body = client.post(url, json={"type": "view_server_logs", "month": "1997-12"}, headers=h).json()
        assert body["accepted"] is True and body["server_log"]["opened"] == "1997-12"
        assert {"step": "clue", "clue_id": "c_log_gap"}.items() <= body["events"][0].items()
