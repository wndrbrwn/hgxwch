// 방 창문에 손가락으로 쓴 것. 창을 닫았다 이어 해도 남는다. 쓰는 말은 대화명뿐이다.
export interface Glass {
  text: string;
  night: number;
  /** 내가 쓴 자국이 아직 있다 */
  own: boolean;
}
export const GLASS_KEY = "hgxwch.glass";

export function loadGlass(id: string): Glass | null {
  try {
    const o = JSON.parse(localStorage.getItem(GLASS_KEY) ?? "null") as { id?: unknown; glass?: Partial<Glass> } | null;
    const g = o?.id === id ? o.glass : null;
    return g && typeof g.text === "string" && g.text && Number.isInteger(g.night) && typeof g.own === "boolean" ? { text: g.text, night: g.night!, own: g.own } : null;
  } catch {
    return null;
  }
}
export function saveGlass(id: string, glass: Glass): void {
  try {
    localStorage.setItem(GLASS_KEY, JSON.stringify({ id, glass }));
  } catch {
    /* 저장이 막히면 이 창을 열어 둔 동안만 남는다 */
  }
}
