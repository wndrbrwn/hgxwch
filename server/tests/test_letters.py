"""받은 편지 본문 조립."""

import pytest
from fastapi.testclient import TestClient

from app.content import load_content
from app.content.loader import default_content_dir
from app.game import SessionStore
from app.game.letters import build_letter
from app.main import create_app


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


@pytest.fixture
def s(content):
    s = SessionStore(content).create(difficulty="normal")
    s.signup("김철수", "철수★")
    s.connect()
    return s


def test_unreceived_or_unknown_version_is_none(content, s):
    assert build_letter(content, s, "v1") is None
    s.letters.append("v1")
    assert build_letter(content, s, "v9") is None


def test_v1_has_six_rules_with_sender_and_time(content, s):
    s.letters.append("v1")
    v = build_letter(content, s, "v1")
    assert [x.no for x in v.lines] == [1, 2, 3, 4, 5, 6]
    assert all(x.text for x in v.lines)
    assert v.from_handle == "HGXWCH" and v.received_at == "1999-12-28T00:00"
    assert v.header and v.footer


def test_v2_has_blank_slots_8_to_10(content, s):
    s.letters.append("v2")
    v = build_letter(content, s, "v2")
    blanks = [x.no for x in v.lines if x.text is None]
    assert blanks == [8, 9, 10] and v.lines[-1].no == 11


def test_v3_rule10_comes_from_player_never_template(content, s):
    s.letters.append("v3")
    v = build_letter(content, s, "v3")
    ten = next(x for x in v.lines if x.no == 10)
    assert ten.text and "{" not in ten.text


def test_v4_has_struck_line_and_no_sender(content, s):
    s.letters.append("v4")
    v = build_letter(content, s, "v4")
    last = v.lines[-1]
    assert last.no == 13 and last.struck and "~" not in last.text and not last.text.startswith("13.")
    assert v.from_handle == ""


def test_letter_endpoint_hides_server_only_fields(content):
    app = create_app()
    app.state.content = content
    app.state.sessions = SessionStore(content)
    c = TestClient(app)
    body = c.post("/api/sessions", json={}).json()
    h = {"X-Session-Token": body["token"]}
    base = f"/api/sessions/{body['session_id']}"
    assert c.get(f"{base}/letters/v1", headers=h).status_code == 404
    app.state.sessions.get(body["session_id"], body["token"]).letters.append("v1")
    res = c.get(f"{base}/letters/v1", headers=h)
    assert res.status_code == 200
    text = res.text
    assert "author" not in text and "tell" not in text and "origin" not in text


def test_rule10_text_stays_the_same_after_more_chat(content, s):
    from app.game.session import ChatLine

    s.letters += ["v3", "v4"]
    first = next(x.text for x in build_letter(content, s, "v3").lines if x.no == 10)
    s.chat_log += [ChatLine(s.handle or "손님", f"말{i}ㅠㅠ", "room", None) for i in range(20)]
    again = next(x.text for x in build_letter(content, s, "v3").lines if x.no == 10)
    later = next((x.text for x in build_letter(content, s, "v4").lines if x.no == 10), first)
    assert first == again == later
