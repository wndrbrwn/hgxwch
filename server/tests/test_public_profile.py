"""프롬프트에 비밀·본명이 들어가지 않는지 (CLAUDE.md 원칙 3). 실제 content 기준."""

import pytest

from app.ai import NpcDialogue, RuleValidator
from app.ai.conditions import CondContext
from app.ai.facts import PublicFacts, assemble
from app.ai.prompt import system_prompt
from app.ai.validator import ValidationContext, given_name_hit
from app.content import load_content
from app.content.loader import default_content_dir
from app.llm.fake import FakeProvider

CONTENT = load_content(default_content_dir())
VOICED = [c for c in CONTENT.characters.values() if c.controlled_by is None]
NAMES = [n for k, n in CONTENT.truth.real_names.items() if k != "player"]
GIVEN = tuple(n[1:] for n in NAMES if len(n) == 3)


@pytest.mark.parametrize("npc", VOICED, ids=lambda c: c.id)
def test_voiced_characters_have_a_clean_public_profile(npc):
    assert npc.public_profile, f"{npc.id}: public_profile이 없으면 프롬프트에 인물 소개가 빠진다"
    assert not any(n in npc.public_profile for n in NAMES)
    assert given_name_hit(npc.public_profile, GIVEN) is None


def test_prompt_uses_public_profile_not_design_notes():
    npc = CONTENT.characters["chulgeun"]
    prompt = system_prompt(npc, PublicFacts([], [], [], frozenset()), clock_hhmm="01:00")
    assert npc.public_profile.split(".")[0] in prompt
    assert "해고" not in prompt


def test_byeolsatang_last_words_stay_hidden_until_act3():
    npc = CONTENT.characters["byeolsatang"]
    early = assemble(CONTENT, npc, CondContext(act=1, clock_hhmm="01:00", trust=80))
    assert not any("대답하는지" in t for t in early.facts)
    assert any("대답하는지" in t for t in early.withheld_texts)
    late = assemble(CONTENT, npc, CondContext(act=3, clock_hhmm="01:00", trust=60))
    assert any("대답하는지" in t for t in late.facts)


def test_fact_texts_reach_the_prompt_with_handles_not_names():
    d = NpcDialogue(CONTENT, FakeProvider([]), RuleValidator())
    out = d._unname("정모에서 상우가 웃으며 말했다. 윤상우의 곡. 상우의 삐삐. 정식으로 묻는다.")
    assert "상우" not in out and out.count("물고기자리") == 3
    assert "정식으로" in out


@pytest.mark.parametrize("reply", ["상우는 행방불명했소.", "미경이 언니 말이야", "상우.", "재석씨 봤어요?"])
def test_given_names_are_blocked(reply):
    ctx = ValidationContext(npc_id="chulgeun", given_names=GIVEN)
    assert RuleValidator().check(reply, ctx).reason == "leak_term"


@pytest.mark.parametrize("reply", ["정식으로 인사드리오.", "지혜로운 말이구려.", "인원 명수만 세지."])
def test_common_words_that_contain_a_given_name_pass(reply):
    ctx = ValidationContext(npc_id="chulgeun", given_names=GIVEN)
    assert RuleValidator().check(reply, ctx).ok


# ----------------------------------------------------------------------------- 사실별 누설 낱말


def _vctx(npc_id: str, act: int, player_text: str, trust: int = 50) -> ValidationContext:
    from app.ai.dialogue import leak_terms_for

    ctx = CondContext(act=act, clock_hhmm="01:00", trust=trust)
    facts = assemble(CONTENT, CONTENT.characters[npc_id], ctx)
    terms = leak_terms_for(facts, player_text)
    return ValidationContext(npc_id=npc_id, public_texts=tuple(facts.facts), leak_terms=terms)


