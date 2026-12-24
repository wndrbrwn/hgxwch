"""주제 분류 v1 (키워드, 정밀도 우선)."""

import pytest

from app.content import load_content
from app.content.loader import default_content_dir
from app.game import EventRunner, SessionStore
from app.game.topics import TopicTracker, classify, confession_items, small_talk


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


@pytest.mark.parametrize(
    ("text", "topic"),
    [
        ("새벽세시님 2시 22분에 무슨 일 있었어요?", "time_222"),
        ("02:22에 들어온 거 봤어요?", "time_222"),
        ("은하수 홈페이지 주소 알아용?", "homepage"),
        ("0000한테 쪽지 보냈다며", "britpop_message"),
        ("필히 인사하라는 말투 아저씨 같은데", "tell_oldword"),
        ("※ 이거 누가 쓰는 표시야", "tell_kome"),
        ("아니였다면 이거 맞춤법 틀렸잖아", "tell_spelling"),
        ("０２：２２에 누가 들어와요?", "time_222"),
        ("００００한테 쪽지 보냈다며", "britpop_message"),
    ],
)
def test_clear_phrases_hit(text, topic):
    assert topic in classify(text)


@pytest.mark.parametrize(
    "text",
    [
        "안녕하세요",
        "오늘 추워요",
        "편지 받았어?",
        "몇 시에 자요?",
        "쪽지 왔다",
        "222번 버스 타고 옴",
        "홈런 쳤다",
    ],
)
def test_ordinary_talk_hits_nothing(text):
    assert classify(text) == set()


@pytest.fixture
def s(content):
    s = SessionStore(content).create()
    s.signup("김철수", "철수★")
    s.connect()
    return s


def test_whisper_records_for_target_only(content, s):
    t = TopicTracker(content)
    s.live.room |= {"새벽세시", "별사탕"}
    t.hear(s, "whisper", "새벽세시", "2시 22분 전에도 있었어요?")
    assert ("dawn3am", "time_222") in s.topics_asked
    assert ("byeolsatang", "time_222") not in s.topics_asked


def test_room_records_for_everyone_present(content, s):
    t = TopicTracker(content)
    s.live.room |= {"별사탕", "0000"}
    t.hear(s, "room", None, "은하수 홈페이지 가 본 사람?")
    assert {("byeolsatang", "homepage"), ("sysop", "homepage")} <= s.topics_asked


def test_trust_or_topic_opens_dawn_whisper(content, s):
    t = TopicTracker(content)
    runner = EventRunner(content)
    s.events_done.add("ev_222")
    s.live.room.add("새벽세시")
    t.hear(s, "whisper", "새벽세시", "아까 2시 22분에 뭐였어요")
    runner.poll(s)
    assert "c_dawn_before" in s.clues


def test_confession_counts_branches_and_sets_confessed_all(content, s):
    t = TopicTracker(content)
    while s.act < 4:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    # 은하수가 PC방에 오기 전에 한 고백은 은하수에게 닿지 않는다
    t.hear(s, "offline", None, "사실 나 대학생 아니야. 삼수생이야.")
    assert ("eunhasu", "confession") not in s.topics_asked and not s.confession_items
    s.events_done.add("ev_eunhasu")
    t.hear(s, "offline", None, "사실 나 대학생 아니야. 삼수생이야.")
    assert ("eunhasu", "confession") in s.topics_asked and "confessed_all" not in s.flags
    t.hear(s, "offline", None, "오타 일부러 낸 거야. 로그 저장해 뒀어.")
    t.hear(s, "offline", None, "98년에 너희 집 문 앞에 내가 있었어.")
    assert "confessed_all" in s.flags


def test_whispered_confession_before_the_last_night_does_not_count(content, s):
    t = TopicTracker(content)
    t.hear(s, "whisper", "은하수", "사실 저 삼수생이에요. 오타도 제가 일부러 냈어요")
    assert ("eunhasu", "confession") not in s.topics_asked and not s.confession_items


