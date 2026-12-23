// 누리넷 이용 내역. 건조한 회사 문체. 다른 언어판을 만들 때 이 파일을 옮긴다. ai_tell: 에이전트가 씀
import { padCells } from "./cells";

export const TITLE = "이용 내역";
export const BACK = "0. 이전 메뉴";
export const ONLINE = "접속 중";
export const HEAD = `${padCells("날짜", 8)}${padCells("접속", 8)}${padCells("종료", 10)}이용 시간`;
export const duration = (min: number): string => (min < 60 ? `${min}분` : `${Math.floor(min / 60)}시간 ${String(min % 60).padStart(2, "0")}분`);
export const row = (day: string, from: string, to: string | null, min: number | null): string =>
  `${padCells(day, 8)}${padCells(from, 8)}${padCells(to ?? ONLINE, 10)}${min === null ? "" : duration(min)}`.trimEnd();
export const total = (min: number): string => `합계 ${duration(min)}`;
export const FOOT = ["접속한 채로 자리를 비운 시간도 이용 시간입니다.", "사실과 다른 내역은 고객지원실로 문의하십시오. (평일 09:00 - 18:00)"] as const;
