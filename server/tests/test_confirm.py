"""떠보는 질문에 시인하는 응답 검사."""

import pytest

from app.ai import RuleValidator
from app.ai.confirm import affirms, is_confirm_bait
from app.ai.validator import ValidationContext


@pytest.mark.parametrize(
    "text",
    [
        "HGXWCH 은하수 누나 맞지?",
        "운영자가 정모 없었다고 쓴 거 맞지?",
        "02:22에 들어오는 거 은하수잖아?",
        "규칙 7 출근중이 썼지?",
        "물고기자리 죽은 거 아니야?",
    ],
)
def test_confirm_bait(text):
    assert is_confirm_bait(text)


@pytest.mark.parametrize("text", ["오늘 춥지?", "HGXWCH가 뭐예요", "은하수 요즘 안 보이네요", "밥 먹었지?"])
def test_not_confirm_bait(text):
    assert not is_confirm_bait(text)


@pytest.mark.parametrize(
    "reply", ["네, 맞아. 화이팅!", "네. 맞아. 정모는 없었어.", "응", "그렇소.", "맞음 ※"]
)
def test_affirms(reply):
    assert affirms(reply)


@pytest.mark.parametrize(
    "reply",
    [
        "네? 무슨 소리예요",
        "안 맞아",
        "그렇지 않소",
        "맞아? 난 모르겠는데",
        "글쎄요. 모르겠어요",
        "어떻게 알아요",
    ],
)
def test_not_affirms(reply):
    assert not affirms(reply)


def test_validator_blocks_affirmation_only_for_bait():
    v = RuleValidator()
    assert (
        v.check("네, 맞아.", ValidationContext(npc_id="britpop", confirm_bait=True)).reason == "confirm_bait"
    )
    assert v.check("네, 맞아.", ValidationContext(npc_id="britpop")).ok


def test_tiktok_is_anachronism():
    assert (
        RuleValidator().check("틱톡 관심 없네용", ValidationContext(npc_id="byeolsatang")).reason
        == "anachronism"
    )
