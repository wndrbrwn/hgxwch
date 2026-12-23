// 모니터 틀(위 막대, 입력줄)에 보이는 문구. 다른 언어판을 만들 때 이 파일을 옮긴다.
import type { Screen } from "../api/types";

/** 위 메뉴 막대의 화면 이름. 없으면 막대를 숨긴다 (VHS·오프라인·엔딩은 통신 화면이 아니다). */
export const BAR_TITLES: Partial<Record<Screen, string>> = {
  member_check: "회원정보",
  modem: "접속",
  main_menu: "메인 메뉴",
  club: "별빛통신",
  chat_room: "대화방",
  bbs: "게시판",
  archive: "자료실",
  homepage: "홈페이지",
  letter: "편지",
  rule_note: "규칙 노트",
};
/** 아직 어떤 화면도 없을 때 */
export const WAITING = "접속 대기";
export const barTitle = (title: string): string => `누리넷 │ ${title}`;
export const BACK = "뒤로";
export const BAR_BACK = `◀ ${BACK} Esc`;
export const PROMPT_BACK = `◀ ${BACK}`;
export const INPUT = "입력";
export const ANY_KEY = "[ 아무 키나 누르십시오 ]";
export const CLOSE = "닫기";
