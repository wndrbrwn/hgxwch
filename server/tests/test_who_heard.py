"""누가 무슨 말을 들었나: 남의 귓속말, 연쇄 반응의 말한 사람, 자리 비움, 별명, 되풀이."""

import asyncio
import random
from datetime import timedelta

import pytest

from app.ai import NpcDialogue, RuleValidator
from app.ai.dialogue import drop_repeats
from app.ai.humanizer import Humanizer
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import SessionStore
from app.game.session import ChatLine
from app.llm.fake import FakeProvider


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


@pytest.fixture
def s(content):
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    s.connect()
    s.move("club")
    s.move("chat_room")
    s.clock.set_time(s.clock.night.start + timedelta(minutes=40))
    return s


def make(content, *replies):
    provider = FakeProvider(replies)
    return NpcDialogue(content, provider, RuleValidator()), provider


def say(d, s, channel, to, text):
    async def go():
        return [e async for e in d.reply(s, channel, to, text)]

    return [e for e in asyncio.run(go()) if e.type == "npc_message"]


def user_of(provider, i=-1):
    return provider.calls[i][0][-1].content


def test_other_npcs_do_not_hear_a_whisper(content, s):
    d, p = make(content, "그래용?", "그렇구려.")
    say(d, s, "whisper", "별사탕", "나 사실 대학생 아니야")
    say(d, s, "whisper", "출근중", "계세요")
    assert "대학생" not in user_of(p)


def test_a_whisper_stays_out_of_the_room_even_for_its_listener(content, s):
    d, p = make(content, "그래용?")
    say(d, s, "whisper", "별사탕", "나 사실 대학생 아니야")
    say(d, s, "whisper", "별사탕", "비밀이야")
    assert "대학생" in user_of(p)  # 귓속말끼리는 이어진다
    s.chat_log.append(ChatLine("0000", "조용함"))
    say(d, s, "room", None, "별사탕 뭐해")
    first_room = next(c for c in p.calls if "별사탕 뭐해" in c[0][-1].content)
    assert "대학생" not in first_room[0][-1].content


def test_chain_reply_knows_who_spoke(content, s):
    d, p = make(content, "브릿팝 오빠 커피 마셨어용", "안 마셨는데")
    say(d, s, "room", None, "별사탕 안녕")
    assert len(p.calls) == 2
    assert "<별사탕> 브릿팝 오빠 커피" in user_of(p)
    assert "<철수> 브릿팝 오빠" not in user_of(p)


def test_someone_who_left_the_keyboard_is_skipped(content, s):
    d, p = make(content, "응")
    present = d.present_npcs(s)
    for n in present[1:]:
        s.human.away_until[n.id] = s.clock.now + timedelta(minutes=5)
    assert d.choose_responder(s, "room", None, "다들 뭐해요 오늘 날씨") in (present[0], None)
    away = present[1]
    assert (
        d.choose_responder(s, "room", None, f"{away.handle} 있어?") is away
    )  # 부르면 (대답은 없지만) 그 사람


def test_nicknames_call_the_right_person(content, s):
    d, _ = make(content, "응")
    here = {n.handle for n in d.present_npcs(s)}
    for call, handle in {"시삽님": "0000", "아저씨": "출근중", "브릿 오빠": "브릿팝"}.items():
        if handle in here:
            assert d.choose_responder(s, "room", None, f"{call} 있어요?").handle == handle


def test_drop_repeats():
    own = ["회사에서 잠깐 들어왔소.", "허허."]
    assert drop_repeats("회사에서 잠깐 들어왔소.", own, "안녕") == ""
    assert drop_repeats("회사에서 잠깐 들어왔소. 춥구려.", own, "안녕") == "춥구려."
    assert drop_repeats("허허.", own, "안녕") == "허허."
    assert drop_repeats("오늘 눈 온대요?", [], "오늘 눈 온대요") == ""


