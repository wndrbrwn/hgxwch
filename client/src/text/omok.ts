// 오목 화면에 보이는 문구와, 거기서 치는 낱말. 다른 언어판을 만들 때 이 파일을 옮긴다.
import type { Level } from "../game/omok";

export const TITLE = "심심풀이 오목";
export const GRADE: Readonly<Record<Level, string>> = { 1: "9급", 2: "5급", 3: "1급" };
export const levelRow = (no: string, level: Level, won: number, lost: number, drawn: number): string =>
  `${no}. 컴퓨터 ${GRADE[level]}   ${won}승 ${lost}패${drawn ? ` ${drawn}무` : ""}`;
export const BACK_ROW = "0. 이전 메뉴";
export const RULE_LINES = ["흑이 먼저 둡니다. 회원님이 흑입니다.", "다섯을 먼저 이으면 이깁니다. 삼삼도 둘 수 있습니다."] as const;

export const BOARD = "오목판";
export const opponentRow = (level: Level): string => `상대   컴퓨터 ${GRADE[level]}`;
export const watchRow = (n: number): string => `관전   ${n}명`;
export const MOVES = "둔 차례";
export const STONE = { 1: "흑", 2: "백" } as const;
export const moveRow = (no: number, stone: 1 | 2, cell: string, at: string): string =>
  `${String(no).padStart(3)}  ${STONE[stone]} ${cell.padEnd(4)} ${at}`;

export const YOUR_TURN = "회원님이 둘 차례입니다.";
export const THEIR_TURN = "상대가 두는 중...";
export const TAKEN = "돌이 있는 자리입니다.";
export const BAD_CELL = "자리를 확인하십시오. 예) H8";
export const tapAgain = (cell: string): string => `${cell}  한 번 더 누르면 둡니다.`;
export const WON = "이겼습니다.";
export const LOST = "졌습니다.";
export const DRAWN = "비겼습니다.";
export const ASK_RESIGN = "이 판을 지는 것으로 하고 새로 두시겠습니까? (1 : 예 / 0 : 아니오)";
export const unreadNotes = (n: number): string => `*** 읽지 않은 쪽지 ${n}통 ***`;

export const HINT = "자리 이름(H8)을 치거나 판을 누르십시오.";
export const OVER = "끝난 판입니다.";
export const NEW_ROW = "1 : 새 판";
export const LEAVE_ROW = "0 : 나가기 (두던 판은 남습니다)";
export const PUT = "둘 자리 > ";
