// 클라이언트 쪽 게임 상태. 서버 상태(SessionState)를 그대로 비추고,
// 화면에 찍힌 줄(log)만 클라이언트가 따로 갖는다.
import type { SessionState, SessionStatePatch, SseEvent } from "../api/types";

export type LogLine =
  | { kind: "system"; text: string }
  | { kind: "npc"; id: string; handle: string; text: string; done: boolean; stamp?: string | null }
  | { kind: "me"; handle: string; text: string }
  /** 독백, 방 밖 목소리처럼 대화가 아닌 연출 줄 */
  | { kind: "aside"; text: string };

export interface GameState {
  session: SessionState | null;
  log: LogLine[];
  /** 지금 "입력 중…"인 대화명 */
  typing: string[];
}

export type GameMsg =
  | { type: "session"; session: SessionState }
  | { type: "sse"; event: SseEvent }
  | { type: "me"; text: string }
  | { type: "system"; text: string };

export const initialGameState: GameState = { session: null, log: [], typing: [] };

/** null을 "비움"으로 받는 필드. 나머지 필드의 null은 "바뀌지 않음"으로 본다. */
const NULLABLE = new Set<keyof SessionStatePatch>(["room", "handle", "countdown_seconds", "ending", "scene"]);

export function applyPatch(s: SessionState, patch: SessionStatePatch): SessionState {
  const next: SessionState = { ...s };
  for (const key of Object.keys(patch) as (keyof SessionStatePatch)[]) {
    const v = patch[key];
    if (v === undefined) continue;
    if (v === null && !NULLABLE.has(key)) continue;
    (next as Record<string, unknown>)[key] = v;
  }
  return next;
}

const LOG_MAX = 500;
const pushLog = (log: LogLine[], line: LogLine) =>
  (log.length >= LOG_MAX ? log.slice(log.length - LOG_MAX + 1) : log).concat(line);

export function reduce(state: GameState, msg: GameMsg): GameState {
  switch (msg.type) {
    case "session":
      return { ...state, session: msg.session };
    case "me": {
      const handle = state.session?.handle ?? "";
      return { ...state, log: pushLog(state.log, { kind: "me", handle, text: msg.text }) };
    }
    case "system":
      return { ...state, log: pushLog(state.log, { kind: "system", text: msg.text }) };
    case "sse":
      return reduceEvent(state, msg.event);
  }
}

function reduceEvent(state: GameState, e: SseEvent): GameState {
  switch (e.type) {
    case "state_patch": {
      if (!state.session) return state;
      const session = applyPatch(state.session, e.patch);
      // 대화방을 나가면 대화 줄과 입력 중 표시를 비운다
      const leftRoom = state.session.screen === "chat_room" && session.screen !== "chat_room";
      return { ...state, session, ...(leftRoom ? { log: [], typing: [] } : {}) };
    }
    case "system":
      return { ...state, log: pushLog(state.log, { kind: "system", text: e.text }) };
    case "npc_typing": {
      const others = state.typing.filter((h) => h !== e.handle);
      return { ...state, typing: e.typing ? [...others, e.handle] : others };
    }
    case "npc_message": {
      const i = state.log.findIndex((l) => l.kind === "npc" && l.id === e.message_id);
      const typing = state.typing.filter((h) => h !== e.handle);
      if (i === -1) {
        const line: LogLine = {
          kind: "npc",
          id: e.message_id,
          handle: e.handle,
          text: e.chunk,
          done: e.done,
          stamp: e.stamp ?? null,
        };
        return { ...state, typing, log: pushLog(state.log, line) };
      }
      const log = state.log.slice();
      const prev = log[i];
      if (prev?.kind === "npc") log[i] = { ...prev, text: prev.text + e.chunk, done: e.done };
      return { ...state, typing, log };
    }
    case "npc_join":
      return { ...state, log: pushLog(state.log, { kind: "system", text: `*** ${e.handle}님이 입장하셨습니다 ***` }) };
    case "npc_leave":
      return {
        ...state,
        typing: state.typing.filter((h) => h !== e.handle),
        log: pushLog(state.log, { kind: "system", text: `*** ${e.handle}님이 퇴장하셨습니다 ***` }),
      };
    case "event":
      return reduceStory(state, e);
    case "rule_violation":
    case "clue_unlocked":
      // 판정 결과 연출은 이후 작업에서 다룬다. 입퇴장 인원 변화는 서버가 state_patch(room)로 보낸다.
      return state;
  }
}

type StoryEvent = Extract<SseEvent, { type: "event" }>;

/** 이벤트 step 중 글줄로 찍는 것만 다룬다. 소리·효과·화면 전환 step은 이후 작업에서 다룬다. */
function reduceStory(state: GameState, e: StoryEvent): GameState {
  switch (e.step) {
    case "system_msg":
      return { ...state, log: pushLog(state.log, { kind: "system", text: e.text }) };
    case "typing": {
      // handle이 없으면 대화명을 알 수 없으므로 건너뛴다 (npc id를 화면에 내지 않는다)
      if (!e.handle) return state;
      const handle = e.handle;
      return { ...state, typing: [...state.typing.filter((h) => h !== handle), handle] };
    }
    case "chat": {
      if (!e.handle) return state;
      const handle = e.handle;
      const line: LogLine = {
        kind: "npc",
        id: `story-${e.event_id}-${state.log.length}`,
        handle,
        text: e.line,
        done: true,
        stamp: null,
      };
      return { ...state, typing: state.typing.filter((h) => h !== handle), log: pushLog(state.log, line) };
    }
    case "monologue": {
      let log = state.log;
      for (const text of e.lines) log = pushLog(log, { kind: "aside", text });
      return { ...state, log };
    }
    case "offscreen_voice":
      return { ...state, log: pushLog(state.log, { kind: "aside", text: e.text }) };
    case "echo_player": {
      // 서버가 PII 필터를 통과시킨 text만 보낸다
      const handle = state.session?.handle ?? "";
      return { ...state, log: pushLog(state.log, { kind: "me", handle, text: e.text }) };
    }
    default:
      return state;
  }
}
