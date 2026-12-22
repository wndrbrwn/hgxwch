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


# ---------------------------------------------------------------- 편지 지우기 (규칙 2)


def _http_with_letter():
    from fastapi.testclient import TestClient

    from app.game import EventRunner
    from app.main import create_app

    content = load_content(default_content_dir())
    app = create_app()
    app.state.content = content
    app.state.sessions = SessionStore(content)
    app.state.events = EventRunner(content)
    app.state.clock_scale = 0
    s = app.state.sessions.create()
    s.signup("김철수", "철수")
    s.connect()
    s.letters.append("v1")

    def act(**body):
        res = TestClient(app).post(
            f"/api/sessions/{s.session_id}/actions",
            headers={"X-Session-Token": s.token},
            json={"type": "letter_edit", **body},
        )
        assert res.status_code == 200, res.text
        return res.json()

    return app, s, act


def test_delete_line_strikes_it_and_breaks_rule_2():
    app, s, act = _http_with_letter()
    res = act(version="v1", kind="delete_line", line_no=3)
    assert res["accepted"] and any(e["type"] == "rule_violation" and e["rule_no"] == 2 for e in res["events"])
    patch = next(e["patch"] for e in res["events"] if e["type"] == "state_patch")
    assert patch == {"letters": ["v1"]}  # 바뀐 필드만 온다
    assert [ln.no for ln in build_letter(app.state.content, s, "v1").lines if ln.struck] == [3]
    assert not act(version="v1", kind="delete_line", line_no=3)["accepted"]  # 이미 지운 줄
    assert not act(version="v1", kind="delete_line", line_no=99)["accepted"]
    assert not act(version="v2", kind="delete_letter")["accepted"]  # 받지 않은 편지
    assert len(s.rule_state.violations) == 1


def test_deleted_letter_comes_back_from_the_player():
    from app.game.letters import RETURN_AFTER, returned_letters

    app, s, act = _http_with_letter()
    act(version="v1", kind="delete_line", line_no=1)
    assert act(version="v1", kind="delete_letter")["accepted"]
    assert s.to_state().letters == [] and build_letter(app.state.content, s, "v1") is None
    assert returned_letters(s) == []
    s.tick(RETURN_AFTER.total_seconds() / 60)
    msg, patch = returned_letters(s)
    assert msg.text == "쪽지가 도착했습니다. (보낸 사람: 철수)"
    assert patch.patch.letters == ["v1"]
    assert not any(ln.struck for ln in build_letter(app.state.content, s, "v1").lines)
