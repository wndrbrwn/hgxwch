// 클라이언트 쪽 게임 상태. 서버 상태(SessionState)를 그대로 비추고,
// 화면에 찍힌 줄(log)만 클라이언트가 따로 갖는다.
import { isOutside, joinedLine, leftLine, noteFrom, presenceOf } from "../text/serverLines";
import type { Screen, SessionState, SessionStatePatch, SseEvent } from "../api/types";
import { BAD_SCENE, type FinaleLine } from "../screens/Finale";
import { lostCarrier } from "./phone";
import type { View } from "./save";
import { HALLWAY, WALK_STILL, LAST_LOG_STILL, LIGHTS_BACK_EVENT, LIGHTS_BACK_SOUND_SEC, LIGHTS_BACK_STILL, SCREEN_STILLS, showStill, speakerStill, STILL_ZOOM, TURN_STILL } from "./stills";

export type LogLine =
  | { kind: "system"; text: string }
  | { kind: "npc"; id: string; handle: string; text: string; done: boolean; stamp?: string | null; whisper?: boolean }
  | { kind: "me"; handle: string; text: string; to?: string }
  /** 독백, 방 밖 목소리처럼 대화가 아닌 연출 줄 */
  | { kind: "aside"; text: string }
  /** 쪽지 본문 (note_from). 보낸 사람 대화명은 서버가 채운다 */
  | { kind: "note"; handle: string; text: string }
  /** 화면에 끼워 넣는 글 (text_insert, 예: 수첩 한 줄) */
  | { kind: "insert"; text: string }
  /** 전화선이 끊긴 표시. 접속과 대화는 그대로 이어진다 */
  | { kind: "carrier"; id: string };

export interface Stage {
  /** 형광등이 하나씩(또는 한꺼번에) 꺼진다. n은 새 이벤트마다 올라 같은 연출도 다시 시작한다. */
  lights: { oneByOne: boolean; overSec: number; n: number } | null;
  /** 노트북 화면. on이면 장면 대신 노트북이 보인다. */
  laptop: { on: boolean; clock: string | null; shift: { to: string; overSec: number } | null };
  /** 장면 속 대상이 천천히 고개를 돌린다 */
  turn: { target: string; sec: number } | null;
  /** 지금 보이는 선택지 (서버가 보낸 것만). 고르면 비운다. */
  choice: { id: string; label: string }[] | null;
  /** 동생 방 영상 한 번 재생. 길이·카메라는 서버가 정한다. n은 재생마다 올라 같은 값이어도 다시 튼다. */
  roomTape: { durationSec: number; camera: "center" | "toward_door" | "at_door"; doorLight: boolean; n: number } | null;
  /** 오프라인 장면의 VHS 정지 화면 id (vhs_still) */
  /** logAt: 이 정지 화면이 왔을 때의 로그 줄 수 (그 앞 글과 뒤 글을 가르는 경계) */
  still: { id: string; n: number; logAt: number } | null;
  /** 집을 나섰다. logAt: 그다음 그림(PC방 입구)이 왔을 때의 로그 줄 수, 아직이면 null */
  hallway: { logAt: number | null } | null;
  /** 빈자리 그림이 왔다. 그 뒤에 누가 말해 그림이 바뀌어도 걷기는 남는다 */
  walk: { logAt: number } | null;
  /** 서버가 보낸 정지 화면 중 마지막으로 확대할 수 있던 것 (다른 그림이 떠 있어도 다시 펴서 확대한다) */
  zoom: string | null;
  /** 이름 목록이 한 줄씩 드러난다 (list_reveal, 예: 트래커 샘플 이름 칸) */
  list: { title: string; names: string[]; n: number } | null;
  /** 입력창에 글자가 스스로 쳐진다 (input_prefill). 보내지는 않는다 */
  prefill: { text: string; slow: boolean; n: number } | null;
  /** 방 VHS 화면에서 잠깐 초점이 잡히는 소품 (room_vhs_focus). 다음에 방 영상을 볼 때 한 번 */
  focus: { target: string; n: number } | null;
}

export const initialStage: Stage = {
  lights: null,
  laptop: { on: false, clock: null, shift: null },
  turn: null,
  choice: null,
  roomTape: null,
  still: null,
  hallway: null,
  walk: null,
  zoom: null,
  list: null,
  prefill: null,
  focus: null,
};

