// 방바닥의 모의고사 답안지. 창을 닫았다 이어 해도 남는다. 칠한 문제 수만 적고, 게임 판정과는 상관없다.
export interface AnswerSheet {
  /** 내가 칠한 문제 수 */
  done: number;
  /** 마지막으로 칠한 밤과 그 밤에 칠한 수 */
  night: number;
  tonight: number;
}
export const SHEET_KEY = "hgxwch.sheet";
export const EMPTY_SHEET: AnswerSheet = { done: 0, night: 0, tonight: 0 };

export function loadSheet(id: string): AnswerSheet {
  try {
    const o = JSON.parse(localStorage.getItem(SHEET_KEY) ?? "null") as { id?: unknown; sheet?: Partial<AnswerSheet> } | null;
    const s = o?.id === id ? o.sheet : null;
    const ok = s && [s.done, s.night, s.tonight].every((n) => Number.isInteger(n) && n! >= 0);
    return ok ? { done: s.done!, night: s.night!, tonight: s.tonight! } : EMPTY_SHEET;
  } catch {
    return EMPTY_SHEET;
  }
}
export function saveSheet(id: string, sheet: AnswerSheet): void {
  try {
    localStorage.setItem(SHEET_KEY, JSON.stringify({ id, sheet }));
  } catch {
    /* 저장이 막히면 이 창을 열어 둔 동안만 남는다 */
  }
}