def test_loose_topics_cover_every_fallback_topic_in_content():
    """content/fallback의 주제 줄은 플레이어 말로 고를 수 있어야 한다 (아니면 영영 안 나옴)."""
    from pathlib import Path

    import yaml

    from app.game.topics import _LOOSE, _TOPICS, SMALL_TALK

    known = set(_LOOSE) | set(_TOPICS) | {"confession"}  # classify가 고백 갈래를 모아 낸다
    root = Path(__file__).resolve().parents[2] / "content" / "fallback"
    for path in root.glob("*.yaml"):
        for npc, by_topic in yaml.safe_load(path.read_text(encoding="utf-8")).items():
            missing = set(by_topic) - known - {"default"}
            if path.name == "act4.yaml":  # PC방에서는 잡담도 여기 적힌 대사로 받는다
                missing -= {
                    *SMALL_TALK,
                    "listen",
                    "shrug",
                    "told",
                    "bait",
                    "dodge_ask",
                    "dodge_say",
                    "dodge_self",
                }
            assert not missing, f"{path.name}:{npc} 고를 수 없는 주제 {missing}"


def test_loose_topics_do_not_grab_part_of_another_word():
    from app.game.topics import loose_topics

    assert not loose_topics("로그인 어떻게 해요") & {"old_log", "logs_1997"}
    assert "meetup_place" not in loose_topics("어디서 오셨어요?")
    assert "meetup_place" in loose_topics("내일 어디서 만나요?")


def test_loose_topics_are_fallback_only():
    from app.game.topics import classify, loose_topics

    text = "런던 사진 봤어요?"
    assert classify(text) == set()  # 게임 상태용 분류는 그대로 정밀하다
    assert {"london", "photo"} <= loose_topics(text)


@pytest.mark.parametrize(
    ("text", "item"),
    [
        ("저 대학 안 다녀요", "student_lie"),
        ("대학 못 갔어요..", "student_lie"),
        ("네 저 삼수해요", "student_lie"),
        ("삼수 중이에요", "student_lie"),
        ("수능 세 번째 봐요", "student_lie"),
        ("대학생인 척했어요", "student_lie"),
        ("누나가 고쳐준 거 다 저장해놨어요", "typo_log"),
        ("고쳐준 거 맨날 읽어요", "typo_log"),
        ("일부러 틀리게 친 적도 있어", "typo_log"),
        ("그때 문 열어준 사람 저예요", "doorstep"),
        ("모른다고 한 거 나야", "doorstep"),
        ("무서워서 몰라요라고 했어요", "doorstep"),
        ("4번이 저예요", "doorstep"),
        ("찾아왔을 때 제가 거짓말했어요", "doorstep"),
        ("편지 뜯어서 읽었는데 모르는 척했어요", "doorstep"),
        ("저 삼수해요 거짓말해서 미안해요", "student_lie"),
        ("대학 다닌다고 거짓말했어요", "student_lie"),
        ("나 학교 안 다녀", "student_lie"),
        ("학번 얘기한 거 다 지어낸 거예요", "student_lie"),
        ("하수님이 고쳐주는 게 좋아서 일부러 틀렸어요", "typo_log"),
        ("그날 문 연 사람 저예요", "doorstep"),
        ("제가 그 학생이에요", "doorstep"),
        ("그때 모른다고 해서 미안해요", "doorstep"),
        ("현관에서 그런 사람 없다고 했어요", "doorstep"),
        ("저희 집에 오셨잖아요 98년에", "doorstep"),
    ],
)
def test_natural_confessions(text, item):
    assert item in confession_items(text)


@pytest.mark.parametrize(
    "text",
    [
        "새벽세시님이 모른다고 했어요",
        "일곱 집이 전부 모른다고 했어요?",
        "4번 규칙 누가 썼어요",
        "편지 받은 사람 누구예요",
        "너 대학생 아니지",
        "로그 저장했어요?",
        "나 대학생이야",
        "고쳐준 거 고마워요",
        "브릿팝은 대학 못 갔어요?",
        "제 동생이 재수해요",
        "저 편지 뜯어서 봤어요",
        "저희 집 추워요",
        "저 진짜 재수 없는 하루였어요",
        "시삽님이 일부러 지웠죠",
        "98년에 가입했어요",
        "제 친구가 삼수하고 있어요",
    ],
)
def test_not_confessions(text):
    assert confession_items(text) == set()


