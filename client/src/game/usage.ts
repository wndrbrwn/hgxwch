// 이용 내역. 밤마다 언제까지 접속해 있었는지 적어 두고, 목록을 만든다. 게임 판정과 상관없다.
export const USAGE_KEY = "hgxwch.usage";
/** 밤 번호(1~5) → 그 밤 마지막으로 본 게임 시각 */
export type Ends = Readonly<Record<number, string>>;
export interface Used {
  /** 시작한 때 (게임 시각) */
  from: string;
  /** null이면 접속 중 */
  to: string | null;
  /** 이용한 시간(분). 아직 세지 않았으면 null */
  minutes: number | null;
}

const ISO = /^1999-12-\d\dT\d\d:\d\d|^2000-01-01T\d\d:\d\d/;
// 현지 시각 그대로 셈만 한다
const at = (iso: string): number => Date.parse(`${iso.slice(0, 16)}:00Z`) / 60_000;
const iso = (min: number): string => new Date(min * 60_000).toISOString().slice(0, 16);
const startOf = (n: number): string => `1999-12-${26 + n}T23:00`;
const used = (from: string, to: string): Used => ({ from, to, minutes: at(to) - at(from) });

/** 지금 밤에 보이는 내역. 시간 순서 */
export function usageRows(night: number, clock: string, ends: Ends): Used[] {
  const rows: Used[] = [];
  for (let n = 1; n < night; n++) {
    const end = ends[n] ?? `1999-12-${27 + n}T04:00`;
    rows.push(used(startOf(n), end));
    if (n === 1) rows.push(used("1999-12-28T14:22", "1999-12-28T14:23"));
    else rows.push(used(iso(at(end) + 1), iso(at(startOf(n + 1)) - 1)));
  }
  rows.push({ from: startOf(night), to: null, minutes: Math.max(0, at(clock) - at(startOf(night))) });
  if (night === 4) rows.push({ from: startOf(5), to: null, minutes: null });
  return rows;
}

export function loadEnds(id: string): Ends {
  try {
    const o = JSON.parse(localStorage.getItem(USAGE_KEY) ?? "null") as { id?: unknown; ends?: unknown } | null;
    if (o?.id !== id || typeof o.ends !== "object" || !o.ends) return {};
    // 그 밤 안의 시각이 아니면 버린다
    return Object.fromEntries(
      Object.entries(o.ends).filter(([n, t]) => /^[1-5]$/.test(n) && typeof t === "string" && ISO.test(t) && at(t) >= at(startOf(Number(n))) && at(t) < at(startOf(Number(n))) + 12 * 60),
    ) as Ends;
  } catch {
    return {};
  }
}
export function noteUse(id: string, night: number, clock: string): void {
  try {
    localStorage.setItem(USAGE_KEY, JSON.stringify({ id, ends: { ...loadEnds(id), [night]: clock.slice(0, 16) } }));
  } catch {
    /* 저장이 막히면 밤새 있었던 것으로 센다 */
  }
}