@pytest.mark.parametrize(
    ("npc", "player", "reply"),
    [
        ("chulgeun", "1998년에 무슨 일 있었어요?", "1998년에 해고된 바 있소."),
        ("chulgeun", "회사에서 잘렸지?", "98년 3월에 잘렸소."),  # 숨긴 사실은 되받아 시인해도 누설
        ("sysop", "과외 해봤어요?", "과외는 안 해봤소"),  # never_say 사실은 되받아도 막는다
        ("sysop", "은하수 직업 알아?", "출판사에서 일한다던데."),
        ("byeolsatang", "물고기자리 소식 알아?", "그 사람 카세트 줬다던데"),
        ("britpop", "런던 애인 진짜 있어?", "애인은 없어. 다 지어낸 거야."),
        ("byeolsatang", "은하수가 마지막에 뭐랬어?", "이번엔 대답하는지 보려고 그랬대"),
    ],
)
def test_withheld_fact_terms_are_leaks(npc, player, reply):
    assert RuleValidator().check(reply, _vctx(npc, 1, player)).reason == "leak_term"


@pytest.mark.parametrize(
    ("npc", "player", "reply"),
    [
        ("byeolsatang", "물고기자리가 누구한테 카세트 줬다던데", "카세트? 처음 듣는데요"),  # 되받기
        ("sysop", "카세트 자주 들어요?", "카세트는 요즘 잘 안 듣소"),
        ("eunhasu", "무슨 일 해요?", "출판사에서 교정 봐요."),  # 은하수 자신에게는 공개 사실
        ("byeolsatang", "은하수가 마지막에 뭐랬어?", "이번엔 대답하는지 보려고 그랬대"),  # 3막에 열림
    ],
)
def test_echoed_or_public_terms_pass(npc, player, reply):
    act = 3 if "대답하는지" in reply else 1
    assert RuleValidator().check(reply, _vctx(npc, act, player, trust=60)).ok


def test_leak_terms_reference_real_facts():
    ids = {f.id for f in CONTENT.truth.facts}
    assert CONTENT.leak_terms.terms and set(CONTENT.leak_terms.terms) <= ids


def test_member_lines_list_other_voiced_members_from_public_profile():
    from app.ai.prompt import member_lines

    lines = member_lines(CONTENT.characters, "dawn3am")
    handles = {line.split(":")[0] for line in lines}
    assert "새벽세시" not in handles and "HGXWCH" not in handles
    assert {"별사탕", "0000", "브릿팝", "출근중"} <= handles
    assert any("스티커사진" in line for line in lines)
    assert not any(n in "".join(lines) for n in NAMES)


def test_members_reach_the_system_prompt():
    from app.ai.prompt import member_lines

    npc = CONTENT.characters["dawn3am"]
    members = member_lines(CONTENT.characters, npc.id)
    prompt = system_prompt(npc, PublicFacts([], [], [], frozenset()), clock_hhmm="01:00", members=members)
    assert "[회원들]" in prompt and "별사탕: 오락실 스티커사진" in prompt


def test_prompt_states_the_date_and_days_to_y2k():
    from datetime import date

    npc = CONTENT.characters["sysop"]
    empty = PublicFacts([], [], [], frozenset())
    prompt = system_prompt(npc, empty, clock_hhmm="01:00", today=date(1999, 12, 28))
    assert "1999년 12월 28일 01:00" in prompt and "4일 남짓" in prompt


def test_static_prompt_prefix_does_not_change_with_clock_or_facts():
    """로컬 모델의 프롬프트 캐시가 먹도록 시각·사실은 뒤에 둔다."""
    from datetime import date

    npc = CONTENT.characters["sysop"]
    fa, fb = PublicFacts(["사실 A"], [], [], frozenset()), PublicFacts(["사실 B"], [], [], frozenset())
    a = system_prompt(npc, fa, clock_hhmm="01:00", today=date(1999, 12, 28))
    b = system_prompt(npc, fb, clock_hhmm="02:17", today=date(1999, 12, 29))
    head = a.split("[아는 것]")[0]
    assert b.startswith(head) and "[규칙]" in head and "01:00" not in head
