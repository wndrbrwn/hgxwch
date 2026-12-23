"""확인용 시험판(npm run build:tour)이 재생할 기록을 만든다: src/api/mock/tour.json

    cd server && uv run --with uvicorn --with httpx python ../client/scripts/record_tour.py

실제 서버를 이 안에서 띄워 다섯 밤을 끝까지 돌리고, 서버가 보낸 줄과 화면 자료를 그대로 적는다.
LLM은 닿지 않는 주소로 두어 대답은 content에 정해진 문장만 나온다. 게임 문구를 여기서 짓지 않는다.
세션 둘을 나란히 돌린다. 하나는 대화방에 앉아 있고(흐름), 하나는 밤마다 자료를 열어 본다(자료).
"""

import asyncio
import json
import os
import sys
import time
from pathlib import Path

os.environ.update(CLOCK_SCALE=os.environ.get("TOUR_SCALE", "2"), LLM_WARMUP="0", LLM_PROVIDER="ollama")
for key in ("OLLAMA_BASE_URL", "OLLAMA_HOST", "LLM_BASE_URL"):
    os.environ[key] = "http://127.0.0.1:9"
for key in ("DATABASE_URL", "CONTENT_DIR", "LLM_FALLBACK_PROVIDER"):
    os.environ.pop(key, None)
sys.path.insert(0, os.getcwd())

import httpx  # noqa: E402
import uvicorn  # noqa: E402

from app.api.models import RuleNoteEntry  # noqa: E402
from app.game import tally  # noqa: E402
from app.game.recall import Told  # noqa: E402
from app.main import app  # noqa: E402

PORT = int(os.environ.get("TOUR_PORT", "8177"))
OUT = Path(__file__).resolve().parents[1] / "src/api/mock/tour.json"
# 재생할 때 플레이어가 적은 이름으로 바꾼다
HANDLE, NAME = "나그네칠칠", "남궁견본"
ROOM_SAYS = ["안녕하세요", "은하수님 요즘 왜 안 보여요?", "편지 받았어요?", "규칙은 누가 쓴 거예요?", "정모 얘기 해 주세요", "오늘 뭐 하셨어요?", "좀 무섭네요", "그 사진 누구예요?"]
TABLE_SAYS = ["안녕하세요", "그날 무슨 일이 있었어요?", "규칙은 누가 쓴 거예요?", "편지는 누가 보냈어요?", "저 대학생 아니에요. 거짓말했어요", "좀 무섭네요"]
# 자정 선택지 뒤로 더 적는 시간(초). 00:10 장면까지 들어간다
AFTER_CHOICE_SEC = 25
MEDIA = [
    ("preview", "wav_london", None), ("play", "wav_london", None), ("reverse_play", "wav_london", None),
    ("preview", "photo_a3", None), ("zoom", "photo_a3", None), ("zoom", "photo_a3", "background"),
    ("preview", "vhs_room", None), ("play_video", "vhs_room", None), ("play_video", "vhs_room", None), ("play_video", "vhs_room", None),
    ("preview", "mod222", None),
]  # fmt: skip


class Player:
    def __init__(self, http: httpx.AsyncClient) -> None:
        self.http = http

    async def start(self) -> None:
        r = (await self.http.post("/api/sessions", json={"difficulty": "story", "record_input": True})).json()
        self.base = f"/api/sessions/{r['session_id']}"
        self.head = {"X-Session-Token": r["token"]}
        self.raw = app.state.sessions.get(r["session_id"], r["token"])

    async def get(self, path: str, **q):
        r = await self.http.get(self.base + path, headers=self.head, params=q)
        return r.json() if r.status_code == 200 else {"status": r.status_code}

    async def post(self, path: str, body: dict | None = None):
        r = await self.http.post(self.base + path, headers=self.head, json=body)
        return r.json() if r.status_code == 200 else {"status": r.status_code, "accepted": False, "events": []}

    async def act(self, type_: str, **body):
        return await self.post("/actions", {"type": type_, **{k: v for k, v in body.items() if v is not None}})

    async def lines(self, method: str, path: str, body: dict | None = None):
        """SSE 줄을 (지난 ms, 이벤트)로"""
        t0 = time.monotonic()
        async with self.http.stream(method, self.base + path, headers=self.head, json=body) as r:
            async for line in r.aiter_lines():
                if line.startswith("data: "):
                    yield round((time.monotonic() - t0) * 1000), json.loads(line[6:])

    async def say(self, text: str, channel: str = "room") -> list:
        body = {"channel": channel, "text": text, "client_msg_id": f"t{time.monotonic_ns()}"}
        return [[t, e] async for t, e in self.lines("POST", "/messages", body)]

    async def until(self, stamp: str) -> None:
        while self.raw.connected and self.raw.clock.iso() < stamp:
            await asyncio.sleep(0.2)

    async def into_room(self) -> tuple[dict, list]:
        opened = await self.act("move", screen="main_menu")
        menu = await self.get("/state")
        await self.act("move", screen="club")
        entered = await self.act("move", screen="chat_room")
        return menu, [*opened["events"], *entered["events"]]


