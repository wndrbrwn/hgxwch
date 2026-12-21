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
    for act, fb in content.fallback.items():
        for npc, topics in fb.by_npc.items():
            for topic, lines in topics.items():
                for line in lines:
                    v = V.check(
                        line, ValidationContext(npc_id=npc, forbidden_terms=tuple(str(n) for n in names))
                    )
                    assert v.ok, (act, npc, topic, line, v)
