// 클라이언트 쪽 게임 상태. 서버 상태(SessionState)를 그대로 비추고,
// 화면에 찍힌 줄(log)만 클라이언트가 따로 갖는다.
import type { SessionState, SessionStatePatch, SseEvent } from "../api/types";

export type LogLine =
  | { kind: "system"; text: string }
  | { kind: "npc"; id: string; handle: string; text: string; done: boolean; stamp?: string | null }
  | { kind: "me"; handle: string; text: string };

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
    case "rule_violation":
    case "clue_unlocked":
    case "event":
      // 판정 결과와 연출은 이후 작업에서 다룬다. 입퇴장 인원 변화는 서버가 state_patch(room)로 보낸다.
      return state;
  }
}