ENDS = {"n1": "1999-12-28T03:20", "n2": "1999-12-29T03:20", "n3": "1999-12-30T03:20", "n4": "1999-12-31T03:20", "n5": "1999-12-31T20:05"}
MIDS = {"n1": "1999-12-28T00:40", "n2": "1999-12-29T00:40", "n3": "1999-12-30T00:40", "n4": "1999-12-31T00:20", "n5": "1999-12-31T19:20"}


async def flow(http: httpx.AsyncClient, out: dict) -> Player:
    p = Player(http)
    await p.start()
    out["signup"] = (await p.act("signup", real_name=NAME, handle=HANDLE))["events"]
    for n in ("n1", "n2", "n3", "n4", "n5"):
        if n == "n5":
            # 빈자리에 놓인 것(ev_brought_seat)과 집계 종이(ev_tally_paper)도 녹화에 넣는다
            p.raw.told["cold"] = Told(n, room={"chulgeun"})
            p.raw.counters[tally.SEEN] = 1
        menu, enter = await p.into_room()
        night = out["nights"].setdefault(n, {})
        if n == "n2":
            # 이 글을 읽어야 별사탕이 홈페이지 주소를 말하고 그때 홈페이지가 열린다 (ev_homepage_open)
            await p.act("read_post", post_id="bbs_a1_byeol_worried")
        night.update(menu=menu, enter=enter, room=await p.get("/state"), events=[])
        await p.say("안녕하세요")
        stream, until = p.lines("GET", "/events"), None
        while True:
            try:  # 마지막 밤은 스스로 끝나지 않는다. 선택지가 뜨고 불이 들어올 때까지만 적는다
                t, e = await asyncio.wait_for(anext(stream), until and max(0.01, until - time.monotonic()))
            except (StopAsyncIteration, TimeoutError):
                break
            night["events"].append([t, e])
            # 들어온 사람에게 인사한 셈 친다. 안 그러면 규칙 7을 거듭 어겨 밤이 중간에 끊긴다 (진짜로 인사하면 답이 녹화에 섞인다)
            p.raw.live.greet_due.clear()
            if e.get("step") == "list_reveal":
                # 네 갈래를 다 볼 수 있게, 숨은 선택지의 조건까지 채워 둔다
                p.raw.flags |= {"player_confessed", "confessed_all"}
                p.raw.clues.add("c_pager_number")
                notes(p)
            if e.get("step") == "choice":
                until = time.monotonic() + AFTER_CHOICE_SEC
        assert n == "n5" or p.raw.clock.iso().endswith("T04:00:00"), (n, p.raw.clock.iso())
        print(n, "이벤트", len(night["events"]), p.raw.clock.iso(), "ending", p.raw.ending, flush=True)
        if n != "n5":
            adv = await p.post("/advance")
            night["monologue"], night["next"] = adv["monologue"], adv["state"]
    return p


def notes(p: Player) -> None:
    handles = {c.id: c.handle for c in app.state.content.characters.values()}
    for r in app.state.content.rules.rules:
        who = handles.get(r.author, "none") if r.author else "none"
        p.raw.rule_notes[r.no] = RuleNoteEntry(rule_no=r.no, status="fake" if r.author else "unknown", author_guess=who, memo="", accused=False)


