"""프롬프트 예열: 순서, 중복, 플레이어에게 비켜 주기, 실제 프롬프트와 앞부분이 같은지."""

import asyncio

import pytest

from app.ai import NpcDialogue, RuleValidator
from app.ai.prompt import HISTORY_MIN, HISTORY_STEP, recent
from app.ai.warm import FORGET_SEC, PromptWarmer
from app.content import load_content
from app.content.loader import default_content_dir
from app.game import SessionStore
from app.game.session import ChatLine
from app.llm import ChatMessage, LLMUnavailable
from app.llm.fake import FakeProvider


def head(text):
    return lambda: [ChatMessage(role="system", content=text)]


def test_reads_each_head_once_in_order():
    async def go():
        got = []

        async def read(m):
            got.append(m[0].content)

        w = PromptWarmer(read)
        w.add([head("a"), head("b"), head("a")])
        await w._worker
        w.add([head("b")])
        await w._worker
        return got

    assert asyncio.run(go()) == ["a", "b"]


def test_steps_aside_for_the_player_then_resumes():
    async def go():
        log = []

        async def read(m):
            log.append("start")
            await asyncio.sleep(0.02)
            log.append("end")

        w = PromptWarmer(read)
        w.add([head("a")])
        await asyncio.sleep(0.005)
        with w.paused():
            await asyncio.sleep(0.03)
            log.append("reply")
        await w._worker
        return log

    assert asyncio.run(go()) == ["start", "reply", "start", "end"]


def test_failure_is_quiet_and_unloaded_model_is_warmed_again():
    async def go():
        calls = []
        t = [0.0]

        async def read(m):
            calls.append(m[0].content)
            raise LLMUnavailable("down")

        w = PromptWarmer(read, now=lambda: t[0])
        w.add([head("a")])
        await w._worker
        t[0] += FORGET_SEC + 1
        w.add([head("a")])
        await w._worker
        return calls

    assert asyncio.run(go()) == ["a", "a"]


def test_loading_the_model_is_not_cut_off_by_the_player():
    """적재 중에 끊으면 Ollama가 처음부터 다시 올린다. 느린 PC에서는 영영 안 올라온다."""

    async def go():
        log = []
        t = [0.0]

        async def load():
            log.append("load")
            await asyncio.sleep(0.03)
            log.append("loaded")

        async def read(m):
            log.append(m[0].content)

        w = PromptWarmer(read, load=load, now=lambda: t[0])
        w.add([head("a")])
        await asyncio.sleep(0.005)
        for _ in range(3):  # 대답을 기다리다 포기하기를 되풀이해도
            with w.paused():
                await asyncio.sleep(0.002)
        await w._worker
        with w.paused():  # 올라와 있으면 다시 올리지 않는다
            pass
        t[0] += FORGET_SEC + 1
        with w.paused():  # 오래 쉬어 내려갔으면 대답하러 갈 때 다시 올린다
            pass
        await w._loading
        await w.aclose()
        return log

    assert asyncio.run(go()) == ["load", "loaded", "a", "load", "loaded"]


def test_a_failed_load_is_tried_again():
    async def go():
        calls = []

        async def load():
            calls.append(1)
            raise LLMUnavailable("down")

        async def read(m):
            pass

        w = PromptWarmer(read, load=load)
        for _ in range(2):
            with w.paused():
                pass
            await w._loading
        return len(calls)

    assert asyncio.run(go()) == 2


def test_reply_does_not_wait_out_a_long_load(content, monkeypatch):
    """모델이 올라오는 중이면 모델을 부르지 않고 대체 대사. 다 올라오면 다시 모델이 답한다."""
    monkeypatch.setattr(PromptWarmer.ready, "__defaults__", (0.01,))
    provider = FakeProvider(["접속 확인됨 ※"])
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    npc = content.characters["sysop"]

    async def go():
        up = asyncio.Event()

        async def read(m):
            pass

        w = PromptWarmer(read, load=up.wait)
        d = NpcDialogue(content, provider, RuleValidator(), warmer=w)
        with w.paused():
            first, attempts = await d.generate(s, npc, "오늘 점심 뭐 드셨어요")
        called = len(provider.calls)
        up.set()
        await w._loading
        with w.paused():
            await d.generate(s, npc, "오늘 점심 뭐 드셨어요")
        await w.aclose()
        return first, attempts, called, len(provider.calls)

    first, attempts, called, later = asyncio.run(go())
    assert first and attempts == 0 and called == 0
    assert later >= 1


@pytest.fixture(scope="module")
def content():
    return load_content(default_content_dir())


def test_warmed_head_is_a_real_prefix_of_the_reply_prompt(content):
    provider = FakeProvider(["네"])
    s = SessionStore(content).create()
    s.signup("김철수", "철수")

    async def go():
        warmed = []

        async def read(m):
            warmed.append(m)

        w = PromptWarmer(read)
        d = NpcDialogue(content, provider, RuleValidator(), warmer=w)
        d.warm_up(s)
        await w._worker
        await d.generate(s, content.characters["sysop"], "안녕하세요")
        return warmed

    warmed = asyncio.run(go())
    assert len(warmed) >= 5
    system, user = provider.calls[0][0]
    mine = next(m for m in warmed if m[0].content == system.content)
    assert user.content.startswith(mine[1].content)


def test_history_window_moves_in_steps():
    lines = [ChatLine("a", str(i)) for i in range(40)]
    starts = [int(recent(lines[:n])[0].text) for n in range(1, 41)]
    assert len(set(starts)) <= 40 / HISTORY_STEP + 1  # 앞부분은 STEP줄마다 한 번만 바뀐다
    assert all(HISTORY_MIN <= len(recent(lines[:n])) < HISTORY_MIN + HISTORY_STEP for n in range(8, 41))
    assert recent([]) == []


def test_shared_head_is_under_half_of_every_prompt(content):
    """절반을 넘으면 llama.cpp가 앞 사람 것을 덮어써서 사람이 바뀔 때마다 처음부터 읽는다."""
    s = SessionStore(content).create()
    s.signup("김철수", "철수")
    d = NpcDialogue(content, FakeProvider(["네"]), RuleValidator())
    heads = [d._head(s, n)[0].content for n in d._tonight(s)]
    shared = heads[0].split("[인물]")[0]
    assert all(h.startswith(shared) for h in heads)
    assert all(len(shared) < 0.45 * len(h) for h in heads)