export interface GameState {
  session: SessionState | null;
  log: LogLine[];
  /** 지금 "입력 중…"인 대화명 */
  typing: string[];
  /** 마지막으로 말한 이벤트 인물의 대화명. mirror_typing이 누구를 따라 칠지 정한다. */
  speaker: string | null;
  /** 플레이어가 칠 때 같이 "입력 중…"이 켜지는 대화명 (mirror_typing) */
  mirror: string | null;
  /** 서버가 올린 화면 효과 목표. 실제 연출은 공포 연출 엔진이 맡는다. */
  fx: { to: string; sec: number } | null;
  /** 줄여 둔 소리 층. 연출 엔진이 읽는다. */
  duck: Duck | null;
  /** 마지막 audio_release가 정한 되돌리는 시간(초) */
  releaseSec: number;
  /** 소리 재생기가 읽을 효과음 (sfx·play_audio step). 재생기가 비운다. */
  sfx: SfxCue[];
  /** 오프라인 장면 연출 상태 (4막). 화면이 읽고 CSS 단계로 그린다. */
  stage: Stage;
  /** 이벤트로 얻은 단서 id (화면에는 내지 않는다) */
  clues: string[];
  /** 막 전환 테이프 라벨을 이미 보여 준 막 (모뎀 화면이 새 막에서 한 번만 보인다) */
  actSeen: number | null;
  /** 게임 밖 안내 (실제 상담 전화). 플레이어가 닫을 때까지 화면 위에 둔다 */
  outside: string | null;
  /** 쪽지함: 이 세션에 받은 쪽지 (note_from). 읽음·지우기는 화면 정리일 뿐 서버에 알리지 않는다 */
  notes: NoteItem[];
  /** 마지막으로 매긴 쪽지 번호 */
  noteSeq: number;
  /** 3막에서 입력창에 스스로 쳐졌던 내 글 (서버가 거른 것). 마지막 접속에서 다시 쳐진다. 저장하지 않는다 */
  ownWords: string | null;
  /** 대본 줄(chat)에 매긴 번호. 로그 길이로 매기면 로그를 비우거나 꽉 찬 뒤에 같은 번호가 나온다 */
  storySeq: number;
  /** 자정에 고른 뒤 2007년 공지 전에 볼 장면 (screens/Finale.tsx) */
  finale: FinaleLine[] | null;
  /** 마지막에 한 일이 서버에 닿지 않았다. 어느 화면에서든 입력줄 위에 알린다 (screens/Prompt.tsx) */
  missed: boolean;
}

export interface NoteItem {
  /** 받은 순서 번호 (지워도 바뀌지 않는다) */
  n: number;
  handle: string;
  text: string;
  /** 받은 게임 시각 "HH:MM" (모르면 null) */
  at: string | null;
  read: boolean;
  /** "쪽지가 도착했습니다" 알림으로 생긴 쪽지. 뒤따르는 note_from 본문과 편지(give_letter)가 여기에 붙는다 */
  notice?: boolean;
  /** 쪽지에 붙어 온 편지 버전 (v1 등) */
  letter?: string;
}

/**
 * 게임 시계를 HH:MM으로 고정한다. 서버는 시계를 과거로 돌리지 않으므로 더 이른 시각이면 다음 날이다 (23:20 → 00:00).
 * 시계나 시각을 읽을 수 없으면 null
 */