async def look(http: httpx.AsyncClient, out: dict) -> Player:
    p = Player(http)
    await p.start()
    await p.act("signup", real_name=NAME, handle=HANDLE)
    pages = [x["id"] if isinstance(x, dict) else x.id for x in home_pages()]
    for n in ENDS:
        await p.into_room()
        drain = asyncio.create_task(swallow(p))
        night = out["nights"].setdefault(n, {})
        await p.say("안녕하세요")
        await p.until(MIDS[n])
        night["replies"] = [await p.say(t) for t in ROOM_SAYS]
        await p.until(ENDS[n])
        night["saved"] = await p.act("command", command="/저장로그")
        night["areas"] = (await p.get("/state"))["unlocked_areas"]
        night["letters"] = {v: await p.get(f"/letters/{v}") for v in (await p.get("/state"))["letters"]}
        night["senders"] = {v: (await p.act("command", command="/정보", target=f"{v}_sender"))["events"] for v in night["letters"]}
        posts, page = [], 1
        while got := (await p.get("/bbs/search", q="", page=page)).get("posts"):
            posts += got
            page += 1
        night["posts"] = [(await p.act("read_post", post_id=x["id"]))["post"] for x in posts]
        await p.act("password", target="homepage_secret", value="1004")
        night["homepage"] = {h: await p.get(f"/homepage/{h}") for h in pages}
        night["media"] = [await press(p, *m) for m in MEDIA]
        log = await p.act("view_server_logs")
        night["serverLog"] = log.get("server_log")
        await p.act("password", target="dawn_archive", value="0412")
        ids = (await p.act("list_logs")).get("log_ids") or []
        night["logs"] = {i: (await p.act("open_log", log_id=i)).get("log") for i in ids}
        if n == "n5":
            await p.until("1999-12-31T23:27")
            out["table"] = [await p.say(t, "offline") for t in TABLE_SAYS]
            out["zoom"] = await press(p, "zoom", "notebook_page", "corner")
            out["counter"] = await p.act("command", command="/말걸기", target="counter")
            drain.cancel()
            return p
        await p.post("/advance")
        await drain
        print(n, "자료", len(night["posts"]), "글", len(night["letters"]), "편지", flush=True)
    return p


async def press(p: Player, action: str, target: str, region: str | None) -> dict:
    got = await p.act("media", action=action, target=target, region=region)
    return {"action": action, "target": target, "region": region, "accepted": got["accepted"], "events": got["events"]}


def home_pages():
    return next(a.homepage for a in app.state.content.acts.values() if getattr(a, "homepage", None)).pages


async def swallow(p: Player) -> None:
    async for _ in p.lines("GET", "/events"):
        pass


async def endings(p: Player, out: dict) -> None:
    picks = {"A": ("mc_send", ["가", "나", "다", "라", "마", "바", "사"]), "B": ("mc_keep", []), "C": ("mc_tell", []), "D": ("mc_page", [])}
    for want, (choice, to) in picks.items():
        p.raw.ending, p.raw.letters_sent = None, 0
        body = {"choice": choice, "recipients": to}
        if want == "D":
            body["reply_text"] = "여기 있어요"
        got = await p.post("/choices", body)
        assert got.get("ending") == want, (want, got)
        out["endings"][choice] = got


async def main() -> None:
    server = uvicorn.Server(uvicorn.Config(app, port=PORT, log_level="warning"))
    task = asyncio.create_task(server.serve())
    while not server.started:
        await asyncio.sleep(0.1)
    out: dict = {"handle": HANDLE, "name": NAME, "reply": "여기 있어요", "nights": {}, "endings": {}}
    async with httpx.AsyncClient(base_url=f"http://127.0.0.1:{PORT}", timeout=None) as http:
        seated, _ = await asyncio.gather(flow(http, out), look(http, out))
        await endings(seated, out)
    server.should_exit = True
    await task
    text = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
    OUT.write_text(text + "\n")
    print("썼다", OUT, len(text) // 1024, "KB")


asyncio.run(main())
