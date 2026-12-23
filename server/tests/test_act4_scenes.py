"""4막 PC방: 고백 장면의 순서와 갈래, 지목 반응."""

import asyncio
from datetime import timedelta

import pytest

from app.ai import NpcDialogue, RuleValidator
from app.api.models import RuleNoteEntry
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import EventRunner, SessionStore
from app.game.endings import EndingJudge
from app.game.session import ChatLine
from app.game.topics import TopicTracker
from app.llm.fake import FakeProvider


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


@pytest.fixture
def s(content):
    s = SessionStore(content).create()
    s.signup("한지우", "지우개")
    while s.act < 4:
        s.clock.set_time(s.clock.night.end)
        s.clock.next_night()
    s.connect()
    s.scene, s.screen = "sc_pcbang", "offline"
    return s


def _until(s, runner, hhmm):
    h, m = (int(x) for x in hhmm.split(":"))
    end = s.clock.night.start.replace(hour=h, minute=m)
    out = []
    while s.clock.now < end:
        s.clock.set_time(min(end, s.clock.now + timedelta(minutes=1)))
        out += runner.poll(s)
    return [e.line for e in out if getattr(e, "step", "") == "chat"]


def test_everyone_speaks_before_the_reveal(content, s):
    lines = _until(s, EventRunner(content), "23:17")
    assert {"confront_started", "confront_done"} <= s.flags
    order = [
        lines.index(t)
        for t in ("1메가 안 됨.", "그니까 저는 아닌 거죠?", "뭐라고 쳤는데.", "다들 그날 얘기를 하네.")
    ]
    assert order == sorted(order)


def test_authorship_only_comes_out_when_the_player_holds_evidence(content, s):
    plain = " ".join(_until(s, EventRunner(content), "23:17"))
    assert "정모가 없었다고 적으면" not in plain and "별은용" not in plain


def test_confession_branches_follow_clues(content, s):
    s.clues |= {"c_tell_kome", "c_react_byeolsatang", "c_london_name", "c_log_plea"}
    said = " ".join(_until(s, EventRunner(content), "23:17"))
    for part in ("정모가 없었다고 적으면", "별은용", "여자친구 없어", "Y2K 대비를 물어봤음"):
        assert part in said
    assert {"britpop_told_lie", "byeol_told_words"} <= s.flags


def test_confession_uses_no_real_names(content, s):
    s.clues |= {"c_tell_kome", "c_react_byeolsatang", "c_london_name", "c_log_plea"}
    said = " ".join(_until(s, EventRunner(content), "23:17"))
    names = [n for n in content.truth.real_names.values() if not n.startswith("{")]
    assert not any(n in said or n[1:] in said for n in names)


def test_accusation_gets_an_answer_from_the_accused(content, s):
    j = EndingJudge(content)

    def accuse(no, who):
        return j.accusation_reaction(s, who, j.accuse(s, no, who))

    assert accuse(5, "0000")[0].line == "증거 있음?"  # 맞아도 근거가 없으면
    s.clues.add("c_tell_kome")
    assert "인정함" in accuse(8, "0000")[0].line
    assert accuse(4, "새벽세시")[0].line.endswith("안 보냈는데요")  # 아무도 쓰지 않은 규칙
    s.clues.add("c_react_chulgeun")
    assert accuse(7, "출근중")[0].step == "screen_insert"  # 빈자리 모니터
    assert accuse(3, "은하수") == []  # 아직 오지 않았다
    assert accuse(11, "none") == []


def test_every_rule_author_can_acknowledge(content):
    lines = content.common.rule_note["accusation_lines"]
    for r in content.rules.rules:
        assert (r.no in lines["acknowledged"]) == (r.author is not None), r.no


