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


def test_every_asked_topic_can_be_recognised(content):
    """조건에 쓴 topic_asked 주제는 플레이어의 말에서 실제로 잡힐 수 있어야 한다."""
    from app.game.topics import _TOPICS

    def walk(node):
        if isinstance(node, dict):
            if isinstance(node.get("topic_asked"), dict):
                yield node["topic_asked"]["topic"]
            for v in node.values():
                yield from walk(v)
        elif isinstance(node, list):
            for v in node:
                yield from walk(v)

    conds = [c for m in content.memo for c in (m.when, m.done_when, m.gone_when)]
    conds += [t.unlock_when for t in content.common.tell_clues]
    conds += [e.when for a in content.acts.values() for e in a.events]
    used = {t for c in conds if c is not None for t in walk(c)}
    assert "eunhasu_missing" in used
    assert used <= set(_TOPICS)


@pytest.mark.parametrize(
    ("text", "topic"),
    [
        ("은하수 왜 안 와요?", "eunhasu_missing"),
        ("혹시 은하수님 연락 되세요?", "eunhasu_missing"),
        ("하수 어디 갔어?", "eunhasu_missing"),
        ("은하수 왜 안 와?", "eunhasu_missing"),
        ("은하수 왜 안 오는지 아세요?", "eunhasu_missing"),
        ("은하수 어디 갔어요?", "eunhasu_missing"),
        ("은하수 요즘 안 보이네요", "eunhasu_missing"),
        ("은하수는요?", "eunhasu_missing"),
        ("은하수 무슨 일 있어요?", "eunhasu_missing"),
        ("하수 왜 안 들어와요?", "eunhasu_missing"),
        ("은하수님 왜 안 오세요?", "eunhasu_missing"),
        ("은하수 언제 와요?", "eunhasu_missing"),
        ("은하수 소식 아는 사람?", "eunhasu_missing"),
        ("아저씨 왜 안 와요?", "chulgeun_missing"),
        ("출근중님은요?", "chulgeun_missing"),
        ("출근중 안 보이네", "chulgeun_missing"),
        ("출근중 아저씨 어디 갔어요?", "chulgeun_missing"),
    ],
)
def test_asking_after_someone_is_heard(text, topic):
    from app.game.topics import classify

    assert topic in classify(text)


def test_members_tell_how_to_find_the_writer_but_not_who(content):
    from app.ai.written import unknown_line

    s = new(content)
    npcs = [c for c in content.characters.values() if c.uses_llm and c.id != "eunhasu"]
    asks = ["그럼 어떻게 알아내요?", "규칙 누가 쓴 건지 어떻게 알아요?", "쓴 사람 어떻게 찾아요?"]
    assert all(unknown_line(content, s, c, asks[0]) is None for c in npcs)  # 편지가 오기 전
    s.clues.add("c_letter_v1")
    names = [c.handle for c in content.characters.values()]
    for c in npcs:
        for a in asks:
            line = unknown_line(content, s, c, a)
            assert line in content.smalltalk[c.id]["how_find"]
            assert not any(n in line for n in names)


@pytest.mark.parametrize("night", ["n1", "n2"])
@pytest.mark.parametrize(
    ("npc", "text", "topic"),
    [
        ("sysop", "0000님 ※ 왜 붙여요?", "tell_kome"),
        ("chulgeun", "왜 맨날 필히라고 해요?", "tell_oldword"),
        ("byeolsatang", "아니였어 아니고 아니었어예요", "tell_spelling"),
        ("dawn3am", "왜 분까지 말해요?", "tell_precision"),
    ],
)
def test_owner_answers_when_their_habit_is_pointed_out(content, night, npc, text, topic):
    from app.ai.written import written_line

    s = new(content)
    if night == "n2":
        s.clock.restore("n2", datetime(1999, 12, 28, 23, 30), None)
    line = written_line(content, s, content.characters[npc], text)
    assert line in content.fallback["act1"].by_npc[npc][topic]


def test_homepage_asked_before_byeolsatang_arrives_still_opens(content):
    from app.game.topics import small_talk

    s = new(content)
    s.clock.restore("n2", datetime(1999, 12, 28, 23, 14), None)
    s.topics_asked.add(("sysop", "homepage"))
    EventRunner(content).poll(s)
    assert by_id(content, s)["m2_home"].done
    assert "her_contact" not in small_talk("은하수 홈페이지 주소 아세요?")
