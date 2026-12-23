// 회원 대화명 (content/characters의 handle). 화면 문구가 아니라 서버가 보내는 값과 맞춰 보는 이름이다.
// 다른 언어판에서 대화명이 바뀌면 콘텐츠와 이 파일을 함께 바꾼다.

export const HANDLE = {
  sysop: "0000",
  byeolsatang: "별사탕",
  britpop: "브릿팝",
  chulgeun: "출근중",
  dawn3am: "새벽세시",
  eunhasu: "은하수",
  /** 02:22의 대화명 */
  h: "HGXWCH",
  fish: "물고기자리",
  owner: "PC방 사장",
} as const;

/** 별빛통신 회원. 순서는 회원 목록 순서일 뿐이다 */
export const MEMBERS = [HANDLE.sysop, HANDLE.byeolsatang, HANDLE.britpop, HANDLE.chulgeun, HANDLE.dawn3am, HANDLE.eunhasu] as const;

/** 회원별 글자색 번호 (styles.css .nick-N). 여기 없는 이름은 색이 없다 */
const NICK_COLOR: ReadonlyMap<string, number> = new Map([HANDLE.sysop, HANDLE.byeolsatang, HANDLE.britpop, HANDLE.chulgeun, HANDLE.dawn3am].map((h, i) => [h, i]));
export const nickClass = (handle: string): string | undefined => {
  const n = NICK_COLOR.get(handle.replace(/★/g, "").trim());
  return n === undefined ? undefined : `nick-${n}`;
};

/** 대화명 비교용. 전각·공백·안 보이는 글자·대소문자와 ★을 무시한다 (server/app/api/routes.py _handle_key와 같다) */
const key = (h: string): string => h.normalize("NFKC").replace(/[\s★\u200b-\u200d\u2060\ufeff]/g, "").toLowerCase();
/** 이미 누가 쓰는 대화명인가 */
const TAKEN: ReadonlySet<string> = new Set(Object.values(HANDLE).map(key));
export const handleTaken = (h: string): boolean => TAKEN.has(key(h));
