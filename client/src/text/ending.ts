// 마지막 접속, 배드 엔딩 장면, 크레딧에 보이는 문구. 다른 언어판을 만들 때 이 파일을 옮긴다.
// 무슨 일인지는 말하지 않는다 (CLAUDE.md 원칙 6).

// ---- 마지막 접속 (content/acts/act4.yaml epilogue_2007)
export const CLOSED = "*** 누리넷 서비스가 종료되었습니다 ***";
/** 마지막에 남은 대화명 */
export const LEFT = "물고기자리";
/** 일곱 명. 마지막 한 자리는 내 대화명이다 */
export const SEVEN = ["0000", "별사탕", "브릿팝", "출근중", "새벽세시", "은하수"] as const;
export const A_LINE = "왔어? 기다렸는데.";
export const C_LINES = ["찾았다.", "생각보다 가까이 있었다."] as const;
export const roomTitle = (count: number): string => `[대화방 3] 새벽 수다방 (${count}명)`;
/** name은 칸을 맞춘 대화명 */
export const loginRow = (name: string): string => `${name}접속 2000-01-01 00:00   종료 --:--`;
export const BOARD = "게시판";
export const BOARD_WRITER = "대화명 : 은하수";
export const online = (handle: string): string => `*** ${handle} 님이 접속해 있습니다 ***`;
export const lastSeenToday = (name: string): string => `${name}마지막 접속일 : 오늘`;
export const TYPING_BOX = "입력창";

// ---- 배드 엔딩 장면. ai_tell: 에이전트가 씀
export const BAD_LINES = [
  "다시 건다. 신호가 가지 않는다.",
  "전화선은 꽂혀 있다.",
  "눈이 그쳤다. 발자국이 창 앞에서 끝나 있다.",
  "엄마가 방문을 연다.",
  "불을 켜 보고, 끄고, 닫는다.",
  "나는 의자에 앉아 있다.",
] as const;
export const SCENE = "장면";

// ---- 크레딧
export const CREDIT_LINES: readonly string[] = [
  "HGXWCH",
  "1999년 12월, 누리넷 별빛통신",
  "",
  "글꼴        Neo둥근모 (SIL Open Font License 1.1)",
  "음악 재생   chiptune3 (MIT), libopenmpt (BSD)",
  "",
  "이 이야기에 나오는 사람, 통신망, 단체는 모두 지어낸 것입니다.",
  "",
  "NO CARRIER",
];
export const CREDITS = "크레딧";
export const ALLEY_2007 = "2007년 골목";
