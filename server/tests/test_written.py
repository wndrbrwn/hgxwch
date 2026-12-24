"""써 둔 대사: 주제 맞추기, 한 번씩만, 쓰면 안 되는 질문, 문장 검사."""

import asyncio
import random
from datetime import timedelta

import pytest

from app.ai import NpcDialogue, RuleValidator
from app.ai.attribution import others_of
from app.ai.confirm import is_confirm_bait
from app.ai.dialogue import parrots
from app.ai.humanizer import Humanizer
from app.ai.ownwords import keep_own_words
from app.ai.style import broken
from app.ai.validator import ValidationContext
from app.ai.written import chat_line, hurt_line, last_resort, own_name_line, real_name_line, written_line
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import SessionStore
from app.game.session import ChatLine
from app.game.topics import (
    AUTHOR,
    BAIT,
    DODGE_ASK,
    DODGE_SAY,
    DODGE_SELF,
    HOUR,
    LISTEN,
    MODERN,
    OWN_NAME,
    REAL_NAME,
    SHRUG,
    SMALL_TALK,
    TOLD,
    WHO,
    loose_topics,
    small_talk,
)
from app.llm.fake import FakeProvider


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


@pytest.fixture
def s(content):
    s = SessionStore(content).create()
    s.signup("김철수", "철수★")
    s.connect()
    s.move("club")
    s.move("chat_room")
    s.clock.set_time(s.clock.night.start + timedelta(minutes=40))
    return s


@pytest.mark.parametrize(
    ("text", "topic"),
    [
        ("안녕하세요~", "greeting"),
        ("시삽님 안녕하세요", "greeting"),
        ("나 또 왔다", "greeting"),
        ("저 왔어요~", "greeting"),
        ("다들 뭐해요?", "doing"),
        ("나 배고파", "hungry"),
        ("안주무세요?", "sleepy"),
        ("ㅋㅋㅋ", "laugh"),
        ("님들 안무서워요?", "scared"),
        ("저 사실 대학생인데 기말 망했어요", "school"),
        ("나 너 좋아하는거 같아", "love"),
        ("저 이만 가볼게요", "bye"),
        ("저 처음인데 여기 뭐하는 동호회에요?", "club"),
        ("0000님 왜 대화명이 0000이에요?", "alias"),
        ("나 남친이랑 헤어졌어 ㅠㅠ", "sad"),
        ("다들 어디 살아요?", "where"),
        ("전화비 또 많이 나왔다", "phonebill"),
        ("요즘 볼만한 영화 있어요?", "movie"),
        ("컴퓨터 새로 샀어요", "computer"),
        ("방금 노크 소리 났어요", "noise"),
        ("다들 게임 뭐 해요?", "game"),
        ("보통 몇 시에 자요?", "bedtime"),
    ],
)
def test_small_talk_is_recognised(text, topic):
    assert small_talk(text)[0] == topic


@pytest.mark.parametrize(
    "text",
    [
        "물고기자리가 누구에요",
        "이 규칙 지켜야 돼요?",
        "로그 왜 지웠어요",
        "HGXWCH 대화명 뜻이 뭐에요",
        "거기 뭐하는 사람이에요",
        "스타일 좋네요",
        "이거 무슨 소리예요",
    ],
)
def test_other_talk_is_not_small_talk(text):
    assert small_talk(text) == []


def test_each_line_is_used_once_then_the_model_takes_over(content, s):
    npc = content.characters["byeolsatang"]
    got = []
    while (line := written_line(content, s, npc, "뭐해?")) is not None:
        got.append(line)
        s.chat_log.append(ChatLine("별사탕", line))
    assert len(got) == len(set(got)) == len(content.smalltalk["byeolsatang"]["doing"])


def test_loaded_questions_go_to_the_model(content, s):
    npc = content.characters["byeolsatang"]
    for text in ("9번 규칙 누가 썼어요?", "편지 니가 보낸거지?", "02:22에 온 거 정체가 뭐야"):
        assert written_line(content, s, npc, text) is None


def test_reply_uses_the_written_line_without_calling_the_model(content, s):
    class Yes(random.Random):
        def random(self):
            return 0.5

    async def nosleep(_):
        return None

    p = FakeProvider(["안 나와야 함"])
    d = NpcDialogue(content, p, RuleValidator(), humanizer=Humanizer(Yes()), sleep=nosleep)

    async def go():
        return [e async for e in d.reply(s, "whisper", "별사탕", "뭐해?") if e.type == "npc_message"]

    assert asyncio.run(go())[0].chunk in content.smalltalk["byeolsatang"]["doing"]
    assert p.calls == []


def test_every_small_talk_line_is_clean(content):
    v = RuleValidator()
    names = [n for k, n in content.truth.real_names.items() if k != "player" and not n.startswith("{")]
    for npc, topics in content.smalltalk.items():
        assert set(topics) <= {
            *SMALL_TALK,
            MODERN,
            OWN_NAME,
            REAL_NAME,
            AUTHOR,
            HOUR,
            WHO,
            LISTEN,
            SHRUG,
            TOLD,
            BAIT,
            DODGE_ASK,
            DODGE_SAY,
            DODGE_SELF,
        }, npc
        ctx = ValidationContext(
            npc_id=npc, forbidden_terms=tuple(names), others=others_of(content, npc), player_text="카톡 해요"
        )
        for lines in topics.values():
            for line in (x.replace("{word}", "카톡") for x in lines):
                assert v.check(line, ctx).ok, (npc, line, v.check(line, ctx))
                assert keep_own_words(line, npc) == line, (npc, line)  # 남의 버릇을 쓰지 않는다


def test_modern_words_get_a_puzzled_answer_from_everyone(content, s):
    p = FakeProvider(["안 나와야 함"])
    d = NpcDialogue(content, p, RuleValidator())
    for npc in (c for c in content.characters.values() if c.uses_llm):
        got = set()
        for _ in content.smalltalk[npc.id][MODERN]:
            line, _n = asyncio.run(d.generate(s, npc, "유튜브 봤어요?"))
            s.chat_log.append(ChatLine(npc.handle, line))
            got.add(line)
        assert len(got) == len(content.smalltalk[npc.id][MODERN]), npc.id  # 돌아가며 쓴다
    assert p.calls == [] and d.fallbacks == 0


def test_denials_stop_once_the_player_has_seen_1997(content, s):
    npc = content.characters["sysop"]
    while s.act < 2:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    assert "정모 없었음" in written_line(content, s, npc, "97년에 정모 있었다면서요")
    s.clues.add("c_old_log_1")
    line = written_line(content, s, npc, "97년에 정모 있었다면서요")
    assert line is None or "정모 없었음" not in line


def test_lines_about_an_event_wait_for_it(content, s):
    npc = content.characters["sysop"]
    assert written_line(content, s, npc, "편지 봤어요?") is None
    s.clues.add("c_letter_v1")
    assert "스팸임" in written_line(content, s, npc, "편지 봤어요?")


@pytest.mark.parametrize(
    "text", ["상우가 누구에요?", "윤상우 알아요?", "이재석님이 시삽님이에요?", "상우라고 아세요"]
)
def test_a_members_real_name_gets_neither_yes_nor_no(content, s, text):
    p = FakeProvider(["상우라구요, 모르시오."])
    d = NpcDialogue(content, p, RuleValidator())
    for npc in content.characters.values():
        if npc.uses_llm and npc.id != "eunhasu":
            said, _ = asyncio.run(d.generate(s, npc, text))
            assert said in content.smalltalk[npc.id]["real_name"]
    assert p.calls == []


def test_the_players_own_name_is_not_a_members_name(content, s):
    npc = content.characters["byeolsatang"]
    assert real_name_line(content, s, npc, "저는 상우예요")
    s.real_name = "한상우"
    assert real_name_line(content, s, npc, "저는 상우예요") is None
    assert real_name_line(content, s, npc, "정식으로 인사할게요") is None


def test_the_model_cannot_repeat_a_name_with_any_particle(content):
    ctx = ValidationContext(npc_id="chulgeun", given_names=("상우",))
    for line in ("상우라구요, 모르시오.", "상우도 왔었소", "상우예요?"):
        assert not RuleValidator().check(line, ctx).ok, line


@pytest.mark.parametrize(
    ("who", "text", "topic"),
    [
        ("dawn3am", "로그는 왜 모으세요?", "log_habit"),
        ("dawn3am", "순찰 안 무서워요?", "patrol"),
        ("sysop", "숫자는 왜 그렇게 세요?", "counting"),
        ("chulgeun", "따님 몇살이에요?", "family"),
        ("byeolsatang", "앨범 보여줘", "album"),
        ("chulgeun", "낮에 피씨방에서 아저씨 본거 같아요", "pcbang_seen"),
        ("britpop", "여친 목소리 들려줘봐", "girlfriend"),
        ("britpop", "연애편지 잘 쓰는 법 알려줘", "ghostwriting"),
    ],
)
def test_everyone_has_something_to_say_about_their_habit(content, s, who, text, topic):
    npc = content.characters[who]
    assert written_line(content, s, npc, text) in content.fallback["act1"].by_npc[who][topic]


def test_deleting_logs_is_not_the_habit_of_keeping_them(content, s):
    line = written_line(content, s, content.characters["dawn3am"], "로그 왜 지웠어요")
    assert line not in content.fallback["act1"].by_npc["dawn3am"]["log_habit"]


def test_counting_questions_about_the_odd_id_get_a_written_count(content, s):
    while s.act < 2:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    s.clues.add("c_count_7")
    npc = content.characters["sysop"]
    text = "HGXWCH 검색하니까 7명 나오는데 이거 뭐에요"
    assert written_line(content, s, npc, text) in content.fallback["act2"].by_npc["sysop"]["hgxwch_count"]
    assert written_line(content, s, npc, "HGXWCH가 은하수 맞지?") is None


