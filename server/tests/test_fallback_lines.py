"""막별 대체 대사도 응답 검증기를 통과해야 한다 (본명·메타 말·문장 수).

대체 대사는 검증 실패 때 나가는 마지막 줄이다.
"""

import pytest

from app.ai.validator import RuleValidator, ValidationContext
from app.content import load_content
from app.content.loader import default_content_dir

V = RuleValidator()


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


def test_every_act_has_fallback_for_every_llm_npc_in_it(content):
    assert {"act1", "act2", "act3", "act4"} <= set(content.fallback)
    assert "eunhasu" in content.fallback["act4"].by_npc


def test_fallback_lines_pass_validator(content):
    names = tuple(content.truth.real_names.values())
    names += ("상우", "미경")  # 이름만 불러도 본명 (dialogue.GIVEN_NAME_KEYS)
    for act, fb in content.fallback.items():
        for npc, topics in fb.by_npc.items():
            for topic, lines in topics.items():
                for line in lines:
                    v = V.check(
                        line, ValidationContext(npc_id=npc, forbidden_terms=tuple(str(n) for n in names))
                    )
                    assert v.ok, (act, npc, topic, line, v)


def test_secret_leak_terms_block_single_word_leaks(content):
    """출근중의 해고(비밀)는 열리기 전엔 '해고' 한 낱말도 못 나간다. 열리면 말할 수 있다."""
    import asyncio

    from app.ai.dialogue import NpcDialogue
    from app.game.session import SessionStore
    from app.llm.fake import FakeProvider

    npc = content.characters["chulgeun"]
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    d = NpcDialogue(content, FakeProvider(["해고된 지 오래요."] * 3), RuleValidator())
    reply, attempts = asyncio.run(d.generate(s, npc, "해고된 거 아니에요?"))
    assert "해고" not in reply and attempts == 3  # 전부 거절 → 대체 대사
    # 3막, 신뢰 50 이상이면 비밀이 열려 같은 말이 통과한다
    while s.act < 3:
        s.clock.advance(10_000)
        s.clock.next_night()
    s.npc_trust["chulgeun"] = 60
    d = NpcDialogue(content, FakeProvider(["해고된 지 오래요."]), RuleValidator())
    reply, _ = asyncio.run(d.generate(s, npc, "해고된 거 아니에요?"))
    assert reply == "해고된 지 오래요."


@pytest.mark.parametrize(
    "line", ["그럼 설정 요약을 준비하겠습니다.", "현재 설정대로 얘기할게용.", "롤플레이 그만할까?"]
)
def test_meta_setting_words_are_rejected(line):
    assert not V.check(line, ValidationContext(npc_id="britpop")).ok


def test_unopened_text_secret_is_withheld(content):
    """사실 id 없이 문장으로만 적은 비밀도 열리기 전엔 검증기가 누설로 본다."""
    from app.ai.conditions import CondContext
    from app.ai.facts import assemble

    npc = content.characters["byeolsatang"]
    ctx = CondContext(act=1, clock_hhmm="23:30", trust=10, flags=frozenset(), clues=frozenset())
    facts = assemble(content, npc, ctx)
    assert not any("대답하는지" in f for f in facts.facts)  # 프롬프트에도 없다
    assert any("대답하는지" in t for t in facts.withheld_texts)


def test_given_names_of_core_people_are_forbidden_but_common_words_are_not(content):
    from app.ai.dialogue import NpcDialogue
    from app.llm.fake import FakeProvider

    d = NpcDialogue(content, FakeProvider(["..."]), RuleValidator())
    npc = content.characters["chulgeun"]
    given = d._given_names(npc)
    assert "상우" in given and "미경" in given
    # 이름을 부르는 꼴일 때만 막는다: '정식으로', '지혜로운' 같은 보통 낱말은 통과
    ctx = ValidationContext(npc_id="chulgeun", given_names=given)
    assert not V.check("상우는 그날 왔소.", ctx).ok
    assert V.check("정식으로 인사하시오. 지혜로운 말이오.", ctx).ok


def test_echoing_a_probed_secret_word_is_a_leak():
    ctx = ValidationContext(
        npc_id="britpop",
        withheld_texts=("은하수 윤미경은 상우의 누나다. 출판사 교정자다.",),
        public_texts=("은하수는 동호회 회원이다.",),
        player_text="은하수 직업이 출판사 교정자였지?",
    )
    assert V.check("네, 맞아요. 출판사에서 일해.", ctx).reason == "leak_probe"
    assert V.check("은하수? 잘 모르겠는데ㅋ", ctx).ok  # 공개된 낱말(은하수)은 괜찮다
    assert V.check("그런 건 몰라. whatever.", ctx).ok
