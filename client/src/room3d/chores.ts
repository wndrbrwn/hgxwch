// 방에서 하는 일: 물건을 만졌을 때의 말과 방 상태. 순수 함수다. 게임 판정과는 상관없고 서버에 알리지 않는다.
// 말은 주인공의 짧은 혼잣말이다. 감정이나 이상한 일을 설명하지 않는다 (CLAUDE.md 원칙 6).
import { EMPTY_SHEET, type AnswerSheet } from "../game/answerSheet";
import type { Glass } from "../game/glass";
import * as T from "../text/room";
import type { Air } from "./radio";
import type { SpotId } from "./room";
import type { Strange } from "./strange";

export type RamenStage = "none" | "boiling" | "steeping" | "ready" | "eaten";
export interface RoomState {
  light: boolean;
  /** 플레이어가 연 문 */
  doorOpen: boolean;
  /** 오늘 밤 한 번이라도 잠갔다 */
  locked: boolean;
  curtain: boolean;
  boiler: boolean;
  ramen: RamenStage;
  /** 물이 끓거나 면이 익는 때 (ms, performance.now) */
  ramenAt: number;
  /** 오늘 밤 할 일 종이의 덧붙은 줄을 했다 */
  opened: boolean;
  /** 리모컨에서 뺀 건전지. 밤이 바뀌어도 갖고 있다 */
  battery: boolean;
  /** 카세트가 돌고 있다 */
  playing: boolean;
  /** 라디오가 켜져 있다 */
  radio: boolean;
  /** 창에 손가락으로 쓴 것과 쓴 밤. 김이 서려야 보이고, 밤이 바뀌어도 남는다. */
  glass: Glass | null;
  /** 모의고사 답안지. 밤이 바뀌어도 남는다 */
  sheet: AnswerSheet;
}
export const nightOf = (night: string): number => Number(night.slice(1)) || 1;
/** 어느 밤에 쓴 것은 다음 밤부터 두 개다 */
export const twice = (s: RoomState, night: string): boolean => !!s.glass && s.glass.night < nightOf(night);
/** 창에 김이 서리는 중이거나 서렸다. 물이 반쯤 끓었을 때부터 그 밤 내내 */
export const steamy = (s: RoomState, now: number): boolean => s.ramen !== "none" && (s.ramen !== "boiling" || now >= s.ramenAt - BOIL_MS / 2);
export const newNight = (prev?: RoomState): RoomState => ({
  light: true, doorOpen: false, locked: false, curtain: prev?.curtain ?? false, boiler: false, ramen: "none", ramenAt: 0, opened: false, battery: prev?.battery ?? false, playing: false, radio: false, glass: prev?.glass ?? null, sheet: prev?.sheet ?? EMPTY_SHEET,
});

export const BOIL_MS = 25_000;
export const STEEP_MS = 45_000;

/** 시간이 지나 저절로 바뀌는 것 */
export function settle(s: RoomState, now: number): RoomState {
  return s.ramen === "steeping" && now >= s.ramenAt ? { ...s, ramen: "ready" } : s;
}
export const boiled = (s: RoomState, now: number) => s.ramen === "boiling" && now >= s.ramenAt;

export interface Ctx {
  night: string;
  connected: boolean;
  now: number;
  odd: Strange;
  /** 지금 문이 저절로 벌어져 있다 */
  ajar: boolean;
  clues: readonly { id: string; name: string }[];
  /** 창밖에 지금 발이 보인다 */
  feetVisible: boolean;
  /** 방금 누가 문을 두드렸다 */
  knock: boolean;
  /** 밤이 깊어 누울 수 있다 */
  sleepy: boolean;
  /** 라디오를 켜면 들리는 것 */
  air: Air;
  /** 창에 김이 다 서렸다 */
  fogged: boolean;
  handle: string | null;
}

export interface Chore {
  text: string;
  done: boolean;
}
export function chores(s: RoomState, odd: Strange): Chore[] {
  const list: Chore[] = [
    { text: T.CHORE.boiler, done: s.boiler },
    { text: T.CHORE.lock, done: s.locked },
    { text: T.CHORE.curtain, done: s.curtain },
    { text: T.CHORE.ramen, done: s.ramen === "eaten" },
  ];
  return odd.memoExtra ? [...list, { text: odd.memoExtra, done: s.opened }] : list;
}

/** 김 서린 창에 할 수 있는 것. 밤마다 한 번이고, 하고 나면 창은 다시 커튼이다 */
function onGlass(s: RoomState, c: Ctx): "write" | "wipe" | null {
  if (!c.fogged || s.curtain) return null;
  if (!s.glass) return c.handle ? "write" : null;
  return s.glass.own && twice(s, c.night) ? "wipe" : null;
}

