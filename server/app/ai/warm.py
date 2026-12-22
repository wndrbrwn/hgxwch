"""로컬 모델 예열: 플레이어가 말하기 전에 NPC 프롬프트의 바뀌지 않는 앞부분을 미리 읽혀 둔다.

CPU로 도는 로컬 모델은 대답 시간의 대부분이 프롬프트 읽기다 (토큰당 수십 ms). 앞부분이 캐시에 있으면
이번 말만 읽으면 된다. 가입·접속하는 동안 그 밤에 나올 사람 순서로 하나씩 읽힌다.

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

Build = Callable[[], list[ChatMessage]]


class PromptWarmer:
    def __init__(
        self,
        read: Callable[[list[ChatMessage]], Awaitable[None]],
        *,
        now: Callable[[], float] = time.monotonic,
    ) -> None:
        self._read = read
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
        """플레이어에게 대답하는 동안. 하던 예열을 멈춘다."""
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

    async def _run(self) -> None:
        while self._queue:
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
        if self._worker is not None:
            self._worker.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._worker
