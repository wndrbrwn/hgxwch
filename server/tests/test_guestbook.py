"""은하수 홈페이지 방명록: 하룻밤에 하나, 다음 02:22에 답글이 달린다."""

from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app.content import load_content
from app.content.loader import default_content_dir
from app.game import SessionStore, guestbook
from app.game.homepage import read_page
from app.game.persist import dumps, loads
from app.game.session import build_clock
from app.main import create_app


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


@pytest.fixture
def s(content):
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    s.connect()
    s.areas.add("homepage_galaxy")
    return at(s, "n2")


def at(s, night):
    """그 밤 첫 시각으로 옮겨 홈페이지를 편다."""
    while s.night != night:
        s.clock.set_time(s.clock.night.end)
        s.advance_night()
    if s.screen == "modem":
        s.connect()
    s.move("homepage")
    return s


def late(s):
    """그 밤 02:30."""
    now = s.clock.now
    s.clock.set_time(datetime(1999, 12, now.day + 1, 2, 30))


def rows(content, s):
    return read_page(content, s, "hp_guestbook").split("<tr>")[2:]


def test_the_reply_comes_after_222_and_corrects_the_word(content, s):
    before = read_page(content, s, "hp_guestbook")
    assert guestbook.sign(s, "  잘 보고 갑니다  또 들러도 되요?ㅋㅋ")
    assert (
        rows(content, s)[0] == "<td>철수</td><td>12/28</td><td>잘 보고 갑니다 또 들러도 되요?ㅋㅋ</td></tr>\n"
    )
    assert "별사탕" in rows(content, s)[1]
    assert s.counters["guest_replied"] == 0
    late(s)
    got = rows(content, s)
    assert got[1] == '<td>은하수</td><td>12/29</td><td>-&gt; "되요"는 "돼요". 고맙습니다.</td></tr>\n'
    assert s.counters["guest_replied"] == 1
    assert len(got) == len(before.split("<tr>")[2:]) + 2


def test_the_one_who_answers_does_not_see_the_sixth_day_word(content, s):
    """같은 쪽에서 은하수는 '몇일'을 고쳐 주었다."""
    assert '"몇일"은 "며칠"' in read_page(content, s, "hp_guestbook")
    assert guestbook.sign(s, "몇일 만에 왔어요")
    late(s)
    assert "틀린 곳이 없습니다." in rows(content, s)[1]


def test_later_replies_go_on(content, s):
    for night, text in (("n2", "안녕하세요"), ("n3", "저 왔어요"), ("n4", "금새 또 왔네요")):
        at(s, night)
        assert guestbook.sign(s, text)
    late(s)
    got = rows(content, s)
    assert '"금새"는 "금세". 고맙습니다.' in got[1]
    assert "이번에도 없습니다." in got[3] and "틀린 곳이 없습니다." in got[5]


@pytest.mark.parametrize("text", ["   ", "제 번호 010-1234-5678이에요", "가" * 61])
def test_refused_lines(content, s, text):
    assert not guestbook.sign(s, text)
    assert s.guestbook == []


def test_once_a_night_and_only_on_the_homepage(content, s):
    assert guestbook.sign(s, "안녕하세요")
    assert not guestbook.sign(s, "하나 더")
    at(s, "n3")
    s.move("main_menu")
    assert not guestbook.sign(s, "안녕하세요")


def test_markup_is_shown_as_written(content, s):
    assert guestbook.sign(s, '<img src=x>"안녕"')
    assert '&lt;img src=x&gt;"안녕"' in rows(content, s)[0]


def test_recording_off_reads_but_does_not_correct(content, s):
    s.traces.enabled = False
    assert guestbook.sign(s, "그래도 되요")
    late(s)
    assert "읽었습니다." in rows(content, s)[1]


@pytest.mark.parametrize(
    ("text", "fix"),
    [
        ("역활을 몰라요", ("역활을", "역할을")),
        ("됬어요", ("됬어요", "됐어요")),
        ("돼요", None),
        ("들를께요", ("들를께요", "들를게요")),
        ("아니였어요", ("아니였어요", "아니었어요")),
        ("오십시요", ("오십시요", "오십시오")),
    ],
)
def test_corrects_the_whole_word(text, fix):
    assert guestbook.corrected(text) == fix


def test_survives_a_restart(content, s):
    guestbook.sign(s, "안녕하세요")
    back = loads(dumps(s), lambda: build_clock(content))
    assert back.guestbook == s.guestbook


def test_api():
    app = create_app()
    with TestClient(app) as client:
        body = client.post("/api/sessions", json={}).json()
        h = {"X-Session-Token": body["token"]}
        base = f"/api/sessions/{body['session_id']}"

        def act(**a):
            return client.post(f"{base}/actions", headers=h, json=a).json()["accepted"]

        act(type="signup", real_name="김철수", handle="철수")
        act(type="move", screen="main_menu")
        assert not act(type="sign_guestbook", text="안녕하세요")
        app.state.sessions.get(body["session_id"], body["token"]).areas.add("homepage_galaxy")
        act(type="move", screen="homepage")
        assert act(type="sign_guestbook", text="안녕하세요")
        r = client.post(
            f"{base}/actions", headers=h, json={"type": "sign_guestbook", "text": "죽고 싶어요"}
        ).json()
        assert not r["accepted"] and "109" in r["events"][0]["text"]
        assert "안녕하세요" in client.get(f"{base}/homepage/hp_guestbook", headers=h).json()["html"]


def test_a_real_cry_for_help_is_never_corrected(content, s):
    assert guestbook.sign(s, "죽고 싶어요. 이제 안되요", answered=False)
    late(s)
    assert "죽고 싶어요" in rows(content, s)[0]
    assert "별사탕" in rows(content, s)[1]
