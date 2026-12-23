// 게시판, 새벽세시 자료실, 서버 로그, 쪽지함에 보이는 문구와, 거기서 치는 낱말. 다른 언어판을 만들 때 이 파일을 옮긴다.

// ---- 쪽 넘기기 (게시판, 새벽세시 자료실, 서버 로그)
export const NEXT = "다음";
export const PREV = "이전";
/** 한/영 전환을 잊고 친 n, p도 받는다 */
const NEXT_WORDS: ReadonlySet<string> = new Set([NEXT, "n", "N", "ㅜ"]);
const PREV_WORDS: ReadonlySet<string> = new Set([PREV, "p", "P", "ㅔ"]);
export const pageWord = (s: string): 1 | -1 | null => (NEXT_WORDS.has(s) ? 1 : PREV_WORDS.has(s) ? -1 : null);
export const pageOf = (page: number, pages: number): string => `[${page}/${pages}쪽]`;
export const LAST_PAGE = "마지막 쪽입니다.";
export const FIRST_PAGE = "첫 쪽입니다.";
export const LOADING = "불러오는 중...";
export const BACK_HINT = "0 : 이전 화면";
export const LEAVE_HINT = "0 또는 /나가기 : 이전 화면";
export const WRONG_PASSWORD = "비밀번호가 맞지 않습니다.";

// ---- 게시판
/** "찾기 낱말"이면 찾을 말, 낱말이 없으면 빈 글. 찾는 명령이 아니면 null */
export function searchWord(s: string): string | null {
  const m = /^\/?찾기(?:\s+(.+))?$/.exec(s);
  return m ? (m[1] ?? "") : null;
}
export const bbsTitle = (q: string): string => (q ? `게시판 - "${q}" 찾기` : "게시판");
export const BBS_COLUMNS = { title: "제목", handle: "대화명" } as const;
export const bbsHead = (title: string, handle: string): string => `번호 ${title} ${handle} 날짜`;
export const postTitle = (title: string): string => `제목 : ${title}`;
export const NO_POSTS = "글이 없습니다.";
export const NO_MORE_POSTS = "더 이상 글이 없습니다.";
export const NO_SUCH_NUMBER = "없는 번호입니다.";
export const POST_FAILED = "글을 열 수 없습니다.";
export const BAD_COMMAND = "명령을 확인하십시오.";
export const bbsHint = (page: number, pages: number): string => `${pageOf(page, pages)}  번호 : 읽기 / 찾기 단어 / `;
export const TO_LIST = "0 : 목록";
export const TO_CLUB = "0 : 나가기";

// ---- 새벽세시 자료실
export const DAWN_TITLE = "새벽세시 자료실";
export const ASK_PASSWORD = "비밀번호를 입력하세요.";
export const NO_FILES = "파일이 없습니다.";
export const EMPTY_FILE = "(내용 없음)";
export const DAWN_FAILED = "자료실을 읽을 수 없습니다.";
export const FILE_FAILED = "파일을 열 수 없습니다.";
export const dawnHint = (page: number, pages: number): string => `${pageOf(page, pages)}  번호 : 열기 / `;

// ---- 서버 로그
export const SERVER_LOG_TITLE = "누리넷 서버 로그";
export const NO_ACCESS = "접근할 수 없습니다.";
export const connections = (n: number): string => (n ? `접속 기록 ${n}건` : "기록이 없습니다.");
export const monthRow = (no: string, month: string, n: number): string => `${no}. ${month}  접속 기록 ${n}건`;
export const yearOf = (yy: string, page: number, pages: number): string => `[${yy}년 ${page}/${pages}쪽]  `;
export const MONTH_HINT = "번호 또는 년-월(예: 1999-12) : 열기 / ";

// ---- 쪽지함
/** "지우기 3"이면 3. 지우는 명령이 아니면 null */
export function deleteNo(s: string): number | null {
  const m = /^\/?(?:지우기|삭제|d)\s*(\d+)$/i.exec(s);
  return m ? Number(m[1]) : null;
}
export const noteBoxTitle = (count: number, unread: number): string => `쪽지함 (${count}통, 새 쪽지 ${unread}통)`;
export const noteHead = (handle: string, at: string | null): string => `보낸 사람 : ${handle}${at ? `   받은 시각 : ${at}` : ""}`;
export const attached = (letter: string): string => `첨부 : 편지 ${letter}   (대화방에서 /편지)`;
export const attachedShort = (letter: string): string => `[첨부] 편지 ${letter}`;
export const NO_NOTES = "받은 쪽지가 없습니다.";
export const NO_SUCH_NOTE = "그런 번호의 쪽지가 없습니다.";
export const noteDeleted = (no: number): string => `${no}번 쪽지를 지웠습니다.`;
export const NOTE_HINT = "번호 : 읽기 / 지우기 번호 / ";
export const TO_ROOM = "0 : 대화방";
