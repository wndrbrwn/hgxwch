// 오목. 판과 상대의 수읽기만 있고 화면과 저장은 모른다. 난수는 받아서 쓴다 (같은 난수면 같은 수).
export const SIZE = 15;
export const CELLS = SIZE * SIZE;
/** 1은 나(흑, 먼저), 2는 상대(백) */
export type Stone = 1 | 2;
export type Level = 1 | 2 | 3;
export const LEVELS: readonly Level[] = [1, 2, 3];

/** 다섯이 놓일 수 있는 자리 묶음 전부 */
export const LINES: readonly (readonly number[])[] = (() => {
  const out: number[][] = [];
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1]] as const)
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const ex = x + dx * 4;
        const ey = y + dy * 4;
        if (ex >= 0 && ex < SIZE && ey < SIZE) out.push([0, 1, 2, 3, 4].map((k) => (y + dy * k) * SIZE + x + dx * k));
      }
  return out;
})();
const LINES_AT: readonly (readonly number[])[] = Array.from({ length: CELLS }, (_, c) => LINES.flatMap((l, i) => (l.includes(c) ? [i] : [])));

/** 둔 차례대로의 자리 → 판. 흑과 백이 번갈아 둔다 */
export function boardOf(moves: readonly number[]): Uint8Array {
  const b = new Uint8Array(CELLS);
  moves.forEach((c, i) => (b[c] = (i % 2) + 1));
  return b;
}
export const turnOf = (moves: readonly number[]): Stone => (moves.length % 2 ? 2 : 1);

/** 마지막 수로 이어진 다섯 (여섯 넘게 이어도 이긴 것이다). 없으면 null */
export function fiveAt(b: Uint8Array, cell: number): readonly number[] | null {
  const s = b[cell];
  if (!s) return null;
  for (const i of LINES_AT[cell]!) if (LINES[i]!.every((c) => b[c] === s)) return LINES[i]!;
  return null;
}
/** 끝난 판이면 이긴 쪽, 비기면 0. 아직이면 null */
export function resultOf(moves: readonly number[]): Stone | 0 | null {
  const last = moves[moves.length - 1];
  if (last === undefined) return null;
  if (fiveAt(boardOf(moves), last)) return ((moves.length - 1) % 2 ? 2 : 1) as Stone;
  return moves.length >= CELLS ? 0 : null;
}

// 묶음 하나에 한쪽 돌만 n개 있을 때의 값
const VALUE = [0, 1, 12, 150, 1800, 1_000_000] as const;
const ATTACK = [1, 15, 180, 2500, 1_000_000] as const;
const DEFEND = [0, 10, 140, 2000, 100_000] as const;

function count(b: Uint8Array, line: number, s: Stone): [mine: number, theirs: number] {
  let mine = 0;
  let theirs = 0;
  for (const c of LINES[line]!) {
    if (b[c] === s) mine++;
    else if (b[c]) theirs++;
  }
  return [mine, theirs];
}

/** 빈자리 하나에 s가 두는 값: 내 줄을 늘리는 것과 남의 줄을 막는 것 */
function worth(b: Uint8Array, cell: number, s: Stone): number {
  let v = 0;
  for (const i of LINES_AT[cell]!) {
    const [mine, theirs] = count(b, i, s);
    if (!theirs) v += ATTACK[mine]!;
    else if (!mine) v += DEFEND[theirs]!;
  }
  return v;
}

/** 놓인 돌에서 두 칸 안의 빈자리를 값이 큰 차례로 */
function ranked(b: Uint8Array, s: Stone, bump: (v: number) => number = (v) => v): { cell: number; v: number }[] {
  const out: { cell: number; v: number }[] = [];
  for (let c = 0; c < CELLS; c++) {
    if (b[c]) continue;
    const x = c % SIZE;
    const y = Math.floor(c / SIZE);
    let near = false;
    for (let j = Math.max(0, y - 2); j <= Math.min(SIZE - 1, y + 2) && !near; j++)
      for (let i = Math.max(0, x - 2); i <= Math.min(SIZE - 1, x + 2); i++)
        if (b[j * SIZE + i]) {
          near = true;
          break;
        }
    if (near) out.push({ cell: c, v: bump(worth(b, c, s)) });
  }
  return out.sort((p, q) => q.v - p.v || p.cell - q.cell);
}