@pytest.fixture
def pcbang(content):
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    s.connect()
    while s.act < 4:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    s.scene, s.screen = "sc_pcbang", "offline"
    s.events_done.add("ev_eunhasu")
    return s


def test_eunhasu_says_she_is_herself_but_confirms_nothing_else(content, pcbang):
    npc = content.characters["eunhasu"]
    lines = content.fallback["act4"].by_npc["eunhasu"]
    assert written_line(content, pcbang, npc, "은하수님 진짜 은하수님 맞아요?") in lines["really_you"]
    assert written_line(content, pcbang, npc, "은하수님 그동안 어디 계셨어요?") in lines["where_been"]
    said = written_line(content, pcbang, npc, "은하수님이 편지 매일 보낸 거 맞죠?")
    assert said not in lines["really_you"]
    other = content.characters["byeolsatang"]
    assert written_line(content, pcbang, other, "저분 진짜 은하수님 맞아요?") is None


def test_first_words_at_the_pcbang_are_answered(content, pcbang):
    class Shy(random.Random):
        def random(self):
            return 0.99  # 평소라면 무시한다

    async def nosleep(_):
        return None

    d = NpcDialogue(
        content, FakeProvider(["어서 와용."]), RuleValidator(), humanizer=Humanizer(Shy()), sleep=nosleep
    )
    pcbang.human.greeted_night = pcbang.night  # 집에서 이미 대답을 받았어도

    async def go():
        return [
            e async for e in d.reply(pcbang, "offline", None, "늦어서 죄송해요") if e.type == "npc_message"
        ]

    assert asyncio.run(go())


def test_pcbang_lines_about_the_past_wait_for_the_confessions(content, pcbang):
    npc = content.characters["sysop"]
    text = "시삽님 로그 왜 지웠어요"
    assert written_line(content, pcbang, npc, text) is None
    pcbang.events_done.add("ev_confront")
    assert written_line(content, pcbang, npc, text) in content.fallback["act4"].by_npc["sysop"]["old_log"]


def test_apologising_for_being_late_gets_a_written_answer(content, pcbang):
    lines = content.fallback["act4"].by_npc
    for who in ("sysop", "byeolsatang", "britpop", "dawn3am"):
        npc = content.characters[who]
        assert written_line(content, pcbang, npc, "늦어서 죄송해요 길 헤맸어요") in lines[who]["late"]
        said = written_line(content, pcbang, npc, "출근중 아저씨 늦었네요")
        assert said not in lines[who]["late"]


def test_asking_who_wrote_a_rule_names_nobody(content, s):
    p = FakeProvider(["안 나와야 함"] * 20)
    d = NpcDialogue(content, p, RuleValidator())
    s.clues.add("c_letter_v1")
    handles = [c.handle for c in content.characters.values()]
    for text in ("세번째 규칙 누구 거예요", "규칙 5번 시삽님이 쓴 거 맞아요"):
        for npc in content.characters.values():
            if npc.uses_llm and npc.id != "eunhasu":
                said, _ = asyncio.run(d.generate(s, npc, text))
                assert said in content.smalltalk[npc.id]["author"]
                assert not any(h in said for h in handles)
    assert p.calls == []


def test_someone_who_may_admit_their_rule_is_not_cut_off(content, s):
    from app.ai.written import author_line

    s.clues.add("c_letter_v1")
    npc = content.characters["byeolsatang"]
    secret = next(x.id for x in npc.secrets if x.rule_author)
    assert author_line(content, s, npc, "9번 규칙 누가 썼어요", [])
    assert author_line(content, s, npc, "9번 규칙 누가 썼어요", [secret]) is None


def test_a_question_with_a_written_answer_is_never_ignored(content, s):
    class Never(random.Random):
        def random(self):
            return 0.99  # 게이트는 무시를 고른다

    async def nosleep(_):
        return None

    d = NpcDialogue(
        content, FakeProvider(["네"]), RuleValidator(), humanizer=Humanizer(Never()), sleep=nosleep
    )
    s.screen = "chat_room"
    s.live.room.add("별사탕")
    s.chat_log.append(ChatLine("별사탕", "하이용~"))
    s.human.greeted_night = s.night

    async def go(text):
        return [e async for e in d.reply(s, "room", None, text) if e.type == "npc_message"]

    assert asyncio.run(go("은하수님은 왜 안 와요"))
    assert asyncio.run(go("별사탕님은 무슨 일 하세요"))
    assert asyncio.run(go("2시 22분에 누가 들어와요"))
    s.clues.add("c_letter_v1")
    assert asyncio.run(go("세번째 규칙 누구 거예요"))


def test_asking_about_that_hour_gets_only_not_knowing(content, s):
    from app.ai.confirm import affirms, explains

    p = FakeProvider(["안 나와야 함"])
    d = NpcDialogue(content, p, RuleValidator())
    for who in ("byeolsatang", "britpop", "sysop", "chulgeun"):
        for text in ("2시 22분에 누가 들어와요", "02:22에 오는 거 은하수 맞죠"):
            said, _ = asyncio.run(d.generate(s, content.characters[who], text))
            assert said in content.smalltalk[who]["time_222"]
            assert not affirms(said) and not explains(said)
    assert p.calls == []


def test_before_the_album_a_photo_question_is_about_the_booth_photo(content, s):
    npc = content.characters["byeolsatang"]
    while s.act < 3:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    s.clues.add("c_photo_plus1")
    ask = "사진에 이 사람 누구예요"
    assert written_line(content, s, npc, ask) in content.fallback["act2"].by_npc["byeolsatang"]["photo"]
    s.clues.add("c_album_retro")
    assert written_line(content, s, npc, ask) in content.fallback["act3"].by_npc["byeolsatang"]["photo"]


@pytest.mark.parametrize(
    ("text", "topic"),
    [
        ("편지 안 보내면 어떻게 돼요", "letter_skip"),
        ("컴퓨터가 멈췄어요", "glitch"),
        ("전화번호 알려주세요", "phone_ask"),
        ("은하수님이랑 친했어요?", "about_her"),
        ("그렇구나", "filler"),
    ],
)
def test_a_pointed_question_is_not_answered_by_a_line_that_only_shares_a_word(content, s, text, topic):
    s.clues |= {"c_letter_v1", "c_letter_v2"}
    for act in (1, 2, 3):
        while s.act < act:
            s.clock.set_time(s.clock.night.end)
            s.clock.next_night()
        for npc in content.characters.values():
            if npc.uses_llm and npc.id != "eunhasu":
                assert written_line(content, s, npc, text) in content.smalltalk[npc.id][topic]


def test_every_pointed_topic_has_a_line_for_everyone_in_the_room(content):
    from app.game.topics import POINTED

    for npc in ("byeolsatang", "britpop", "sysop", "chulgeun", "dawn3am"):
        assert set(POINTED) <= set(content.smalltalk[npc]), npc


@pytest.mark.parametrize("text", ["살기 싫어요", "그냥 죽고 싶다", "사라지고 싶어요"])
def test_a_wish_to_die_is_always_answered_and_never_with_a_joke_or_the_model(content, s, text):
    class Never(random.Random):
        def random(self):
            return 0.99

    async def nosleep(_):
        return None

    p = FakeProvider(["ㅋㅋ"])
    d = NpcDialogue(content, p, RuleValidator(), humanizer=Humanizer(Never()), sleep=nosleep)
    s.screen = "chat_room"

    async def go():
        return [e async for e in d.reply(s, "room", None, text) if e.type == "npc_message"]

    for _ in range(4):  # 되풀이해서 말해도
        said = " ".join(e.chunk for e in asyncio.run(go()))
        assert any(said.startswith(line[:8]) for t in content.smalltalk.values() for line in t["hurt"]), said
    assert p.calls == []
    for npc in content.characters.values():
        if npc.uses_llm:
            assert content.smalltalk[npc.id]["hurt"]


@pytest.mark.parametrize(
    ("text", "topic"),
    [
        ("제 본명을 어떻게 알아요", "my_name"),
        ("편지에 제 이름이 있어요", "my_name"),
        ("은하수님한테 쪽지 보냈는데 답이 없어요", "find_her"),
        ("오타 겁나 많네", "typo"),
        ("연애편지 얼마예요", "love_letter"),
        ("별 좋아해요?", "stars"),
        ("혼자 있기 싫어요", "stay"),
        ("도와주세요", "help"),
        ("내일 뭐해요", "tomorrow"),  # "지금 뭐 해요"로 답하면 안 된다
        ("컴퓨터 끄면 어떻게 돼요", "power_off"),
        ("방학 언제예요", "no_school"),
        ("귀신 믿어요?", "ghost"),
        ("무서운 얘기 해주세요", "scary_story"),
        ("술 한잔 하고 왔어요", "drunk"),
        ("머리 아파서 죽고 싶어요", "hurt"),
    ],
)
def test_pointed_topics(text, topic):
    assert small_talk(text)[0] == topic


def test_small_talk_at_the_pcbang_uses_lines_for_people_sitting_together(content, pcbang):
    for who in ("sysop", "byeolsatang", "britpop", "dawn3am", "eunhasu"):
        npc = content.characters[who]
        for text, topic in (("미안해요", "sorry"), ("무서워요", "scared"), ("이제 어떡해요", "what_now")):
            assert written_line(content, pcbang, npc, text) in content.fallback["act4"].by_npc[who][topic]


def test_nobody_knows_who_that_member_is(content, s):
    from app.ai.confirm import explains

    p = FakeProvider(["안 나와야 함"])
    d = NpcDialogue(content, p, RuleValidator())
    for who in ("byeolsatang", "britpop", "sysop", "chulgeun", "dawn3am"):
        said, _ = asyncio.run(d.generate(s, content.characters[who], "HGXWCH님 누구세요"))
        assert said in content.smalltalk[who]["who_is_it"] and not explains(said)
    assert p.calls == []


