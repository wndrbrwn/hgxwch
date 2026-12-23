// 타이틀, 회원정보, 접속, 메뉴, 환경 설정, 종료 공지에 보이는 문구. 다른 언어판을 만들 때 이 파일을 옮긴다.

// ---- 타이틀
export const PRESS_ANY = "아무 키나 누르십시오";
export const PRESS_ENTER = "엔터를 누르면 접속합니다";
export const resumeOrNew = (save: string): string => `${save}\nN : 처음부터\n엔터 : 이어서 접속`;
export const ALLEY = "눈 오는 골목";
/** 저장된 자리 한 줄. 게임 시각을 읽지 못했으면 대화명만 */
export const saveLine = (handle: string, at: { month: number; day: number; time: string } | null): string =>
  `${handle}${at ? `  ${at.month}월 ${at.day}일 ${at.time}` : ""}`.trim();

// ---- 회원정보 재확인
export const SIGNUP = {
  title: "[공지] Y2K 대비 회원정보 재확인 (12월 31일까지)",
  body: "2000년 전환에 대비하여 회원정보를 다시 확인합니다.",
  handle: "대화명   : ",
  joined: "가입일   : 1999.09.14",
  askName: "본명을 입력하십시오 > ",
  askHandle: "대화명을 입력하십시오 > ",
} as const;
export const realNameLine = (name: string): string => `본명     : ${name}`;
export const HANDLE_TAKEN = "이미 사용 중인 대화명입니다.";
export const SIGNUP_FAILED = "등록하지 못했습니다. 다시 입력하십시오.";

// ---- 접속
export const CONNECTING = "접속 중입니다. 잠시만 기다리십시오...";
/** 다시 거는 줄. 처음 한 번은 횟수를 적지 않는다 */
export const redial = (n: number): string => `ATDT${n > 1 ? `   (${n}번째 다시 거는 중)` : ""}`;
export const RECONNECT = "아무 키나 누르면 다시 접속합니다.";
export const STOP_TONIGHT = "1. 오늘은 그만한다";

// ---- 메뉴
export const CHOOSE = "선택 > ";
export const ADDRESS = "주소 > ";
export const GO_HOME_HINT = "GO HOME : 개인 홈페이지";
export const NO_ADDRESS = "없는 주소입니다.";
export const MAIN = {
  title: "누리넷 메인 메뉴",
  art: "연말 밤 도시와 남은 시간 전광판",
  notices: "[누리넷 공지]",
  club: "동호회 - 별빛통신",
  omok: "심심풀이 오목",
  typing: "타자 연습",
  fortune: "오늘의 운세",
  usage: "이용 내역",
  settings: "환경 설정",
  quit: "접속 종료",
} as const;
export const untilY2K = (days: number, hours: number, minutes: number): string => `★ 2000년까지 ${days}일 ${hours}시간 ${minutes}분 ★`;
export const CLUB = {
  title: "별빛통신",
  art: "별자리",
  sysop: "시삽 0000 알림",
  rules: ["게시판 도배 금지", "대화명 도용 금지", "자료실 바이러스 검사 필수", "남은 시간은 공지 참고 ※"],
  bbs: "게시판",
  archive: "자료실",
  room: "대화방 3 - 새벽 수다방",
  back: "이전 메뉴",
} as const;

// ---- 환경 설정 (값은 다른 줄과 칸을 맞춰 적는다)
export const SETTINGS_TITLE = "환경 설정";
export const soundRow = (bar: string): string => `1. 소리          ${bar}`;
export const fxRow = (bar: string): string => `2. 화면 효과     ${bar}`;
export const recordRow = (on: boolean): string => `3. 입력 기록 남기기   ${on ? "예" : "아니오"}`;
export const SETTINGS_BACK = "0. 돌아가기";
export const SETTINGS_HINT = "번호를 치거나 누를 때마다 한 칸씩 바뀝니다.";

// ---- 서비스 종료 공지
export const CLOSING_TITLE = "[공지] 누리넷 서비스 종료 안내";
export const NOTICE = "그동안 누리넷을 이용해 주셔서 감사합니다.";
/** 서버 에필로그도 같은 공지를 글줄로 보낸다. 화면 틀에 이미 있으므로 그 줄은 뺀다 */
export const isNotice = (line: string): boolean => line.includes(NOTICE);
export const MEMBER_LIST = "회원 목록";
export const leftMember = (handle: string): string => `${handle}  탈퇴일 1999.12.30`;
export const LAST_LOGIN = "마지막 접속";
