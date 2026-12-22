"""세션 저장: 서버를 껐다 켜도 이어 간다. 본명이 들어 있으므로 켤 때만 켜지고, 끝나면 지워진다."""

import stat
import time
from datetime import timedelta

import pytest

from app.content import load_content
from app.content.loader import default_content_dir
from app.game import EventRunner, SessionStore
from app.game.persist import SessionFile, dumps, loads
from app.game.session import ChatLine, GameError


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


def played(content, store):
    """1막을 02:22 연출 중간까지 진행한 세션 (연출, 규칙 위반, 흔적이 모두 있다)."""
    s = store.create()
    s.signup("김철수", "철수★")
    runner = EventRunner(content)
    runner.open_game(s)
    s.connect()
    s.move("club")
    s.move("chat_room")
    s.traces.record(s.night, s.act, "은하수야 어디 있어", 1200, 3.5)
    s.chat_log.append(ChatLine("철수★", "안녕"))
    s.topics_asked.add(("sysop", "letter"))
    s.clock.start_countdown()
    s.live.greet_due["별사탕"] = time.monotonic() - 500
    for _ in range(400):
        runner.poll(s)
        s.clock.advance(0.5)
        if any(p.event_id == "ev_222" for p in s.playbacks):
            break
    assert s.playbacks
    return s


def test_roundtrip_keeps_everything_the_game_reads(content) -> None:
    store = SessionStore(content)
    s = played(content, store)
    again = loads(dumps(s), store._clock_factory)
    for name in (
        "real_name",
        "handle",
        "screen",
        "letters",
        "events_done",
        "topics_asked",
        "chat_log",
        "traces",
        "playbacks",
    ):
        assert getattr(again, name) == getattr(s, name), name
    assert again.clock.iso() == s.clock.iso()
    assert again.clock.deadline == s.clock.deadline
    assert again.live.greet_due["별사탕"] > time.monotonic()  # 꺼져 있던 동안 인사를 안 한 것으로 보지 않는다


def test_restart_resumes_and_continues_the_running_event(content, tmp_path) -> None:
    path = tmp_path / "x-sessions.db"
    first = SessionStore(content, file=SessionFile(path))
    s = played(content, first)
    first.save_all()
    first.file.close()
    assert stat.S_IMODE(path.stat().st_mode) == 0o600

    second = SessionStore(content, file=SessionFile(path))
    with pytest.raises(GameError, match="invalid_token"):
        second.get(s.session_id, "남의 토큰")
    back = second.get(s.session_id, s.token)
    runner = EventRunner(content)
    for _ in range(200):
        runner.poll(back)
        back.clock.now = min(back.clock.now + timedelta(minutes=0.5), back.clock.night.end)
        if "ev_222" in back.events_done:
            break
    assert "ev_222" in back.events_done


def test_ending_and_expiry_delete_the_row(content, tmp_path) -> None:
    file = SessionFile(tmp_path / "x-sessions.db")
    store = SessionStore(content, file=file, idle_ttl_sec=100)
    s = played(content, store)
    store.save_all()
    s.ending = "B"
    store.save_all()
    assert file._db.execute("SELECT count(*) FROM sessions").fetchone() == (0,)
    assert "김철수".encode() not in (tmp_path / "x-sessions.db").read_bytes()

    s.ending = None
    store.save_all()
    file._db.execute("UPDATE sessions SET used_at = used_at - 1000")
    assert file.load(s.session_id, store._clock_factory, 100) is None


def test_broken_row_starts_over_without_logging_its_content(content, tmp_path, caplog) -> None:
    file = SessionFile(tmp_path / "x-sessions.db")
    file._db.execute(
        "INSERT INTO sessions VALUES ('s', 1, ?, ?)", (time.time(), '{"~":"data","c":"김철수","v":{}}')
    )
    assert file.load("s", lambda: None, 0) is None
    assert "김철수" not in caplog.text


def test_off_by_default_and_only_with_a_sqlite_file(monkeypatch, tmp_path) -> None:
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path}/a.db")
    monkeypatch.delenv("SESSION_PERSIST", raising=False)
    assert SessionFile.from_env() is None
    monkeypatch.setenv("SESSION_PERSIST", "1")
    assert SessionFile.from_env() is not None
    assert (tmp_path / "a-sessions.db").exists()
    monkeypatch.setenv("DATABASE_URL", "postgresql://x")
    assert SessionFile.from_env() is None


def test_restored_scene_does_not_wait_on_the_old_clock():
    from datetime import timedelta

    from app.content import load_content
    from app.content.loader import default_content_dir
    from app.game import EventRunner, SessionStore
    from app.game.persist import dumps, loads
    from app.game.session import build_clock

    content = load_content(default_content_dir())
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    s.connect()
    s.show_sec = 500.0
    runner = EventRunner(content)
    s.clock.set_time(s.clock.night.start + timedelta(minutes=20))
    runner.poll(s)
    assert s.playbacks and s.playbacks[0].hold_until > 500
    back = loads(dumps(s), lambda: build_clock(content))
    back.show_sec = 0.0
    assert runner.poll(back)  # 이어서 바로 다음 줄이 나온다


def test_chatter_does_not_wait_on_the_clock_of_a_restarted_machine(content) -> None:
    store = SessionStore(content)
    s = played(content, store)
    s.chatter.due = s.chatter.blocked_since = time.monotonic() + 100_000
    s.chatter.typing = "별사탕"
    again = loads(dumps(s), store._clock_factory)
    assert again.chatter.due <= time.monotonic()
    assert again.chatter.typing is None and again.chatter.blocked_since is None


def test_the_server_saves_while_running_and_on_shutdown(content, tmp_path, monkeypatch) -> None:
    import asyncio

    from fastapi import FastAPI

    from app import main
    from app.game import persist

    monkeypatch.setattr(persist, "SAVE_EVERY_SEC", 0.01)
    path = tmp_path / "s.db"
    app = FastAPI()
    app.state.dialogue = None  # 미리 꽂아 둔 앱처럼
    store = app.state.sessions = SessionStore(content, file=SessionFile(path))
    s = played(content, store)
    calls = []
    real = store.save_all

    def flaky():
        calls.append(1)
        if len(calls) == 1:
            raise OSError("disk")  # 한 번 실패해도 다음에 저장한다
        real()

    monkeypatch.setattr(store, "save_all", flaky)

    async def run():
        async with main._lifespan(app):
            while len(calls) < 3:
                await asyncio.sleep(0.01)
            s.handle = "마지막"
        return len(calls)

    assert asyncio.run(asyncio.wait_for(run(), 10)) >= 4
    again = SessionStore(content, file=SessionFile(path)).get(s.session_id, s.token)
    assert again.handle == "마지막"
