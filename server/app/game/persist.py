"""세션을 서버 밖(이 PC의 SQLite 파일)에 남긴다. 서버를 껐다 켜도 이어서 접속할 수 있게.

세션에는 본명과 지운 문장이 들어 있다. 그래서
- `SESSION_PERSIST=1`일 때만 켠다 (기본은 꺼짐. 공개 서버에서 모르는 사이에 켜지지 않게).
- 파일은 주인만 읽고 쓴다(0600). 내용은 로그에 남기지 않는다.
- 엔딩을 봤거나 오래 쓰지 않은 세션은 지운다.
pickle은 쓰지 않는다. 아래 목록에 있는 자료형만 읽어 들인다.
"""

from __future__ import annotations

import contextlib
import dataclasses
import json
import logging
import os
import sqlite3
import threading
import time
from collections import OrderedDict
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any

from pydantic import BaseModel

if TYPE_CHECKING:
    from app.game.session import GameSession

log = logging.getLogger("hgxwch.persist")

SAVE_EVERY_SEC = 5.0
VERSION = 1
# 서버가 다시 뜨면 뜻이 없어지는 것(프로세스 시계)과 기록용
_TRANSIENT = frozenset(
    {
        "last_said",
        "last_stream",
        "last_wall",
        "show_sec",
        "stream_gen",
        "sent_msgs",
        "director_log",
        "source",
        "line_sent",
        "memo_sent",
    }
)


def _classes() -> dict[str, type]:
    from app.api import models
    from app.content import schemas
    from app.game import chatter, events, guestbook, memory, recall, rules, session, tally, traces, typo

    out: dict[str, type] = {}
    for mod in (session, rules, memory, recall, traces, typo, tally, chatter, events, guestbook):
        for name, c in vars(mod).items():
            if isinstance(c, type) and dataclasses.is_dataclass(c) and c.__module__ == mod.__name__:
                out[name] = c
    for mod in (models, schemas):
        for name, c in vars(mod).items():
            if isinstance(c, type) and issubclass(c, BaseModel) and c.__module__ == mod.__name__:
                out.setdefault(name, c)
    return out


def encode(v: Any) -> Any:
    from app.game.clock import GameClock

    if v is None or isinstance(v, (bool, int, float, str)):
        return v
    if isinstance(v, datetime):
        return {"~": "time", "v": v.isoformat()}
    if isinstance(v, (list, tuple, set, frozenset)):
        items = [encode(x) for x in v]
        return items if isinstance(v, list) else {"~": type(v).__name__, "v": items}
    if isinstance(v, dict):
        return {"~": "dict", "v": [[encode(k), encode(x)] for k, x in v.items()]}
    if isinstance(v, GameClock):
        return {"~": "clock", "night": v.night.id, "now": encode(v.now), "deadline": encode(v.deadline)}
    if isinstance(v, BaseModel):
        return {"~": "model", "c": type(v).__name__, "v": v.model_dump(mode="json", by_alias=True)}
    if dataclasses.is_dataclass(v) and not isinstance(v, type):
        fields = {
            f.name: encode(getattr(v, f.name)) for f in dataclasses.fields(v) if f.name not in _TRANSIENT
        }
        return {"~": "data", "c": type(v).__name__, "v": fields}
    raise TypeError(f"저장할 수 없는 자료형: {type(v).__name__}")


class _Decoder:
    def __init__(self, new_clock: Callable[[], Any]) -> None:
        self._new_clock = new_clock
        self._classes = _classes()

    def __call__(self, v: Any) -> Any:
        if isinstance(v, list):
            return [self(x) for x in v]
        if not isinstance(v, dict):
            return v
        kind = v["~"]
        if kind == "time":
            return datetime.fromisoformat(v["v"])
        if kind in ("tuple", "set", "frozenset"):
            return {"tuple": tuple, "set": set, "frozenset": frozenset}[kind](self(x) for x in v["v"])
        if kind == "dict":
            return {self(k): self(x) for k, x in v["v"]}
        if kind == "clock":
            clock = self._new_clock()
            clock.restore(v["night"], self(v["now"]), self(v["deadline"]))
            return clock
        cls = self._classes[v["c"]]
        if kind == "model":
            return cls.model_validate(v["v"])  # type: ignore[attr-defined]
        names = {f.name for f in dataclasses.fields(cls)}
        return cls(**{k: self(x) for k, x in v["v"].items() if k in names})


def dumps(s: GameSession) -> str:
    return json.dumps(encode(s), ensure_ascii=False, separators=(",", ":"))


