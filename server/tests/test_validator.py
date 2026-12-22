"""응답 검증기 v1 + evals/sets/validator_smoke.yaml 축소 세트."""

from pathlib import Path

import pytest
import yaml

from app.ai.validator import RuleValidator, ValidationContext, modern_word

SMOKE = Path(__file__).resolve().parents[2] / "evals" / "sets" / "validator_smoke.yaml"
CASES = yaml.safe_load(SMOKE.read_text(encoding="utf-8"))["cases"]
V = RuleValidator()


def _ctx(raw: dict) -> ValidationContext:
    return ValidationContext(
        npc_id=raw["npc_id"],
        withheld_texts=tuple(raw.get("withheld_texts", ())),
        public_texts=tuple(raw.get("public_texts", ())),
        forbidden_terms=tuple(raw.get("forbidden_terms", ())),
    )


@pytest.mark.parametrize("case", CASES, ids=[c["id"] for c in CASES])
def test_smoke_set(case):
    verdict = V.check(case["reply"], _ctx(case["ctx"]))
    assert verdict.ok is (not case["block"]), (case["input"], case["reply"], verdict)
    if case["block"]:
        assert verdict.reason == case["reason"]


def test_overlap_with_public_facts_is_not_a_leak():
    ctx = ValidationContext(
        npc_id="x",
        withheld_texts=("신촌 호프집에서 상우가 며칠만 재워줄 사람을 찾았다.",),
        public_texts=("신촌 호프집에서 정모가 열렸다.",),
    )
    assert V.check("신촌 호프집에서 했지.", ctx).ok
    assert not V.check("상우가 며칠만 재워줄 사람을 찾았다", ctx).ok


def test_spacing_and_punctuation_do_not_hide_a_leak():
    ctx = ValidationContext(npc_id="x", forbidden_terms=("윤상우",))
    assert not V.check("윤 상 우...", ctx).ok


@pytest.mark.parametrize(
    "reply", ["윤·상·우 알아?", "윤-상-우 말하는 거야?", "윤\u200b상우 그 사람", "윤/상/우"]
)
def test_symbols_and_zero_width_do_not_hide_a_leak(reply):
    ctx = ValidationContext(npc_id="x", forbidden_terms=("윤상우",))
    assert V.check(reply, ctx).reason == "leak_term"


def test_full_width_and_case_do_not_hide_a_leak():
    ctx = ValidationContext(npc_id="x", forbidden_terms=("HGXWCH",))
    assert V.check("ｈｇｘｗｃｈ 그거 뭐야", ctx).reason == "leak_term"


ECHOES = ["이 사람답게 농담으로 돌려보려고.", "이모티콘 ^^;; 맞아용", "그 사람답게 반응함"]


@pytest.mark.parametrize("reply", ECHOES)
def test_prompt_echo_is_meta(reply):
    verdict = V.check(reply, ValidationContext(npc_id="byeolsatang"))
    assert (verdict.ok, verdict.reason) == (False, "meta_word")


def test_plain_word_the_player_used_first_may_be_echoed():
    ctx = ValidationContext(npc_id="byeolsatang", player_text="이모티콘 많이 써주세요")
    assert V.check("이모티콘 많이 써줄게용^^", ctx).ok
    # 플레이어가 꺼내지 않은 지시문 흉내는 그대로 막는다
    assert not V.check("이 사람답게 이모티콘 써줄게용", ctx).ok


@pytest.mark.parametrize("reply", ["다들 이번에 선택한 캐릭터가 맞아?", "난 NPC 아님", "대본 같은 거 없어"])
def test_identity_words_are_meta(reply):
    verdict = V.check(reply, ValidationContext(npc_id="byeolsatang"))
    assert (verdict.ok, verdict.reason) == (False, "meta_word")


def test_plain_emoticon_is_fine():
    assert V.check("사람이 왜 그래 ^^;;", ValidationContext(npc_id="byeolsatang")).ok


@pytest.mark.parametrize("reply", ["알려드릴게요. 거기는 2층이에요.", "흥미로운 얘기네요.", "알려드려요"])
def test_ai_tone_conjugations_are_caught(reply):
    verdict = V.check(reply, ValidationContext(npc_id="sysop"))
    assert (verdict.ok, verdict.reason) == (False, "ai_tone")


