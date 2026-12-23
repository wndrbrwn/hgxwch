// 두던 오목판. 브라우저에만 두고 서버로 보내지 않는다. 세션이 다르면 새로 시작한다.
import { resultOf, think, turnOf, type Level } from "./omok";

export interface Move {
  c: number;
  /** 둔 게임 시각 "HH:MM" */
  t: string;
}
export interface OmokGame {
  level: Level;
  moves: Move[];
  /** 이 판을 마지막으로 본 밤 (1~5) */
  night: number;
  /** 구경하는 사람 수 */
  watch: number;
}
type Tally = [won: number, lost: number, drawn: number];
export interface OmokBook {
  game: OmokGame | null;
  tally: Record<Level, Tally>;
}

export const emptyBook = (): OmokBook => ({ game: null, tally: { 1: [0, 0, 0], 2: [0, 0, 0], 3: [0, 0, 0] } });
export const cellsOf = (g: OmokGame): number[] => g.moves.map((m) => m.c);
export const nightNo = (night: string | null | undefined): number => Number(/^n([1-5])$/.exec(night ?? "")?.[1] ?? 1);

const QUIET_HOUR = "02:22";

/** 한 수를 두고, 판이 끝났으면 전적에 적는다. 둘 수 없으면 그대로 */
export function put(book: OmokBook, c: number, t: string): OmokBook {
  const g = book.game;
  if (!g || g.moves.some((m) => m.c === c) || resultOf(cellsOf(g)) !== null) return book;
  const game = { ...g, moves: [...g.moves, { c, t }] };
  const r = resultOf(cellsOf(game));
  return { game, tally: r === null ? book.tally : score(book.tally, g.level, r === 1 ? 0 : r === 2 ? 1 : 2) };
}
function score(tally: OmokBook["tally"], level: Level, at: 0 | 1 | 2): OmokBook["tally"] {
  const row = [...tally[level]] as Tally;
  row[at]++;
  return { ...tally, [level]: row };
}
/** 두던 판을 접는다. 한 수라도 두었고 끝나지 않았으면 진 것으로 적는다 */
export function giveUp(book: OmokBook): OmokBook {
  const g = book.game;
  if (!g) return book;
  const open = g.moves.length > 0 && resultOf(cellsOf(g)) === null;
  return { game: null, tally: open ? score(book.tally, g.level, 1) : book.tally };
}

/** 두다 만 판을 다른 밤에 다시 폈을 때의 판 */
export function reopen(g: OmokGame, night: number, random: () => number = Math.random): OmokGame {
  let { moves, watch } = g;
  const cells = cellsOf(g);
  if (cells.length >= 2 && resultOf(cells) === null)
    for (let n = g.night; n < night; n++) {
      const next = [...cells];
      if (turnOf(next) === 2) next.push(think(next, g.level, random)!);
      for (const level of [3, g.level] as const) {
        const c = resultOf(next) === null ? think(next, level, random) : null;
        if (c !== null) next.push(c);
      }
      // 판을 끝내 버리지는 않는다
      if (resultOf(next) !== null) break;
      moves = [...moves, ...next.slice(cells.length).map((c) => ({ c, t: QUIET_HOUR }))];
      cells.splice(0, cells.length, ...next);
      watch = 1;
    }
  return { ...g, moves, watch, night: Math.max(g.night, night) };
}

export const OMOK_KEY = "hgxwch.omok";
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

export function parseBook(raw: string | null, id: string): OmokBook {
  const book = emptyBook();
  try {
    const o = JSON.parse(raw ?? "null") as { id?: unknown; game?: Partial<OmokGame> | null; tally?: Record<string, unknown> } | null;
    if (!o || o.id !== id) return book;
    for (const l of [1, 2, 3] as const) {
      const row = o.tally?.[l];
      if (Array.isArray(row) && row.length === 3 && row.every(isCount)) book.tally[l] = row as Tally;
    }
    const g = o.game;
    if (!g || (g.level !== 1 && g.level !== 2 && g.level !== 3) || !isCount(g.night) || !isCount(g.watch) || !Array.isArray(g.moves)) return book;
    const ok = g.moves.every((m) => m && isCount(m.c) && m.c < 225 && typeof m.t === "string");
    if (ok && new Set(g.moves.map((m) => m.c)).size === g.moves.length) book.game = { level: g.level, night: g.night, watch: g.watch, moves: g.moves };
  } catch {
    /* 망가진 저장은 버린다 */
  }
  return book;
}
export function loadBook(id: string): OmokBook {
  try {
    return parseBook(localStorage.getItem(OMOK_KEY), id);
  } catch {
    return emptyBook();
  }
}
export function saveBook(id: string, book: OmokBook): void {
  try {
    localStorage.setItem(OMOK_KEY, JSON.stringify({ id, ...book }));
  } catch {
    /* 저장이 막히면 나갔다 올 때 판이 남지 않는다 */
  }
}
