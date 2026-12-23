"""자리를 비운 사이에 콕 집어 물은 말에는 돌아와서 대답한다."""

import asyncio
from datetime import timedelta

import pytest

from app.ai import NpcDialogue, RuleValidator
from app.ai.humanizer import PERSONAS, Humanizer
from app.ai.returning import Returner
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import SessionStore
from app.game.persist import dumps, loads
from app.llm.fake import FakeProvider


class AlwaysAway:
    """gate가 늘 '자리 비움'으로 떨어지게 하는 무작위."""

    def random(self):
        return 0.0

    def randint(self, a, b):
        return a

    def choice(self, xs):
        return xs[0]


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
    s.clock.set_time(s.clock.night.start + timedelta(minutes=70))
    s.human.greeted_night = "n1"  # 첫인사는 끝났다
    return s


def setup(content, busy=lambda s: False, now=lambda: 0.0):
    human = Humanizer(AlwaysAway())
    d = NpcDialogue(content, FakeProvider([]), RuleValidator(), humanizer=human)
    return d, Returner(content, human, d.present_npcs, busy, now=now)


def say(d, s, channel, to, text):
    async def go():
        return [e.chunk async for e in d.reply(s, channel, to, text) if e.type == "npc_message"]

    return asyncio.run(go())


def ask(d, s, text="요즘 회비 있어요?"):
    d._sleep = lambda sec: asyncio.sleep(0)
    d._first_words = lambda *a: False
    return say(d, s, "whisper", "별사탕", text)


def test_a_question_asked_while_away_is_answered_on_return(content, s):
    t = [100.0]
    d, r = setup(content, now=lambda: t[0])
    assert ask(d, s) == [PERSONAS["byeolsatang"].away[0]]
    assert r.tick(s) == []  # 아직 자리에 없다
    s.clock.set_time(s.clock.now + timedelta(minutes=5))
    (back,) = r.tick(s)
    assert back.channel == "whisper" and back.chunk == PERSONAS["byeolsatang"].back
    assert r.tick(s) == []  # 치는 중
    t[0] += 30
    (answer,) = r.tick(s)
    assert answer.channel == "whisper" and answer.chunk in content.smalltalk["byeolsatang"]["fee"]
    assert r.tick(s) == []  # 한 번만


def test_small_words_are_not_owed(content, s):
    d, _ = setup(content)
    ask(d, s, "그렇군요")
    assert s.human.owed == {}
    ask(d, s, "별사탕님 안녕하세요")  # 인사는 받아 준다
    assert "byeolsatang" in s.human.owed


def test_waits_while_a_scene_is_running_and_forgets_the_next_night(content, s):
    busy = [True]
    d, r = setup(content, lambda s: busy[0])
    ask(d, s)
    s.clock.set_time(s.clock.now + timedelta(minutes=5))
    assert r.tick(s) == [] and s.human.owed
    s.human.owed["byeolsatang"].night = "n0"
    busy[0] = False
    assert r.tick(s) == [] and not s.human.owed


def test_owed_questions_survive_a_restart(content, s):
    d, _ = setup(content)
    ask(d, s)
    again = loads(dumps(s), lambda: SessionStore(content).create().clock)
    assert again.human.owed == s.human.owed
