"""그룹 채팅 오케스트레이터: 점수 규칙과 한 턴 발화 상한."""

import asyncio

import pytest

from app.ai import NpcDialogue, RuleValidator
from app.ai.group import GroupOrchestrator, chattiness
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import SessionStore
from app.game.session import ChatLine
from app.llm.fake import FakeProvider

P = "손님★"


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


def npcs(content, *ids):
    return [content.characters[i] for i in ids]


def test_chattiness_from_speech_rules(content):
    c = content.characters
    assert chattiness(c["byeolsatang"]) > 0 > chattiness(c["dawn3am"])
    assert chattiness(c["sysop"]) == 0


def test_mention_wins_even_if_just_spoke(content):
    o = GroupOrchestrator()
    log = [
        ChatLine("별사탕", "안녕"),
        ChatLine(P, "네"),
        ChatLine("별사탕", "앨범 봐용"),
        ChatLine(P, "별사탕 님"),
    ]
    t = o.pick_primary(npcs(content, "byeolsatang", "britpop"), "별사탕 님", log, P)
    assert t and t.npc.id == "byeolsatang"


def test_just_spoke_is_penalized(content):
    o = GroupOrchestrator()
    log = [ChatLine("브릿팝", "hi"), ChatLine(P, "음")]
    present = npcs(content, "byeolsatang", "britpop")
    t = o.pick_primary(present, "음", log, P)
    assert t and t.npc.id == "byeolsatang"


def test_nobody_answers_is_allowed_but_not_forever(content):
    o = GroupOrchestrator()
    present = npcs(content, "dawn3am")
    log = [ChatLine("새벽세시", "..."), ChatLine(P, "네"), ChatLine("새벽세시", "...")]
    assert o.pick_primary(present, "ㅎㅎ", [*log, ChatLine(P, "ㅎㅎ")], P) is None
    ignored = [ChatLine(P, "a"), ChatLine(P, "b"), ChatLine(P, "c")]
    assert o.pick_primary(present, "c", ignored, P) is not None


def test_chain_excludes_first_speaker_and_needs_a_hook(content):
    o = GroupOrchestrator()
    present = npcs(content, "byeolsatang", "britpop", "sysop")
    log = [ChatLine(P, "안녕")]
    first = o.pick_primary(present, "별사탕 님 안녕", log, P)
    chain = o.pick_chain(present, first, "브릿팝 님도 왔네용", "별사탕 님 안녕", log)
    assert chain and chain.npc.id == "britpop" and chain.kind == "chain"
    assert o.pick_chain(present, first, "별사탕은 나야용", "별사탕 님 안녕", log) is None


def test_reply_emits_at_most_two_speakers(content):
    store = SessionStore(content)
    s = store.create()
    s.signup("김철수", "손님★")
    s.connect()
    s.move("club")
    s.move("chat_room")
    d = NpcDialogue(
        content, FakeProvider(("브릿팝 님도 왔네용. 반가워용.", "Hi. 나도 반가움ㅋ")), RuleValidator()
    )
    present = npcs(content, "byeolsatang", "britpop", "sysop")
    d.present_npcs = lambda _s, **_kw: present  # type: ignore[method-assign]

    async def run():
        return [e async for e in d.reply(s, "room", None, "별사탕 님 안녕하세요")]

    events = asyncio.run(run())
    speakers = {e.handle for e in events if getattr(e, "chunk", None)}
    assert speakers == {"별사탕", "브릿팝"}
