// 이어서 접속. 서버 세션의 id와 토큰은 브라우저에 남기고, 화면에 있던 것(대화 줄, 쪽지, 장면)은
// 탭이 살아 있는 동안만(sessionStorage) 남긴다. 플레이어가 친 말이 들어 있어서 창을 닫으면 사라져야 한다.
import { saveLine } from "../text/front";
import { FORTUNE_KEY } from "./fortune";
import { SHEET_KEY } from "./answerSheet";
import { GLASS_KEY } from "./glass";
import { OMOK_KEY } from "./omokGame";
import { TYPING_KEY } from "./typing";
import { USAGE_KEY } from "./usage";
import { initialGameState, type Duck, type GameState } from "./state";

export interface Save {
  id: string;
  token: string;
  /** 타이틀에 보일 대화명과 날짜 */
  handle: string;
  clock: string;
}
const KEY = "hgxwch.save";
const SNAP = "hgxwch.view";
const PLACE = "hgxwch.place";

/** 다시 그릴 때 필요한 것만. 소리·효과·입력 중·스스로 쳐지는 글은 이어 붙이지 않는다 */
export type View = Pick<GameState, "log" | "notes" | "noteSeq" | "storySeq" | "stage" | "actSeen" | "clues" | "outside" | "duck"> & { localScreen: "room_vhs" | "offline" | null };

export function viewOf(s: GameState): View {
  const screen = s.session?.screen;
  return {
    log: s.log.slice(-200), notes: s.notes, noteSeq: s.noteSeq, storySeq: s.storySeq, stage: { ...s.stage, prefill: null, focus: null }, actSeen: s.actSeen, clues: s.clues, outside: s.outside,
    // 꺼 둔 소리가 새로 고쳤다고 돌아오지 않게. 이미 꺼진 뒤이므로 바로 끈다
    duck: s.duck && { ...s.duck, layers: s.duck.off, sec: 0, oneByOne: false },
    localScreen: screen === "room_vhs" || screen === "offline" ? screen : null,
  };
}
/** 창을 닫아도 남는 것: 어느 장면인지와 자정 선택지. 본명이 든 이름 칸(list)과 대화 줄·쪽지는 빼고 적는다 */
const placeOf = (v: View) => ({ stage: { ...v.stage, list: null }, actSeen: v.actSeen, localScreen: v.localScreen });

