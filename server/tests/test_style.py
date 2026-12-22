"""말끝 검사: 써 둔 대사는 모두 통과하고, 남의 말투는 한 번 다시 만든다."""

import asyncio

import pytest

from app.ai import NpcDialogue, RuleValidator
from app.ai.style import NUDGES, off_style
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import SessionStore
from app.llm.fake import FakeProvider

# 상대에 따라 말을 높이는 줄 (브릿팝이 출근중에게)
POLITE = {"지하철 타시면 되잖아요"}


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


def _lines(content):
    for fb in content.fallback.values():
        for npc, topics in fb.by_npc.items():
            yield from ((npc, line) for lines in topics.values() for line in lines)
    for npc, topics in content.smalltalk.items():
        yield from ((npc, line) for lines in topics.values() for line in lines)
    yield from ((ln.npc, ln.text) for t in content.chatter for ln in t.lines)


def test_every_written_line_sounds_like_its_speaker(content):
    assert [x for x in _lines(content) if off_style(x[1], x[0]) and x[1] not in POLITE] == []


@pytest.mark.parametrize(
    ("npc", "line"),
    [
        ("sysop", "맞아요."),
        ("sysop", "최근 가입한 사람들이 많다고 본다."),
        ("britpop", "그건 저도 잘 모르겠어요."),
        ("chulgeun", "나도 봤당ㅋㅋ"),
        ("byeolsatang", "그건 모르겠소."),
        ("dawn3am", "...그랬구려"),
    ],
)
def test_someone_elses_ending_is_noticed(npc, line):
    assert off_style(line, npc) and npc in NUDGES


def _say(content, *replies):
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    d = NpcDialogue(content, FakeProvider(list(replies)), RuleValidator())
    return asyncio.run(d.generate(s, content.characters["sysop"], "표 봤는데 좀 이상함", channel="whisper"))


def test_off_style_reply_is_made_again_once(content):
    assert _say(content, "맞아요.", "계산은 맞음.") == ("계산은 맞음.", 2)
    assert _say(content, "맞아요.", "그런가요.") == ("그런가요.", 2)  # 두 번째는 그냥 받는다


def test_off_style_reply_beats_a_fallback_line(content):
    said, tries = _say(content, "맞아요.", "", "")
    assert (said, tries) == ("맞아요.", 3)
