"""세션·상태 머신·게임 시계·96시간 카운트다운."""

from datetime import datetime
from pathlib import Path

import pytest

from app.content import validate_content
from app.game import COUNTDOWN_HOURS, GameClock, GameError, NightSpan, SessionStore
from app.game.session import build_clock

FIXTURE = Path(__file__).parent / "fixtures" / "content_min"


def _span(i: int, act: int, day: int, end_day: int) -> NightSpan:
    return NightSpan(f"n{i}", act, datetime(1999, 12, day, 23), datetime(1999, 12, end_day, 4))


def real_clock() -> GameClock:
    """content/acts의 5개 밤과 같은 구성 (실제 content는 사람이 관리하므로 복제)."""
    return GameClock(
        [
            _span(1, 1, 27, 28),
            _span(2, 2, 28, 29),
            _span(3, 3, 29, 30),
            _span(4, 3, 30, 31),
            NightSpan("n5", 4, datetime(1999, 12, 31, 19), datetime(2000, 1, 1, 0, 30)),
        ]
    )


@pytest.fixture
def store() -> SessionStore:
    bundle, _ = validate_content(FIXTURE)
    assert bundle is not None
    return SessionStore(bundle, clock_factory=real_clock)


def online(store: SessionStore):
    s = store.create()
    s.signup("김철수", "달빛")
    s.connect()
    return s


def at_letter(store: SessionStore):
    s = online(store)
    s.tick(60)  # 00:00 편지
    s.start_countdown()
    return s


def test_build_clock_reads_nights_from_content():
    bundle, _ = validate_content(FIXTURE)
    assert bundle is not None
    c = build_clock(bundle)
    assert [(n.id, n.act) for n in c.nights] == [("n1", 1)]
    assert c.now == datetime(1999, 12, 27, 23, 0)


def test_clock_clamps_at_night_end_and_blocks_early_next():
    c = real_clock()
    c.advance(60)
    with pytest.raises(ValueError):
        c.next_night()
    c.advance(10_000)
    assert c.now == c.night.end and c.night_over
    assert c.next_night().id == "n2"
    assert c.now == datetime(1999, 12, 28, 23, 0)


def test_clock_cannot_go_back():
    c = real_clock()
    c.advance(30)
    with pytest.raises(ValueError):
        c.advance(-1)
    with pytest.raises(ValueError):
        c.set_time(datetime(1999, 12, 27, 23, 0))


def test_countdown_none_before_letter(store):
    assert store.create().to_state().countdown_seconds is None


def test_countdown_96h_from_letter_ends_at_millennium(store):
    s = at_letter(store)
    assert s.clock.countdown_seconds() == COUNTDOWN_HOURS * 3600
    assert s.clock.deadline == datetime(2000, 1, 1, 0, 0)


def test_countdown_not_extended_by_second_start(store):
    s = at_letter(store)
    s.tick(60)
    s.start_countdown()
    assert s.clock.deadline == datetime(2000, 1, 1, 0, 0)


def test_countdown_keeps_running_across_nights(store):
    s = at_letter(store)
    s.advance_night()  # n2 12/28 23:00
    # 12/28 00:00 + 96h = 1/1 00:00. 12/28 23:00이면 73시간 남음
    assert s.clock.countdown_seconds() == 73 * 3600
    assert s.act == 2 and s.night == "n2"


def test_flow_signup_modem_menu(store):
    s = store.create()
    assert s.screen == "member_check" and not s.connected
    s.signup("김철수", "달빛")
    assert s.screen == "modem" and not s.connected
    s.connect()
    assert s.screen == "main_menu" and s.connected


def test_signup_only_once_and_connect_requires_modem(store):
    s = store.create()
    with pytest.raises(GameError):
        s.connect()
    s.signup("김철수", "달빛")
    with pytest.raises(GameError):
        s.signup("김철수", "달빛")


def test_move_requires_connection(store):
    s = store.create()
    with pytest.raises(GameError) as e:
        s.move("club")
    assert e.value.code == "not_connected"


def test_move_rules(store):
    s = online(store)
    with pytest.raises(GameError):  # 메인 메뉴에서 대화방 직행 불가
        s.move("chat_room")
    s.move("club")
    s.move("chat_room")
    assert s.screen == "chat_room"
    for target in ("offline", "ending"):
        with pytest.raises(GameError) as e:
            s.move(target)  # type: ignore[arg-type]
        assert e.value.code == "forbidden_screen"
    with pytest.raises(GameError):
        s.move("member_check")


@pytest.mark.parametrize("overlay", ["letter", "rule_note"])
def test_return_to_chat_room_from_overlay(store, overlay):
    s = online(store)
    s.move("club")
    s.move("chat_room")
    s.move(overlay)
    s.move("chat_room")  # 편지함·규칙 노트에서 대화방으로 바로 돌아온다
    assert s.screen == "chat_room"
    s.move("bbs")
    with pytest.raises(GameError):  # 다른 화면에서는 여전히 동호회를 거친다
        s.move("chat_room")


def test_tick_disconnects_at_night_end(store):
    s = online(store)
    assert s.tick(60) is False and s.connected
    assert s.tick(10_000) is True
    assert not s.connected and s.clock.night_over


def test_advance_night_resets_to_modem(store):
    s = online(store)
    s.move("club")
    s.advance_night()
    assert (s.night, s.act, s.screen, s.connected) == ("n2", 2, "modem", False)
    s.connect()
    assert s.screen == "main_menu"


def test_advance_past_last_night(store):
    s = online(store)
    for _ in range(4):
        s.advance_night()
    assert s.night == "n5" and s.act == 4
    with pytest.raises(GameError) as e:
        s.advance_night()
    assert e.value.code == "last_night"


def test_state_hides_real_name(store):
    s = online(store)
    assert "김철수" not in s.to_state().model_dump_json()
    assert s.to_state().handle == "달빛"


def test_store_token_check(store):
    s = store.create()
    assert store.get(s.session_id, s.token) is s
    with pytest.raises(GameError) as e:
        store.get(s.session_id, "bad")
    assert e.value.code == "invalid_token"
    with pytest.raises(GameError) as e:
        store.get("nope", "x")
    assert e.value.code == "session_not_found"


def test_countdown_always_ends_at_midnight_of_2000():
    """편지를 04:00에 처리해도(1막을 일찍 끝냄) 마감은 2000년 1월 1일 0시다."""
    from datetime import datetime

    from app.game.clock import GameClock, NightSpan

    clock = GameClock([NightSpan("n1", 1, datetime(1999, 12, 27, 23), datetime(1999, 12, 28, 4))])
    clock.set_time(datetime(1999, 12, 28, 4))
    clock.start_countdown(96)
    assert clock.deadline == datetime(2000, 1, 1)
