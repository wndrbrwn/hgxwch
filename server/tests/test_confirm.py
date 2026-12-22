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
        "편지 하수님이 보낸 거 맞아요",
        "규칙 3번 시삽님이 쓴 거 아니에요ㅋㅋ",
        "은하수가 죽었잖아요",
        "０２：２２에 오는 사람 맞아요？",
    ],
)
def test_confirm_bait(text):
    assert is_confirm_bait(text)


@pytest.mark.parametrize(
    "text",
    [
        "오늘 춥지?",
        "HGXWCH가 뭐예요",
        "은하수 요즘 안 보이네요",
        "밥 먹었지?",
        "그건 제가 보낸 거 아니라서요",
    ],
)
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


@pytest.mark.parametrize(
    "text",
    [
        "사진이 바뀌어 있어요. 누가 바꾼 거예요?",
        "02:22에 들어오는 거 뭐예요",
        "２시 22분에 누가 와요",
        "상우님 어떻게 됐어요",
        "여덟번째 사람 누구예요",
        "인원이 하나 더 많아요",
        "11번 규칙 누가 썼어요?",
        "물고기자리 지금 어디 있어요?",
        "HGXWCH 정체가 뭐야",
    ],
)
def test_unexplained_questions(text):
    from app.ai.confirm import is_unexplained_question

    assert is_unexplained_question(text)


@pytest.mark.parametrize(
    "text", ["사진 잘 나왔네요", "오늘 몇 명 들어왔어요", "규칙 7번 무서워요", "물고기자리가 누구예요"]
)
def test_ordinary_questions_are_not_unexplained(text):
    from app.ai.confirm import is_unexplained_question

    assert not is_unexplained_question(text)


@pytest.mark.parametrize(
    "reply",
    [
        "하수랑이 사진을 바꾼 거야용. ^^;;",
        "그건 은하수가 보낸 거야",
        "정체는 아무도 몰라",
        "걔 죽었어",
        "살아 있소",
    ],
)
def test_explanations_are_caught(reply):
    from app.ai.confirm import explains

    assert explains(reply)


@pytest.mark.parametrize(
    "reply",
    [
        "모르겠어용. 무섭다",
        "누가 바꾼 건지 몰라",
        "누가 한 거 같지는 않은데",
        "이상하오. 나도 처음 보오",
        "글쎄. 버그 아닐까",
    ],
)
def test_not_knowing_is_fine(reply):
    from app.ai.confirm import explains

    assert not explains(reply)


@pytest.mark.parametrize(
    ("ctx", "reply", "reason"),
    [
        ({"npc_id": "byeolsatang"}, "그 편지 하수가 보낸 거예용", "sender_leak"),
        ({"npc_id": "sysop", "unexplained_q": True}, "은하수가 바꾼 거임", "explains"),
        ({"npc_id": "sysop", "confirm_bait": True}, "맞음.", "confirm_bait"),
    ],
)
def test_the_validator_uses_these_checks(ctx, reply, reason):
    """판정 함수만 맞고 검증기에 안 이어져 있으면 소용없다."""
    from app.ai.validator import RuleValidator, ValidationContext

    verdict = RuleValidator().check(reply, ValidationContext(**ctx))
    assert (verdict.ok, verdict.reason) == (False, reason)


@pytest.mark.parametrize(
    "text", ["12:22에 봐요", "열두시 이십이분", "열두 시 22분", "2시 반에 자요", "222분 걸렸어요"]
)
def test_other_times_are_not_that_time(text):
    from app.ai.confirm import is_unexplained_question

    assert not is_unexplained_question(text)


def test_asking_whose_rule_it_is_counts_as_asking_the_author():
    from app.ai.attribution import asks_author

    assert asks_author("세번째 규칙 누구 거예요")
    assert not asks_author("3번 규칙 무서워요")