def test_eunhasu_answers_a_confession_in_written_words(content, s):
    provider = FakeProvider(["안 나와야 하는 말"])
    d = NpcDialogue(content, provider, RuleValidator())
    tracker = TopicTracker(content)
    s.events_done.add("ev_eunhasu")
    s.flags.add("mod_names_seen")

    def say(text):
        tracker.hear(s, "offline", None, text)

        async def go():
            return [e async for e in d.reply(s, "offline", None, text)]

        return [e.chunk for e in asyncio.run(go()) if e.type == "npc_message"]

    assert say("저 사실 삼수생이에요")[0] == "알아."
    assert say("고쳐준 거 다 저장해놨어요")[0] == "...그걸 왜 모아."
    assert say("그때 모른다고 한 거 저예요") == [
        "......",
        "그때는 '몰라요'였어.",
        "다 말했네.",
        "고맙다고는 안 할게.",
    ]
    assert "confessed_all" in s.flags and provider.calls == []
    say("그때 모른다고 한 거 저예요")  # 두 번째부터는 평소처럼
    assert provider.calls


def test_across_the_table_the_last_speaker_answers(content, s):
    d = NpcDialogue(content, FakeProvider(["..."]), RuleValidator())
    s.events_done.add("ev_eunhasu")
    s.chat_log.append(ChatLine("은하수", "편지는 내가 보냈어. 한 번."))
    assert d.choose_responder(s, "offline", None, "편지 왜 보냈어요?").handle == "은하수"
    assert d.choose_responder(s, "offline", None, "브릿팝은 알았어요?").handle == "브릿팝"


def _reach_midnight(s, runner):
    for _ in range(400):
        if "ev_midnight" in s.events_done:
            return
        s.clock.set_time(s.clock.now + timedelta(minutes=1))
        runner.poll(s)
    raise AssertionError("자정에 닿지 못했다")


def test_whole_path_to_each_ending(content):
    """21:00 PC방에 앉아 실제 이벤트와 행동만으로 엔딩 A~D에 닿는다 (플래그를 손으로 켜지 않는다)."""
    authors = {3: "은하수", 5: "0000", 6: "새벽세시", 7: "출근중", 8: "0000", 9: "별사탕"}
    authors |= dict.fromkeys((4, 10, 11, 12), "none")
    reached = {}
    for want, choice in {"A": "mc_send", "B": "mc_keep", "C": "mc_tell", "D": "mc_page"}.items():
        s = SessionStore(content).create()
        s.signup("한지우", "지우개")
        while s.act < 4:
            s.clock.set_time(s.clock.night.end)
            s.clock.next_night()
        s.connect()
        runner, judge, tracker = EventRunner(content), EndingJudge(content), TopicTracker(content)
        while "mod_names_seen" not in s.flags:
            s.clock.set_time(s.clock.now + timedelta(minutes=1))
            runner.poll(s)
        if want == "C":
            for text in ("저 삼수생이에요", "고쳐준 거 다 저장해놨어요", "그때 모른다고 한 거 저예요"):
                tracker.hear(s, "offline", None, text)
        if want == "D":
            runner.act_on(s, "player_action", action="zoom", target="notebook_page", region="corner")
            for no, who in authors.items():
                judge.write_note(s, RuleNoteEntry(rule_no=no, author_guess=who))
        _reach_midnight(s, runner)
        to = [f"친구{i}" for i in range(7)] if want == "A" else None
        reached[want] = judge.choose(s, choice, to, "나 왔어")
        assert judge.scene(want, s) and judge.epilogue(want)
    assert reached == {k: k for k in "ABCD"}


def _screens(content, s):
    s.events_done |= {"ev_confront_eunhasu"}
    s.clock.set_time(s.clock.night.start.replace(hour=23, minute=10))
    s.events_done |= {e.id for e in content.acts["act4"].events if e.id not in ("ev_monitors",)}
    return [e.text for e in EventRunner(content).poll(s) if getattr(e, "step", "") == "screen_insert"]


