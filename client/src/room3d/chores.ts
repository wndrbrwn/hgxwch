// 방에서 하는 일: 물건을 만졌을 때의 말과 방 상태. 순수 함수다. 게임 판정과는 상관없고 서버에 알리지 않는다.
// 말은 주인공의 짧은 혼잣말이다. 감정이나 이상한 일을 설명하지 않는다 (CLAUDE.md 원칙 6).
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
}
export const newNight = (prev?: RoomState): RoomState => ({
  light: true, doorOpen: false, locked: false, curtain: prev?.curtain ?? false, boiler: false, ramen: "none", ramenAt: 0, opened: false, battery: prev?.battery ?? false, playing: false,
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
}

export interface Chore {
  text: string;
  done: boolean;
}
export function chores(s: RoomState, odd: Strange): Chore[] {
  const list: Chore[] = [
    { text: "보일러", done: s.boiler },
    { text: "문 잠그기", done: s.locked },
    { text: "커튼", done: s.curtain },
    { text: "컵라면", done: s.ramen === "eaten" },
  ];
  return odd.memoExtra ? [...list, { text: odd.memoExtra, done: s.opened }] : list;
}

/** 가까이 갔을 때 보이는 이름. null이면 만질 수 없다 */
export function label(id: SpotId, s: RoomState, c: Ctx): string {
  switch (id) {
    case "computer": return "앉기";
    case "phone": return "수화기 들기";
    case "memo": return "할 일";
    case "calendar": return "달력";
    case "window": return s.curtain ? "커튼 걷기" : "커튼 치기";
    case "books": return "책꽂이";
    case "cassette": return s.playing ? "멈춤" : s.battery ? "틀기" : "카세트";
    case "door": return c.knock && !s.doorOpen ? "문 열기" : s.doorOpen ? "문 닫기" : c.ajar ? "문 닫기" : s.locked ? "문 열기" : "문 잠그기";
    case "boiler": return s.boiler ? "보일러 끄기" : "보일러 켜기";
    case "light": return s.light ? "불 끄기" : "불 켜기";
    case "ramen":
      return s.ramen === "none" ? "물 올리기" : s.ramen === "boiling" ? (boiled(s, c.now) ? "물 붓기" : "커피포트") : s.ramen === "steeping" ? "컵라면" : s.ramen === "ready" ? "먹기" : "빈 컵";
    case "bed": return c.sleepy ? "눕기" : "이부자리";
    case "wardrobe": return "옷장";
    case "slips": return "벽";
    case "poster": return "포스터";
  }
}

export type Sound = "click" | "door" | "dial" | "line" | "pour" | "slurp";
export interface Use {
  state: RoomState;
  lines: string[];
  sound?: Sound;
  sit?: boolean;
  /** 누워서 밤을 끝낸다 */
  sleep?: boolean;
  /** 테이프를 튼다 / 끈다 */
  tape?: "play" | "stop";
}

/** 테이프가 씹히기까지 (초). 이 테이프를 끝까지 들은 적은 없다 */
export const TAPE_SEC = 26;
export const TAPE_END = ["테이프가 늘어졌다.", "늘 여기서 멈춘다."] as const;

const BED: Readonly<Record<string, string[]>> = {
  n1: ["눕지 않는다.", "누우면 아침이다."],
  n2: ["담요에서 귤 냄새가 난다."],
  n3: ["아침에 개어 놓고 나갔던 것 같은데."],
  n4: ["따뜻하다.", "보일러는 아까 켰다."],
};

/** 만졌다. 새 상태와 혼잣말 */
export function use(id: SpotId, s: RoomState, c: Ctx): Use {
  const say = (...lines: string[]): Use => ({ state: s, lines });
  switch (id) {
    case "computer": return { state: s, lines: [], sit: true };
    case "light": return { state: { ...s, light: !s.light }, lines: [], sound: "click" };
    case "boiler": return { state: { ...s, boiler: !s.boiler }, lines: s.boiler ? [] : ["엄마가 11도로 해 놨다."], sound: "click" };
    case "window": {
      const lines = c.odd.feet === "stand" ? (s.curtain ? [] : ["구두다."]) : c.feetVisible && !s.curtain ? ["누가 지나간다."] : [];
      return { state: { ...s, curtain: !s.curtain }, lines, sound: "click" };
    }
    case "door":
      if (c.knock && !s.doorOpen) return { state: { ...s, doorOpen: true, opened: true }, lines: ["아무도 없다.", "신발은 두 켤레다."], sound: "door" };
      if (s.doorOpen) return { state: { ...s, doorOpen: false }, lines: [], sound: "door" };
      if (c.ajar) return { state: { ...s, locked: true }, lines: s.locked ? ["잠갔는데."] : ["엄마가 열어 봤나."], sound: "door" };
      if (s.locked) return { state: { ...s, doorOpen: true, opened: true }, lines: ["엄마는 잔다.", "신발장에 신발이 두 켤레 있다."], sound: "door" };
      return { state: { ...s, locked: true }, lines: ["잠갔다."], sound: "click" };
    case "phone":
      if (c.odd.deadLine) return say("아무 소리도 안 난다.", c.connected ? "화면은 아직 접속 중이다." : "선은 꽂혀 있다.");
      return { state: s, lines: c.connected ? ["치이이이이.", "내가 접속해 있는 소리다."] : ["뚜─."], sound: c.connected ? "line" : "dial" };
    case "memo": {
      const list = chores(s, c.odd);
      const lines = [list.map((x) => (x.done ? `(${x.text})` : x.text)).join(" / ")];
      if (c.odd.memoExtra) lines.push("내 글씨다.");
      else if (list.every((x) => x.done)) lines.push("다 했다.");
      return { state: s, lines };
    }
    case "calendar":
      return c.odd.calendar === 1997 ? say("12월.", "21일에 동그라미가 쳐져 있다.") : say("원서 접수가 28일부터다.");
    case "books": return say("수리탐구 II는 재작년 거다.", "앨범은 맨 끝에 꽂혀 있다.");
    case "cassette":
      if (s.playing) return { state: { ...s, playing: false }, lines: [], sound: "click", tape: "stop" };
      if (s.battery) return { state: { ...s, playing: true }, lines: ["쌤 곡."], sound: "click", tape: "play" };
      return say("쌤 곡. 볼펜 글씨다.", "건전지가 없다. 리모컨에 빼 썼다.");
    case "bed":
      if (!s.battery && c.night !== "n1" && !c.sleepy) return { state: { ...s, battery: true }, lines: ["이불 밑에 리모컨이 있다.", "건전지 두 개를 뺐다."], sound: "click" };
      if (c.sleepy) return { state: { ...s, light: false }, lines: ["불을 껐다."], sound: "click", sleep: true };
      return say(...(BED[c.night] ?? ["눕지 않는다."]));
    case "wardrobe": return c.night === "n3" || c.night === "n4" ? say("지퍼가 열려 있다.", "올렸다.") : say("고3 때 입던 잠바가 아직 있다.");
    case "poster": return say("천문대에서 받은 거다.", "간 적은 없다. 별사탕이 우편으로 보냈다.");
    case "slips": {
      const last = c.clues.slice(-3).map((x) => x.name);
      return last.length ? say(`${c.clues.length}장 붙였다.`, last.join(" / ")) : say("벽지가 들떴다.");
    }
    case "ramen":
      switch (s.ramen) {
        case "none": return { state: { ...s, ramen: "boiling", ramenAt: c.now + BOIL_MS }, lines: ["커피포트에 물을 올렸다."], sound: "click" };
        case "boiling":
          return boiled(s, c.now)
            ? { state: { ...s, ramen: "steeping", ramenAt: c.now + STEEP_MS }, lines: ["부었다. 3분."], sound: "pour" }
            : say("아직 안 끓는다.");
        case "steeping": return say("젓가락으로 눌러 놨다.");
        case "ready": return { state: { ...s, ramen: "eaten" }, lines: ["조금 불었다.", "국물까지 마셨다."], sound: "slurp" };
        case "eaten": return say("내일 치운다.");
      }
  }
}
