// 타자 연습의 셈. 타수는 두벌식 자판을 누른 횟수로 센다. 친 글은 어디에도 남기지 않는다.
import { toKeys } from "./hangul";

export const strokes = (s: string): number => toKeys(s).length;
/** 분당 타수 */
export const speedOf = (keys: number, ms: number): number => Math.round((keys * 60_000) / Math.max(1000, ms));

/** 적힌 글과 친 글을 맞대 본다. wrong은 친 글자마다 틀렸는지, errors는 틀리거나 빠지거나 더 친 글자 수 */
export function compare(target: string, typed: string): { errors: number; wrong: boolean[] } {
  const a = Array.from(target);
  const b = Array.from(typed);
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i ? (j ? 0 : i) : j)));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i]![j] = Math.min(d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1), d[i - 1]![j]! + 1, d[i]![j - 1]! + 1);
  const wrong = b.map(() => true);
  let i = a.length;
  let j = b.length;
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1] && d[i]![j] === d[i - 1]![j - 1]) {
      wrong[j - 1] = false;
      i--;
      j--;
    } else if (d[i]![j] === d[i - 1]![j - 1]! + 1) {
      i--;
      j--;
    } else if (d[i]![j] === d[i - 1]![j]! + 1) i--;
    else j--;
  }
  return { errors: d[a.length]![b.length]!, wrong };
}

export const accuracyOf = (letters: number, errors: number): number => Math.max(0, Math.round((1 - errors / Math.max(1, letters)) * 1000) / 10);

export interface TypingRecord {
  best: { speed: number; accuracy: number; at: string } | null;
  erased: number;
}
export const TYPING_KEY = "hgxwch.typing";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/** 숫자만 남긴다. 세션이 다르면 새로 시작한다 */
export function loadTyping(id: string): TypingRecord {
  try {
    const o = JSON.parse(localStorage.getItem(TYPING_KEY) ?? "null") as { id?: unknown; best?: { speed?: unknown; accuracy?: unknown; at?: unknown } | null; erased?: unknown } | null;
    if (o?.id !== id) return { best: null, erased: 0 };
    const b = o.best;
    return { best: b && isNum(b.speed) && isNum(b.accuracy) && typeof b.at === "string" ? { speed: b.speed, accuracy: b.accuracy, at: b.at } : null, erased: isNum(o.erased) ? o.erased : 0 };
  } catch {
    return { best: null, erased: 0 };
  }
}
export function saveTyping(id: string, r: TypingRecord): void {
  try {
    localStorage.setItem(TYPING_KEY, JSON.stringify({ id, ...r }));
  } catch {
    /* 저장이 막히면 이 화면에 있는 동안만 남는다 */
  }
}