def test_monitors_show_what_the_player_erased(content, s):
    for text in ("은하수 님 좋아해요", "밥", "사실 대학생 아닌데", "내 번호 010-1234-5678", "음 그냥"):
        s.traces.record("n2", 2, text)
    got = _screens(content, s)
    assert len(got) == 3 and "사실 대학생 아닌데" in got and "은하수 님 좋아해요" in got
    assert not any("010" in t for t in got)  # 개인정보는 되돌리지 않는다


def test_monitors_stay_dark_when_nothing_was_erased(content, s):
    assert _screens(content, s) == []


# ------------------------------------------------------------------ 흘린 말을 들은 사람이 챙겨 온다


def _brought(content, s, *told, whisper=False):
    from app.game.recall import Told

    for topic, npcs in told:
        s.told[topic] = Told("n1", **{"whisper" if whisper else "room": set(npcs)})
    runner, out = EventRunner(content), []
    while s.clock.now < s.clock.night.start.replace(hour=21, minute=29):
        s.clock.set_time(s.clock.now + timedelta(minutes=1))
        out += runner.poll(s)
    return " ".join(str(getattr(e, "line", None) or getattr(e, "text", "")) for e in out)


def test_someone_brings_one_thing_for_what_the_player_let_slip(content, s):
    text = _brought(content, s, ("cold", ["byeolsatang", "chulgeun"]), ("ramen", ["byeolsatang"]))
    assert "귤 두 개" in text and "약국 봉투" in text and "필히 챙겨 드시오." in text
    assert "김밥" not in text and "식권" not in text


def test_nobody_brings_anything_when_nothing_was_said(content, s):
    text = _brought(content, s)
    assert "귤" not in text and "빈자리 책상" not in text


def test_a_whispered_word_is_not_brought_up_at_the_table(content, s):
    text = _brought(content, s, ("cold", ["byeolsatang", "chulgeun"]), whisper=True)
    assert "귤" not in text and "빈자리 책상" not in text


def test_the_camera_moves_to_the_empty_seat(content, s):
    from app.game.recall import Told

    s.told["cold"] = Told("n1", room={"chulgeun"})
    s.events_done |= {"ev_arrive", "ev_seats", "ev_brought"}
    s.clock.set_time(s.clock.night.start.replace(hour=21, minute=25))
    out = [e for e in EventRunner(content).poll(s) if getattr(e, "event_id", "") == "ev_brought_seat"]
    steps = [(e.step, getattr(e, "still", None)) for e in out]
    assert steps[0] == ("vhs_still", "chulgeun_seat_cold") and steps[1][0] == "narration"


# ------------------------------------------------------------------ 0000이 뽑아 온 집계


@pytest.mark.parametrize(
    ("erased", "traces", "read", "event"),
    [
        (3, True, True, "ev_tally_paper"),
        (0, True, True, "ev_tally_paper_zero"),
        (0, False, True, None),
        (3, True, False, None),
    ],
)
def test_the_printed_count_follows_what_was_read(content, s, erased, traces, read, event):
    from app.game import usage

    for i in range(erased):
        s.traces.record("n2", 2, f"지운 문장 {i}번")
    s.traces.enabled = traces
    if read:
        usage.fill(s, content.bbs["bbs_a3_f_usage"].body)
    s.events_done |= {"ev_arrive", "ev_seats", "ev_brought", "ev_eunhasu", "ev_same_seat"}
    s.clock.set_time(s.clock.night.start.replace(hour=21, minute=50))
    runner, out = EventRunner(content), []
    for _ in range(40):
        out += runner.poll(s)
        s.show_sec = (s.show_sec or 0.0) + 1
    ids = {getattr(e, "event_id", "") for e in out}
    stills = [e.still for e in out if getattr(e, "step", "") == "vhs_still"]
    assert stills == ([f"tally_paper:{erased}:{s.handle}"] if event else [])
    assert {i for i in ids if i.startswith("ev_tally")} == ({event} if event else set())
