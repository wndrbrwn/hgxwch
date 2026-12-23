// 게임 상태 → 방이 알아야 하는 것. 방은 서버를 부르지 않고 이것만 읽는다.
import { BAR_TITLES, barTitle, WAITING } from "../text/frame";
import { typingLine } from "../text/chatRoom";
import * as T from "../text/room";
import type { Screen } from "../api/types";
import type { GameState, LogLine } from "../game/state";
import type { RoomInfo } from "./Room";

/** 세션을 받기 전: 첫날 밤 방 */
export const BEFORE_SESSION: RoomInfo = {
  night: "n1", clock: null, connected: false, title: WAITING, lines: [], dim: false, canStand: false, elsewhere: false, clues: [], handle: null, session: null,
};

/** 접속해 있는 통신 화면에서만 일어날 수 있다. 이름을 묻거나 모뎀이 도는 동안, 테이프를 보는 동안은 앉아 있는다 */
const SEATED: ReadonlySet<Screen> = new Set<Screen>(["member_check", "modem", "room_vhs", "offline", "ending"]);
const ELSEWHERE: ReadonlySet<Screen> = new Set<Screen>(["offline", "ending"]);

export function screenLine(l: LogLine): string {
  switch (l.kind) {
    case "npc":
    case "me":
      return `${l.handle} : ${l.text}`;
    case "note":
      return T.noteLine(l.handle, l.text);
    case "carrier":
      return "NO CARRIER";
    default:
      return l.text;
  }
}

export function roomInfo(state: GameState): RoomInfo {
  const s = state.session;
  if (!s) return BEFORE_SESSION;
  const chat = s.screen === "chat_room";
  // 다른 메뉴에 있을 때는 대화가 비치지 않는다 (그 화면을 보고 있지 않으니)
  const lines = chat ? state.log.slice(-10).map(screenLine) : [];
  return {
    night: s.night,
    clock: s.game_clock,
    connected: s.connected,
    title: chat ? barTitle(BAR_TITLES.chat_room!) : T.NETWORK,
    lines: chat ? [...lines, ...state.typing.map((h) => typingLine([h]))] : lines,
    dim: !!state.duck?.layers.some((l) => l === "fluorescent" || l === "all" || (l.startsWith("all_but_") && l !== "all_but_fluorescent")),
    canStand: s.connected && !SEATED.has(s.screen),
    elsewhere: ELSEWHERE.has(s.screen),
    clues: s.clues ?? [],
    handle: s.handle ?? null,
    session: s.session_id,
  };
}
