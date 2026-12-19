"""이상현상 스케줄러 (architecture 5.10, game-design 8장).

막/밤/시각만 보고 "지금 세상이 어떻게 이상해져 있는가"를 코드로 정한다. 대사를 만들지 않고 상태 값만 낸다.
- 출근중 인사: 2막부터 아침 9시 인사가 올라온다. 3막 n3부터 연락은 끊기지만 인사는 계속된다.
  n4부터 하루 네 번, 접속 위치가 회사 → PC방 → 집 → "{player_neighborhood} 반지하"로 바뀐다.
- HGXWCH 검색 수: 7 → 49 → 343. 해당 이벤트의 발동 시각(content의 `time_gte`) 이후에만 보인다.
- 별사탕 사진: 뒤에 한 명 → 98년 앨범에도 → 렌즈 바로 앞(배경이 플레이어 방) → 4막 열여섯 칸 전부.
설명하는 문구는 넣지 않는다. 02:22의 정체나 이유는 스크립트 전용이다.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, time, timedelta

from app.content import ContentBundle
from app.game.session import GameSession

PLACEHOLDER = "{player_neighborhood}"
_GREETING_SLOTS: tuple[tuple[time, str], ...] = (
    (time(9, 0), "회사"),
    (time(13, 0), "PC방"),
    (time(18, 0), "집"),
    (time(22, 22), f"{PLACEHOLDER} 반지하"),
)
# (밤, 검색 수 이벤트 id, 표시 값)
_COUNTS: tuple[tuple[str, str, int], ...] = (
    ("n2", "ev_count_7", 7),
    ("n3", "ev_count_49", 49),
    ("n4", "ev_count_343", 343),
)
# 사진 단계는 (밤, 시작 이벤트 id, 단계) 순서로 쌓인다. 마지막으로 시작한 단계가 현재 단계
_PHOTO: tuple[tuple[str, str, str], ...] = (
    ("n2", "ev_photo_plus1", "back_small"),
    ("n3", "ev_album_retro", "album_past"),
    ("n4", "ev_photo_room", "lens_front"),
)


@dataclass(frozen=True)
class Greeting:
    at: str  # 게시 시각 iso
    place: str  # 접속 위치 표시. 동네 이름은 {player_neighborhood} 자리표시자로 남겨 둔다


@dataclass(frozen=True)
class AnomalyState:
    hgxwch_count: int | None
    chulgeun_contact: bool  # False면 귓속말·대화에 답이 없고 인사만 올라온다
    chulgeun_greetings: tuple[Greeting, ...]
    photo_stage: str  # none | back_small | album_past | lens_front | all_faces
    photo_background_is_player_room: bool


def _key(t: time) -> int:
    m = t.hour * 60 + t.minute
    return m + 1440 if m < 720 else m


class AnomalyScheduler:
    def __init__(self, content: ContentBundle) -> None:
        self._c = content
        self._start: dict[str, time] = {}
        for act in content.acts.values():
            for ev in act.events:
                when = ev.when or {}
                if isinstance(when.get("time_gte"), str):
                    h, m = when["time_gte"].split(":")
                    self._start[ev.id] = time(int(h), int(m))

    def state(self, s: GameSession, neighborhood: str | None = None) -> AnomalyState:
        night = s.night
        n = int(night.removeprefix("n"))
        now = s.clock.now
        greetings = self._greetings(s, n, now, neighborhood)
        stage = self._photo_stage(s, n, now)
        return AnomalyState(
            hgxwch_count=self._count(s, n, now),
            chulgeun_contact=n < 3,
            chulgeun_greetings=greetings,
            photo_stage=stage,
            photo_background_is_player_room=stage in ("lens_front", "all_faces"),
        )

    # ------------------------------------------------------------------ 항목별

    def _passed(self, event_id: str, now: datetime, night_start: datetime) -> bool:
        """그 이벤트의 발동 시각이 이번 밤에서 이미 지났는가."""
        t = self._start.get(event_id)
        if t is None:
            return True  # 시각 조건 없이 밤 시작에 나오는 이벤트
        at = datetime.combine(night_start.date(), t)
        if _key(t) >= 1440:  # 자정을 넘긴 시각
            at += timedelta(days=1)
        return now >= at

    def _count(self, s: GameSession, n: int, now: datetime) -> int | None:
        shown: int | None = None
        for night, ev, value in _COUNTS:
            k = int(night.removeprefix("n"))
            if n > k:
                shown = value
            elif n == k and self._passed(ev, now, s.clock.night.start):
                shown = value
        return shown

    def _photo_stage(self, s: GameSession, n: int, now: datetime) -> str:
        if n >= 5:
            return "all_faces"
        stage = "none"
        for night, ev, name in _PHOTO:
            k = int(night.removeprefix("n"))
            if n > k or (n == k and self._passed(ev, now, s.clock.night.start)):
                stage = name
        return stage

    def _greetings(self, s: GameSession, n: int, now: datetime, hood: str | None) -> tuple[Greeting, ...]:
        if n < 2:
            return ()
        day = s.clock.night.start.date()
        slots = _GREETING_SLOTS[:1] if n < 4 else _GREETING_SLOTS
        out = []
        for t, place in slots:
            at = datetime.combine(day, t)
            if at <= now:
                text = place.replace(PLACEHOLDER, hood) if hood else place
                out.append(Greeting(at.isoformat(timespec="minutes"), text))
        return tuple(out)
