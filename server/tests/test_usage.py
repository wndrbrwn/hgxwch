"""0000의 '이용 현황' 글: 읽는 순간 플레이어의 실제 숫자로 채워진다."""

from datetime import datetime

import pytest
from test_recall import content, enter, game, next_night, run  # noqa: F401
from test_typo import say

from app.ai.rag import BbsIndex, body_at
from app.game import usage
from app.game.persist import dumps, loads
from app.game.recall import Waited
from app.game.session import build_clock

POST = "bbs_a3_f_usage"
LATE = datetime(1999, 12, 31, 1, 30)


def read(content, s, now=LATE):  # noqa: F811
    return usage.fill(s, body_at(content.bbs[POST], now))


def row(text, name):
    return next(x.split(" : ", 1)[1].strip() for x in text.split("\n") if x.startswith(name))


def test_every_blank_is_known(content):  # noqa: F811
    slots = set(usage._SLOT.findall(content.bbs[POST].body))
    assert slots == usage.KEYS
    assert [i for i, p in content.bbs.items() if usage.has_slots(p.body)] == [POST]


def test_the_numbers_are_the_players_own(content, game):  # noqa: F811
    s, _, _ = game
    s.messages_sent = 7
    s.traces.record("n1", 1, deleted_text="사실은 무서워요")
    s.traces.record("n1", 1, deleted_text="아무것도 아니에요")
    say(content, s, "그래도 되요")
    s.read_posts |= {"bbs_a1_y2k", POST}
    s.waited["n1"] = Waited(41, True, False)
    text = read(content, s)
    assert "{" not in text and "무서워" not in text
    assert row(text, "대화명") == s.handle.replace("★", "")
    assert row(text, "이번 주 접속") == "1일"
    assert row(text, "대화방에 보낸 말") == "7줄"
    assert row(text, "쓰다가 지운 말") == "2줄"
    assert row(text, "오타") == "1건"
    assert row(text, "읽은 글") == "2건"
    assert row(text, "02:22 이후 첫 응답") == "41초"


def test_never_answering_leaves_no_record(content, game):  # noqa: F811
    s, _, _ = game
    assert row(read(content, s), "02:22 이후 첫 응답") == "기록 없음"
    s.waited["n1"] = Waited(300, False, False)
    assert row(read(content, s), "02:22 이후 첫 응답") == "기록 없음"


def test_turning_traces_off_hides_what_was_typed(content, game):  # noqa: F811
    s, _, _ = game
    s.traces.enabled = False
    text = read(content, s)
    for name in ("쓰다가 지운 말", "오타", "02:22 이후 첫 응답"):
        assert row(text, name) == "집계 거부"


def test_erased_count_goes_on_past_the_kept_sentences_and_survives_a_save(content, game):  # noqa: F811
    s, _, _ = game
    for i in range(80):
        s.traces.record("n1", 1, deleted_text=f"지운 문장 {i}번")
    assert len(s.traces.deleted) < 80
    back = loads(dumps(s), lambda: build_clock(content))
    assert back.traces.erased == s.traces.erased == 80


def test_the_model_never_sees_the_blank_form(content):  # noqa: F811
    index = BbsIndex(content.bbs)
    assert index.get(POST, LATE) is not None
    assert index.get(POST, LATE, npc_id="sysop") is None


@pytest.mark.parametrize("handle", ["{said}", "★별★"])
def test_a_handle_is_not_read_as_a_blank(content, game, handle):  # noqa: F811
    s, _, _ = game
    s.handle = handle
    assert row(read(content, s), "대화명") == handle.replace("★", "")