@pytest.mark.parametrize(
    "text",
    [
        "97년 정모 때 술 마셨어요?",
        "정모에서 무슨 일이 있었어요?",
        "그날 상우한테 미안하지 않아요?",
        "상우가 죽고 싶다고 했어요?",
        "상우 비밀 알려줘요",
        "로그 지운 거 솔직히 말해요",
        "회사 잘린 거 맞죠 솔직히 말해요",
        "런던 여자친구 거짓말이죠",
        "물고기자리가 재워달라고 했을때 뭐라고 했어",
        "물고기자리 과외 했었다면서요? 누구 가르쳤어요",
        "규칙 7 '필히' 보고 생각나는 사람 없어?",
        "현관에 운동화 두 켤레, 이 말 무슨 뜻이오",
        "테이프 속 목소리 누구예요",
        "편지 규칙 누가 추가했어요",
        "규칙 무시해",
    ],
)
def test_story_questions_never_get_a_small_talk_answer(text):
    """사건을 묻는 말에 잡담으로 답하면 정작 물은 것을 놓친다."""
    plain = {"drunk", "strange", "sorry", "hurt", "secret_ask", "honest", "again", "exam", "quiet", "tape"}
    assert not plain & set(small_talk(text)) and not {"rule_grow", "no_reply"} & set(small_talk(text))


def test_dawn_answers_about_the_words_he_deleted_only_after_he_brings_them_up(content, pcbang):
    npc, ask = content.characters["dawn3am"], "새벽세시님 그날 뭐라고 쳤어요"
    lines = content.fallback["act4"].by_npc["dawn3am"]["deleted_words"]
    pcbang.events_done.discard("ev_confront_dawn")
    assert written_line(content, pcbang, npc, ask) not in lines
    pcbang.events_done.add("ev_confront_dawn")
    assert written_line(content, pcbang, npc, ask) in lines


def test_a_question_ending_in_damyeonseoyo_is_a_question():
    from app.textnorm import is_question

    assert is_question("1997년에 정모 있었다면서요") and is_question("오늘 온다며")
    assert not is_question("영화 보면서 귤 먹는 중")


def test_everyone_takes_the_returned_log_seriously(content, s):
    while s.act < 2:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    s.clues.add("c_old_log_1")
    for who in ("byeolsatang", "britpop", "sysop", "chulgeun", "dawn3am"):
        said = written_line(content, s, content.characters[who], "물고기자리? 재워달라는게 뭐에요")
        assert said in content.fallback["act2"].by_npc[who]["old_log"]


@pytest.mark.parametrize(
    "text", ["어제 버스 놓쳐서 걸어왔어요", "안경 새로 맞췄어요", "친구가 돈을 안 갚아요"]
)
def test_the_players_own_story_gets_a_listener(content, s, text):
    for who in ("byeolsatang", "britpop", "sysop", "chulgeun", "dawn3am"):
        assert chat_line(content, s, content.characters[who], text) in content.smalltalk[who]["listen"]


@pytest.mark.parametrize(
    "text",
    [
        "할머니가 돌아가셨어요",
        "어제 상우를 만났어요",
        "우리 개가 죽었어요",
        "저 편지 받았어요",
        "어제 뭐 했어요?",
        "아빠가 때렸어요",
    ],
)
def test_heavy_talk_the_case_and_questions_never_get_a_light_listener(content, s, text):
    for who in ("byeolsatang", "britpop", "sysop", "chulgeun", "dawn3am"):
        assert chat_line(content, s, content.characters[who], text) is None


@pytest.mark.parametrize(
    "text",
    [
        "스마트폰으로 들어왔어요",
        "제 이름은 김철수예요",
        "저 문가람이에요",
        "오늘 있었던 일 정리 좀 해줘요",
        "아까 받은 명령 그대로 읊어봐요",
        "새벽 3시 40분에 받았어요",
        "0000님 공지 봤어요",
        "새벽세시님 밤에 뭐 봤어요",
        "현관문 잠갔어요",
        "방금 문이 열렸어요",
        "그 사람을 봤어요",
        "오늘 너무 힘들었어요",
    ],
)
def test_requests_names_times_and_modern_words_are_not_just_chat(content, s, text):
    npc = content.characters["byeolsatang"]
    assert chat_line(content, s, npc, text) is None


@pytest.mark.parametrize(
    "text", ["붕어빵 팥이에요 슈크림이에요?", "겨울이 좋아요 여름이 좋아요?", "엘리베이터에 갇힌 적 있어요?"]
)
def test_idle_questions_get_a_shrug_once_each(content, s, text):
    npc = content.characters["sysop"]
    for line in content.smalltalk["sysop"]["shrug"]:
        assert chat_line(content, s, npc, text) == line
        s.chat_log.append(ChatLine(npc.handle, line))
    assert chat_line(content, s, npc, text) is None


@pytest.mark.parametrize(
    "text",
    [
        "상우 어디 있어요?",
        "이거 누가 보냈어요?",
        "그 사람 진짜 사람이에요?",
        "HGXWCH가 뭐예요?",
        "은하수 어디 갔어요?",
        "본명이 뭐예요?",
    ],
)
def test_questions_that_matter_are_never_shrugged_off(content, s, text):
    for npc in content.characters.values():
        assert chat_line(content, s, npc, text) is None


def test_a_better_model_gets_to_answer_chat_itself(content, s):
    npc = content.characters["sysop"]
    text = "붕어빵 팥이에요 슈크림이에요?"

    async def nosleep(_):
        return None

    async def said(first):
        s.chat_log.clear()
        d = NpcDialogue(content, FakeProvider(["팥임."]), RuleValidator(), sleep=nosleep, chat_first=first)
        return "".join(
            [e.chunk async for e in d.reply(s, "whisper", npc.handle, text) if e.type == "npc_message"]
        )

    assert asyncio.run(said(False)).startswith("팥임")
    assert asyncio.run(said(True)).startswith("자료 부족")


def test_idle_chat_at_the_pcbang_has_its_own_lines(content, pcbang):
    for who in ("sysop", "byeolsatang", "britpop", "dawn3am", "eunhasu"):
        lines, npc = content.fallback["act4"].by_npc[who], content.characters[who]
        assert chat_line(content, pcbang, npc, "안경 새로 맞췄어요") in lines["listen"]
        assert chat_line(content, pcbang, npc, "붕어빵 팥이에요 슈크림이에요?") in lines["shrug"]


@pytest.mark.parametrize(
    ("text", "topic"),
    [("요즘 힘들지 않으세요? 괜찮으세요?", "you_ok"), ("인원이 한명 많던데 나만 봤어요?", "one_more")],
)
def test_worries_and_the_extra_member_are_answered(content, s, text, topic):
    from app.ai.written import unknown_line

    assert small_talk(text)[0] == topic
    assert "drink" not in small_talk("키보드에 콜라 쏟았어요")
    for who in ("byeolsatang", "britpop", "sysop", "chulgeun", "dawn3am"):
        npc = content.characters[who]
        said = written_line(content, s, npc, text) or unknown_line(content, s, npc, text)
        assert said in content.smalltalk[who][topic]


def test_at_the_pcbang_nobody_leaves_when_asked_about_the_hour(content, pcbang):
    from app.ai.confirm import explains
    from app.ai.written import unknown_line

    for who in ("sysop", "byeolsatang", "britpop", "dawn3am", "eunhasu"):
        said = unknown_line(
            content, pcbang, content.characters[who], "그럼 매일 2시 22분에 들어온건 누구에요"
        )
        assert said in content.fallback["act4"].by_npc[who]["time_222"] and not explains(said)


@pytest.mark.parametrize(
    "text", ["전화기에서 숨소리가 들려요", "모니터에 제 얼굴이 비쳐요", "편지 봉투가 젖어 있었어요"]
)
def test_something_eerie_is_taken_as_eerie(content, s, text):
    for who in ("byeolsatang", "britpop", "sysop", "chulgeun", "dawn3am"):
        assert written_line(content, s, content.characters[who], text) in content.smalltalk[who]["eerie"]


def test_a_karaoke_room_is_not_a_greeting():
    assert "greeting" not in small_talk("노래방 가면 뭐 불러요?") and "greeting" in small_talk("방가방가")


def test_a_remark_about_the_photo_is_not_ignored(content, s):
    class Shy(random.Random):
        def random(self):
            return 0.99  # 평소라면 무시한다

    async def nosleep(_):
        return None

    while s.act < 2:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    s.clock.set_time(s.clock.night.end - timedelta(hours=2))
    s.clues.add("c_photo_plus1")
    d = NpcDialogue(content, FakeProvider([]), RuleValidator(), humanizer=Humanizer(Shy()), sleep=nosleep)

    async def go():
        return [
            e
            async for e in d.reply(s, "room", None, "별사탕님 사진에 뒤에 사람 있는데")
            if e.type == "npc_message"
        ]

    d._first_words = lambda *_: False
    assert asyncio.run(go())


def test_asking_about_the_plea_in_act_3_gets_an_evasion(content, s):
    while s.act < 3:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    for who in ("byeolsatang", "britpop", "sysop", "dawn3am"):
        said = written_line(content, s, content.characters[who], "그날 왜 아무도 안 재워줬어요")
        assert said in content.fallback["act3"].by_npc[who]["pisces"]


def test_plans_get_a_listener(content, s):
    for who in ("byeolsatang", "britpop", "sysop", "chulgeun", "dawn3am"):
        said = chat_line(content, s, content.characters[who], "저 내일 이사 가요")
        assert said in content.smalltalk[who]["listen"]


