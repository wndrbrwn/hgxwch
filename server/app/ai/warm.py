"""로컬 모델 예열: 플레이어가 말하기 전에 NPC 프롬프트의 바뀌지 않는 앞부분을 미리 읽혀 둔다.

CPU로 도는 로컬 모델은 대답 시간의 대부분이 프롬프트 읽기다 (토큰당 수십 ms). 앞부분이 캐시에 있으면
이번 말만 읽으면 된다. 가입·접속하는 동안 그 밤에 나올 사람 순서로 하나씩 읽힌다.

- 모델을 메모리에 올리는 일은 따로 부르고 끊지 않는다. 올리는 도중에 연결을 끊으면 Ollama는 적재를
  취소한다. 적재가 대답 시간 상한보다 오래 걸리면 매번 취소돼서 모델이 끝내 올라오지 않는다
- 플레이어가 말하면 바로 멈추고 비켜 준다. 읽던 데까지는 모델 쪽 캐시에 남는다
- 게임 상태를 읽기만 한다. 결과(한 토큰)는 버린다. 실패해도 게임에는 영향이 없다
- 로컬 Provider에서만 켠다 (유료 API에는 비용만 든다)
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import time
from collections import deque
from collections.abc import Awaitable, Callable, Iterator

from app.llm import ChatMessage, LLMError

log = logging.getLogger(__name__)

FORGET_SEC = 280.0  # Ollama는 5분 동안 부르지 않으면 모델을 내린다. 그러면 캐시도 사라진다
QUEUE_MAX = 32
LOAD_WAIT_SEC = 6.0  # 대답이 모델 적재를 기다려 주는 시간. 넘으면 이번 말은 써 둔 대사로

Build = Callable[[], list[ChatMessage]]


class PromptWarmer:
    def __init__(
        self,
        read: Callable[[list[ChatMessage]], Awaitable[None]],
        *,
        load: Callable[[], Awaitable[None]] | None = None,
        now: Callable[[], float] = time.monotonic,
    ) -> None:
        self._read = read
        self._load = load
        self._loaded = False
        self._loading: asyncio.Task[None] | None = None
        self._now = now
        self._queue: deque[Build] = deque(maxlen=QUEUE_MAX)
        self._warm: set[str] = set()  # 이미 읽힌 앞부분
        self._last_use = now()
        self._busy = 0
        self._idle = asyncio.Event()
        self._idle.set()
        self._call: asyncio.Future[None] | None = None
        self._worker: asyncio.Task[None] | None = None

    def add(self, builds: list[Build]) -> None:
        """예열할 프롬프트를 줄 세운다. 프롬프트는 차례가 왔을 때 만든다 (그 사이 상태가 바뀔 수 있다)."""
        self._queue.extend(builds)
        if self._worker is None or self._worker.done():
            self._worker = asyncio.create_task(self._run())

    @contextlib.contextmanager
    def paused(self) -> Iterator[None]:
        """플레이어에게 대답하는 동안. 하던 예열을 멈춘다. 모델 적재는 멈추지 않는다."""
        self._ensure_loading()
        self._busy += 1
        self._idle.clear()
        if self._call is not None:
            self._call.cancel()
        try:
            yield
        finally:
            self._busy -= 1
            self._last_use = self._now()
            if self._busy == 0:
                self._idle.set()

    async def ready(self, wait: float = LOAD_WAIT_SEC) -> bool:
        """모델에게 물어도 되나. 올라오는 중이면 잠깐만 기다려 보고, 그래도 아니면 False."""
        if self._loading is None or self._loading.done():
            return True
        done, _ = await asyncio.wait({self._loading}, timeout=wait)
        return bool(done)

    def _ensure_loading(self) -> asyncio.Task[None] | None:
        """모델이 내려가 있을 것 같으면 올리기 시작한다. 올리는 중이면 그 작업을, 올라와 있으면 None."""
        if self._load is None:
            return None
        if self._loading is not None and not self._loading.done():
            return self._loading
        if self._loaded and self._now() - self._last_use <= FORGET_SEC:
            return None
        self._loaded = False
        self._warm.clear()
        self._loading = asyncio.create_task(self._load_model(self._load))
        return self._loading

    async def _load_model(self, load: Callable[[], Awaitable[None]]) -> None:
        try:
            await load()
        except LLMError as e:
            log.info("모델 적재 실패 %s", type(e).__name__)
        else:
            self._loaded = True
            self._last_use = self._now()

    async def _run(self) -> None:
        while self._queue:
            if (loading := self._ensure_loading()) is not None:
                await asyncio.shield(loading)
            await self._idle.wait()
            if self._now() - self._last_use > FORGET_SEC:
                self._warm.clear()
            messages = self._queue[0]()
            key = messages[0].content
            if key not in self._warm and not await self._one(messages):
                continue  # 플레이어가 말해서 멈췄다. 비면 같은 것을 이어서
            self._warm.add(key)
            if self._queue:
                self._queue.popleft()

    async def _one(self, messages: list[ChatMessage]) -> bool:
        """앞부분 하나를 읽힌다. 비켜 주느라 멈췄으면 False."""
        self._call = asyncio.ensure_future(self._read(messages))
        try:
            await self._call
        except asyncio.CancelledError:
            if self._busy:
                return False
            raise  # 서버가 꺼지는 중
        except LLMError as e:
            log.info("예열 실패 %s", type(e).__name__)
        finally:
            self._call = None
            self._last_use = self._now()
        return True

    async def aclose(self) -> None:
        for task in (self._worker, self._loading):
            if task is not None:
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await task
