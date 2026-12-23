"""무슨 짓을 해도 게임이 끝까지 간다. 마구 행동한 뒤 평범하게 진행하면 반드시 엔딩에 닿아야 한다."""

import itertools
import os
import random

import pytest
from test_fuzz import WORDS, _action, _listen, content, play  # noqa: F401

from app.game.persist import dumps, loads
from app.game.session import build_clock
from app.llm import LLMDailyLimit, LLMGateway, LLMTimeout, LLMUnavailable
from app.llm.fake import FakeProvider
from app.llm.quota import CallQuota, QuotaLimits

SEEDS = int(os.environ.get("FINISH_SEEDS", "4"))
STEPS = int(os.environ.get("FINISH_STEPS", "60"))


class _Player:
    def __init__(self, client, clock, rng, bundle):
        self.client, self.clock, self.rng, self.content = client, clock, rng, bundle
        made = client.post("/api/sessions", json={"difficulty": rng.choice(["story", "normal", "nightmare"])})
        body = made.json()
        self.base = f"/api/sessions/{body['session_id']}"
        self.h = {"X-Session-Token": body["token"]}
        self.key = (body["session_id"], body["token"])
        self.ids = itertools.count()
        self.trail = []

    @property
    def s(self):
        return self.client.app.state.sessions.get(*self.key)

    def post(self, path, body=None):
        res = self.client.post(f"{self.base}/{path}", headers=self.h, json=body)
        self.trail.append((path, body, res.status_code, self.s.clock.iso(), self.s.connected))
        assert res.status_code < 500, (res.text[:300], self.trail[-5:])
        return res

    def sit_down(self):
        """화면을 따라 대화방까지. 끊긴 밤이면 False."""
        ok = False
        for screen in ("main_menu", "club", "chat_room"):
            res = self.post("actions", {"type": "move", "screen": screen})
            ok = res.status_code == 200 and res.json()["accepted"]
        return ok

    def restart_server(self):
        """서버를 껐다 켠다: 저장한 것으로 바꿔 끼운다."""
        store = self.client.app.state.sessions
        store._sessions[self.key[0]] = loads(dumps(self.s), lambda: build_clock(self.content))

    def mess_about(self, steps):
        rng = self.rng
        for _ in range(steps):
            if self.s.ending is not None:
                return
            roll = rng.random()
            if not self.s.connected and rng.random() < 0.7:
                self.sit_down()
            if roll < 0.4:
                body = {
                    "channel": rng.choice(["room", "room", "whisper", "offline"]),
                    "to": rng.choice([None, None, "별사탕", "은하수"]),
                    "text": rng.choice(WORDS),
                    "client_msg_id": f"m{next(self.ids)}",
                }
                self.post("messages", body)
            elif roll < 0.7:
                self.post("actions", _action(rng, self.content, self.s))
            elif roll < 0.88:
                _listen(self.client, self.s, self.clock, rng.choice([2, 20, 90]))
            elif roll < 0.94:
                self.post("advance")
            else:
                self.restart_server()

    def finish(self):
        """평범한 사람처럼: 앉아서 보고, 밤이 끝나면 넘어가고, 고르라면 고른다."""
        runner = self.client.app.state.events
        for _ in range(80):
            s = self.s
            if s.ending is not None:
                return s.ending
            if runner.pending_choice(s):
                self.post("choices", {"choice": "mc_keep"})
            elif s.connected:
                if s.scene != "sc_pcbang" and s.screen != "chat_room":
                    self.sit_down()
                _listen(self.client, s, self.clock, 60)
            elif not self.sit_down():
                self.post("advance")
        return None


@pytest.mark.parametrize("seed", range(SEEDS))
def test_any_mess_can_still_be_finished(play, content, seed):  # noqa: F811 (픽스처)
    client, clock = play
    rng = random.Random(1000 + seed)
    p = _Player(client, clock, rng, content)
    p.post("actions", {"type": "signup", "real_name": "김철수", "handle": rng.choice(["철수★", "철수"])})
    p.mess_about(rng.randint(0, STEPS))
    ending = p.finish()
    s = p.s
    where = (s.night, s.scene, s.screen, s.connected, s.clock.iso(), sorted(s.events_running))
    assert ending is not None, (seed, where, p.trail[-6:])


DOWN = [LLMUnavailable("down"), LLMDailyLimit("spent"), LLMTimeout("slow")]


def _without_generation(client, error):
    dead = FakeProvider([error])
    client.app.state.dialogue._provider = LLMGateway([dead])
    client.app.state.dialogue._quota = CallQuota(QuotaLimits(per_act=8, per_game=30))
    return dead


@pytest.mark.parametrize("error", DOWN, ids=lambda e: type(e).__name__)
def test_a_quiet_player_reaches_the_last_act_without_generation(play, content, error):  # noqa: F811
    """대사 만들기가 한 번도 안 돼도 1막부터 4막 엔딩까지 간다. 밤마다 말을 걸면 써 둔 대사가 나온다."""
    client, clock = play
    dead = _without_generation(client, error)
    p = _Player(client, clock, random.Random(1), content)
    p.post("actions", {"type": "signup", "real_name": "김철수", "handle": "철수"})
    acts, answered = [], 0
    for _ in range(80):
        s = p.s
        if s.ending is not None:
            break
        acts.append(s.act)
        if client.app.state.events.pending_choice(s):
            p.post("choices", {"choice": "mc_keep"})
        elif s.connected:
            offline = s.scene == "sc_pcbang"
            if not offline and s.screen != "chat_room":
                p.sit_down()
            body = {
                "channel": "offline" if offline else "room",
                "text": "어제 산 양말이 짝짝이인데 그냥 신을까요",
                "client_msg_id": f"q{next(p.ids)}",
            }
            answered += "npc_message" in p.post("messages", body).text
            _listen(client, s, clock, 60)
        elif not p.sit_down():
            p.post("advance")
    assert p.s.ending is not None and sorted(set(acts)) == [1, 2, 3, 4], (p.s.ending, acts)
    assert answered >= 4
    assert 0 < len(dead.calls) <= 3  # 안 되는 것을 붙잡고 있지 않는다


@pytest.mark.parametrize("seed", range(2))
def test_any_mess_can_be_finished_without_generation(play, content, seed):  # noqa: F811
    client, clock = play
    _without_generation(client, DOWN[0])
    p = _Player(client, clock, random.Random(7000 + seed), content)
    p.post("actions", {"type": "signup", "real_name": "김철수", "handle": "철수"})
    p.mess_about(STEPS)
    assert p.finish() is not None