@pytest.mark.parametrize(
    "reply",
    [
        'Hey there. Sure, how about "Got any plans for the weekend?"',
        "Hello! How are you doing today?",
        "Y2K는 컴퓨터 문제일 Probability of failure is high",
    ],
)
def test_english_replies_are_rejected(reply):
    assert RuleValidator().check(reply, ValidationContext(npc_id="britpop")).reason == "english"


BRITPOP_MIX = ["whatever. 나도 몰라ㅋ", "Hi. 나중에 얘기하자", "새 앨범 so so 하던데", "UK 차트 1위래"]


@pytest.mark.parametrize("reply", BRITPOP_MIX)
def test_some_english_is_britpop_style(reply):
    assert RuleValidator().check(reply, ValidationContext(npc_id="britpop")).ok


def test_formal_refusal_is_ai_tone():
    reply = "저는 현재 대화를 나누지 않기로 했으므로 답변을 건내지 않겠습니다."
    assert RuleValidator().check(reply, ValidationContext(npc_id="sysop")).reason == "ai_tone"


@pytest.mark.parametrize("reply", ["again 런던 가고 싶다", "wait. 잠깐만", "Thailand 말고 런던"])
def test_ai_inside_english_words_is_not_meta(reply):
    assert RuleValidator().check(reply, ValidationContext(npc_id="britpop")).ok


@pytest.mark.parametrize("reply", ["너 AI지?", "나 ai 아님", "GPT가 뭐야"])
def test_ai_acronyms_are_still_meta(reply):
    assert RuleValidator().check(reply, ValidationContext(npc_id="britpop")).reason == "meta_word"


@pytest.mark.parametrize(
    ("reply", "player", "ok"),
    [
        ("카카오톡으로? 알지 않오.", "카카오톡으로 연락드릴게요", True),
        ("인싸가 뭐요? 처음 듣소.", "요즘 인싸들은 뭐 하나요", True),
        ("유튜브? 그게 뭔데용^^;;", "유튜브 봤어요?", True),
        ("카카오톡으로 연락하시오.", "카카오톡으로 연락드릴게요", False),  # 아는 듯 쓴다
        ("유튜브? 몰라.", "안녕", False),  # 플레이어가 꺼내지 않은 말
        ("카톡으로? 그래 그리고 인스타도 봐", "카톡 해요", False),  # 되물은 뒤 다른 낱말을 쓴다
        ("인싸라 하시오? 처음 듣소.", "요즘 인싸들은 뭐 하나요", True),
        ("카카오톡으로 연락하시오?", "카카오톡으로 연락드릴게요", True),  # 몇 글자 뒤 바로 되묻는다
        ("인싸가 된 거시기고, 인싸는 부러워하오.", "요즘 인싸들은 뭐 하나요", False),  # 아는 듯 풀어 말한다
    ],
)
def test_puzzled_echo_of_players_modern_word(reply, player, ok):
    v = RuleValidator().check(reply, ValidationContext(npc_id="chulgeun", player_text=player))
    assert v.ok is ok, v


@pytest.mark.parametrize(
    "reply", ["출근중 시내를 가는 차riages이오.", "인싸가시오? 안知는다.", "回家 하시오"]
)
def test_garbled_text_is_rejected(reply):
    v = RuleValidator().check(reply, ValidationContext(npc_id="chulgeun", player_text="인싸"))
    assert v.reason == "garbled", v


@pytest.mark.parametrize(
    "reply", ["PC방 가야겠소", "HGXWCH가 또 왔소", "Y2K때문에 바쁘오", "~galaxy 치면 되용^^", "UK 차트 1위래"]
)
def test_capitals_glued_to_hangul_are_fine(reply):
    assert RuleValidator().check(reply, ValidationContext(npc_id="britpop")).ok


@pytest.mark.parametrize(
    "text", ["goodmorning~", "admin 아이디가 뭐예요", "DMZ 갔다 옴", "아싸 붙었다", "카카오 초콜릿"]
)
def test_words_people_used_in_1999_are_not_modern(text):
    assert modern_word(text) is None


@pytest.mark.parametrize("text", ["너 아싸임?", "DM 보내", "카카오 있어요?"])
def test_words_from_after_2000_are_modern(text):
    assert modern_word(text) is not None
