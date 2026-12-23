// 편지함에 보이는 문구와, 거기서 치는 명령어. 다른 언어판을 만들 때 이 파일을 옮긴다.

export const EXIT_HINT = "※ 대화방으로 돌아가기 0 또는 /q";
/** 4막 PC방에서 겹쳐 열었을 때. 돌아갈 대화방이 없다 */
export const COVER_HINT = "※ 덮기 0 또는 /q";
export const EXIT_FAILED = "대화방으로 돌아가지 못했습니다. 잠시 후 다시 입력하세요.";

/** 서버가 알아듣는 명령 값. 화면 문구가 아니므로 언어가 바뀌어도 이 값을 보낸다 */
export const SENDER_COMMAND = "/정보";

export const INFO = "/정보";
export const DELETE = "/삭제";
export const isInfo = (t: string): boolean => t === INFO || t === "정보";
export const isDelete = (t: string): boolean => t === DELETE || t === "삭제";
/** "지우기 3"이면 3번 줄. 줄을 지우는 명령이 아니면 null */
export function deleteLineNo(t: string): number | null {
  const m = /^\/?지우기\s+(\d+)$/.exec(t);
  return m ? Number(m[1]) : null;
}
/** 지우겠냐는 물음에 그렇다는 답. 한/영 전환을 잊고 친 y도 받는다 */
const YES: ReadonlySet<string> = new Set(["y", "Y", "ㅛ", "예"]);
export const isYes = (t: string): boolean => YES.has(t.trim());

export const letterLabel = (version: string): string => `편지 ${version}`;
export const BOX_TITLE = "[편지함]";
export const boxHead = (version: string, from: string, at: string): string => `${BOX_TITLE} ${version} · 보낸이 ${from} · ${at}`;
export const UNKNOWN_SENDER = "(알 수 없음)";
export const senderLine = (handle: string): string => `대화명 : ${handle}`;
export const NO_LETTERS = "받은 편지가 없습니다.";
export const NO_LINE = "그런 줄이 없습니다.";
export const DELETED = "삭제되었습니다.";
export const NOT_DELETED = "지울 수 없습니다.";
export const CANCELLED = "취소했습니다.";
export const ASK_DELETE_LETTER = "이 편지를 지우시겠습니까? (Y/N)";
export const askDeleteLine = (no: number): string => `${no}번 줄을 지우시겠습니까? (Y/N)`;
export const pickHint = (count: number): string => `1~${count} : 편지 고르기   `;
export const INFO_HINT = `${INFO} : 보낸 사람`;
export const DELETE_HINT = `${DELETE} : 지우기`;
export const COVER = "0 또는 /q : 덮기";
export const TO_ROOM = "0 또는 /q : 대화방";
