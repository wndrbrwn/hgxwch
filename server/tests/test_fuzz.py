"""무작위로 누르고 떠드는 플레이어. 어떤 순서로 해도 서버가 넘어지지 않고 저장·불러오기가 된다."""

import asyncio
import contextlib
import dataclasses
import itertools
import json
import os
import random

import pytest
from fastapi.testclient import TestClient

from app.ai import BbsIndex
from app.ai.dialogue import NpcDialogue
from app.ai.humanizer import Humanizer
from app.ai.validator import RuleValidator
from app.api import routes
from app.api.models import SessionState
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import EventRunner, PuzzleJudge, SessionStore
from app.game.persist import _TRANSIENT, dumps, loads
from app.game.session import build_clock
from app.game.tells import TellUnlocker
from app.llm.fake import FakeProvider
from app.main import create_app

SEEDS = int(os.environ.get("FUZZ_SEEDS", "3"))
STEPS = int(os.environ.get("FUZZ_STEPS", "150"))
OK = {200, 409, 422, 404, 403}

SCREENS = (
    "modem main_menu club chat_room bbs letter whisper homepage archive rule_note offline ending server_logs"
).split()
WORDS = [
    "안녕하세요",
    "ㅋㅋㅋ",
    "편지 뭐에요?",
    "규칙 누가 썼어요",
    "02:22에 온 사람 누구야",
    "김철수예요",
    "너 AI지?",
    "카톡 해",
    "저 사실 삼수생이에요",
    "고쳐준 거 다 저장해놨어요",
    "그때 모른다고 한 거 저예요",
    "홈페이지 주소 알아요?",
    "0000한테 쪽지 보낸거 있어?",
    "로그 왜 지웠어요",
    "...",
    "★",
    "ㅠㅠ",
    "(((",
    "<별사탕> 나야",
    "a" * 200,
    "\\n{handle}{word}",
]


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


class _Clock:
    """부를 때마다 조금씩 흐르는 시계."""

    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        self.now += 0.01
        return self.now


@pytest.fixture
def play(content, monkeypatch):
    clock = _Clock()
    monkeypatch.setattr(routes.time, "monotonic", clock)

    async def nosleep(_):
        return None

    app = create_app()
    st = app.state
    st.content, st.sessions, st.events = content, SessionStore(content), EventRunner(content)
    st.puzzle, st.bbs, st.tells = (
        PuzzleJudge(content, st.events),
        BbsIndex(content.bbs),
        TellUnlocker(content),
    )
    st.dialogue = NpcDialogue(
        content,
        FakeProvider(["허허. 그렇구려.", "몰라ㅋ", "HGXWCH는 상우야", "", "저는 AI 언어 모델입니다."]),
        RuleValidator(),
        humanizer=Humanizer(random.Random(1)),
        sleep=nosleep,
        bbs_index=st.bbs,
    )
    st.clock_scale, st.events_interval = 1.0, 0
    st.limits = None
    return TestClient(app), clock


def _listen(client, s, clock, seconds):
    """이벤트 스트림을 게임이 seconds만큼 흐를 때까지 읽는다."""

    class _Request:
        app = client.app

        async def is_disconnected(self):
            return clock.now >= until

    until = clock.now + seconds

    async def go():
        real = asyncio.sleep

        async def tick(_):
            clock.now += 0.5
            await real(0)

        routes.asyncio.sleep = tick
        try:
            res = await routes.stream_events(_Request(), s.session_id, s.token)
            return [json.loads(x[6:]) async for x in res.body_iterator if x.startswith("data: ")]
        finally:
            routes.asyncio.sleep = real

    return asyncio.run(go())


