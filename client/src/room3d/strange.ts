// 방에서 조금씩 틀어지는 것들. 밤과 게임 시각만으로 정해지는 순수 함수다 (같은 때에 보면 늘 같다).
// 놀래키지 않는다: 보고 있는 동안에는 바뀌지 않고, 설명도 하지 않는다 (CLAUDE.md 원칙 5·6).

import { CHORE } from "../text/room";
import { INK_222, INK_NIGHT } from "./ink";

const T222 = 26 * 60 + 22;

export type FeetMode = "pass" | "stop" | "stand" | "none";
export interface Strange {
  /** 창밖 발: 지나감 / 지나가다 섬 / 계속 서 있음 / 아무도 없음 */
  feet: FeetMode;
  shoes: "sneakers" | "dress";
  /** 닫아 둔 문이 벌어진 정도 (라디안). 플레이어가 등지고 앉아 있을 때만 적용한다 */
  ajar: number;
  /** 달력이 넘어가 있는 해 */
  calendar: 1999 | 1997;
  /** 할 일 종이에 내가 적은 적 없는 줄 */
  memoExtra: string | null;
  /** 천장의 야광별 수 */
  stars: 7 | 8;
  /** 답안지: 내가 칠한 데까지 / 나머지가 전부 4번 / 내가 칠한 것까지 전부 4번 */
  sheet: "mine" | "rest" | "all";
  /** 수화기에서 아무 소리도 나지 않는다 */
  deadLine: boolean;
}

/** 밤 시각(HH:MM)을 정오부터 센 분으로. 자정 뒤가 더 크다 */
export function nightMinutes(clock: string | null | undefined): number {
  const m = clock ? /T(\d\d):(\d\d)/.exec(clock) : null;
  if (!m) return 23 * 60;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return v < 720 ? v + 1440 : v;
}
/** 셋째 밤 01:40~02:10, 누가 방문을 조용히 두드린다 */
export const knocking = (night: string, clock: string | null | undefined): boolean => {
  const t = nightMinutes(clock);
  return night === "n3" && t >= 25 * 60 + 40 && t < 26 * 60 + 10;
};
/** 02:22이 지나고 방이 조용해진 뒤에야 누울 수 있다 */
export const canSleep = (clock: string | null | undefined): boolean => nightMinutes(clock) >= 26 * 60 + 30;
/** 펜선이 방을 덮는 정도. 밤마다 짙어지고, 02:22이 다가오면 조금씩 더 번진다. 갑자기 바뀌지 않는다 */
export function inkOf(night: string, clock: string | null | undefined, dim: boolean): number {
  const now = nightMinutes(clock);
  const near = Math.min(1, Math.max(0, (now - (T222 - 40)) / 40));
  const at222 = now >= T222 || dim ? INK_222 / 2 : 0;
  return Math.min(1, (INK_NIGHT[night] ?? INK_NIGHT.n1!) + (near * INK_222) / 2 + at222);
}

export function strange(night: string, clock: string | null | undefined): Strange {
  const now = nightMinutes(clock);
  const late = now >= T222;
  const base: Strange = { feet: "pass", shoes: "sneakers", ajar: 0, calendar: 1999, memoExtra: null, stars: 7, sheet: "mine", deadLine: false };
  switch (night) {
    case "n1":
      return { ...base, feet: late ? "none" : "pass" };
    case "n2":
      return { ...base, feet: late ? "none" : now >= 25 * 60 ? "stop" : "pass", ajar: late ? 0.05 : 0 };
    case "n3":
      return { ...base, feet: late ? "none" : "stop", ajar: late ? 0.12 : 0, memoExtra: CHORE.extra, stars: 8, sheet: "rest", deadLine: late };
    case "n4":
      // 출근중의 접속 위치가 '반지하'로 찍히는 밤
      return { ...base, feet: "stand", shoes: "dress", ajar: late ? 0.22 : 0.05, calendar: late ? 1997 : 1999, memoExtra: CHORE.extra, stars: 8, sheet: "all", deadLine: late };
    default:
      return { ...base, feet: "none", calendar: 1997, ajar: 0.22, memoExtra: CHORE.extra, stars: 8, sheet: "all" };
  }
}
