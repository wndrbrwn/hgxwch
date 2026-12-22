// 이어서 접속. 서버 세션의 id와 토큰만 이 브라우저에 적어 둔다. 게임 내용(본명, 지운 문장)은 적지 않는다.
export interface Save {
  id: string;
  token: string;
  /** 타이틀에 보일 대화명과 날짜 */
  handle: string;
  clock: string;
}
const KEY = "hgxwch.save";

export function parseSave(raw: string | null): Save | null {
  try {
    const o = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (!o || typeof o.id !== "string" || typeof o.token !== "string" || !o.id || !o.token) return null;
    return { id: o.id, token: o.token, handle: typeof o.handle === "string" ? o.handle : "", clock: typeof o.clock === "string" ? o.clock : "" };
  } catch {
    return null;
  }
}
export function loadSave(): Save | null {
  try {
    return parseSave(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}
export function writeSave(s: Save): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* 저장이 막힌 브라우저에서는 이어하기만 없다 */
  }
}
export function clearSave(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* 위와 같다 */
  }
}
/** "철수  12월 29일 01:14" */
export function saveLabel(s: Save): string {
  const m = /^\d{4}-(\d\d)-(\d\d)T(\d\d:\d\d)/.exec(s.clock);
  return `${s.handle}${m ? `  ${Number(m[1])}월 ${Number(m[2])}일 ${m[3]}` : ""}`.trim();
}
