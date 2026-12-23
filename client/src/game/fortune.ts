// 오늘의 운세. 밤마다 맨 처음 고른 띠만 번호로 남긴다. 게임 판정과 상관없다.
export const FORTUNE_KEY = "hgxwch.fortune";
const SIGN_COUNT = 12;
/** 밤 번호(1~5) → 그 밤 처음 고른 띠(0~11) */
export type Picks = Readonly<Record<number, number>>;

/** 그 밤 그 띠가 읽는 운세의 번호. 어제 쥐띠의 운세가 오늘 소띠의 운세다 */
export const fortuneNo = (sign: number, night: number): number => (((sign - (night - 1)) % SIGN_COUNT) + SIGN_COUNT) % SIGN_COUNT;

export type Extra = { kind: "other"; sign: number } | { kind: "unfinished" } | null;
/** 운세 밑에 한 줄 더 붙는 것. 어제와 다른 띠로 보았으면 그것부터 */
export function extraFor(picks: Picks, sign: number, night: number, unfinished: boolean): Extra {
  const before = picks[night - 1];
  if (before !== undefined && before !== sign) return { kind: "other", sign: before };
  return night > 1 && unfinished ? { kind: "unfinished" } : null;
}

export function loadPicks(id: string): Picks {
  try {
    const o = JSON.parse(localStorage.getItem(FORTUNE_KEY) ?? "null") as { id?: unknown; picks?: unknown } | null;
    if (o?.id !== id || typeof o.picks !== "object" || !o.picks) return {};
    const ok = Object.entries(o.picks).filter(([n, s]) => /^[1-5]$/.test(n) && Number.isInteger(s) && s >= 0 && s < SIGN_COUNT);
    return Object.fromEntries(ok) as Picks;
  } catch {
    return {};
  }
}
export function savePicks(id: string, picks: Picks): void {
  try {
    localStorage.setItem(FORTUNE_KEY, JSON.stringify({ id, picks }));
  } catch {
    /* 저장이 막히면 어제 일을 모를 뿐이다 */
  }
}