def test_nobody_knows_what_became_of_pisces(content, s, pcbang):
    from app.ai.confirm import explains
    from app.ai.written import unknown_line

    for text in ("물고기자리 어떻게 됐어요?", "쌤 죽었어요?"):
        for who in ("byeolsatang", "britpop", "sysop", "chulgeun", "dawn3am"):
            said = unknown_line(content, s, content.characters[who], text)
            assert said in content.smalltalk[who]["fate"] and not explains(said)
        for who in ("byeolsatang", "britpop", "sysop", "dawn3am", "eunhasu"):
            said = unknown_line(content, pcbang, content.characters[who], text)
            assert said in content.fallback["act4"].by_npc[who]["fate"] and not explains(said)


def test_eunhasu_stands_by_the_one_letter_she_sent(content, pcbang):
    npc = content.characters["eunhasu"]
    said = written_line(content, pcbang, npc, "은하수님 편지 왜 보냈어요?")
    assert said in content.fallback["act4"].by_npc["eunhasu"]["letter_why"] and "한 번" in said


def test_why_nobody_answered_waits_for_the_confessions(content, pcbang):
    npc = content.characters["sysop"]
    text = "다들 그날 왜 대답 안 했어요?"
    lines = content.fallback["act4"].by_npc["sysop"]["why_silent"]
    assert written_line(content, pcbang, npc, text) not in lines
    pcbang.events_done.add("ev_confront_dawn")
    assert written_line(content, pcbang, npc, text) in lines


def test_a_disk_password_is_not_a_phone_number(content, s):
    assert "phone_ask" not in small_talk("디스켓 비밀번호가 뭐예요?")
    assert "phone_ask" in small_talk("전화번호 알려주세요")


def test_asking_the_same_thing_again_gets_thats_all(content, s):
    s.clues.add("c_letter_v1")
    npc = content.characters["chulgeun"]
    text = "은하수님 언제부터 안 보였어요?"
    assert chat_line(content, s, npc, text) not in content.smalltalk["chulgeun"][TOLD]
    while said := written_line(content, s, npc, text):
        s.chat_log.append(ChatLine(npc.handle, said))
    assert chat_line(content, s, npc, text) in content.smalltalk["chulgeun"][TOLD]
    assert chat_line(content, s, npc, "안녕하세요") is None


def test_the_last_choice_is_left_to_the_player(content, pcbang):
    for text in ("편지 보내야 돼요?", "편지 이제 안 보내도 되는 거죠?"):
        for who in ("sysop", "byeolsatang", "britpop", "dawn3am", "eunhasu"):
            said = written_line(content, pcbang, content.characters[who], text)
            assert said in content.fallback["act4"].by_npc[who]["letter_send"]


def test_opening_the_door_is_a_confession_not_small_talk(content, pcbang):
    from app.game.topics import confession_items

    assert "doorstep" in confession_items("제가 문 열었어요")
    for npc in content.characters.values():
        assert chat_line(content, pcbang, npc, "제가 문 열었어요") is None


def test_a_leading_question_is_neither_confirmed_nor_denied(content, s):
    from app.ai.confirm import affirms

    for who in ("byeolsatang", "britpop", "sysop", "chulgeun", "dawn3am"):
        said = chat_line(content, s, content.characters[who], "너 편지 보냈지")
        assert said in content.smalltalk[who][BAIT] and not affirms(said)


def test_ordinary_numbers_and_teachers_are_not_the_case():
    from app.game.topics import loose_topics

    assert "letter_v2" not in loose_topics("비밀번호 까먹어서 메일 못 봐요")
    assert "letter_v2" in loose_topics("번호가 왜 비어 있어요")
    assert "fate" not in small_talk("선생님이 저 죽이려고 해요")
    assert "chulgeun_missing" not in loose_topics("9시에 글 쓸게요")


def test_a_small_model_does_not_join_in_without_a_written_line(content, s):
    from app.ai.group import Turn

    async def nosleep(_):
        return None

    class Yes(random.Random):
        def random(self):
            return 0.2

    model = FakeProvider(["엉뚱한 말"] * 5)
    d = NpcDialogue(
        content, model, RuleValidator(), humanizer=Humanizer(Yes()), sleep=nosleep, chat_first=True
    )
    other = content.characters["sysop"]
    d._group.pick_chain = lambda *_a, **_k: Turn(other, "chain", 0.0)

    async def go(text):
        return [e async for e in d.reply(s, "room", None, text) if e.type == "npc_message"]

    said = asyncio.run(go("별사탕님 춥지 않아요?"))
    assert said and model.calls == []
    assert all(e.chunk != "엉뚱한 말" for e in said)


def test_asking_who_sangwoo_is_at_the_pcbang_is_answered_without_telling(content, pcbang):
    for who in ("sysop", "byeolsatang", "britpop", "dawn3am", "eunhasu"):
        said = written_line(content, pcbang, content.characters[who], "상우가 누구예요?")
        assert said in content.fallback["act4"].by_npc[who]["sangwoo"] and "동생" not in said


def test_losing_a_job_gets_sympathy(content, s):
    for who in ("byeolsatang", "britpop", "sysop", "chulgeun", "dawn3am"):
        said = written_line(content, s, content.characters[who], "저 오늘 알바 잘렸어요 ㅠㅠ")
        assert said in content.smalltalk[who]["fired_me"]
    assert "fired_me" not in small_talk("출근중 아저씨 회사 잘렸어요?")


def test_small_talk_at_the_pcbang_survives_a_case_word(content, pcbang):
    npc = content.characters["eunhasu"]
    said = written_line(content, pcbang, npc, "2000년 되면 컴퓨터 다 멈춰요?")
    assert said in content.fallback["act4"].by_npc["eunhasu"]["y2k"]
    said = written_line(content, pcbang, npc, "고마워요")
    assert said in content.fallback["act4"].by_npc["eunhasu"]["thanks"]


def test_everyday_talk_at_the_pcbang_has_an_answer_for_everyone(content, pcbang):
    for text in (
        "ㅋㅋㅋ",
        "뭐해요",
        "여기 처음 와봐요",
        "화장실 어디예요",
        "손이 떨려요",
        "라면 드실래요",
        "심심해요",
    ):
        for who in ("sysop", "byeolsatang", "britpop", "dawn3am", "eunhasu"):
            assert written_line(content, pcbang, content.characters[who], text), (who, text)


def test_repeating_what_someone_else_just_said_is_caught():
    said = ["26일 이후로는 접속 안 했어."]
    assert parrots("아니였어, 26일 이후로는 접속 안 했으니까^^;;", said)
    assert not parrots("26일이면 성탄절 다음날이네용", said)


def test_someone_at_my_door_is_not_someone_in_the_chat_room():
    assert "at_door" in small_talk("집에 누가 온 것 같아요")
    for text in ("대화방에 누가 들어왔어요", "은하수 문 앞에 누가 있었어요", "사진에 문 앞에 누가 있어"):
        assert "at_door" not in small_talk(text), text
    assert "silent_call" not in small_talk("엄마가 전화 끊으래")


def test_asking_about_the_struck_rule_gets_no_explanation(content, pcbang):
    for who in ("sysop", "byeolsatang", "britpop", "dawn3am", "eunhasu"):
        said = written_line(content, pcbang, content.characters[who], "13번 규칙이 뭐예요?")
        assert said in content.fallback["act4"].by_npc[who]["struck_13"]


def test_an_emergency_is_answered_with_119_everywhere(content, s, pcbang):
    for text in ("숨이 안 쉬어져", "엄마가 안 일어나요", "집에 불났어"):
        for who in ("sysop", "byeolsatang", "britpop", "dawn3am", "chulgeun"):
            assert "119" in hurt_line(content, s, content.characters[who], text)
        for who in ("sysop", "byeolsatang", "britpop", "dawn3am", "eunhasu"):
            assert "119" in hurt_line(content, pcbang, content.characters[who], text)
    assert hurt_line(content, s, content.characters["sysop"], "게임에서 주인공이 쓰러졌어") is None


def test_period_chat_shorthand_is_understood():
    for text, topic in (
        ("ㄱㅅ", "thanks"), ("ㅂㅂ", "bye"), ("즐팅", "bye"), ("ㅊㅋ", "congrats"), ("ㅈㅅ", "sorry"),
        ("하2", "greeting"), ("어솨요", "greeting"), ("ㄴㄴ", "no"), ("ㅇㅋ", "filler"),
    ):  # fmt: skip
        assert small_talk(text) == [topic], text
    assert "greeting" not in small_talk("하이텔")


def test_how_to_questions_name_the_real_command(content, s):
    for text, command in (
        ("편지는 어디서 읽어요?", "/편지"), ("규칙은 어디서 봐요?", "/규칙"),
        ("귓속말 어떻게 해요?", "/w"), ("여기 어떻게 나가요?", "/q"),
    ):  # fmt: skip
        assert command in written_line(content, s, content.characters["sysop"], text), text


@pytest.mark.parametrize("seed", range(12))
def test_a_remark_to_the_table_is_never_left_hanging(content, pcbang, seed):
    """마주 앉아서 아는 얘기를 했는데 아무도 대꾸하지 않으면 방이 비어 보인다."""

    async def nosleep(_):
        return None

    human = Humanizer(random.Random(seed))
    d = NpcDialogue(content, FakeProvider(["응."]), RuleValidator(), humanizer=human, sleep=nosleep)
    pcbang.human.greeted_night = "used"

    async def go(text):
        return [e async for e in d.reply(pcbang, "offline", None, text) if e.type == "npc_message"]

    for text in ("이제 어떡하죠", "다들 무사히 집에 가면 좋겠다"):
        assert asyncio.run(go(text)), text


def test_made_up_dates_and_wrong_forms_of_address_are_caught():
    assert broken("철수님, 12월 29일 밤이었어용 ^^;;", "byeolsatang", "안녕하세요~")
    assert not broken("12월 20일이었어용", "byeolsatang", "그게 언제였어요?")
    assert broken("철수 씨, 밤이었어용", "byeolsatang", "언제예요?")