export function writeView(id: string, s: GameState): void {
  const view = viewOf(s);
  try {
    localStorage.setItem(PLACE, JSON.stringify({ id, view: placeOf(view) }));
    sessionStorage.setItem(SNAP, JSON.stringify({ id, view }));
  } catch {
    /* 화면 줄은 없어도 이어서 접속할 수 있다 */
  }
}
const isDuck = (d: unknown): d is Duck => {
  const o = d as Partial<Duck> | null | undefined;
  return !!o && Array.isArray(o.layers) && Array.isArray(o.off);
};
function readView(raw: string | null, id: string): Partial<View> | null {
  try {
    const o = JSON.parse(raw ?? "null") as { id?: string; view?: Partial<View> } | null;
    return o && o.id === id && o.view && typeof o.view === "object" ? o.view : null;
  } catch {
    return null;
  }
}
/** 같은 세션의 화면일 때만 돌려준다 */
export function loadView(id: string): View | null {
  try {
    const v = readView(sessionStorage.getItem(SNAP), id) ?? readView(localStorage.getItem(PLACE), id);
    if (!v) return null;
    const { log, notes, noteSeq, storySeq, stage, actSeen, clues } = initialGameState;
    return {
      noteSeq: v.noteSeq ?? noteSeq, storySeq: v.storySeq ?? storySeq, actSeen: v.actSeen ?? actSeen, clues: v.clues ?? clues, outside: typeof v.outside === "string" ? v.outside : null, duck: isDuck(v.duck) ? v.duck : null, localScreen: v.localScreen ?? null,
      log: Array.isArray(v.log) ? v.log : log, notes: Array.isArray(v.notes) ? v.notes : notes, stage: { ...stage, ...v.stage },
    };
  } catch {
    return null;
  }
}
export function parseSave(raw: string | null): Save | null {
  try {
    const o = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (!o || typeof o.id !== "string" || typeof o.token !== "string" || !o.id || !o.token) return null;
    return { id: o.id, token: o.token, handle: typeof o.handle === "string" ? o.handle : "", clock: typeof o.clock === "string" ? o.clock : "" };
  } catch {
    return null;
  }
}
export function loadSave(): Save | null {
  try {
    return parseSave(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}
export function writeSave(s: Save): void {
  try {
    // 새 게임이 자리를 잡으면 지난 게임의 봉한 진행은 버린다
    if (loadSave()?.id !== s.id && !loadSealed(s.id)) localStorage.removeItem(SEALED);
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* 저장이 막힌 브라우저에서는 이어하기만 없다 */
  }
}
export function clearSave(): void {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(PLACE);
    localStorage.removeItem(ONCE);
    localStorage.removeItem(SEALED);
    localStorage.removeItem(OMOK_KEY);
    localStorage.removeItem(TYPING_KEY);
    localStorage.removeItem(FORTUNE_KEY);
    localStorage.removeItem(GLASS_KEY);
    localStorage.removeItem(SHEET_KEY);
    localStorage.removeItem(USAGE_KEY);
    sessionStorage.removeItem(SNAP);
  } catch {
    /* 위와 같다 */
  }
}
const SEALED = "hgxwch.sealed";
/** 서버가 봉해 준 진행. 서버가 잠들어 세션이 사라지면 이것으로 되살린다. 내용은 서버만 읽을 수 있다 */
export function loadSealed(id: string): string | null {
  try {
    const o = JSON.parse(localStorage.getItem(SEALED) ?? "null") as { id?: unknown; blob?: unknown } | null;
    return o?.id === id && typeof o.blob === "string" && o.blob ? o.blob : null;
  } catch {
    return null;
  }
}
export function writeSealed(id: string, blob: string): void {
  try {
    localStorage.setItem(SEALED, JSON.stringify({ id, blob }));
  } catch {
    /* 저장이 막히면 서버가 깨어 있는 동안만 이어진다 */
  }
}
export function clearSealed(): void {
  try {
    localStorage.removeItem(SEALED);
  } catch {
    /* 위와 같다 */
  }
}
const ONCE = "hgxwch.once";
const onceHere = new Set<string>();
function seenIn(id: string): string[] {
  try {
    const o = JSON.parse(localStorage.getItem(ONCE) ?? "null") as { id?: string; seen?: string[] } | null;
    if (o?.id === id && Array.isArray(o.seen)) return o.seen;
  } catch {
    /* 저장이 막히면 탭이 살아 있는 동안만 기억한다 */
  }
  return [];
}
/** 이 세션에서 firstTime으로 적어 둔 것인가. 적지는 않는다 */
export const seenBefore = (id: string, scene: string): boolean => onceHere.has(`${id}/${scene}`) || seenIn(id).includes(scene);
/** 편지를 펴 보았다고 적는 이름 */
export const letterMark = (version: string): string => `letter_${version}`;
/** 세션마다 한 번만 보여 줄 장면. 처음이면 true이고, 그 뒤로는 새로 고쳐도 false */
export function firstTime(id: string, scene: string): boolean {
  if (seenBefore(id, scene)) return false;
  const seen = seenIn(id);
  onceHere.add(`${id}/${scene}`);
  try {
    localStorage.setItem(ONCE, JSON.stringify({ id, seen: [...seen, scene] }));
  } catch {
    /* 위와 같다 */
  }
  return true;
}
/** "철수  12월 29일 01:14" */
export function saveLabel(s: Save): string {
  const m = /^\d{4}-(\d\d)-(\d\d)T(\d\d:\d\d)/.exec(s.clock);
  return saveLine(s.handle, m ? { month: Number(m[1]), day: Number(m[2]), time: m[3]! } : null);
}

/** 저장된 게임 시각이 몇째 밤인가. 자정이 지나도 그 밤이다 */
export function nightOf(clock: string): string {
  const m = /^1999-12-(\d\d)T(\d\d)/.exec(clock);
  if (!m) return clock.startsWith("2000-01-01") ? "n5" : "n1";
  return `n${Math.min(5, Math.max(1, Number(m[1]) - (Number(m[2]) < 12 ? 1 : 0) - 26))}`;
}

const AFTER = "hgxwch.after";
/** 마지막으로 본 엔딩. 타이틀의 골목이 그 뒤 모습으로 남는다 */
export function loadAfter(): string | null {
  try {
    return localStorage.getItem(AFTER);
  } catch {
    return null;
  }
}
export function writeAfter(ending: string): void {
  try {
    localStorage.setItem(AFTER, ending);
  } catch {
    /* 저장이 막히면 타이틀은 늘 1999년이다 */
  }
}
