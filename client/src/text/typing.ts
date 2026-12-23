// 타자 연습의 연습 글과 화면 문구. 다른 언어판을 만들 때 이 파일을 옮긴다.
// 연습 글의 "몇일"은 일부러 둔 것이다. 적힌 대로 치지 않으면 오타로 센다. ai_tell: 속담 말고는 에이전트가 씀
import { padCells } from "./cells";

export const TITLE = "타자 연습";

export interface Typist {
  handle: string;
  /** 지금까지 지운 횟수. 입력 기록을 남기지 않는 사람이면 null */
  erased: number | null;
}
export interface Sheet {
  title: string;
  lines: readonly (string | ((t: Typist) => string))[];
}
export const SHEETS: Readonly<Record<string, Sheet>> = {
  n1: {
    title: "속담 (1)",
    lines: ["가는 말이 고와야 오는 말이 곱다.", "낮말은 새가 듣고 밤말은 쥐가 듣는다.", "발 없는 말이 천 리 간다.", "세 살 버릇 여든까지 간다.", "호랑이도 제 말 하면 온다."],
  },
  n2: {
    title: "속담 (2)",
    lines: ["자라 보고 놀란 가슴 솥뚜껑 보고 놀란다.", "웃는 낯에 침 못 뱉는다.", "낮말은 새가 듣고 밤말은 쥐가 듣는다.", "새벽 말은 누가 듣는지 적혀 있지 않다.", "열 길 물속은 알아도 한 길 사람 속은 모른다."],
  },
  n3: {
    title: "편지글",
    lines: ["그동안 안녕하셨습니까.", "몇일 전에 보낸 편지는 받으셨는지요.", "답장은 몇일이 걸려도 괜찮습니다.", "저는 잘 있습니다. 여기는 춥지 않습니다.", "다 읽으셨으면 처음부터 한 번 더 치십시오."],
  },
  n4: {
    title: "긴 글",
    lines: [
      ({ erased }) => (erased === null ? "지운 글자는 적지 말라고 하셨습니다." : `지금까지 ${erased}번 지우셨습니다.`),
      "지운 글자도 글자입니다.",
      "천천히 치십시오. 몇일이고 기다립니다.",
      "왼손이 먼저 망설입니다.",
      ({ handle }) => `${handle}님, 이 줄은 연습이 아닙니다.`,
    ],
  },
  n5: { title: "마침", lines: ["수고하셨습니다.", "수고하셨습니다.", "수고하셨습니다.", "수고하셨습니다.", "이제 치지 않으셔도 됩니다."] },
};
/** 대화명을 모를 때 */
export const GUEST = "손님";

export const sheetRow = (title: string): string => `1. 연습 글 - ${title}`;
export const BACK_ROW = "0. 이전 메뉴";
export const RANKS = "별빛통신 타자 순위";
export const RANK_HEAD = `${padCells("대화명", 12)} ${padCells("타수", 6)} ${padCells("정확도", 8)} 날짜`;
export interface Rank {
  handle: string;
  speed: number;
  accuracy: number;
  at: string;
}
export const rankRow = (no: number, r: Rank): string => `${no} ${padCells(r.handle, 12)} ${padCells(`${r.speed}타`, 6)} ${padCells(`${r.accuracy.toFixed(1)}%`, 8)} ${r.at}`;
/** 회원들의 기록. 밤마다 바뀌는 것은 날짜 하나다 */
export const memberRanks = (night: string): Rank[] => [
  { handle: "별사탕", speed: 611, accuracy: 91.2, at: "12/19" },
  { handle: "브릿팝", speed: 524, accuracy: 95.8, at: "12/11" },
  { handle: "0000", speed: 488, accuracy: 99.1, at: "12/24" },
  { handle: "은하수", speed: 402, accuracy: 100, at: HASU_AT[night] ?? "12/21" },
  { handle: "출근중", speed: 187, accuracy: 97.4, at: "12/22" },
  { handle: "새벽세시", speed: 93, accuracy: 100, at: "12/20 04:12" },
];
const HASU_AT: Readonly<Record<string, string>> = { n2: "12/28 02:22", n3: "12/29 02:22", n4: "12/30 02:22", n5: "12/31 02:22" };

export const progress = (title: string, no: number, all: number): string => `${title}   ${no}/${all}`;
export const HINT = "보이는 대로 치고 엔터를 누르십시오.   0 : 그만하기";
export const lineScore = (speed: number, errors: number): string => `${speed}타   ${errors ? `오타 ${errors}` : "오타 없음"}`;
export const result = (speed: number, accuracy: number): string => `평균 ${speed}타   정확도 ${accuracy.toFixed(1)}%`;
export const TOO_FAST = "붙여 넣은 글은 재지 않습니다.";
/** 순위에 올리는 정확도 (%) */
export const RANK_ACCURACY = 80;
export const TOO_MANY_TYPOS = "오타가 많아 순위에 올리지 않았습니다.";
export const NEW_BEST = "순위에 올렸습니다.";