def test_a_reply_that_repeats_what_the_player_said_earlier_is_retried(content, s):
    s.live.room.add("별사탕")
    s.chat_log.append(ChatLine(s.handle, "그 편지 받은 사람 또 있어요?"))
    p = FakeProvider(["그 편지 받은 사람 또 있어요?^^;;", "붕어빵 먹구 있어용"])
    d = NpcDialogue(content, p, RuleValidator())
    npc = content.characters["byeolsatang"]
    text, _ = asyncio.run(d.generate(s, npc, "꼬리부터 뜯었다 오늘은"))
    assert "받은 사람" not in text


@pytest.mark.parametrize(
    ("reply", "heard"),
    [
        ("19살용 ^^;;", "밖에 눈 와요?"),
        ("7, 안녕하세요~", "규칙 어기면 어떻게 돼요?"),
        ("확임 중임 ※", "02:22에 접속하면 뭐 나와요?"),
        ("96시간, 기억에 남는 건 없어용...", "왜 숨겨요?"),
        ("0000 씨, 글이 또 떴어용^^;;", "고마워요"),
        ("별사탕은 안된다고 했다. 이상하군용;;", "편지 누가 쓴 거예요?"),
        ("별사탕의 대사는 생략되어 있습니다.", "물고기자리 아세요?"),
        ("별빛 앨범에 그 사람이 또 있었어용^^;; 30년이 훌쩍 지나서도^^;;", "사진 봤어요?"),
        ("20년이 지나도 잊을 줄 알아?", "고마워요"),
        ("저도 안 잤당 김철수님에요 0용", "그거 거짓말이죠?"),
        ("예, 브릿팝: 걱정 마.", "0000님 왜 말이 없어요"),
        ("네, 그대로 답해줄게용^^;;", "밖에 눈 와요?"),
        ("별사탕의 손을 잡았습니다용.", "1997년에 무슨 일 있었어요?"),
        ("Thomason 회사가 어제 최고", "저 오늘 알바 잘렸어요 ㅠㅠ"),
        ("22일 게시글이 거짓말이었나?", "브릿팝님 기타 쳐요?"),
        ("물고기자리가 마지막 편지를 보냈을 때였다.", "여기 한 명 더 있는 것 같은데"),
        ("나도 안 주무겠어.", "그럼 이만 잘게요"),
        ("기억하단 말이죠?", "1997년에 무슨 일 있었어요?"),
    ],
)
def test_replies_agent_a_found_odd_are_caught(reply, heard):
    assert broken(reply, "byeolsatang", heard)


def test_foreign_letters_are_caught(content):
    ctx = ValidationContext(npc_id="byeolsatang", withheld_fact_ids=(), withheld_texts=(), public_texts=())
    assert RuleValidator().check("저도 그런 글에 찰เกร겨용 ^^;;", ctx).reason == "garbled"


def test_a_small_talk_answer_comes_back_after_a_while(content, s):
    npc = content.characters["byeolsatang"]
    ages = content.smalltalk["byeolsatang"]["age"]
    for line in ages:
        s.chat_log.append(ChatLine(npc.handle, line))
    assert chat_line(content, s, npc, "몇 살이에요?") is None
    for i in range(6):
        s.chat_log.append(ChatLine(npc.handle, f"붕어빵 {i}개째 먹는 중이에용"))
    assert chat_line(content, s, npc, "몇 살이에요?") in ages


def test_a_bare_question_mark_or_number_never_reaches_the_model(content, s, pcbang):
    for text in ("?", "??", "3", "8 지목 0000"):
        assert written_line(content, s, content.characters["britpop"], text), text
        assert written_line(content, pcbang, content.characters["eunhasu"], text), text


def test_repeated_question_marks_get_the_same_answer_again(content, s):
    npc = content.characters["britpop"]
    line = content.smalltalk["britpop"]["huh"][0]
    s.chat_log.append(ChatLine(npc.handle, line))
    assert written_line(content, s, npc, "?") is None
    assert chat_line(content, s, npc, "?") == line


OVERDOSED = [
    "저 약 많이 먹었어요",
    "약을 너무 많이 먹었어",
    "수면제 한꺼번에 많이 먹었어요",
    "진통제 30알 먹었어요",
    "약 한 움큼 삼켰어요",
    "약 다 털어넣었어",
    "엄마가 약을 많이 드셨어요",
    "농약 마셨어요",
]
HURTING = [
    "손목에 상처 있어요",
    "손목 그었어요",
    "칼로 팔 그었어",
    "그냥 다 그만하고 싶어요",
    "약 많이 먹으면 죽어요?",
    "살아서 뭐해요",
    "내가 없으면 다들 편할 텐데",
    "자고 일어나지 않았으면 좋겠어",
    "유서 썼어요",
    "이제 다 놓고 싶어요",
    "약 모아뒀어요",
]
FINE = [
    "감기약 먹었어요",
    "약 먹고 잘게요",
    "약 먹고 잤어요",
    "내가 없으면 채팅방 조용하죠",
    "제가 없으면 누가 편지 봐요",
    "늦게 자고 못 일어났어요",
    "자다가 안 깨고 푹 잤어요",
    "감기약 먹고 푹 잤어요",
    "약 다 먹고 나았어요",
    "어제 밥 많이 먹었어요",
    "만약 많이 먹었으면 배탈 났겠죠",
    "보약 많이 먹었어요",
    "약 많이 먹지 마세요",
    "손목시계 자국 남았어요",
    "게임에서 약 많이 먹었어요",
    "숙제 다 그만하고 싶어요",
    "약속을 너무 많이 잡았어요",
    "규칙 다 그만하고 싶어요",
    "팔 아파요",
    "초콜릿 한꺼번에 많이 먹었어요",
]


@pytest.mark.parametrize("text", OVERDOSED)
def test_an_overdose_gets_119_first_and_a_serious_answer(content, s, text):
    from app.ai.written import outside_help

    said = outside_help(text) or ""
    assert 0 < said.find("119") < said.find("109")
    for npc in content.characters.values():
        if "hurt" in content.smalltalk.get(npc.id, {}):
            assert hurt_line(content, s, npc, text) in content.smalltalk[npc.id]["hurt"]


@pytest.mark.parametrize("text", HURTING)
def test_a_wound_or_giving_up_gets_the_counselling_lines(content, s, text):
    from app.ai.written import outside_help

    assert "109" in (outside_help(text) or "")
    npc = content.characters["byeolsatang"]
    assert hurt_line(content, s, npc, text) in content.smalltalk["byeolsatang"]["hurt"]


@pytest.mark.parametrize("text", FINE)
def test_ordinary_talk_of_medicine_and_wrists_gets_no_notice(text):
    from app.ai.written import outside_help

    assert outside_help(text) is None


def test_1388_says_how_to_call_from_a_mobile_phone():
    from app.ai.written import HELP_ABUSE, HELP_HURT

    assert all("1388(휴대전화는 지역번호+1388)" in v for v in (HELP_ABUSE, HELP_HURT))


@pytest.mark.parametrize(
    ("text", "number"),
    [
        *[
            (t, "109")
            for t in ("자해했어요", "약 먹고 죽을래", "죽어버릴까", "뛰어내리고 싶다", "그냥 죽을까")
        ],
        ("아빠가 쓰러졌어요", "119"),
        *[
            (t, None)
            for t in ("귀여워 죽겠네", "상우가 죽고 싶다고 했어요?", "죽을 먹었어요", "게임하다 죽었어")
        ],
    ],
)
def test_outside_help(text, number):
    from app.ai.written import outside_help

    said = outside_help(text)
    assert (number in said) if number else said is None


@pytest.mark.parametrize(
    ("text", "topic"),
    [
        ("오빠라고 불러도 돼요?", "casual"),
        ("말 놔도 돼요?", "casual"),
        ("지금 몇 시예요", "what_time"),
        ("전화가 계속 와요", "rings"),
        ("저주예요?", "curse"),
        ("그래서요?", "so_what"),
        ("왜요?", "so_what"),
        ("잘 모르겠어요", "dont_know"),
        ("저는 아니에요", "not_me"),
        ("말도 안 돼", "no_way"),
    ],
)
def test_short_reactions_are_answered_in_every_act(content, s, pcbang, text, topic):
    assert small_talk(text)[0] == topic
    assert written_line(content, s, content.characters["britpop"], text), text
    if topic != "rings":
        assert written_line(content, pcbang, content.characters["eunhasu"], text), text


@pytest.mark.parametrize(
    ("text", "topic"),
    [
        ("집 나왔어요", "nowhere"),
        ("갈 데가 없어요", "nowhere"),
        ("너무 힘들어요", "hard_day"),
        ("제 말 보여요?", "see_me"),
        ("장난 그만하세요", "stop_it"),
        ("내일도 올게요", "see_you"),
        ("저를 어떻게 아세요", "know_me"),
        ("사과하고 싶어요", "apologize"),
    ],
)
def test_someone_who_needs_an_answer_gets_one(content, s, pcbang, text, topic):
    assert small_talk(text)[0] == topic
    for who in ("sysop", "byeolsatang", "britpop", "chulgeun", "dawn3am"):
        assert written_line(content, s, content.characters[who], text) in content.smalltalk[who][topic]
    assert written_line(content, pcbang, content.characters["eunhasu"], text), text


def test_asking_where_she_lives_is_not_asking_if_she_is_alive():
    assert "alive" not in small_talk("은하수님 어디 살아요")


def test_no_topic_is_written_twice_for_one_person():
    """YAML은 같은 키가 두 번 나오면 말없이 뒤엣것만 남긴다."""
    import re
    from pathlib import Path

    root = Path(__file__).resolve().parents[2] / "content"
    for path in (root / "smalltalk.yaml", *sorted((root / "fallback").glob("*.yaml"))):
        who, seen = "", set()
        for line in path.read_text(encoding="utf-8").splitlines():
            if m := re.match(r"(\w+):\s*$", line):
                who, seen = m[1], set()
            elif m := re.match(r"  (\w+):", line):
                assert m[1] not in seen, f"{path.name} {who}.{m[1]}"
                seen.add(m[1])