export function forceClock(clock: string | null | undefined, hhmm: string): string | null {
  const m = clock ? /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(clock) : null;
  const t = /^(\d\d?):(\d\d)$/.exec(hhmm.trim());
  if (!m || !t) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  const cur = Number(m[4]) * 60 + Number(m[5]);
  const next = Number(t[1]) * 60 + Number(t[2]);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + (next < cur ? 1 : 0)));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(Number(t[1]))}:${t[2]}:00`;
}


function addNote(state: GameState, item: Omit<NoteItem, "n" | "at" | "read">): GameState {
  const at = state.session?.game_clock?.slice(11, 16) || null;
  const n = state.noteSeq + 1;
  return { ...state, noteSeq: n, notes: [...state.notes, { n, at, read: false, ...item }].slice(-50) };
}

/** 마지막 쪽지가 알림으로 생긴 것이면 고쳐 쓴다 */
function patchNotice(state: GameState, ok: (x: NoteItem) => boolean, change: Partial<NoteItem>): GameState | null {
  const last = state.notes[state.notes.length - 1];
  if (!last?.notice || !ok(last)) return null;
  return { ...state, notes: [...state.notes.slice(0, -1), { ...last, ...change }] };
}

/** 효과음 한 번. sec는 앞에서부터 그만큼만, quiet는 작게 */
export interface SfxCue {
  name: string;
  sec?: number;
  quiet?: boolean;
}

export type GameMsg =
  /** keepScreen: 행동 뒤에 다시 읽은 상태. 클라이언트만 아는 연출 화면(방 영상·오프라인)에 있으면 화면은 그대로 둔다 */
  | { type: "session"; session: SessionState; keepScreen?: boolean }
  /** 이어서 접속: 서버 상태에 이 탭이 갖고 있던 화면을 얹는다 */
  | { type: "resume"; session: SessionState; view: View | null }
  | { type: "sse"; event: SseEvent }
  | { type: "me"; text: string; to?: string }
  | { type: "system"; text: string }
  /** 선이 끊겼다. 끝났다는 소식을 받지 못하는 "입력 중…"은 걷는다 */
  | { type: "line_down"; text: string }
  | { type: "outside_close" }
  /** 한 일이 서버에 닿지 않았다(on). 다음 일을 시작하면 걷는다 */
  | { type: "missed"; on: boolean }
  /** 재생기가 효과음 큐를 가져간 뒤 비운다 */
  | { type: "sfx_clear" }
  /** 다음 밤으로 넘어갔다. 지난 밤의 대화·연출을 걷고 밤 끝 독백만 남긴다. */
  | { type: "night"; session: SessionState; monologue: string[] }
  /** 막 전환 테이프 라벨을 보여 줬다 */
  | { type: "act_seen"; act: number }
  | { type: "note_read"; n: number }
  | { type: "note_delete"; n: number }
  /** 정지 화면을 다시 띄운다 (확대하려고 수첩을 다시 펼 때) */
  | { type: "still_show"; id: string }
  /** 선택을 보냈다. 선택지를 걷고 서버가 준 세션 상태로 맞춘다. */
  | { type: "chose"; session: SessionState; scene?: FinaleLine[]; outside?: string | null }
  /** 엔딩 장면을 다 봤다. 2007년 공지로 넘어간다 */
  | { type: "finale_done" };

export const initialGameState: GameState = {
  session: null,
  log: [],
  typing: [],
  speaker: null,
  mirror: null,
  fx: null,
  duck: null,
  releaseSec: 0,
  sfx: [],
  stage: initialStage,
  clues: [],
  actSeen: null,
  outside: null,
  notes: [],
  noteSeq: 0,
  storySeq: 0,
  ownWords: null,
  finale: null,
  missed: false,
};

/** 이벤트 screen step 이름 → 클라이언트 화면. 모르는 이름은 건너뛴다. */
const STORY_SCREENS: Record<string, Screen> = {
  transition_to_vhs: "offline",
  laptop: "offline",
  y2k_member_check: "member_check",
  reconnect: "modem",
  // 4막 PC방: 0000의 노트북 트래커 화면 (샘플 이름 칸은 list_reveal로 드러난다)
  tracker_view: "offline",
  room_vhs: "room_vhs",
};

/**
 * 서버 screen 이벤트로 클라이언트가 스스로 넘어가는 연출 화면. 서버 세션의 screen은 그대로(대화방 등)라서,
 * 이 화면에서 한 행동(테이프 재생, 확대) 뒤에 상태를 다시 읽어도 화면을 되돌리지 않는다.
 */
export const LOCAL_SCREENS: ReadonlySet<Screen> = new Set<Screen>(["room_vhs", "offline"]);

/** null을 "비움"으로 받는 필드. 나머지 필드의 null은 "바뀌지 않음"으로 본다. */
const NULLABLE = new Set<keyof SessionStatePatch>(["room", "handle", "countdown_seconds", "ending", "scene"]);

export function applyPatch(s: SessionState, patch: SessionStatePatch): SessionState {
  const next: SessionState = { ...s };
  const keys = Object.keys(patch) as (keyof SessionStatePatch)[];
  // 행동 응답(JSON)은 안 바뀐 필드까지 전부 null로 채워 보낸다. 비우지 않는 필드까지 null이면
  // 그런 모양이므로 null은 모두 "바뀌지 않음"으로 본다 (SSE는 null을 빼고 보낸다)
  const fullShape = keys.some((k) => patch[k] === null && !NULLABLE.has(k));
  for (const key of keys) {
    const v = patch[key];
    if (v === undefined) continue;
    if (v === null && (fullShape || !NULLABLE.has(key))) continue;
    (next as Record<string, unknown>)[key] = v;
  }
  return next;
}

const LOG_MAX = 500;
const pushLog = (log: LogLine[], line: LogLine) =>
  (log.length >= LOG_MAX ? log.slice(log.length - LOG_MAX + 1) : log).concat(line);

export function reduce(state: GameState, msg: GameMsg): GameState {
  const next = reduceMsg(state, msg);
  // 선이 끊긴 표시는 대화방에서만 한 줄 찍는다. 다른 화면에는 대화 줄이 없다
  if ((msg.type !== "sse" && msg.type !== "session") || next.session === state.session) return next;
  if (next.session?.screen !== "chat_room" || !lostCarrier(state.session, next.session)) return next;
  return { ...next, log: pushLog(next.log, { kind: "carrier", id: `carrier-${next.session.night}-${next.session.game_clock}` }) };
}

function reduceMsg(state: GameState, msg: GameMsg): GameState {
  switch (msg.type) {
    case "session": {
      const here = state.session?.screen;
      if (msg.keepScreen && here && LOCAL_SCREENS.has(here) && msg.session.screen !== here) {
        return { ...state, session: { ...msg.session, screen: here } };
      }
      // 모뎀 화면의 독백은 접속하면 걷힌다 (화면 이동은 patch 없이 상태를 다시 읽어 오기도 한다)
      const leftModem = here === "modem" && msg.session.screen !== "modem";
      return { ...state, session: msg.session, ...(leftModem ? { log: [], typing: [] } : {}) };
    }
    case "night": {
      let log: LogLine[] = [];
      for (const text of msg.monologue) log = pushLog(log, { kind: "aside", text });
      return { ...initialGameState, session: msg.session, log, clues: state.clues, actSeen: state.actSeen, notes: state.notes, noteSeq: state.noteSeq, storySeq: state.storySeq, ownWords: state.ownWords, outside: state.outside };
    }
    case "note_read":
      return { ...state, notes: state.notes.map((x) => (x.n === msg.n ? { ...x, read: true } : x)) };
    case "note_delete":
      return { ...state, notes: state.notes.filter((x) => x.n !== msg.n) };
    case "still_show":
      return { ...state, stage: showStill(state.stage, msg.id, state.log.length) };
    case "act_seen": {
      return { ...state, actSeen: msg.act };
    }
    case "resume": {
      const { localScreen, ...view } = msg.view ?? { localScreen: null };
      // 방 영상·PC방은 클라이언트만 아는 화면이다. 그 화면에서 나갔으면 그 화면으로 돌아온다
      const session = localScreen && !msg.session.ending ? { ...msg.session, screen: localScreen } : msg.session;
      return { ...state, ...view, session };
    }
    case "me": {
      const handle = state.session?.handle ?? "";
      const line: LogLine = msg.to ? { kind: "me", handle, text: msg.text, to: msg.to } : { kind: "me", handle, text: msg.text };
      return { ...state, log: pushLog(state.log, line) };
    }
    case "missed":
      return state.missed === msg.on ? state : { ...state, missed: msg.on };
    case "outside_close":
      return { ...state, outside: null };
    case "system":
      return { ...state, log: pushLog(state.log, { kind: "system", text: msg.text }) };
    case "line_down":
      return { ...state, typing: [], log: pushLog(state.log, { kind: "system", text: msg.text }) };
    case "chose":
      return { ...state, session: msg.session, stage: { ...state.stage, choice: null }, log: [], finale: msg.scene?.length ? msg.scene : null, outside: msg.outside ?? state.outside };
    case "finale_done":
      return { ...state, finale: null };
    case "sfx_clear":
      return state.sfx.length ? { ...state, sfx: [] } : state;
    case "sse":
      return reduceEvent(state, msg.event);
  }
}

/** 줄여 둔 소리. layers는 이번에 줄인 층, off는 되돌리기 전까지 줄여 온 층 전부 */
export interface Duck {
  layers: string[];
  off: string[];
  sec: number;
  hold: boolean;
  oneByOne: boolean;
}

/** 대화방 위에 잠깐 여는 화면. 돌아오면 대화 줄이 그대로 있다. */
export const ROOM_OVERLAYS: ReadonlySet<Screen> = new Set<Screen>(["letter", "rule_note"]);

function reduceEvent(state: GameState, e: SseEvent): GameState {
  switch (e.type) {
    case "state_patch": {
      if (!state.session) return state;
      let session = applyPatch(state.session, e.patch);
      // 대화방 밖에서는 인원 표시가 없다. 서버는 room:null을 따로 보내지 않는다.
      if (session.screen !== "chat_room" && session.room) session = { ...session, room: null };
      // 대화방을 나가면 대화 줄과 입력 중 표시를 비운다. 편지함·규칙 노트는 대화방 위에 잠깐 여는 화면이라 남긴다.
      const leftRoom =
        state.session.screen === "chat_room" && session.screen !== "chat_room" && !ROOM_OVERLAYS.has(session.screen);
      // 모뎀 화면은 지난 밤 끝 독백을 보여 주고 끝난다. 접속한 뒤(자료실의 동생방.avi 등)에 그 줄이 다시 보이지 않게 비운다
      const leftModem = state.session.screen === "modem" && session.screen !== "modem";
      // 규칙을 너무 많이 어겨 접속이 끊겼다. 하던 대화를 걷고 끊긴 뒤의 방을 먼저 보여 준다
      if (session.ending === "bad" && !state.session.ending)
        return { ...state, session, log: [], typing: [], fx: null, finale: [...BAD_SCENE] };
      return { ...state, session, ...(leftRoom || leftModem ? { log: [], typing: [] } : {}) };
    }
    case "system":
      return { ...state, log: pushLog(state.log, { kind: "system", text: e.text }), outside: isOutside(e.text) ? e.text : state.outside };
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
          ...(e.channel === "whisper" ? { whisper: true } : {}),
        };
        const stage = state.session?.screen === "offline" ? speakerStill(state.stage, e.handle, state.log.length) : state.stage;
        return { ...state, typing, stage, log: pushLog(state.log, line) };
      }
      const log = state.log.slice();
      const prev = log[i];
      if (prev?.kind === "npc") log[i] = { ...prev, text: prev.text + e.chunk, done: e.done };
      return { ...state, typing, log };
    }
    case "npc_join":
      return { ...state, log: pushLog(state.log, { kind: "system", text: joinedLine(e.handle) }) };
    case "npc_leave":
      return {
        ...state,
        typing: state.typing.filter((h) => h !== e.handle),
        mirror: state.mirror === e.handle ? null : state.mirror,
        log: pushLog(state.log, { kind: "system", text: leftLine(e.handle) }),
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
    case "system_msg": {
      // 따라 치던 인물이 나가면 따라 치기를 멈춘다
      const who = presenceOf(e.text);
      const left = state.mirror !== null && who?.joined === false && who.handle === state.mirror;
      const next: GameState = {
        ...state,
        mirror: left ? null : state.mirror,
        log: pushLog(state.log, { kind: "system", text: e.text }),
      };
      // 쪽지 도착 알림은 쪽지함에도 한 통으로 남긴다 (1막 HGXWCH 쪽지처럼 본문 없이 편지만 붙어 오기도 한다)
      const from = noteFrom(e.text);
      return from !== null ? addNote(next, { handle: from, text: "", notice: true }) : next;
    }
    case "mirror_typing":
      // 대상은 직전에 말한 인물. 없으면 건너뛴다 (대화명 없이 "입력 중"을 낼 수 없다)
      return state.speaker ? { ...state, mirror: state.speaker } : state;
    case "fx_ramp":
      // 효과는 소리 없이 서서히: 3초 미만으로 올리지 않는다 (horror_direction)
      return { ...state, fx: { to: e.to, sec: Math.max(3, e.sec) } };
    case "audio_duck":
      return {
        ...state,
        duck: { layers: e.layers, off: [...new Set([...(state.duck?.off ?? []), ...e.layers])], sec: e.sec ?? 0, hold: !!e.hold, oneByOne: !!e.one_by_one },
      };
    case "audio_release":
      return { ...state, duck: null, releaseSec: e.sec, fx: null };
    case "typing": {
      // handle이 없으면 대화명을 알 수 없으므로 건너뛴다 (npc id를 화면에 내지 않는다)
      if (!e.handle) return state;
      const handle = e.handle;
      return { ...state, speaker: handle, typing: [...state.typing.filter((h) => h !== handle), handle] };
    }
    case "chat": {
      if (!e.handle) return state;
      const handle = e.handle;
      const line: LogLine = {
        kind: "npc",
        id: `story-${e.event_id}-${state.storySeq + 1}`,
        handle,
        text: e.line,
        done: true,
        stamp: null,
        ...(e.channel === "whisper" ? { whisper: true } : {}),
      };
      return {
        ...state,
        storySeq: state.storySeq + 1,
        speaker: handle,
        typing: state.typing.filter((h) => h !== handle),
        stage: state.session?.screen === "offline" ? speakerStill(state.stage, handle, state.log.length) : state.stage,
        log: pushLog(state.log, line),
      };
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
    case "sfx":
      return { ...state, sfx: [...state.sfx, { name: e.name }] };
    case "play_audio": {
      // 자산 이름을 효과음 이름으로 그대로 쓴다. 재생기가 모르는 이름이면 소리 없이 넘어간다
      const cue: SfxCue = { name: e.asset };
      if (e.sec != null) cue.sec = e.sec;
      if (e.quiet) cue.quiet = true;
      return { ...state, sfx: [...state.sfx, cue] };
    }
    case "clue":
      return state.clues.includes(e.clue_id) ? state : { ...state, clues: [...state.clues, e.clue_id] };
    case "screen": {
      const screen = STORY_SCREENS[e.name];
      if (!screen || !state.session) return state;
      let stage = e.name === "laptop" || e.name === "tracker_view" ? { ...state.stage, laptop: { ...state.stage.laptop, on: true } } : state.stage;
      const still = SCREEN_STILLS[e.name];
      if (still) stage = showStill(stage, still, state.log.length);
      if (still !== HALLWAY) return { ...state, stage, session: { ...state.session, screen } };
      stage = { ...stage, hallway: { logAt: null } };
      // 대화방에서 바로 집을 나서면 수다는 두고 온다. 나서면서 오간 말(맨 뒤 장면 글)만 현관에 남긴다
      const from = state.session.screen;
      const log = from === "chat_room" || ROOM_OVERLAYS.has(from) ? state.log.slice(state.log.map((l) => l.kind === "aside").lastIndexOf(false) + 1) : state.log;
      return { ...state, stage, log, typing: [], session: { ...state.session, screen } };
    }
    case "letter": {
      // 편지는 방금 도착한 쪽지에 붙어 온다
      const st = patchNotice(state, (x) => !x.letter, { letter: e.version }) ?? state;
      // 서버 state_patch가 먼저 오지 않았을 때만 보충한다
      const ses = st.session;
      if (!ses || ses.letters.includes(e.version)) return st;
      return { ...st, session: { ...ses, letters: [...ses.letters, e.version] } };
    }
    case "lights_off":
      return { ...state, stage: { ...state.stage, lights: { oneByOne: !!e.one_by_one, overSec: Math.max(0, e.over_sec ?? 0), n: (state.stage.lights?.n ?? 0) + 1 } } };
    case "laptop_clock":
      return { ...state, stage: { ...state.stage, laptop: { ...state.stage.laptop, clock: e.text } } };
    case "laptop_screen": {
      // 색은 천천히 번진다. 3초 미만으로 바꾸지 않는다.
      const shift = { to: e.color_shift.split("→").pop()?.trim() ?? e.color_shift, overSec: Math.max(3, e.over_sec ?? 3) };
      return { ...state, stage: { ...state.stage, laptop: { ...state.stage.laptop, shift } } };
    }
    case "choice":
      return { ...state, stage: { ...state.stage, choice: e.options.length ? e.options : null } };
    case "narration": {
      const log = pushLog(state.log, { kind: "aside", text: e.text });
      if (e.event_id !== LIGHTS_BACK_EVENT || !state.stage.lights) return { ...state, log };
      // 전기가 들어온다. 어두운 그림만 걷고, 전화기처럼 플레이어가 보고 있는 것은 그대로 둔다
      const stage = { ...state.stage, lights: null, turn: null };
      const dark = stage.still?.id === SCREEN_STILLS.laptop || stage.still?.id === TURN_STILL;
      // 23번 자리에서 하나씩 사라진 PC방 소리도 천천히 돌아온다
      return { ...state, log, duck: null, releaseSec: LIGHTS_BACK_SOUND_SEC, stage: dark ? showStill(stage, LIGHTS_BACK_STILL, state.log.length) : stage };
    }
    case "screen_insert": {
      const log = pushLog(state.log, { kind: "system", text: e.text });
      // 보낸 인물이 붙은 줄은 노트북 대화방에 뜬다. 23번 자리·정전 뒤에는 그대로
      const stage = e.from_id && state.session?.screen === "offline" && !state.stage.turn && !state.stage.lights ? showStill(state.stage, LAST_LOG_STILL, state.log.length) : state.stage;
      return { ...state, log, stage };
    }
    case "slow_turn":
      return { ...state, stage: showStill({ ...state.stage, turn: { target: e.target, sec: Math.max(3, e.duration_sec) } }, TURN_STILL, state.log.length) };
    case "room_vhs_play":
      return {
        ...state,
        stage: {
          ...state.stage,
          roomTape: { durationSec: e.duration_sec, camera: e.camera, doorLight: !!e.door_light, n: (state.stage.roomTape?.n ?? 0) + 1 },
        },
      };
    case "note_from": {
      const logged = { ...state, log: pushLog(state.log, { kind: "note", handle: e.handle, text: e.text }) };
      // 방금 도착 알림이 온 같은 사람의 쪽지면 그 쪽지에 본문을 채운다 (한 통이 두 통으로 늘지 않게)
      return patchNotice(logged, (x) => x.handle === e.handle && x.text === "", { text: e.text }) ?? addNote(logged, { handle: e.handle, text: e.text });
    }
    case "text_insert":
      return { ...state, log: pushLog(state.log, { kind: "insert", text: e.text }) };
    case "vhs_still":
      // 서버가 보낸 그림은 같은 id여도 다시 띄운다 (걷기 장면 경계가 이 시점이다)
      return {
        ...state,
        stage: {
          ...state.stage,
          still: { id: e.still, n: (state.stage.still?.n ?? 0) + 1, logAt: state.log.length },
          hallway: state.stage.hallway && { logAt: state.stage.hallway.logAt ?? state.log.length },
          walk: e.still === WALK_STILL ? { logAt: state.log.length } : state.stage.walk,
          zoom: STILL_ZOOM[e.still] ? e.still : state.stage.zoom,
        },
      };
    case "list_reveal":
      return { ...state, stage: { ...state.stage, list: { title: e.title, names: e.names, n: (state.stage.list?.n ?? 0) + 1 } } };
    case "input_prefill":
      return {
        ...state,
        ownWords: e.text,
        stage: { ...state.stage, prefill: { text: e.text, slow: (e.typing ?? "slow") === "slow", n: (state.stage.prefill?.n ?? 0) + 1 } },
      };
    case "room_vhs_focus":
      return { ...state, stage: { ...state.stage, focus: { target: e.target, n: (state.stage.focus?.n ?? 0) + 1 } } };
    case "clock": {
      // 시계 값은 서버 state_patch(game_clock)가 기준이다. 다만 force(시각 고정)는 같은 이벤트의 다음 단계(쪽지 받은 시각 등)보다
      // 먼저 오므로 바로 맞춰 둔다. 뒤에 오는 state_patch가 같은 값으로 덮는다
      const ses = state.session;
      const to = e.mode === "force" && e.time ? forceClock(ses?.game_clock, e.time) : null;
      return ses && to ? { ...state, session: { ...ses, game_clock: to } } : state;
    }
    default:
      return state;
  }
}