@pytest.mark.parametrize(
    ("text", "topic"),
    [("저 먼저 잘게요 다들 굿나잇", "bye"), ("수고하세요", "bye"), ("새해에 다들 뭐해요", "holiday")],
)
def test_small_talk_first_pick(text, topic):
    assert small_talk(text)[0] == topic


@pytest.mark.parametrize(
    ("text", "items"),
    [
        ("은하수님이 우리 집 왔을 때 모른다고 했어요", {"doorstep"}),
        ("누나가 찾아왔을 때 몰라요라고 했어요", {"doorstep"}),
        # 남의 얘기, 전해 들은 말, 다른 거짓말은 문 앞 고백이 아니다
        ("은하수님이 왔을 때 모른다고 했대요", set()),
        ("은하수님이 왔을 때 브릿팝님이 모른다고 했어요", set()),
        ("은하수님이 물어봤을 때 대학생이라고 거짓말했어요", set()),
        ("은하수님이 로그 물어봤을 때 모른다고 했어요", set()),
        # 문은 열었다. 안 열어줬다는 말은 받아 주되 고백으로 세지 않는다
        ("제가 문을 안 열어줬어요", set()),
    ],
)
def test_the_doorstep_confession_without_saying_i(text, items):
    assert confession_items(text) - {"student_lie"} == items


@pytest.mark.parametrize(
    ("text", "first"),
    [
        ("창문에 누가 서 있어요", "window_man"),
        ("불 꺼도 돼요?", "may_i"),
        ("갑자기 불이 꺼졌어요", "dark"),
        ("전화 받으면 안 돼요?", "may_i"),
        ("나가면 안 돼요?", "leave_room"),
        ("부모님 안 계세요", "stay"),
        ("심장이 너무 빨리 뛰어요", "scared"),
        ("여기 원래 이런 데예요?", "this_place"),
        ("사진 배경 내 방이잖아 어떻게 찍었어", "photo_room"),
        ("전화에서 제 목소리가 났어요", "phone_voice"),
        ("문 앞에 쌓인 신문 누가 치워요", "newspapers"),
        ("양복 입고 어디 가세요 낮에", "suit_day"),
        ("앨범에 모르는 사람 있던데 걔 누구야", "album_who"),
        ("제 동생이 문을 안 열어줘요", "door_shut"),
        ("엘리베이터가 혼자 5층에 섰어요", "lift"),
        ("은하수님 전화번호 알아요?", "her_contact"),
        ("저 대화명 뭐로 할까요", "name_pick"),
        ("회원 명단 볼 수 있어요?", "roster"),
        ("방금 전화 끊겼었어요", "line_cut"),
        ("자료실에서 뭐 받으면 돼요", "library"),
        ("규칙 다 외웠어요", "know_rules"),
        ("비번 바꾸는 법 알려주세요", "pw_change"),
        ("혹시 저 아세요?", "acquaint"),
        ("설명해주세요", "again"),
        ("여자분이세요?", "man_woman"),
        ("언제 제대하셨어요", "army"),
    ],
)
def test_small_talk_goes_to_the_right_topic(text, first):
    assert small_talk(text)[:1] == [first]


@pytest.mark.parametrize("text", ["제 대화명이 바뀌었어요", "제 대화 보고 있어요?", "제대로 말해 주세요"])
def test_my_chat_is_not_the_army(text):
    assert "army" not in small_talk(text)


def test_blaming_us_is_not_blaming_someone_else():
    assert "your_fault" in small_talk("당신들 때문이잖아요")
    assert "your_fault" not in small_talk("선생님 때문에 왔어요")


def test_topic_patterns_are_compiled_once(monkeypatch):
    """주제가 re 모듈의 캐시(512개)보다 많아 말 한마디마다 0.1초씩 다시 컴파일하던 문제."""
    from app.game import topics

    def boom(*_):
        raise AssertionError("말을 들을 때 패턴을 새로 컴파일했다")

    monkeypatch.setattr(topics.re, "compile", boom)
    for text in ("상우 어디 있어요", "바다 가 봤어요", "규칙 누가 썼어요"):
        small_talk(text)
        topics.loose_topics(text)
        confession_items(text)
