"""플레이어가 흘린 말을 회원들이 다음 밤에 먼저 꺼낸다."""

import asyncio
from datetime import datetime

import pytest

from app.ai import NpcDialogue, RuleValidator
from app.ai.humanizer import Humanizer
from app.api.models import NpcMessageEvent
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import EventRunner, SessionStore, recall
from app.game.chatter import ChatterPlayer
from app.game.persist import dumps, loads
from app.game.topics import TopicTracker
from app.llm.fake import FakeProvider


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


class Clock:
    t = 100.0

    def __call__(self):
        return self.t


def enter(s, room, hhmm):
    if s.screen == "modem":
        s.connect()
    s.move("club")
    s.move("chat_room")
    s.live.room = set(room)
    day = s.clock.night.start
    h, m = map(int, hhmm.split(":"))
    s.clock.set_time(datetime(day.year, day.month, day.day + (h < 12), h, m))


@pytest.fixture
def game(content):
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    enter(s, ["별사탕", "0000", "출근중", "브릿팝"], "23:40")
    clock = Clock()
    return s, ChatterPlayer(content, EventRunner(content), lambda n, t: 1.0, now=clock), clock


def next_night(s, room, hhmm):
    s.advance_night()
    enter(s, room, hhmm)


def run(p, s, clock, sec=60):
    out = []
    for _ in range(sec):
        clock.t += 1
        out += p.tick(s)
    return [e for e in out if isinstance(e, NpcMessageEvent)]


def recalled(content, evs):
    lines = {ln.text.replace("{handle}", "철수") for t in content.chatter if t.recalls for ln in t.lines}
    return [(e.handle, e.channel, e.chunk) for e in evs if e.chunk in lines]


@pytest.mark.parametrize(
    ("text", "topic"),
    [
        ("감기 걸렸어요ㅠㅠ", "cold"),
        ("저 콧물이 안 멈춰요", "cold"),
        ("내일 모의고사 있어요", "exam"),
        ("컵라면 먹는 중", "ramen"),
        ("방금 엄마랑 싸웠어요", "fight"),
        ("어제 한숨도 못 잤어요", "sleepless"),
        ("보일러가 고장나서 추워요", "coldroom"),
        ("알바 끝나고 왔어요", "work"),
        ("고양이가 무릎에 있어요", "cat"),
        ("돈이 하나도 없어요", "broke"),
    ],
)
def test_hears_what_the_player_lets_slip(text, topic):
    assert topic in recall.topics_of(text)


@pytest.mark.parametrize(
    "text",
    [
        "감기 걸렸어요?",
        "출근중 아저씨 감기 걸렸대요",
        "친구가 감기 걸렸어요",
        "감기 조심하세요",
        "예전에 고양이 키웠어요",
        "엄마가 병원에 입원해서 돈이 없어요",
        "상우가 돈이 없다고 했어요",
        "라면 먹은 적 없어요",
        "편지 규칙이 이상해요",
        "안녕하세요",
        "문이 열나게 흔들려요",
    ],
)
def test_lets_other_words_pass(text):
    assert recall.topics_of(text) == []


def test_members_ask_the_next_night_once(content, game):
    s, p, clock = game
    TopicTracker(content).hear(s, "room", None, "감기 걸렸어요ㅠ")
    assert recalled(content, run(p, s, clock)) == []  # 그날 밤에는 묻지 않는다
    next_night(s, ["별사탕", "0000", "출근중"], "23:14")
    got = recalled(content, run(p, s, clock))
    assert [g[0] for g in got] == ["별사탕", "0000", "별사탕"] and {g[1] for g in got} == {"room"}
    assert s.recalled == {"cold": "n2"}
    next_night(s, ["별사탕", "0000", "브릿팝"], "23:14")
    assert recalled(content, run(p, s, clock)) == []


