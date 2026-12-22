"""플레이어 흔적: PII 필터, 저장, 자리별 선택, style_mimic, input_trace 액션."""

import pytest
from fastapi.testclient import TestClient

from app.content import load_content
from app.content.loader import default_content_dir
from app.game import EventRunner, PuzzleJudge, SessionStore
from app.game.traces import PiiFilter, PlayerTraces, TraceSelector, echo_text, style_mimic
from app.main import create_app

PII = PiiFilter()


@pytest.mark.parametrize(
    ("text", "reason"),
    [
        ("010-1234-5678", "phone"),
        ("981225-1234567", "rrn"),
        ("a@b.com", "email"),
        ("서울시 마포구 서교동", "address"),
        ("씨 발", "profanity"),
        ("   ", "empty"),
        ("０１０－１２３４－５６７８", "phone"),
        ("abc＠naver．com", "email"),
        ("공일공 일이삼사 오육칠팔", "phone"),
        ("ㅅㅂ", "profanity"),
    ],
)
def test_pii_blocks(text, reason):
    v = PII.check(text)
    assert not v.ok and v.reason == reason


def test_own_name_allowed_but_other_pii_still_blocked():
    assert PII.check("한지우예요", "한지우").ok
    assert not PII.check("한지우 010-1234-5678", "한지우").ok


def test_numeric_real_name_does_not_hide_a_phone_number():
    assert not PII.check("010-1234-5678", "010-1234").ok
    assert not PII.check("abc@naver.com", "abc@").ok


def test_disabled_traces_store_nothing():
    t = PlayerTraces(enabled=False)
    assert t.record("n1", 1, "지운 문장", 3000, 4.0) is False
    assert not t.deleted and t.hesitation_ms is None


def test_record_ignores_short_and_duplicate():
    t = PlayerTraces()
    assert not t.record("n1", 1, "ㅇ")
    assert t.record("n1", 1, "  안녕하세요  ")
    assert not t.record("n1", 1, "안녕하세요")
    assert [d.text for d in t.deleted] == ["안녕하세요"]


def _traces():
    t = PlayerTraces()
    t.record("n1", 1, "은하수 님 혹시")
    t.record("n1", 1, "내 번호는 010-1234-5678")
    t.record("n2", 2, "오늘 날씨 좋네요 정말로")
    t.record("n3", 3, "씨발")
    return t


def test_selector_never_returns_pii():
    sel = TraceSelector()
    t = _traces()
    assert sel.latest(t) == "오늘 날씨 좋네요 정말로"
    assert sel.midnight_echo(t) == ["은하수 님 혹시", "오늘 날씨 좋네요 정말로"]
    everything = [sel.latest(t), *sel.midnight_echo(t), *sel.pcbang_monitors(t), sel.for_rule10(t)]
    assert all(x is None or PII.check(x).ok for x in everything)


def test_rule10_prefers_eunhasu_related_in_acts_1_2():
    sel = TraceSelector()
    assert sel.for_rule10(_traces()) == "은하수 님 혹시"
    only_act3 = PlayerTraces()
    only_act3.record("n3", 3, "나중에 지운 문장")
    assert sel.for_rule10(only_act3) is None


def test_pcbang_picks_keyword_weighted_top3():
    sel = TraceSelector()
    t = PlayerTraces()
    for txt in ["그냥 아무 말이나 길게 길게 적어봄", "은하수 님 거기 있어요", "대학생이세요", "짧은말"]:
        t.record("n1", 1, txt)
    top = sel.pcbang_monitors(t)
    assert len(top) == 3 and top[0] == "은하수 님 거기 있어요" and "대학생이세요" in top


def test_style_mimic_and_fallback():
    out = style_mimic(["안녕하세요ㅎㅎ", "네 알겠어요ㅎㅎ"])
    assert out and out.endswith("ㅎㅎ") and PII.check(out).ok
    assert style_mimic([]) is None
    off = PlayerTraces(enabled=False)
    off.deleted.append(_traces().deleted[0])  # 꺼진 세션은 저장돼 있어도 쓰지 않는다
    assert TraceSelector().latest(off) is None
    assert echo_text(TraceSelector(), off, "latest", None, ["네ㅋㅋ", "좋아요ㅋㅋ"]).endswith("ㅋㅋ")


@pytest.fixture
def client():
    content = load_content(default_content_dir())
    app = create_app()
    app.state.content = content
    app.state.sessions = SessionStore(content)
    app.state.events = EventRunner(content)
    app.state.puzzle = PuzzleJudge(content, app.state.events)
    app.state.clock_scale = 1.0
    app.state.events_interval = 0
    return TestClient(app)


def _session(client, record_input):
    body = client.post("/api/sessions", json={"record_input": record_input}).json()
    return f"/api/sessions/{body['session_id']}", {"X-Session-Token": body["token"]}, body["session_id"]


@pytest.mark.parametrize(("record", "stored"), [(True, True), (False, False)])
def test_input_trace_action(client, record, stored):
    base, h, sid = _session(client, record)
    res = client.post(
        f"{base}/actions",
        headers=h,
        json={"type": "input_trace", "deleted_text": "지운 말", "chars_per_sec": 3.0},
    )
    assert res.status_code == 200 and res.json()["accepted"] is stored
    s = client.app.state.sessions.get(sid, h["X-Session-Token"])
    assert bool(s.traces.deleted) is stored


@pytest.mark.parametrize(
    "text",
    ["카드 1234/5678/9012/3456", "계좌 110,234,567,890", "주민 990101/1234567", "카드 (1234)5678-9012"],
)
def test_long_numbers_split_by_slash_comma_or_brackets_are_blocked(text):
    assert PiiFilter().check(text).reason == "long_digits"


@pytest.mark.parametrize(
    "text", ["12/31 02:22에 보자", "2000. 1. 1 00:00 카운트다운", "1999년 12월 31일 23:59"]
)
def test_dates_and_times_still_pass(text):
    assert PiiFilter().check(text).ok
