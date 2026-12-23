import { parseCell, resultOf } from "./omok";
import { cellsOf, emptyBook, giveUp, loadBook, nightNo, OMOK_KEY, parseBook, put, reopen, saveBook, type OmokGame } from "./omokGame";
import { clearSave } from "./save";

const game = (names: string[], night = 1): OmokGame => ({ level: 2, night, watch: 0, moves: names.map((n) => ({ c: parseCell(n)!, t: "23:40" })) });

afterEach(() => localStorage.clear());

it("두고, 이기면 전적에 한 번만 적는다", () => {
  let b = { ...emptyBook(), game: game(["A1", "A2", "B1", "B2", "C1", "C2", "D1", "D2"]) };
  expect(put(b, parseCell("A1")!, "23:41")).toBe(b);
  b = put(b, parseCell("E1")!, "23:41") as typeof b;
  expect(b.tally[2]).toEqual([1, 0, 0]);
  expect(put(b, parseCell("H8")!, "23:42")).toBe(b);
  expect(giveUp(b)).toEqual({ game: null, tally: b.tally });
});

it("두던 판을 접으면 진 것이고, 첫 수 전이면 아니다", () => {
  expect(giveUp({ ...emptyBook(), game: game(["H8"]) }).tally[2]).toEqual([0, 1, 0]);
  expect(giveUp({ ...emptyBook(), game: game([]) }).tally[2]).toEqual([0, 0, 0]);
});

it("같은 밤에 다시 펴면 그대로다", () => {
  const g = game(["H8", "H7"]);
  expect(reopen(g, 1)).toEqual(g);
});

it("밤을 넘기면 두지 않은 수가 02:22에 놓여 있고 여전히 내 차례다", () => {
  const g = game(["H8", "H7"]);
  const next = reopen(g, 2, () => 0);
  expect(next.moves.slice(0, 2)).toEqual(g.moves);
  expect(next.moves.slice(2).map((m) => m.t)).toEqual(["02:22", "02:22"]);
  expect(next).toMatchObject({ night: 2, watch: 1 });
  expect(reopen(next, 2)).toEqual(next);
  // 상대가 둘 차례에 나갔으면 상대부터 둔다
  expect(reopen(game(["H8", "H7", "I8"]), 2, () => 0).moves).toHaveLength(6);
  // 며칠을 비우면 그만큼
  expect(reopen(g, 4, () => 0).moves).toHaveLength(8);
});

it("밤새 판이 끝나 있지는 않는다", () => {
  const four = game(["A1", "O1", "B1", "O3", "C1", "O5", "D1", "O7"]);
  const next = reopen(four, 3, () => 0);
  expect(next.moves).toEqual(four.moves);
  expect(next).toMatchObject({ night: 3, watch: 0 });
  expect(resultOf(cellsOf(next))).toBeNull();
  expect(reopen(game([]), 3).moves).toEqual([]);
});

it("이 세션의 판만 되살리고, 망가진 저장은 버린다", () => {
  const b = { ...emptyBook(), game: game(["H8", "H7"]) };
  saveBook("a", b);
  expect(loadBook("a")).toEqual(b);
  expect(loadBook("b")).toEqual(emptyBook());
  for (const raw of ["{", "null", "3", '{"id":"a","game":{"level":9}}', '{"id":"a","game":{"level":1,"night":1,"watch":0,"moves":[{"c":999,"t":""}]}}', '{"id":"a","game":{"level":1,"night":1,"watch":0,"moves":[{"c":1,"t":""},{"c":1,"t":""}]},"tally":{"1":["x"]}}'])
    expect(parseBook(raw, "a")).toEqual(emptyBook());
  clearSave();
  expect(localStorage.getItem(OMOK_KEY)).toBeNull();
});

it("밤 이름을 숫자로", () => {
  expect(["n1", "n4", null, "x"].map(nightNo)).toEqual([1, 4, 1, 1]);
});
