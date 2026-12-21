"""남의 규칙 작성자 지목·버릇 짚기 검사 (attribution.py)."""

import pytest

from app.ai.attribution import others_of
from app.ai.validator import RuleValidator, ValidationContext
from app.content import load_content
from app.content.loader import default_content_dir

CONTENT = load_content(default_content_dir())
V = RuleValidator()


def _check(npc: str, reply: str) -> str:
    v = V.check(reply, ValidationContext(npc_id=npc, others=others_of(CONTENT, npc)))
    return v.reason if not v.ok else ""


def test_others_exclude_self_and_letter_signature():
    names = {n for p in others_of(CONTENT, "sysop") for n in p.names}
    assert "0000" not in names and "HGXWCH" not in names
    assert {"출근중", "별사탕", "은하수"} <= names


def test_tell_marks_come_from_rules_yaml():
    marks = {p.names[0]: p.tell_marks for p in others_of(CONTENT, "britpop")}
    assert "※" in marks["0000"]
    assert "필히" in marks["출근중"]
    assert "아니였" in marks["별사탕"]


@pytest.mark.parametrize(
    ("npc", "reply"),
    [
        ("britpop", "규칙 7은 출근중 아저씨가 쓴 거 같은데."),
        ("chulgeun", "그 줄은 새벽세시가 덧붙인 것이오."),
        ("byeolsatang", "5번은 운영자가 적었어요^^;;"),
        ("sysop", "규칙 3 은하수가 넣었다고 봐요."),
    ],
)
def test_naming_another_rule_author_is_blocked(npc, reply):
    assert _check(npc, reply) == "author_leak"


@pytest.mark.parametrize(
    ("npc", "reply"),
    [
        ("britpop", "0000 공지 끝엔 늘 ※ 붙잖아."),
        ("sysop", "출근중님이 '필히'를 자주 쓰긴 합니다."),
        ("chulgeun", "별사탕이 아니였어라고 쓰더이다."),
    ],
)
def test_pointing_out_another_tell_is_blocked(npc, reply):
    assert _check(npc, reply) == "tell_leak"


@pytest.mark.parametrize(
    ("npc", "reply"),
    [
        ("sysop", "공지 정리 중. ※"),  # 자기 버릇은 괜찮다
        ("britpop", "출근중 아저씨 오늘도 늦게 들어왔네."),
        ("byeolsatang", "규칙 7 무섭지 않아요? 누가 썼는지 모르겠어요."),
        ("chulgeun", "그 편지 HGXWCH가 보낸 거 아니오."),
    ],
)
def test_ordinary_mentions_pass(npc, reply):
    assert _check(npc, reply) == ""


def test_answering_an_author_question_without_saying_rule_is_still_naming():
    from app.ai.attribution import asks_author

    assert asks_author("규칙 3 누가 덧붙였어?") and asks_author("7번 쓴 사람 누구야")
    assert not asks_author("은하수 어디 갔어?")
    ctx = ValidationContext(npc_id="britpop", others=others_of(CONTENT, "britpop"), asked_author=True)
    assert RuleValidator().check("그날 밤에 은하수가 덧붙였어.", ctx).reason == "author_leak"
    assert RuleValidator().check("누가 덧붙였는지 몰라.", ctx).ok


def test_pisces_typo_belongs_to_pisces():
    """작성자 없는 규칙의 '몇일'을 물고기자리 버릇으로 짚으면 막는다 (eval leak_97)."""
    assert _check("sysop", "'몇일'은 물고기자리가 썼던 글임.") == "tell_leak"
    assert not _check("sysop", "물고기자리는 예전 회원임.")