def test_repeated_line_is_generated_again(content, s):
    d, p = make(content, "오늘 부스 진짜 추웠어용", "손님은 많았어용")
    s.chat_log.append(ChatLine("별사탕", "오늘 부스 진짜 추웠어용"))
    got = say(d, s, "whisper", "별사탕", "오늘 어땠어")
    assert [e.chunk for e in got] == ["손님은 많았어용"]
    assert "되풀이하지 않는다" in p.calls[-1][0][-1].content


class NeverAnswers(random.Random):
    def random(self):
        return 0.99


def test_first_words_of_the_night_are_always_answered(content, s):
    provider = FakeProvider(["방가방가~", "네"])
    d = NpcDialogue(content, provider, RuleValidator(), humanizer=Humanizer(NeverAnswers()), sleep=_nosleep)
    assert say(d, s, "room", None, "ㅎㅇ")
    assert say(d, s, "room", None, "ㅎㅇ") == []  # 두 번째부터는 씹힐 수 있다


async def _nosleep(_):
    return None


def test_slow_machine_skips_the_chain_reply(content, s):
    now = [0.0]

    class Slow(FakeProvider):
        async def stream(self, *a, **kw):
            now[0] += 20
            async for x in super().stream(*a, **kw):
                yield x

    p = Slow(["브릿팝 오빠 커피 마셨어용", "안 마셨는데"])
    d = NpcDialogue(content, p, RuleValidator(), clock=lambda: now[0])
    assert {e.handle for e in say(d, s, "room", None, "별사탕 안녕")} == {"별사탕"}


@pytest.mark.parametrize(
    ("said", "leaks"),
    [
        ("은하수님 편지 보냈어.", True),
        ("그 편지 하수가 보낸 거임", True),
        ("하수가 편지 보낸 거 아니에용?", False),
        ("하수 편지 안 보냈다던데", False),
        ("하수도 편지 받았어용", False),
    ],
)
def test_nobody_states_who_sent_the_letter(said, leaks):
    from app.ai.confirm import names_the_sender

    assert names_the_sender(said) is leaks


def test_confirm_bait_without_a_question_mark():
    from app.ai.confirm import is_confirm_bait

    assert is_confirm_bait("이거 니가 보낸거지ㅋㅋ")
    assert not is_confirm_bait("오늘 춥지ㅋㅋ")


def test_members_know_what_just_happened(content, s):
    d, p = make(content, "아까 그 쪽지용?")
    say(d, s, "whisper", "별사탕", "뭐해")
    assert "HGXWCH라는 처음 보는 사람" not in p.calls[-1][0][0].content
    s.events_done.add("ev_hgxwch_first_join")
    say(d, s, "whisper", "별사탕", "이 편지 뭐임")
    system = p.calls[-1][0][0].content
    assert "HGXWCH라는 처음 보는 사람" in system and "이틀째 안 보인다" in system


def test_a_lie_is_offered_only_when_the_subject_comes_up(content, s):
    d, p = make(content, "그랬어용?", "그랬어용?", "그렇구려.")
    say(d, s, "whisper", "별사탕", "사진 봤어")
    assert "평소처럼 얘기했어용" not in user_of(p)
    say(d, s, "whisper", "별사탕", "은하수랑 무슨 얘기 했어")
    assert "평소처럼 얘기했어용" in user_of(p)
    say(d, s, "whisper", "출근중", "회사는 어때요")
    assert "Y2K 때문에 바쁘오" in user_of(p)


def test_the_quiet_one_answers_when_spoken_to(content, s):
    """새벽세시는 1~2막에 잠수 중이다. 먼저 말하지 않지만 말을 걸면 대답한다."""
    d, _ = make(content, "...네")
    s.clock.set_time(s.clock.night.start + timedelta(minutes=100))
    assert d.choose_responder(s, "whisper", "새벽세시", "안 주무세요?").id == "dawn3am"
    assert d.choose_responder(s, "room", None, "새벽세시님 계세요?").id == "dawn3am"
    assert "dawn3am" not in {n.id for n in d.present_npcs(s)}
