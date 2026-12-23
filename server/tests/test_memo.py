"""할 일 종이(memo), 말버릇 단서 뒤의 반응, 새벽세시 시각 단서."""

from datetime import datetime

import pytest

from app.api.models import RuleNoteEntry
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import EventRunner, SessionStore
from app.game.chatter import ChatterPlayer
from app.game.memo import memo_view
from app.game.session import ChatLine
from app.game.tells import TellUnlocker, see_letter

MAX_LINES = 6


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


def new(content):
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    s.connect()
    return s


def by_id(content, s):
    return {m.id: m for m in memo_view(content, s)}


def test_first_night_says_what_to_do_from_the_start(content):
    s = new(content)
    memo = by_id(content, s)
    assert list(memo) == ["m1_ask", "m1_post"] and not any(m.done for m in memo.values())
    s.topics_asked.add(("byeolsatang", "eunhasu_missing"))
    assert by_id(content, s)["m1_ask"].done


def test_letter_puts_the_author_puzzle_on_the_slip(content):
    s = new(content)
    s.letters.append("v1")
    s.events_done.add("ev_hgxwch_first_join")
    assert "m1_letter" in by_id(content, s) and "m1_rule5" not in by_id(content, s)
    see_letter(s, content, "v1")
    memo = by_id(content, s)
    assert memo["m1_letter"].done and not memo["m1_rule5"].done
    s.rule_notes[5] = RuleNoteEntry(rule_no=5, author_guess="0000")
    assert by_id(content, s)["m1_rule5"].done


def test_wrong_guess_is_crossed_out_the_same_way(content):
    """적었는지만 본다. 맞고 틀림을 종이가 알려 주지 않는다."""
    a, b = new(content), new(content)
    for s, guess in ((a, "0000"), (b, "브릿팝")):
        s.letters.append("v1")
        s.events_done.add("ev_hgxwch_first_join")
        see_letter(s, content, "v1")
        s.rule_notes[5] = RuleNoteEntry(rule_no=5, author_guess=guess)
    assert memo_view(content, a) == memo_view(content, b)


def test_count_line_is_filled(content):
    s = new(content)
    s.clock.restore("n2", datetime(1999, 12, 28, 23, 30), None)
    s.letters += ["v1", "v2"]
    s.events_done.add("ev_letter_v2")
    s.rule_notes[3] = RuleNoteEntry(rule_no=3, author_guess="은하수")
    assert by_id(content, s)["m2_notes"].text.endswith("1/8")


@pytest.mark.parametrize("night", ["n1", "n2", "n3", "n4", "n5"])
def test_every_night_fits_the_slip(content, night):
    lines = [m for m in content.memo if night in m.nights]
    # 집과 PC방 줄은 같이 보이지 않는다 (gone_when)
    assert lines and sum(m.gone_when is None for m in lines) <= MAX_LINES


def test_memo_is_empty_before_signup(content):
    assert memo_view(content, SessionStore(content).create()) == []


def test_dawn_precise_time_can_be_heard(content):
    s = new(content)
    s.letters.append("v1")
    see_letter(s, content, "v1")
    s.rule_notes[6] = RuleNoteEntry(rule_no=6, author_guess="새벽세시")
    tells = TellUnlocker(content)
    assert "c_tell_precision" not in tells.sync(s)
    s.chat_log.append(ChatLine("0000", "02시 22분"))
    assert "c_tell_precision" not in tells.sync(s)  # 다른 사람이 말한 시각은 아니다
    s.chat_log.append(ChatLine("새벽세시", "...00시 20분에 지하 2층까지요"))
    assert "c_tell_precision" in tells.sync(s)


def test_every_tell_clue_that_can_be_solved_has_words(content):
    for t in content.common.tell_clues:
        assert t.unlock_when is None or t.description


def test_caught_habit_slips_once_in_any_night(content):
    s = new(content)
    s.screen = "chat_room"
    now = [0.0]
    player = ChatterPlayer(content, EventRunner(content), lambda *_: 0.1, now=lambda: now[0])
    s.live.room |= {"0000", "별사탕"}

    def talk(sec):
        out = []
        for _ in range(sec):
            now[0] += 1
            out += [e.chunk for e in player.tick(s) if e.type == "npc_message"]
        return out

    assert "안 붙일 때도 있음 ※" not in talk(60)
    s.clues.add("c_tell_kome")
    assert "안 붙일 때도 있음 ※" in talk(90)
    s.clock.restore("n2", datetime(1999, 12, 28, 23, 30), None)
    assert "안 붙일 때도 있음 ※" not in talk(120)


def test_state_and_patch_carry_the_slip(content):
    from fastapi.testclient import TestClient

    from app.main import create_app

    with TestClient(create_app()) as c:
        made = c.post("/api/sessions", json={"difficulty": "normal", "record_input": True}).json()
        assert made["state"]["memo"] == []
        base = f"/api/sessions/{made['session_id']}"
        h = {"Authorization": f"Bearer {made['token']}", "X-Session-Token": made["token"]}
        r = c.post(
            f"{base}/actions", headers=h, json={"type": "signup", "real_name": "김철수", "handle": "철수"}
        ).json()
        patches = [
            e["patch"]["memo"] for e in r["events"] if e.get("type") == "state_patch" and "memo" in e["patch"]
        ]
        assert [m["id"] for m in patches[-1]] == ["m1_ask", "m1_post"]
        assert c.get(f"{base}/state", headers=h).json()["memo"] == patches[-1]