const other = (s: Stone): Stone => (s === 1 ? 2 : 1);

/** cell에 s를 놓았을 때 내 줄이 느는 값과 남의 줄이 죽는 값 */
function gain(b: Uint8Array, cell: number, s: Stone): [mine: number, lost: number] {
  let up = 0;
  let lost = 0;
  for (const i of LINES_AT[cell]!) {
    const [mine, theirs] = count(b, i, s);
    if (!theirs) up += VALUE[mine + 1]! - VALUE[mine]!;
    else if (!mine) lost += VALUE[theirs]!;
  }
  return [up, lost];
}
/** 지금 놓인 돌 값의 합 */
function total(b: Uint8Array, s: Stone): number {
  let v = 0;
  for (let i = 0; i < LINES.length; i++) {
    const [mine, theirs] = count(b, i, s);
    if (!theirs) v += VALUE[mine]!;
  }
  return v;
}

const WIN = 100_000_000;
const WIDTH = 8;
/** 둘 차례인 쪽의 줄은 그만큼 더 값이 나간다 */
const TEMPO = 2;
/** s가 둘 차례일 때 s에게 좋은 정도. mine과 theirs는 지금 판에서 s와 상대의 줄 값 */
function search(b: Uint8Array, s: Stone, depth: number, mine: number, theirs: number, alpha: number, beta: number): number {
  if (depth === 0) return mine * TEMPO - theirs;
  const moves = ranked(b, s).slice(0, WIDTH);
  if (!moves.length) return 0;
  let best = -Infinity;
  for (const { cell } of moves) {
    const [up, lost] = gain(b, cell, s);
    b[cell] = s;
    const v = fiveAt(b, cell) ? WIN + depth : -search(b, other(s), depth - 1, theirs - lost, mine + up, -beta, -Math.max(alpha, best));
    b[cell] = 0;
    if (v > best) best = v;
    if (best >= beta) break;
  }
  return best;
}

const CENTER = Math.floor(CELLS / 2);
/** 낮은 급수일수록 눈이 흐리다: 값에 곱하는 흔들림의 폭 */
const BLUR: Readonly<Record<Level, number>> = { 1: 1, 2: 0.2, 3: 0 };

/** 지금 둘 차례인 쪽의 다음 수. 둘 곳이 없으면 null */
export function think(moves: readonly number[], level: Level, random: () => number = Math.random): number | null {
  const b = boardOf(moves);
  const s = turnOf(moves);
  if (!moves.length) return CENTER;
  if (moves.length >= CELLS) return null;
  const blur = BLUR[level];
  const list = ranked(b, s, (v) => v * (1 - blur * random()));
  if (!list.length) return b.indexOf(0);
  if (level < 3) return list[0]!.cell;
  let best = list[0]!.cell;
  let top = -Infinity;
  const mine = total(b, s);
  const theirs = total(b, other(s));
  for (const { cell } of list.slice(0, WIDTH)) {
    const [up, lost] = gain(b, cell, s);
    b[cell] = s;
    const v = fiveAt(b, cell) ? WIN * 2 : -search(b, other(s), 3, theirs - lost, mine + up, -Infinity, -top);
    b[cell] = 0;
    if (v > top) {
      top = v;
      best = cell;
    }
  }
  return best;
}

const COLS = "ABCDEFGHIJKLMNO";
/** 자리 이름: 왼쪽 위가 A1 */
export const cellName = (c: number): string => `${COLS[c % SIZE]}${Math.floor(c / SIZE) + 1}`;
/** "h8", "H 8" → 자리. 자리 이름이 아니면 null */
export function parseCell(s: string): number | null {
  const m = /^([a-o])\s*(\d\d?)$/i.exec(s.trim());
  const row = m ? Number(m[2]) : 0;
  return m && row >= 1 && row <= SIZE ? (row - 1) * SIZE + COLS.indexOf(m[1]!.toUpperCase()) : null;
}
