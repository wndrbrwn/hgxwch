"""말끝 검사: 써 둔 대사는 모두 통과하고, 남의 말투는 한 번 다시 만든다."""

import asyncio

import pytest

from app.ai import NpcDialogue, RuleValidator
from app.ai.style import NUDGES, broken, drop_clock, false_arrival, off_style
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


@pytest.mark.parametrize(
    ("npc", "said", "reply"),
    [
        ("dawn3am", "저랑 친구 해요", "그요"),
        ("dawn3am", "저 대학생이에요", "02시 01분 15초..."),
        ("dawn3am", "장난치는 거죠?", "저는 아직 안 뜯었어요요"),
        ("britpop", "어떻게 생겼어요?", "Oh,"),
        ("sysop", "전화번호 알려주세요", "555-1212※"),
        ("chulgeun", "방금 누구예요", "혹시 신 fresh가 왔소?"),
    ],
)
def test_scraps_from_the_small_model_are_broken(npc, said, reply):
    assert broken(reply, npc, said)


@pytest.mark.parametrize(
    ("npc", "said", "reply"),
    [
        ("dawn3am", "지금 몇 시예요", "02시 22분이요"),
        ("dawn3am", "지금 몇 시예요", "02:22..."),
        ("dawn3am", "추워요", "...네"),
        ("britpop", "뭐해", "whatever."),
        ("eunhasu", "안녕", "응."),
        ("sysop", "팥이에요 슈크림이에요?", "팥임."),
        ("britpop", "겨울 좋아요?", "좋아"),
        ("dawn3am", "추워요?", "...추워요"),
        ("sysop", "winamp 써요?", "winamp 안 씀 ※"),
        ("dawn3am", "왜요", "..."),
    ],
)
def test_short_but_whole_replies_are_not_broken(npc, said, reply):
    assert not broken(reply, npc, said)


def test_no_written_line_is_broken(content):
    pools = [content.smalltalk, *(act.by_npc for act in content.fallback.values())]
    lines = [(npc, line) for p in pools for npc, topics in p.items() for ls in topics.values() for line in ls]
    assert [x for x in lines if "{" not in x[1] and broken(x[1], x[0])] == []


@pytest.mark.parametrize(
    "reply",
    ["은하수가 왔어용^^;;", "02시 03분 05초... 은하수가 왔다.", "하수 방금 들어왔어", "...은하수가 돌아왔어"],
)
def test_nobody_says_eunhasu_is_here_now(reply):
    assert false_arrival(reply)


@pytest.mark.parametrize(
    "reply",
    [
        "하수 어제 새벽에 왔었어용",
        "은하수님 안 왔어요",
        "하수 왔어용?",
        "은하수가 02:22에 들어왔음 ※",
        "하수 보고 싶다",
    ],
)
def test_talk_about_past_visits_is_fine(reply):
    assert not false_arrival(reply)


def test_a_clock_nobody_asked_for_is_dropped():
    assert drop_clock("00:01... 벽 조심할게요", "옆집에서 벽을 두드려요") == "...벽 조심할게요"
    assert drop_clock("02시 03분 05초... 네", "안경 맞췄어요") == "...네"
    assert drop_clock("02시 22분... 그때요", "몇 시였어요?") == "02시 22분... 그때요"
    assert drop_clock("02시 01분에 봤어요", "봤어요?") == "02시 01분에 봤어요"


@pytest.mark.parametrize(
    ("npc", "said", "reply"),
    [
        ("dawn3am", "안경 새로 맞췄어요", "...맞췄어요"),
        ("sysop", "갇힌 적 있어요?", "PC방에서 대화가 시작되지 않았다."),
    ],
)
def test_parroting_and_stage_directions_are_broken(npc, said, reply):
    assert broken(reply, npc, said)


def test_stage_narration_is_broken():
    assert broken("약간 기대를 건너뛰고 대답한다.", "britpop", "뭐라고 했어")


@pytest.mark.parametrize("text", ["별사탕은 아니지만, 이 시기에 눈 이야기를 꺼냈다.", "불 켜버려함."])
def test_novel_style_and_wrong_endings_are_broken(text):
    assert broken(text, "byeolsatang", "밖에 눈 와요?") and broken(text, "sysop", "무서워요")
    assert not broken("나도 무서워함 ※", "sysop", "안녕")


def test_only_one_person_ends_words_her_way_and_never_twice():
    from app.ai.style import broken

    assert broken("저 편지 보내면 좋겠어용 ※", "sysop") and broken("그건 아니에용", "britpop")
    assert not broken("저 편지 보내면 좋겠어용", "byeolsatang")
    assert broken("몇 시면 시작해요용^^;;", "byeolsatang") and broken("겨울이 와서군용", "byeolsatang")
    assert not broken("공지 내용 확인 바람 ※", "sysop") and not broken(
        "그건 네 거 아냐. 비용은 각자", "britpop"
    )