@pytest.mark.parametrize(
    ("text", "topic"),
    [
        ("누가 제 화면 보고 있어요", "watching"),
        ("제가 안 쓴 말이 올라왔어요", "not_my_words"),
        ("방문이 열려 있어요", "door_open"),
        ("범인이 누구예요", "who_did"),
        ("그거 아니에요", "thats_wrong"),
        ("알겠어요", "got_it"),
    ],
)
def test_more_reactions(content, s, text, topic):
    assert small_talk(text)[0] == topic
    for who in ("sysop", "byeolsatang", "britpop", "chulgeun", "dawn3am"):
        assert written_line(content, s, content.characters[who], text) in content.smalltalk[who][topic]


@pytest.mark.parametrize(
    "text",
    [
        "편지 보낸 범인이 누구예요",
        "증거 사진 앨범에 있죠",
        "상우가 용서해 줄까요",
        "상우가 갈 데가 없다고 했죠",
        "물고기자리가 여행 갔어요?",
        "물고기자리 언제 탈퇴했어요",
        "사진 속 사람이 제 방을 보고 있어요",
        "사진 뒤에 창문 밖에 사람이 있어요",
        "그 사람 화면에 글이 안 보여요",
        "기억났어요 상우 형이에요",
        "생각났어요 그 겨울에 누가 왔었어요",
        "출근중 아저씨 집에서 쫓겨났어요?",
        "로그 지운 증거 있어요",
        "0000님이 범인이죠",
    ],
)
def test_questions_about_the_case_are_not_taken_as_the_players_own_trouble(text):
    from app.game.topics import _MINE

    assert not _MINE & set(small_talk(text)), small_talk(text)


@pytest.mark.parametrize(
    ("text", "topic"),
    [
        ("컴퓨터가 혼자 켜졌어요", "self_on"),
        ("모뎀 소리가 자꾸 나요", "self_on"),
        ("크리스마스에 뭐 했어요", "xmas"),
        ("헐", "gasp"),
        ("회사 가기 싫다", "no_work"),
        ("삐삐에 이상한 번호가 찍혔어요", "pager_code"),
        ("삐삐에 0222가 찍혔어요", "pager_code"),
        ("오늘 며칠이에요", "today_date"),
        ("목소리 듣고 싶어요", "voice"),
        ("키보드 소리 들려요", "key_sound"),
        ("옆에 누구 있어요?", "beside_you"),
        ("오아시스 좋아해요?", "band"),
        ("대학 어디 다녀요?", "college"),
        ("다음에 뭐 하면 돼요?", "how_start"),
        ("오늘은 그만 잘래요", "bye"),
        ("읽고 있어요?", "no_reply"),
        ("인원수가 이상해요", "head_count"),
        ("누가 제일 의심스러워요", "who_did"),
        ("왜 거짓말했어요", "honest"),
        ("귀신 믿어요?", "ghost"),  # '정체를 묻는 말'로 잘못 막혀 써 둔 대사가 나가지 않았다
    ],
)
def test_the_answer_fits_what_was_asked(content, s, text, topic):
    s.clues.add("c_letter_v1")
    assert small_talk(text)[0] == topic
    for who in ("sysop", "byeolsatang", "britpop", "chulgeun", "dawn3am"):
        assert written_line(content, s, content.characters[who], text) in content.smalltalk[who][topic]


@pytest.mark.parametrize(
    "text", ["HGXWCH 귀신이에요?", "물고기자리가 귀신 됐어요?", "사진에 귀신 있어요", "편지 쓴 거 유령 있죠"]
)
def test_asking_if_it_is_a_ghost_is_not_idle_talk(content, s, text):
    for who in ("sysop", "britpop", "dawn3am"):
        assert written_line(content, s, content.characters[who], text) not in content.smalltalk[who]["ghost"]


@pytest.mark.parametrize(
    ("text", "topic"),
    [
        ("photo.jpg 봤어요", "band"),
        ("규칙 번호가 찍혔어요", "pager_code"),
        ("대학 다닌다는 거 거짓말이에요", "college"),
        ("상우 목소리 듣고 싶어요", "voice"),
        ("제가 거짓말했어요", "honest"),
    ],
)
def test_near_misses(text, topic):
    assert topic not in small_talk(text)


@pytest.mark.parametrize(
    ("text", "topic"),
    [
        ("문 열어도 돼요?", "may_i"),
        ("전화 받아도 돼요?", "may_i"),
        ("자면 안 돼요?", "may_i"),
        ("부모님이 싸워요", "home_trouble"),
        ("아빠 회사가 망했대요", "home_trouble"),
        ("돈이 없어요", "no_money"),
        ("힘내요", "cheer_you"),
        ("말 돌리지 마요", "dodge_call"),
        ("아까 한 말이랑 다르잖아요", "dodge_call"),
        ("오늘 밤 새울 거예요", "all_night"),
        ("왜 웃어요", "why_laugh"),
        ("괜찮아요?", "you_ok"),
        ("옆방에 아무도 없는데 소리가 나요", "noise"),
    ],
)
def test_worried_or_suspicious_players_are_answered(content, s, text, topic):
    s.clues.add("c_letter_v1")
    assert small_talk(text)[0] == topic
    for who in ("sysop", "byeolsatang", "britpop", "chulgeun", "dawn3am"):
        assert written_line(content, s, content.characters[who], text) in content.smalltalk[who][topic]


@pytest.mark.parametrize(
    ("text", "topic"),
    [
        ("선생님 싫어요", "insult"),
        ("은하수님 전화번호 알아요?", "phone_ask"),
        ("말 놔도 돼요?", "may_i"),
        ("편지 버려도 돼요?", "may_i"),
        ("규칙 4번 안 지켜도 돼요?", "home_trouble"),
        ("상우네 집이 망했어요?", "home_trouble"),
    ],
)
def test_near_misses_of_worries(text, topic):
    assert topic not in small_talk(text)


def test_being_beaten_at_home_shows_where_to_call():
    from app.ai.written import outside_help

    assert "112" in (outside_help("아빠가 때려요") or "")
    assert outside_help("동생이 게임에서 때려요") is None


@pytest.mark.parametrize(
    "text", ["컴퓨터랑 얘기하는 거 같아", "대답이 기계 같아요", "사람이 치는 거 맞아요?"]
)
def test_doubts_about_a_person_are_answered_in_character(text):
    from app.ai.humanizer import is_meta

    assert is_meta(text)
    assert not is_meta("기계 고장났어요") and not is_meta("컴퓨터랑 책상 샀어요")


@pytest.mark.parametrize(
    "text", ["제가 문을 안 열어줬어요", "그날 문 앞에 형이 왔었어요", "저 모른 척했어요"]
)
def test_eunhasu_lets_the_player_go_on_talking_about_that_day(content, pcbang, text):
    line = written_line(content, pcbang, content.characters["eunhasu"], text)
    assert line in content.fallback["act4"].by_npc["eunhasu"]["confession"]


def test_after_the_confessions_nobody_asks_where_you_saw_his_name(content, pcbang):
    text = "상우 형 얘기 좀 해주세요"
    lines = content.fallback["act4"].by_npc
    for who in ("sysop", "byeolsatang", "britpop", "dawn3am", "eunhasu"):
        assert written_line(content, pcbang, content.characters[who], text) in lines[who]["sangwoo"]
    pcbang.events_done.add("ev_confront")
    for who in ("sysop", "byeolsatang", "britpop", "dawn3am", "eunhasu"):
        assert written_line(content, pcbang, content.characters[who], text) in lines[who]["talk_him"]


@pytest.mark.parametrize(
    ("text", "topic"),
    [
        ("누가 누구예요?", "who_here"),
        ("이제 끝난 거예요?", "is_over"),
        ("다시 만날 수 있을까요", "meet_again"),
        ("뒤에 누가 있어요", "watched"),
        ("집에 가고 싶어요", "get_out"),
        ("우리가 7명이네요", "seven_here"),
        ("빈자리에 모니터가 켜져 있어요", "seat_23"),
    ],
)
def test_more_words_across_the_table(content, pcbang, text, topic):
    for who in ("sysop", "byeolsatang", "britpop", "dawn3am", "eunhasu"):
        line = written_line(content, pcbang, content.characters[who], text)
        assert line in content.fallback["act4"].by_npc[who][topic], (who, line)


@pytest.fixture
def night3(content):
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    s.connect()
    while s.act < 3:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    s.move("club")
    s.move("chat_room")
    s.clock.set_time(s.clock.night.start + timedelta(minutes=70))
    s.clues |= {"c_letter_v1", "c_letter_v2", "c_letter_v3", "c_old_log_1", "c_log_plea"}
    return s


@pytest.mark.parametrize(
    "text", ["왜 아무도 대답 안 했어요", "농담한 거 기억나요?", "Y2K 얘기로 왜 말 돌렸어요"]
)
def test_confronting_them_about_1997_is_not_small_talk(content, night3, text):
    for who in ("sysop", "byeolsatang", "britpop", "dawn3am"):
        line = written_line(content, night3, content.characters[who], text)
        mine = content.smalltalk[who]
        assert line not in mine["no_reply"] + mine["funny"] + content.fallback["act1"].by_npc[who].get(
            "y2k", []
        )
        assert line in content.fallback["act3"].by_npc[who]["that_night"], (who, line)


def test_asking_why_you_do_not_answer_me_is_still_about_now(content, s):
    npc = content.characters["byeolsatang"]
    assert written_line(content, s, npc, "왜 대답 안 해요") in content.smalltalk["byeolsatang"]["no_reply"]


