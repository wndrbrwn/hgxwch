"""게임 시계와 96시간 카운트다운.

시계는 서버가 가진다. 실제 시간이 아니라 `advance`로만 흐르므로 테스트가 결정적이다.
실시간 배속은 호출하는 쪽(세션 틱)이 정한다.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

Y2K = datetime(2000, 1, 1)
COUNTDOWN_HOURS = 96
_FMT = "%Y-%m-%dT%H:%M"


def parse_minute(text: str) -> datetime:
    return datetime.strptime(text, _FMT)


@dataclass(frozen=True)
class NightSpan:
    """한 밤의 접속 가능 구간 [start, end]."""

    id: str
    act: int
    start: datetime
    end: datetime


class GameClock:
    def __init__(self, nights: list[NightSpan]) -> None:
        if not nights:
            raise ValueError("밤이 하나도 없음")
        ordered = sorted(nights, key=lambda n: n.start)
        for a, b in zip(ordered, ordered[1:], strict=False):
            if b.start < a.end:
                raise ValueError(f"밤 {a.id}와 {b.id}가 겹침")
        self.nights = ordered
        self._index = 0
        self.now = ordered[0].start
        self._deadline: datetime | None = None

    # ------------------------------------------------------------------ 밤

    @property
    def night(self) -> NightSpan:
        return self.nights[self._index]

    @property
    def is_last_night(self) -> bool:
        return self._index == len(self.nights) - 1

    @property
    def night_over(self) -> bool:
        return self.now >= self.night.end

    def advance(self, minutes: float) -> None:
        """게임 시각을 흘린다. 밤 끝(end)을 넘기지 않는다."""
        if minutes < 0:
            raise ValueError("시간은 거꾸로 흐르지 않는다")
        self.now = min(self.now + timedelta(minutes=minutes), self.night.end)

    def set_time(self, target: datetime) -> None:
        """이벤트가 시각을 고정할 때(force_clock). 과거로 돌리거나 밤 밖으로 나갈 수 없다."""
        if target < self.now:
            raise ValueError("과거로 돌릴 수 없음")
        if target > self.night.end:
            raise ValueError("밤 끝을 넘김")
        self.now = target

    def next_night(self) -> NightSpan:
        """밤 끝에서 다음 밤 시작으로. 밤이 끝나기 전에는 넘어갈 수 없다."""
        if not self.night_over:
            raise ValueError("아직 밤이 끝나지 않음")
        if self.is_last_night:
            raise ValueError("마지막 밤")
        self._index += 1
        self.now = self.night.start
        return self.night

    def restore(self, night_id: str, now: datetime, deadline: datetime | None) -> None:
        """저장한 세션을 되살릴 때만 쓴다 (persist.py). 그 밤이 콘텐츠에 없으면 ValueError."""
        index = next((i for i, n in enumerate(self.nights) if n.id == night_id), None)
        if index is None or not self.nights[index].start <= now <= self.nights[index].end:
            raise ValueError("저장한 시각이 지금 콘텐츠의 밤과 맞지 않음")
        self._index = index
        self.now = now
        self._deadline = deadline

    # ------------------------------------------------------------------ 카운트다운

    @property
    def countdown_started(self) -> bool:
        return self._deadline is not None

    def start_countdown(self, hours: int = COUNTDOWN_HOURS) -> None:
        """현재 시각부터 hours시간. 이미 시작했으면 무시한다 (편지 재수신으로 늘어나지 않음).

        마감은 2000년 1월 1일 0시를 넘지 않는다. 1막을 일찍 끝내면 편지가 밤 끝(04:00)에 처리되는데,
        그래도 자정에 0이 되어야 한다.
        """
        if self._deadline is None:
            self._deadline = min(self.now + timedelta(hours=hours), Y2K)

    @property
    def deadline(self) -> datetime | None:
        return self._deadline

    def countdown_seconds(self) -> int | None:
        """남은 초. 시작 전 None. 밤 사이 공백은 게임 시계가 건너뛰므로 그대로 줄어든다."""
        if self._deadline is None:
            return None
        return max(0, int((self._deadline - self.now).total_seconds()))

    # ------------------------------------------------------------------ 표시

    def iso(self) -> str:
        return self.now.strftime("%Y-%m-%dT%H:%M:%S")