def test_only_one_a_night(content, game):
    s, p, clock = game
    for text in ("감기 걸렸어요", "컵라면 먹는 중"):
        TopicTracker(content).hear(s, "room", None, text)
    next_night(s, ["별사탕", "0000"], "23:14")
    run(p, s, clock, 200)
    assert len(s.recalled) == 1
    next_night(s, ["별사탕", "0000"], "23:14")
    run(p, s, clock, 200)
    assert len(s.recalled) == 2


def test_a_whispered_word_never_comes_back_in_the_room(content, game):
    s, p, clock = game
    TopicTracker(content).hear(s, "whisper", "별사탕", "감기 걸렸어요")
    next_night(s, ["별사탕", "0000", "출근중"], "23:14")
    got = recalled(content, run(p, s, clock))
    assert [g[:2] for g in got] == [("별사탕", "whisper")]
    assert not s.chat_log[-1].heard_by("0000")


def test_someone_who_did_not_hear_it_does_not_ask(content, game):
    s, p, clock = game
    TopicTracker(content).hear(s, "whisper", "브릿팝", "감기 걸렸어요")
    next_night(s, ["별사탕", "0000", "출근중"], "23:14")
    assert recalled(content, run(p, s, clock)) == []


def test_nothing_is_kept_when_the_record_is_off(content, game):
    s, _, _ = game
    s.traces.enabled = False
    TopicTracker(content).hear(s, "room", None, "감기 걸렸어요")
    assert s.told == {}


def test_the_words_themselves_are_not_stored_and_survive_a_restart(content, game):
    s, _, _ = game
    TopicTracker(content).hear(s, "room", None, "감기 걸렸어요 콧물이 줄줄")
    raw = dumps(s)
    assert "줄줄" not in raw
    assert loads(raw, SessionStore(content).new_clock).told == s.told


def test_the_missing_member_whispers_on_the_fourth_night(content, game):
    s, p, clock = game
    for text in ("감기 걸렸어요", "컵라면 먹는 중"):
        TopicTracker(content).hear(s, "room", None, text)
    for _ in range(3):
        next_night(s, ["0000"], "01:00")
    got = recalled(content, run(p, s, clock, 200))
    assert [g for g in got if g[0] == "출근중"] == [("출근중", "whisper", "어젯밤에는 기침을 덜 하더구려.")]


def answer(content, s, channel, to, text):
    d = NpcDialogue(content, FakeProvider(["음."]), RuleValidator(), humanizer=Humanizer())
    d._sleep = lambda sec: asyncio.sleep(0)

    async def go():
        return [e.chunk async for e in d.reply(s, channel, to, text) if e.type == "npc_message"]

    return asyncio.run(go())


@pytest.mark.parametrize("text", ["네 다 나았어요", "아직 아파요ㅠ", "그냥 그래요", "ㅇㅇ", "아뇨"])
def test_the_asker_takes_the_answer(content, game, text):
    s, p, clock = game
    TopicTracker(content).hear(s, "room", None, "감기 걸렸어요")
    next_night(s, ["별사탕", "0000"], "23:14")
    run(p, s, clock)
    assert answer(content, s, "room", None, text) == ["귤 먹어용 귤! 두 개씩이용"]
    assert s.awaited is None


@pytest.mark.parametrize(
    "text", ["은하수님은 왜 안 와요?", "죽고 싶어요", "0000님 안녕하세요", "편지 규칙 봤어요"]
)
def test_other_words_are_answered_as_usual(content, game, text):
    s, p, clock = game
    TopicTracker(content).hear(s, "room", None, "감기 걸렸어요")
    next_night(s, ["별사탕", "0000"], "23:14")
    run(p, s, clock)
    assert "귤 먹어용 귤! 두 개씩이용" not in answer(content, s, "room", None, text)


def test_every_topic_can_come_back(content):
    said = {t.recalls for t in content.chatter if t.recalls and not t.again}
    assert said == set(recall.TOPICS)