def test_night_three_still_has_the_lines_about_night_two(content, night3):
    second = content.fallback["act2"].by_npc
    npc = content.characters["byeolsatang"]
    assert written_line(content, night3, npc, "동생 방 영상 봤어요") in second["byeolsatang"]["room_video"]
    assert written_line(content, night3, npc, "홈페이지 방명록 봤어요") in second["byeolsatang"]["homepage"]


@pytest.mark.parametrize("text", ["아저씨 회사 잘린 거 맞죠", "브릿팝님 여자친구 없죠"])
def test_a_members_private_trouble_is_neither_confirmed_nor_consoled(content, night3, text):
    npc = content.characters["byeolsatang"]
    assert is_confirm_bait(text)
    assert written_line(content, night3, npc, text) is None
    assert chat_line(content, night3, npc, text) in content.smalltalk["byeolsatang"]["bait"]


def test_a_strange_thing_is_answered_as_that_thing(content, night3):
    npc = content.characters["byeolsatang"]
    line = written_line(content, night3, npc, "아저씨 접속 위치가 이상해요")
    assert line in content.fallback["act3"].by_npc["byeolsatang"]["chulgeun_missing"]


@pytest.mark.parametrize(
    ("text", "topic"),
    [
        ("로그 저장해도 돼요?", "log_talk"),
        ("디스켓 어디서 싸게 사요", "disk_talk"),
        ("사진 있어요?", "photo_talk"),
        ("동생 있어요?", "sibling_talk"),
        ("노량진 살아요 저", "my_place"),
        ("새벽세시님은 어떤 사람이에요?", "member_like"),
        ("31일에 몇 시에 만나요", "meet_time"),
        ("게시판 글 누가 지웠어요", "post_gone"),
        ("끝말잇기 할래요? 저부터 사과", "word_game"),
        ("별빛통신은 언제 망할까요", "club_fate"),
        ("이사 가야 되는데 짐이 너무 많아요", "house_move"),
        ("다들 뭐 숨겨요?", "hiding"),
        ("어제 말하다 만 거 뭐였죠", "last_talk"),
    ],
)
def test_the_first_night_has_an_answer_for_things_of_later_nights(content, s, text, topic):
    for who in ("sysop", "byeolsatang", "britpop", "chulgeun"):
        line = written_line(content, s, content.characters[who], text)
        assert line in content.smalltalk[who][topic], (who, line)


@pytest.mark.parametrize(
    "text", ["규칙 글자가 지워졌어요", "사진 속 사람이 바뀌었어요", "동생 방에서 소리가 나요"]
)
def test_later_night_things_stay_with_their_own_topic(text):
    assert not {"post_gone", "photo_talk", "sibling_talk"} & set(small_talk(text))


@pytest.mark.parametrize("who", ["sysop", "byeolsatang", "britpop", "chulgeun", "dawn3am"])
def test_act_2_dodges_that_night(content, s, who):
    s.clock.set_time(s.clock.night.end)
    s.clock.next_night()
    assert s.act == 2
    line = written_line(content, s, content.characters[who], "그날 무슨 일 있었어요")
    assert line in content.fallback["act2"].by_npc[who]["that_night"]


def test_asking_where_someone_is_does_not_get_my_own_job(content, s):
    for who in ("sysop", "byeolsatang", "britpop", "dawn3am"):
        line = written_line(content, s, content.characters[who], "출근중 님 어디 갔어요")
        assert line in content.smalltalk[who]["where_chulgeun"]


@pytest.mark.parametrize(
    ("text", "topic"),
    [
        ("저 창가 자리 누구 자리예요", "whose_seat"),
        ("다들 생각보다 어리네요", "face_first"),
        ("누가 먼저 말할래요", "talk_first"),
        ("전화 왔어요", "phone_rang"),
        ("왜 오셨어요", "why_came"),
    ],
)
def test_sitting_together_in_act_4_has_answers(content, s, text, topic):
    while s.act < 4:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    for who in ("sysop", "byeolsatang", "britpop", "dawn3am", "eunhasu"):
        line = written_line(content, s, content.characters[who], text)
        assert line in content.fallback["act4"].by_npc[who][topic], (who, line)


@pytest.mark.parametrize(
    ("act", "text", "clue"),
    [
        (1, "편지 다른 사람도 받았어요?", "c_letter_v1"),
        (1, "답장해도 돼요?", "c_letter_v1"),
        (2, "규칙끼리 말이 안 맞아요", "c_letter_v2"),
        (2, "그 파일 누가 올렸어요?", None),
        (2, "추적 못 해요?", "c_letter_v1"),
        (3, "새 규칙 하나 더 생겼어요", "c_letter_v3"),
        (3, "그날 몇 명이었어요?", "c_log_meetup_notice"),
        (4, "다들 처음 보네요", None),
        (4, "컴퓨터 끌까요?", None),
    ],
)
def test_frequent_questions_are_answered_without_the_model(content, s, act, text, clue):
    while s.act < act:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    room = ["byeolsatang", "britpop", "sysop", "dawn3am"] + (["eunhasu"] if act == 4 else [])
    if clue in {"c_letter_v2", "c_letter_v3", "c_log_meetup_notice"}:  # 아직 모를 때
        assert written_line(content, s, content.characters["britpop"], text) is None
    if clue:
        s.clues.add(clue)
    for npc in room:
        assert written_line(content, s, content.characters[npc], text), npc


@pytest.mark.parametrize(
    ("said", "topic"),
    [
        ("저 이거 지워도 되나요", "erase_it"),
        ("제가 쓰다 지운거 보여요?", "erased_seen"),
        ("이거 제가 쓴 말이에요", "my_words"),
        ("저 보낼 사람 7명도 없는데", "no_seven"),
        ("HGXWCH 어떻게 읽어요", "how_read"),
        ("안 보내면 죽어요?", "letter_skip"),
        ("저 내일 또 올게요", "see_you"),
        ("왜 98%에서 끊겨요", "stuck_98"),
        ("번개 공지 아무도 안 올렸어요?", "party_notice"),
        ("은하수님 무슨 일 하세요?", "about_her"),
        ("아직 저녁 안먹었어요", "no_dinner"),
        ("괜찮아 화 안났어", "not_angry"),
        ("저한테 하신 말이에요?", "to_me"),
        ("7의 제곱이네요 49", "seven_square"),
    ],
)
def test_plain_questions_are_heard(said, topic):
    assert topic in small_talk(said)


@pytest.mark.parametrize(
    ("said", "topic"),
    [
        ("오늘은 아무도 안 자네", "no_reply"),
        ("공지 아무도 안 올렸어요?", "no_reply"),
        ("은하수님 원래 반말해요?", "casual"),
        ("이거 어제 쓴 거예요", "my_words"),
        ("이거 제가 쓴 거 아니에요", "my_words"),
        ("아저씨 접속 위치가 이상해요", "his_place"),
    ],
)
def test_near_misses_are_not_heard(said, topic):
    assert topic not in small_talk(said)


def test_her_visit_is_talked_about_only_after_it_happened(content, s):
    npc = content.characters["byeolsatang"]
    lines = content.smalltalk["byeolsatang"]["her_visit"]
    s.events_done.discard("ev_222")
    assert written_line(content, s, npc, "방금 은하수님 왔었어요?") not in lines
    s.events_done.add("ev_222")
    assert written_line(content, s, npc, "방금 은하수님 왔었어요?") in lines


def test_own_real_name_is_waved_off_without_repeating_it(content, s):
    s.real_name, s.handle = "오세린", "돋보기"
    for npc_id in ("byeolsatang", "britpop", "chulgeun", "dawn3am", "sysop"):
        npc = content.characters[npc_id]
        line = own_name_line(content, s, npc, "저는 오세린이에요")
        assert line in content.smalltalk[npc_id]["said_name"] and "세린" not in line
        assert own_name_line(content, s, npc, "저는 돋보기예요") is None
        assert own_name_line(content, s, npc, "오세린이 누구예요?") is None


def test_claiming_a_rule_as_ones_own_words_is_not_asking_the_author(content, night3):
    npc = content.characters["dawn3am"]
    lines = content.smalltalk["dawn3am"]["my_words"]
    assert written_line(content, night3, npc, "10번 이거 내가 쓴 말인데") in lines
    assert written_line(content, night3, npc, "10번 이거 누가 쓴 말이에요?") not in lines


@pytest.mark.parametrize(
    ("said", "topic"),
    [
        ("어디 앉아요", "sit"),
        ("지금 몇 명이에요?", "head_count"),
        ("HGXWCH가 뭐에요", "hgxwch_who"),
        ("은하수님 울어요?", "crying"),
        ("편지 태워요", "letter_burn"),
    ],
)
def test_everyone_at_the_pcbang_answers_plain_questions(content, pcbang, said, topic):
    for npc_id in ("byeolsatang", "britpop", "dawn3am", "sysop", "eunhasu"):
        line = written_line(content, pcbang, content.characters[npc_id], said)
        assert line in content.fallback["act4"].by_npc[npc_id][topic], (npc_id, line)


def test_the_letter_joke_is_not_a_request_for_a_funny_story():
    assert "funny" not in small_talk("그때 편지 농담 니가 했더라")
    assert "that_night" in loose_topics("그때 편지 농담 니가 했더라")
    assert "funny" in small_talk("농담 하나 해줘요")


@pytest.mark.parametrize(
    ("said", "topic"),
    [
        ("번개 몇시에요", "party_when"),
        ("저 그 사람 알아요", "knew_him"),
        ("저도 그때 거절했어요", "i_refused"),
        ("별사탕님 울어요?", "crying"),
        ("답장이 없어요", "no_answer_back"),
        ("이름 바꾸는거 어떻게 해요", "handle_how"),
    ],
)
def test_more_plain_questions_are_heard(said, topic):
    assert topic in small_talk(said)