/** 답안지의 문제 수와 하룻밤에 푸는 수 */
export const QUESTIONS = 20;
export const PER_NIGHT = 3;
/** 내가 고르는 답. 4번은 없다 */
const MY_ANSWERS = [3, 1, 5, 2, 2, 3, 1, 5, 3, 2, 5, 1] as const;
const myAnswer = (i: number): number => MY_ANSWERS[i % MY_ANSWERS.length]!;
/** 답안지에 칠해져 있는 답 (1~5). 빈칸은 0 */
export const answers = (s: RoomState, odd: Strange): number[] =>
  Array.from({ length: QUESTIONS }, (_, i) => (odd.sheet === "all" ? 4 : i < s.sheet.done ? myAnswer(i) : odd.sheet === "rest" ? 4 : 0));
const solvedTonight = (s: RoomState, night: string): number => (s.sheet.night === nightOf(night) ? s.sheet.tonight : 0);
const canSolve = (s: RoomState, c: Ctx): boolean => c.odd.sheet === "mine" && s.sheet.done < QUESTIONS && solvedTonight(s, c.night) < PER_NIGHT;

/** 가까이 갔을 때 보이는 이름. null이면 만질 수 없다 */
export function label(id: SpotId, s: RoomState, c: Ctx): string {
  switch (id) {
    case "computer": return T.DO.sit;
    case "phone": return T.DO.phone;
    case "memo": return T.DO.memo;
    case "calendar": return T.DO.calendar;
    case "window": return onGlass(s, c) ? T.DO[onGlass(s, c)!] : s.curtain ? T.DO.curtainOpen : T.DO.curtainClose;
    case "books": return T.DO.books;
    case "cassette": return s.playing ? T.DO.tapeStop : s.battery ? T.DO.tapePlay : T.DO.cassette;
    case "radio": return s.radio ? T.DO.radioOff : s.battery ? T.DO.radioOn : T.DO.radio;
    case "door": return c.knock && !s.doorOpen ? T.DO.doorOpen : s.doorOpen ? T.DO.doorClose : c.ajar ? T.DO.doorClose : s.locked ? T.DO.doorOpen : T.DO.doorLock;
    case "boiler": return s.boiler ? T.DO.boilerOff : T.DO.boilerOn;
    case "light": return s.light ? T.DO.lightOff : T.DO.lightOn;
    case "ramen":
      return s.ramen === "none" ? T.DO.boil : s.ramen === "boiling" ? (boiled(s, c.now) ? T.DO.pour : T.DO.pot) : s.ramen === "steeping" ? T.DO.ramen : s.ramen === "ready" ? T.DO.eat : T.DO.emptyCup;
    case "bed": return c.sleepy ? T.DO.lie : T.DO.bedding;
    case "wardrobe": return T.DO.wardrobe;
    case "slips": return T.DO.wall;
    case "poster": return T.DO.poster;
    case "ceiling": return T.DO.ceiling;
    case "sheet": return canSolve(s, c) ? T.DO.mark : T.DO.sheet;
  }
}

export type Sound = "click" | "door" | "dial" | "line" | "pour" | "slurp";
export interface Use {
  state: RoomState;
  lines: readonly string[];
  sound?: Sound;
  sit?: boolean;
  /** 누워서 밤을 끝낸다 */
  sleep?: boolean;
  /** 테이프를 튼다 / 끈다 */
  tape?: "play" | "stop";
}

/** 테이프가 씹히기까지 (초). 이 테이프를 끝까지 들은 적은 없다 */
export const TAPE_SEC = 26;

