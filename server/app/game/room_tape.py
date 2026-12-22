"""동생 방 영상(vhs_room) 재생 길이·카메라. 판정은 코드만 한다.

근거: act2 ev_room_video_1 note "2막 40초 → 3막 55초·70초 → 4막 문 열림",
act3 ev_room_video_door "카메라가 문 바로 앞, 마지막 프레임에 문틈 아래로 빛".
- 볼 때마다 room_video_views가 한 번 는다 (콘텐츠 set_counter가 이미 셌으면 다시 세지 않는다).
- 문 앞 이벤트가 이번에 발동했거나 4막이면 70초, 문 앞, 빛.
- 3막은 55초, 문 쪽으로. 그 전은 40초, 방 한가운데.
"""

from __future__ import annotations

from app.api.models import SseEvent, StoryRoomVhsPlayStep
from app.game.session import GameSession

VIEWS = "room_video_views"
DOOR_EVENT = "ev_room_video_door"
FIRST_EVENT = "ev_room_video_1"


def count_view(s: GameSession, before: int) -> None:
    """이번 재생을 한 번 센다. 콘텐츠 효과가 이미 셌으면 그대로 둔다."""
    if s.counters.get(VIEWS, 0) == before:
        s.counters[VIEWS] = before + 1


def tape_step(s: GameSession, fired: list[SseEvent]) -> StoryRoomVhsPlayStep:
    door_now = any(getattr(e, "event_id", None) == DOOR_EVENT for e in fired) or (
        DOOR_EVENT in s.events_done and s.act >= 3
    )
    if door_now or s.act >= 4:
        return StoryRoomVhsPlayStep(event_id=DOOR_EVENT, duration_sec=70, camera="at_door", door_light=True)
    if s.act >= 3:
        return StoryRoomVhsPlayStep(event_id=FIRST_EVENT, duration_sec=55, camera="toward_door")
    return StoryRoomVhsPlayStep(event_id=FIRST_EVENT, duration_sec=40, camera="center")