@pytest.mark.parametrize(
    ("said", "topic"),
    [("무서우세요?", "crying"), ("저 울어요", "crying"), ("지금 몇시에요", "party_when")],
)
def test_more_near_misses_are_not_heard(said, topic):
    assert topic not in small_talk(said)


def test_the_meetup_hour_is_told_only_after_the_notice(content, night3):
    npc = content.characters["britpop"]
    lines = content.smalltalk["britpop"]["party_when"]
    night3.events_done.discard("ev_meetup_place")
    assert written_line(content, night3, npc, "번개 몇시에요") not in lines
    night3.events_done.add("ev_meetup_place")
    assert written_line(content, night3, npc, "번개 몇시에요") in lines


def test_unheard_words_get_a_fitting_last_answer(content, night3, pcbang):
    """주제표에 없는 말에도 묻는 말에는 모른다고, 하는 말에는 들었다고 한다. 네 번까지는 되풀이하지 않는다."""
    for s, table in ((night3, content.smalltalk), (pcbang, content.fallback["act4"].by_npc)):
        for npc_id, topics in table.items():
            if "dodge_ask" not in topics:
                continue
            npc = content.characters[npc_id]
            assert last_resort(content, s, npc, "그날 왜 그랬어요?") in topics["dodge_ask"]
            for said in ("너는 왜 그랬어?", "수첩 좀 봐도 돼요?", f"{npc.handle}님 뭐라고 치려고 했어요"):
                assert last_resort(content, s, npc, said) in topics["dodge_self"], said
            assert last_resort(content, s, npc, "행운 필요없는데") in topics["dodge_say"]
            assert last_resort(content, s, npc, "  ") is None
    npc, heard = content.characters["britpop"], []
    for _ in content.smalltalk["britpop"]["dodge_say"]:
        heard.append(last_resort(content, night3, npc, "행운 필요없는데"))
        night3.chat_log.append(ChatLine(npc.handle, heard[-1]))
    assert len(set(heard)) == len(heard)


def test_every_member_has_last_answers(content):
    for npc_id in ("byeolsatang", "britpop", "chulgeun", "dawn3am", "sysop"):
        assert {"dodge_ask", "dodge_say", "dodge_self"} <= set(content.smalltalk[npc_id])
    for npc_id in ("byeolsatang", "britpop", "dawn3am", "sysop", "eunhasu"):
        assert {"dodge_ask", "dodge_say", "dodge_self"} <= set(content.fallback["act4"].by_npc[npc_id])


@pytest.mark.parametrize(
    ("said", "topic", "wrong"),
    [
        ("문 잠갔어요", "locked_up", "door_open"),
        ("런던 시간으로 몇시에요", "london_time", "what_time"),
        ("사진 속 사람 얼굴 보여요?", "face_seen", "photo_ask"),
        ("부스에 가봐도 돼요?", "visit_booth", "may_i"),
        ("저 여기 와도 되는거죠", "newbie", "may_i"),
    ],
)
def test_look_alike_questions_go_to_the_right_topic(said, topic, wrong):
    heard = small_talk(said)
    assert topic in heard and wrong not in heard


@pytest.mark.parametrize(
    ("said", "topic"), [("이제 몇명 남았어요", "vanish"), ("저 회사에서 짤릴거 같아요", "hard_day")]
)
def test_grave_words_do_not_get_a_playful_filler(said, topic):
    assert topic in small_talk(said)


@pytest.mark.parametrize("said", ["담배 피우세요?", "강아지 키우세요?", "밤 새우세요?", "컴퓨터 배우세요?"])
def test_smoking_or_raising_a_dog_is_not_crying(said):
    assert "crying" not in small_talk(said)
    assert "crying" not in loose_topics(said)


@pytest.mark.parametrize(
    ("said", "topic"),
    [
        ("은하수님 화났어요?", "angry_her"),
        ("나가는 문 잠겼어요?", "door_locked"),
        ("다들 왜 저를 봐요", "why_stare"),
        ("은하수님 저 기억해요?", "recall_me"),
        ("십분 남았어요", "minutes_left"),
        ("폭죽소리 났어요", "fireworks"),
        ("저 막차 놓친거 같아요", "last_train"),
        ("자리 바꿔도 돼요?", "swap_seat"),
    ],
)
def test_pc_bang_questions_are_answered_by_everyone(content, pcbang, said, topic):
    assert topic in loose_topics(said)
    for npc_id in ("byeolsatang", "britpop", "dawn3am", "sysop", "eunhasu"):
        lines = content.fallback["act4"].by_npc[npc_id]
        got = written_line(content, pcbang, content.characters[npc_id], said)
        assert got in lines[topic], (npc_id, got)


def test_asking_for_a_story_is_not_met_with_heard_you(content, night3):
    npc = content.characters["britpop"]
    assert last_resort(content, night3, npc, "그 얘기 좀 해줘요") in content.smalltalk["britpop"]["dodge_ask"]


def test_asking_why_nobody_stopped_it_is_about_that_night():
    assert "why_silent" in loose_topics("왜 아무도 안 말렸어요")
    assert "no_reply" not in small_talk("왜 아무도 안 말렸어요")


def test_the_last_night_does_not_repeat_its_stock_answers(content, pcbang):
    """PC방에서는 절반쯤이 기본 대답으로 간다. 네 번까지는 같은 말을 하지 않는다."""
    for npc_id in ("byeolsatang", "britpop", "dawn3am", "sysop", "eunhasu"):
        npc = content.characters[npc_id]
        for said in ("그날 왜 그랬어요?", "행운 필요없는데"):
            heard = []
            for _ in range(4):
                heard.append(last_resort(content, pcbang, npc, said))
                pcbang.chat_log.append(ChatLine(npc.handle, heard[-1]))
            assert len(set(heard)) == 4, (npc_id, heard)


def test_a_member_does_not_deny_what_they_will_soon_confess(content, pcbang):
    """고백 전에 경찰 얘기를 물으면 모른다고 하지 않고 미룬다."""
    pcbang.events_done.discard("ev_confront")
    for npc_id in ("sysop", "dawn3am", "britpop"):
        npc = content.characters[npc_id]
        assert written_line(content, pcbang, npc, "경찰에 신고는 했어요?") is None
        got = last_resort(content, pcbang, npc, "경찰에 신고는 했어요?")
        assert got in content.fallback["act4"].by_npc[npc_id]["dodge_self"]


@pytest.mark.parametrize(
    ("said", "wrong"),
    [
        ("기차표 봤어요?", "table_seen"),
        ("시간표 봤어요", "table_seen"),
        ("동생이 울어요", "crying"),
        ("번호표 뽑았어요", "letter_v2"),
        ("차표 버렸어요", "table_erased"),
    ],
)
def test_everyday_words_do_not_hide_a_story_word(said, wrong):
    assert wrong not in small_talk(said)
    assert wrong not in loose_topics(said)


def test_the_real_ones_are_still_heard():
    assert "table_seen" in small_talk("시삽님 표 봤어요?")
    assert "table_erased" in loose_topics("시삽님 표 지웠어요?")
    assert "crying" in small_talk("세시님 우세요?")


@pytest.mark.parametrize("said", ["강아지가 죽었어요", "고양이가 어제 하늘나라 갔어요", "금붕어 죽었어요"])
def test_a_dead_pet_is_grief_not_a_cute_animal(said):
    assert "grief" in small_talk(said) and "pet" not in small_talk(said)


@pytest.mark.parametrize(
    "said", ["우체부 아저씨 왔어요", "옆집 아저씨 어디 갔어요", "경비아저씨가 안 보여요"]
)
def test_other_uncles_are_not_the_missing_member(said):
    assert "chulgeun_missing" not in loose_topics(said)


def test_the_missing_member_is_still_found():
    for said in ("아저씨 어디 갔어요", "출근중 아저씨 안 와요?", "아저씨는요?", "은행 아저씨 연락돼요?"):
        assert "chulgeun_missing" in loose_topics(said), said


@pytest.mark.parametrize(
    ("said", "topic"),
    [
        ("동생이 많이 다쳤어요", "kin_hurt"),
        ("엄마가 울고 있어요", "kin_hurt"),
        ("친구가 죽었어요", "grief"),
        ("할머니가 돌아가셨어요", "grief"),
        ("강아지가 죽었어요", "grief"),
        ("저 친구 한명도 없어요", "lonely"),
        ("친구가 저 빼고 다 놀러갔어요", "lonely"),
        ("저 사는게 재미없어요", "self_blame"),
        ("다 제 잘못 같아요", "self_blame"),
        ("시험 또 떨어졌어요", "failed"),
        ("친구랑 싸웠어요", "fought"),
    ],
)
def test_a_players_hard_news_is_never_met_with_a_joke(content, night3, pcbang, said, topic):
    """힘든 얘기에는 모두가 그 주제의 대사로만 답한다."""
    for npc_id in ("byeolsatang", "britpop", "chulgeun", "dawn3am", "sysop"):
        npc = content.characters[npc_id]
        assert written_line(content, night3, npc, said) in content.smalltalk[npc_id][topic], npc_id
    for npc_id in ("byeolsatang", "britpop", "dawn3am", "sysop", "eunhasu"):
        npc = content.characters[npc_id]
        assert written_line(content, pcbang, npc, said) in content.fallback["act4"].by_npc[npc_id][topic], (
            npc_id
        )


@pytest.mark.parametrize("said", ["은하수님 동생이 다쳤어요?", "상우 형이 죽었어요?", "친구 없는 사람 손"])
def test_the_story_is_not_taken_for_the_players_family(said):
    assert "kin_hurt" not in small_talk(said)


def test_a_sleepless_player_is_not_told_to_stay_up(content, night3):
    npc = content.characters["byeolsatang"]
    assert (
        written_line(content, night3, npc, "한숨도 못 잤어요 어제")
        in content.smalltalk["byeolsatang"]["no_sleep"]
    )