/** 만졌다. 새 상태와 혼잣말 */
export function use(id: SpotId, s: RoomState, c: Ctx): Use {
  const say = (lines: readonly string[]): Use => ({ state: s, lines });
  switch (id) {
    case "computer": return { state: s, lines: [], sit: true };
    case "light": return { state: { ...s, light: !s.light }, lines: [], sound: "click" };
    case "boiler": return { state: { ...s, boiler: !s.boiler }, lines: s.boiler ? [] : T.SAY.boiler, sound: "click" };
    case "window": {
      const glass = onGlass(s, c);
      if (glass === "write") return { state: { ...s, glass: { text: c.handle!, night: nightOf(c.night), own: true } }, lines: [] };
      if (glass === "wipe") return { state: { ...s, glass: { ...s.glass!, own: false } }, lines: T.SAY.wiped };
      const lines = c.odd.feet === "stand" ? (s.curtain ? [] : T.SAY.shoes) : c.feetVisible && !s.curtain && !c.fogged ? T.SAY.passerby : [];
      return { state: { ...s, curtain: !s.curtain }, lines, sound: "click" };
    }
    case "door":
      if (c.knock && !s.doorOpen) return { state: { ...s, doorOpen: true, opened: true }, lines: T.SAY.knocked, sound: "door" };
      if (s.doorOpen) return { state: { ...s, doorOpen: false }, lines: [], sound: "door" };
      if (c.ajar) return { state: { ...s, locked: true }, lines: s.locked ? T.SAY.relocked : T.SAY.ajar, sound: "door" };
      if (s.locked) return { state: { ...s, doorOpen: true, opened: true }, lines: T.SAY.doorOpened, sound: "door" };
      return { state: { ...s, locked: true }, lines: T.SAY.locked, sound: "click" };
    case "phone":
      if (c.odd.deadLine) return say(c.connected ? T.SAY.deadOnline : T.SAY.deadLine);
      return { state: s, lines: c.connected ? T.SAY.lineOnline : T.SAY.dialTone, sound: c.connected ? "line" : "dial" };
    case "memo": {
      const list = chores(s, c.odd);
      const lines = [list.map((x) => (x.done ? `(${x.text})` : x.text)).join(" / ")];
      if (c.odd.memoExtra) lines.push(T.MY_HANDWRITING);
      else if (list.every((x) => x.done)) lines.push(T.ALL_DONE);
      return { state: s, lines };
    }
    case "calendar":
      return c.odd.calendar === 1997 ? say(T.SAY.december97) : say(T.SAY.december99);
    case "books": return say(T.SAY.books);
    case "cassette":
      if (s.playing) return { state: { ...s, playing: false }, lines: [], sound: "click", tape: "stop" };
      if (s.battery) return { state: { ...s, playing: true, radio: false }, lines: T.SAY.tapeOn, sound: "click", tape: "play" };
      return say(T.SAY.noBattery);
    case "radio":
      if (s.radio) return { state: { ...s, radio: false }, lines: [], sound: "click" };
      if (!s.battery) return say(T.SAY.radioDead);
      // 한 대라서 테이프를 멈추고 켠다
      return { state: { ...s, radio: true, playing: false }, lines: T.ON_AIR[c.air], sound: "click", ...(s.playing ? { tape: "stop" as const } : {}) };
    case "bed":
      if (!s.battery && c.night !== "n1" && !c.sleepy) return { state: { ...s, battery: true }, lines: T.SAY.batteries, sound: "click" };
      if (c.sleepy) return { state: { ...s, light: false }, lines: T.SAY.lightsOut, sound: "click", sleep: true };
      return say(T.BED[c.night] ?? T.NOT_YET_BED);
    case "wardrobe": return c.night === "n3" || c.night === "n4" ? say(T.SAY.zipper) : say(T.SAY.jacket);
    case "poster": return say(T.SAY.poster);
    case "ceiling": return say(s.light ? T.SAY.starsLit : T.SAY.starsDark[c.odd.stars]);
    case "sheet": {
      if (c.odd.sheet !== "mine") return say(c.odd.sheet === "all" ? T.SAY.allFour : T.filledSheet(s.sheet.done));
      if (!canSolve(s, c)) return say(T.SAY.enough);
      const { done } = s.sheet;
      const sheet = { done: done + 1, night: nightOf(c.night), tonight: solvedTonight(s, c.night) + 1 };
      return { state: { ...s, sheet }, lines: [...(done ? [] : T.SAY.examOver), T.marked(done + 1, myAnswer(done))] };
    }
    case "slips": {
      const last = c.clues.slice(-3).map((x) => x.name);
      return last.length ? say([T.slipCount(c.clues.length), last.join(" / ")]) : say(T.SAY.wallpaper);
    }
    case "ramen":
      switch (s.ramen) {
        case "none": return { state: { ...s, ramen: "boiling", ramenAt: c.now + BOIL_MS }, lines: T.SAY.boiling, sound: "click" };
        case "boiling":
          return boiled(s, c.now)
            ? { state: { ...s, ramen: "steeping", ramenAt: c.now + STEEP_MS }, lines: T.SAY.poured, sound: "pour" }
            : say(T.SAY.notYet);
        case "steeping": return say(T.SAY.steeping);
        case "ready": return { state: { ...s, ramen: "eaten" }, lines: T.SAY.ate, sound: "slurp" };
        case "eaten": return say(T.SAY.tomorrow);
      }
  }
}
