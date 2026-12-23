"""대본대로 한 판을 실제 HTTP로 플레이하고, 플레이어가 보는 그대로의 기록을 남긴다.

자동 채점이 아니라 사람이 읽는 용도다 (어색한 대답, 침묵, 순서 문제 찾기). 표준 라이브러리만 쓴다.

    cd server && CLOCK_SCALE=0.5 uv run uvicorn app.main:app --port 8151   # 다른 터미널
    python3 -m evals.playtest --base http://127.0.0.1:8151 --out /tmp/play.txt

대본(evals/playtests/*.yaml)은 밤마다 `{at, say|whisper|offline|action}` 줄의 목록이다.
"""

from __future__ import annotations

import argparse
import json
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

import yaml

CHOICE_WAIT = 300.0  # 선택지가 뜨기를 기다리는 실제 초
DEFAULT = Path(__file__).parent / "playtests" / "full.yaml"


def _minutes(hhmm: str) -> int:
    h, m = (int(x) for x in hhmm.split(":")[:2])
    v = h * 60 + m
    return v + 1440 if v < 720 else v


class Player:
    def __init__(self, base: str, out: Any) -> None:
        self.base = base
        self.out = out
        self.path = ""
        self.token = ""
        self.clock = "23:00"
        self.connected = False
        self.lock = threading.Lock()
        self.n = 0
        self.listening = 0  # 지금 듣는 밤의 번호

    # -------------------------------------------------------------- HTTP

    def _open(self, method: str, path: str, body: dict[str, Any] | None = None, timeout: float = 120) -> Any:
        req = urllib.request.Request(
            f"{self.base}{path}",
            method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={"Content-Type": "application/json", "X-Session-Token": self.token},
        )
        return urllib.request.urlopen(req, timeout=timeout)

    def call(self, method: str, path: str, body: dict[str, Any] | None = None) -> dict[str, Any]:
        try:
            with self._open(method, path, body) as r:
                return dict(json.loads(r.read()))
        except urllib.error.HTTPError as e:
            return {"error": e.code, "detail": e.read().decode()[:200]}

    def log(self, text: str) -> None:
        with self.lock:
            print(f"[{self.clock}] {text}", file=self.out, flush=True)

    # -------------------------------------------------------------- 화면에 보이는 것

    def show(self, ev: dict[str, Any]) -> None:
        kind = ev.get("type")
        if kind == "state_patch":
            patch = ev["patch"]
            if patch.get("game_clock"):
                self.clock = patch["game_clock"][11:16]
            if patch.get("connected") is False:
                self.connected = False
            seen = {k: v for k, v in patch.items() if k in ("ending", "scene", "connected", "letters")}
            if seen:
                self.log(f"    · {seen}")
        elif kind == "npc_message":
            tag = "" if ev["channel"] == "room" else f" ({ev['channel']})"
            self.log(f"<{ev['handle']}>{tag} {ev['chunk']}")
        elif kind == "npc_typing":
            return
        elif kind == "event":
            step = ev.get("step")
            rest = {k: v for k, v in ev.items() if k not in ("type", "step", "event_id") and v is not None}
            if step == "chat":
                tag = "" if rest.get("channel") == "room" else f" ({rest.get('channel')})"
                self.log(f"<{rest.get('handle')}>{tag} {rest.get('line')}   ※대본")
            elif step not in ("typing", "clock"):
                self.log(f"    · {step} {rest}")
        else:
            self.log(f"    · {({k: v for k, v in ev.items() if v is not None})}")

    def stream(self, r: Any) -> None:
        for raw in r:
            line = raw.decode().strip()
            if line.startswith("data: "):
                self.show(json.loads(line[6:]))

    def listen(self, turn: int) -> None:
        """한 밤에 하나만 듣는다. 지난 밤의 것이 남으면 서로 연결을 빼앗아 0.5초마다 끊긴다."""
        while self.connected and self.listening == turn:
            try:
                with self._open("GET", f"{self.path}/events") as r:
                    self.stream(r)
            except (OSError, urllib.error.URLError) as e:
                self.log(f"    ! 스트림 끊김 {e}")
            time.sleep(0.5)

    # -------------------------------------------------------------- 하는 일

    def say(self, channel: str, text: str, to: str | None = None) -> None:
        self.n += 1
        self.log(f"<나>{' → ' + to if to else ''} {text}")
        body = {"channel": channel, "to": to, "text": text, "client_msg_id": f"m{self.n}"}
        began = time.monotonic()
        try:
            with self._open("POST", f"{self.path}/messages", body) as r:
                self.stream(r)
        except urllib.error.HTTPError as e:
            self.log(f"    ! {e.code} {e.read().decode()[:120]}")
            return
        self.log(f"    ({time.monotonic() - began:.1f}초)")

    def act(self, body: dict[str, Any]) -> dict[str, Any]:
        res = self.call("POST", f"{self.path}/actions", body)
        for ev in res.pop("events", None) or []:
            self.show(ev)
        shown = json.dumps(res, ensure_ascii=False)
        self.log(f"    [{body['type']}] {({k: v for k, v in body.items() if k != 'type'})} → {shown[:1500]}")
        return res

    def do(self, line: dict[str, Any]) -> None:
        if "say" in line:
            self.say("room", line["say"])
        elif "whisper" in line:
            self.say("whisper", line["text"], line["whisper"])
        elif "offline" in line:
            self.say("offline", line["offline"], line.get("to"))
        elif "choose" in line:
            res = self.call("POST", f"{self.path}/choices", line["choose"])
            waited = time.monotonic()
            # 자정 장면이 아직 끝나지 않았으면 선택지가 뜰 때까지 기다린다
            while "not_midnight" in res.get("detail", "") and time.monotonic() - waited < CHOICE_WAIT:
                time.sleep(1)
                res = self.call("POST", f"{self.path}/choices", line["choose"])
            for ev in res.get("scene") or []:
                self.show(ev)
            self.log("    ---- 2007 ----")
            for ev in res.get("epilogue") or []:
                self.show(ev)
            self.log(f"    [choice] {line['choose']} → {res.get('ending') or res}")
        else:
            self.act(line["action"])

    def night(self, lines: list[dict[str, Any]]) -> None:
        for screen in ("main_menu", "club", "chat_room"):
            self.act({"type": "move", "screen": screen})
        self.connected = True
        self.listening += 1
        self.clock = self.call("GET", f"{self.path}/state")["game_clock"][11:16]
        threading.Thread(target=self.listen, args=(self.listening,), daemon=True).start()
        for line in lines:
            while self.connected and _minutes(self.clock) < _minutes(line["at"]):
                time.sleep(0.2)
            if not self.connected:
                self.log(f"    ! 접속이 끝나 하지 못함: {line}")
                continue
            self.do(line)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8151")
    ap.add_argument("--script", type=Path, default=DEFAULT)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--start-after", type=float, default=0, help="가입하고 접속까지 쉬는 초 (모델 예열)")
    ap.add_argument("--nights", type=int, default=99, help="앞에서부터 몇 밤만")
    args = ap.parse_args()
    script = yaml.safe_load(args.script.read_text(encoding="utf-8"))
    out = args.out.open("w", encoding="utf-8") if args.out else sys.stdout
    p = Player(args.base, out)
    made = p.call("POST", "/api/sessions", {})
    p.token, p.path = made["token"], f"/api/sessions/{made['session_id']}"
    p.act({"type": "signup", "real_name": script["real_name"], "handle": script["handle"]})
    time.sleep(args.start_after)
    for i, night in enumerate(script["nights"][: args.nights]):
        if i:
            res = p.call("POST", f"{p.path}/advance")
            while "quit_interrupted" in res.get("detail", ""):  # 02:22 전에 나가려 하면 그 장면이 먼저 온다
                time.sleep(1)
                res = p.call("POST", f"{p.path}/advance")
            p.connected = False
            p.log(f"==== 다음 밤 {res.get('monologue') or res}")
        p.night(night["lines"])
    p.log(f"==== 끝 {json.dumps(p.call('GET', f'{p.path}/state'), ensure_ascii=False)[:3000]}")


if __name__ == "__main__":
    main()
