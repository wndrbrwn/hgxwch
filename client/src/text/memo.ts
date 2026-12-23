// 모니터 옆에 붙여 둔 할 일 종이의 문구. 줄 내용은 서버가 보낸다. 다른 언어판을 만들 때 이 파일을 옮긴다.
export interface MemoLine {
  id: string;
  text: string;
  done: boolean;
}

export const MEMO = "/할일";
export const MEMO_LABEL = "할 일 /할일";
export const MEMO_TITLE = "할 일";
export const MEMO_EMPTY = "적어 둔 것이 없습니다.";
/** 화면을 읽어 주는 도구에 들려줄 한 줄 */
export const memoAloud = (l: MemoLine): string => (l.done ? `${l.text} (줄 그음)` : l.text);
/** 종이를 붙일 자리가 없는 창에서 대화방 안에 펴는 모양 */
export const memoSheet = (lines: readonly MemoLine[]): string =>
  [`──── ${MEMO_TITLE} ────`, ...(lines.length ? lines.map((l) => `${l.done ? "■" : "□"} ${l.text}`) : [MEMO_EMPTY])].join("\n");
