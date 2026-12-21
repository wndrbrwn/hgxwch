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
