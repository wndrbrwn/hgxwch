import { boardOf, cellName, CELLS, fiveAt, type Level, LINES, parseCell, resultOf, think } from "./omok";
import { rng } from "../room3d/engine";

const at = (...names: string[]) => names.map((n) => parseCell(n)!);

it("자리 이름을 읽고 쓴다", () => {
  for (let c = 0; c < CELLS; c++) expect(parseCell(cellName(c))).toBe(c);
  expect(parseCell("h8")).toBe(112);
  for (const bad of ["p1", "a16", "a0", "8", "h", "h8h", ""]) expect(parseCell(bad)).toBeNull();
});

it("다섯을 네 방향으로 알아본다", () => {
  expect(LINES).toHaveLength(572);
  expect(resultOf(at("A1", "A2", "B1", "B2", "C1", "C2", "D1", "D2"))).toBeNull();
  expect(resultOf(at("A1", "A2", "B1", "B2", "C1", "C2", "D1", "D2", "E1"))).toBe(1);
  expect(resultOf(at("A1", "O1", "A3", "N2", "A5", "M3", "A7", "L4", "A9", "K5"))).toBe(2);
  // 가장자리에서 다음 줄로 이어지지 않는다
  const b = boardOf([]);
  for (const c of at("N1", "O1", "A2", "B2", "C2")) b[c] = 1;
  expect(fiveAt(b, parseCell("O1")!)).toBeNull();
});

it.each([2, 3] as Level[])("%i단계는 이길 수 있으면 두고, 막아야 하면 막는다", (level) => {
  // 백 넷: 막지 않고 이긴다
  const win = think(at("A1", "H8", "O15", "I8", "A15", "J8", "O1", "K8", "C12"), level, rng(1))!;
  expect(at("G8", "L8")).toContain(win);
  // 흑 넷(한쪽 막힘): 남은 한 곳
  expect(cellName(think(at("H8", "G8", "I8", "A1", "J8", "O15", "K8"), level, rng(1))!)).toBe("L8");
});

it("급수가 높은 쪽이 대개 이긴다", () => {
  const play = (black: Level, white: Level, seed: number) => {
    const r = rng(seed);
    const moves = [112, 96 + Math.floor(r() * 3)];
    while (resultOf(moves) === null) moves.push(think(moves, moves.length % 2 ? white : black, r)!);
    return resultOf(moves);
  };
  let low = 0;
  let high = 0;
  for (let i = 1; i <= 8; i++) {
    // 약한 쪽이 먼저 둔다
    if (play(1, 2, i) === 2) low++;
    if (play(2, 3, i) === 2) high++;
  }
  expect([low >= 6, high >= 5, low, high]).toEqual([true, true, low, high]);
}, 60_000);

it("한 수를 오래 끌지 않는다", () => {
  const moves = [112, 97];
  const r = rng(3);
  let worst = 0;
  while (resultOf(moves) === null && moves.length < 60) {
    const t = performance.now();
    moves.push(think(moves, 3, r)!);
    worst = Math.max(worst, performance.now() - t);
  }
  expect(worst).toBeLessThan(3000);
}, 60_000);