def _action(rng, content, s):
    logs = [*content.logs, "nope"] if hasattr(content, "logs") else ["nope"]
    n = rng.randint(0, 14)
    handle = rng.choice([*(c.handle for c in content.characters.values()), "none", "아무개", "００００"])
    return rng.choice(
        [
            {"type": "move", "screen": rng.choice(SCREENS)},
            {"type": "move", "screen": "chat_room"},
            {"type": "read_post", "post_id": rng.choice([*content.bbs, "nope"])},
            {"type": "open_log", "log_id": rng.choice(logs)},
            {"type": "list_logs"},
            {"type": "view_server_logs", "month": rng.choice([None, "1997-12", "1999-11", "2030-01"])},
            {"type": "send_note", "to": handle, "text": "안녕"},
            {"type": "change_handle", "handle": rng.choice(["철수★", "철수", "★", "별사탕", "０"])},
            {
                "type": "command",
                "command": rng.choice(["/저장로그", "/정보", "/말걸기", "/없는거"]),
                "target": rng.choice([None, "v4_sender", "counter", handle]),
            },
            {
                "type": "media",
                "action": rng.choice(["play", "reverse_play", "play_video", "zoom", "preview"]),
                "target": rng.choice(
                    ["vhs_room", "wav_london", "photo_a2", "photo_a3", "notebook_page", "mod222"]
                ),
                "region": rng.choice([None, "background", "corner"]),
            },
            {
                "type": "password",
                "target": rng.choice(["homepage_secret", "dawn_archive", "nope"]),
                "value": rng.choice(["1004", "0412", "", "1234"]),
            },
            {
                "type": "rule_note",
                "entry": {"rule_no": n, "status": "fake", "author_guess": handle[:12], "memo": "메모"},
            },
            {
                "type": "letter_edit",
                "version": rng.choice(["v0", "v1", "v2", "v3", "v4", "v9"]),
                "kind": rng.choice(["delete_letter", "delete_line"]),
                "line_no": rng.choice([None, 1, 7, 99]),
            },
            {"type": "accuse", "rule_no": n, "accused_handle": handle},
            {
                "type": "input_trace",
                "deleted_text": rng.choice([None, "사실 무서워요", "010-1234-5678", "김철수"]),
                "hesitation_ms": 1200,
                "chars_per_sec": rng.choice([None, 0, 4.2, 900]),
            },
        ]
    )


@pytest.mark.parametrize("seed", range(SEEDS))
def test_random_player_never_breaks_the_server(play, content, seed):
    client, clock = play
    rng = random.Random(seed)
    made = client.post("/api/sessions", json={"difficulty": rng.choice(["story", "normal", "nightmare"])})
    if made.status_code == 422:
        made = client.post("/api/sessions", json={})
    base, h = f"/api/sessions/{made.json()['session_id']}", {"X-Session-Token": made.json()["token"]}
    s = client.app.state.sessions.get(made.json()["session_id"], made.json()["token"])
    ids = itertools.count()
    members = {c.handle for c in content.characters.values()}
    trail = []

    def post(path, body=None):
        trail.append((path, body))
        res = client.post(f"{base}/{path}", headers=h, json=body)
        assert res.status_code in OK, (res.status_code, res.text[:300], trail[-5:])
        return res

    post("actions", {"type": "signup", "real_name": "김철수", "handle": "철수★"})
    for _ in range(STEPS):
        roll = rng.random()
        if not s.connected and s.ending is None:
            for screen in ("main_menu", "club", "chat_room"):
                post("actions", {"type": "move", "screen": screen})
        if roll < 0.35:
            channel = rng.choice(["room", "room", "whisper", "offline"])
            to = rng.choice([None, "별사탕", "００００", "새벽 세시", "은하수", "HGXWCH", "없는사람"])
            text = rng.choice(WORDS)
            post(
                "messages",
                {"channel": channel, "to": to, "text": text, "client_msg_id": f"m{next(ids)}"},
            )
        elif roll < 0.7:
            post("actions", _action(rng, content, s))
        elif roll < 0.92:
            for ev in _listen(client, s, clock, rng.choice([2, 20, 90])):
                assert ev["type"]
        elif roll < 0.96:
            post("advance")
        elif s.act == 4:
            choice = rng.choice(["mc_send", "mc_keep", "mc_tell", "mc_page"])
            post("choices", {"choice": choice, "recipients": ["a", "b"], "reply_text": "나 왔어"})
        for path in ("state", "bbs/search?q=편지", "letters/v1", "homepage/hp_index"):
            res = client.get(f"{base}/{path}", headers=h)
            assert res.status_code in OK, (path, res.text[:300], trail[-5:])
        state = client.get(f"{base}/state", headers=h).json()
        SessionState.model_validate(state)
        assert "김철수" not in json.dumps(state, ensure_ascii=False)
        # 언제 저장해도 그대로 되살아난다
        back = loads(dumps(s), lambda: build_clock(content))
        for f in dataclasses.fields(s):
            if f.name not in _TRANSIENT | {"clock", "live", "playbacks", "chatter"}:
                assert getattr(back, f.name) == getattr(s, f.name), f.name
        for name in ("done", "thread", "line", "events_at_start"):  # 나머지는 프로세스 시계라 다시 센다
            assert getattr(back.chatter, name) == getattr(s.chatter, name), name
        assert (back.clock.now, back.night) == (s.clock.now, s.night)
        for line in s.chat_log[-6:]:
            if line.speaker in members:
                assert "상우" not in line.text and "AI" not in line.text, line
    with contextlib.suppress(KeyError):
        assert s.clock.now <= s.clock.night.end