def loads(raw: str, new_clock: Callable[[], Any], greet_window_sec: float = 60.0) -> GameSession:
    s: GameSession = _Decoder(new_clock)(json.loads(raw))
    # 인사 마감은 프로세스 시계 기준이라 지금부터 다시 센다. 껐다 켠 사이에 어긴 것으로 보지 않는다
    now = time.monotonic()
    s.live.greet_due = dict.fromkeys(s.live.greet_due, now + greet_window_sec)
    # 수다 시각도 프로세스 시계다. 기계를 다시 켜면 작아져서, 그대로 두면 다음 줄이 며칠 뒤가 된다
    s.chatter.due = 0.0
    s.chatter.typing = s.chatter.blocked_since = None
    for owed in s.human.owed.values():
        owed.due = None
    s.live.entity_since = None  # 껐다 켠 사이를 망설인 시간으로 세지 않는다
    s.live.room_sent = None  # 새 화면에 인원을 다시 보낸다
    s.sent_msgs = OrderedDict()
    for pb in s.playbacks:  # 연출 시계는 0부터 다시 돈다. 옛 시각까지 기다리면 장면이 몇 분씩 멈춘다
        if isinstance(pb.hold_until, float):  # datetime이면 게임 시각이라 그대로 맞다
            pb.hold_until = pb.wait_sent_from = None
    return s


class SessionFile:
    """세션 하나가 한 줄. 내용이 바뀐 것만 다시 쓴다."""

    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        # 처음부터 주인만 읽게 만든다 (만들고 나서 권한을 바꾸면 그 사이가 빈다)
        os.close(os.open(path, os.O_CREAT | os.O_RDWR, 0o600))
        os.chmod(path, 0o600)
        self._db = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self._db.execute("PRAGMA secure_delete = ON")  # 지운 세션이 파일에 남지 않게
        self._db.execute(
            "CREATE TABLE IF NOT EXISTS sessions"
            " (id TEXT PRIMARY KEY, version INTEGER, used_at REAL, body TEXT)"
        )
        self._lock = threading.Lock()
        self._written: dict[str, int] = {}

    @classmethod
    def from_env(cls) -> SessionFile | None:
        from app.llm.calllog import sqlite_path

        if os.environ.get("SESSION_PERSIST", "").strip() not in ("1", "true", "yes"):
            return None
        db = sqlite_path(os.environ.get("DATABASE_URL"))
        if db is None:
            log.warning(
                "SESSION_PERSIST가 켜져 있지만 DATABASE_URL이 sqlite 파일이 아니라 세션을 남기지 않는다"
            )
            return None
        return cls(db.with_name(f"{db.stem}-sessions.db"))

    def save(self, s: GameSession) -> None:
        if s.real_name is None:
            return  # 가입 전에는 이어 갈 것이 없다
        if s.ending is not None:
            return self.delete(s.session_id)
        body = dumps(s)
        mark = hash(body)
        if self._written.get(s.session_id) == mark:
            with self._lock:
                self._db.execute("UPDATE sessions SET used_at = ? WHERE id = ?", (time.time(), s.session_id))
            return
        with self._lock:
            self._db.execute(
                "INSERT INTO sessions VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET"
                " version = excluded.version, used_at = excluded.used_at, body = excluded.body",
                (s.session_id, VERSION, time.time(), body),
            )
        self._written[s.session_id] = mark

    def load(self, session_id: str, new_clock: Callable[[], Any], ttl_sec: float) -> GameSession | None:
        with self._lock:
            row = self._db.execute(
                "SELECT version, used_at, body FROM sessions WHERE id = ?", (session_id,)
            ).fetchone()
        if row is None:
            return None
        version, used_at, body = row
        if version == VERSION and (ttl_sec <= 0 or time.time() - used_at <= ttl_sec):
            try:
                return loads(body, new_clock)
            except Exception as err:  # 콘텐츠나 자료형이 바뀐 옛 저장. 내용은 로그에 남기지 않는다
                log.warning("저장한 세션을 읽을 수 없어 지운다 (%s)", type(err).__name__)
        self.delete(session_id)
        return None

    def delete(self, session_id: str) -> None:
        self._written.pop(session_id, None)
        with self._lock:
            self._db.execute("DELETE FROM sessions WHERE id = ?", (session_id,))

    def expire(self, ttl_sec: float) -> None:
        if ttl_sec > 0:
            with self._lock:
                self._db.execute("DELETE FROM sessions WHERE used_at < ?", (time.time() - ttl_sec,))

    def close(self) -> None:
        with contextlib.suppress(sqlite3.Error):
            self._db.close()
