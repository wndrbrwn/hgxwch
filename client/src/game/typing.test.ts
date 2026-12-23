import { accuracyOf, compare, loadTyping, saveTyping, speedOf, strokes, TYPING_KEY } from "./typing";

afterEach(() => localStorage.clear());

it("타수는 자판을 누른 횟수다", () => {
  expect(strokes("가")).toBe(2);
  expect(strokes("닭이 a.")).toBe(9);
  expect(speedOf(200, 30_000)).toBe(400);
  expect(speedOf(10, 0)).toBe(600);
});

it("틀린 글자, 빠진 글자, 더 친 글자를 하나씩만 센다", () => {
  expect(compare("몇일 전", "몇일 전")).toEqual({ errors: 0, wrong: [false, false, false, false] });
  expect(compare("몇일 전", "며칠 전")).toEqual({ errors: 2, wrong: [true, true, false, false] });
  expect(compare("가나다라", "가다라")).toEqual({ errors: 1, wrong: [false, false, false] });
  expect(compare("가나다", "가나나다").errors).toBe(1);
  expect(compare("가나", "").errors).toBe(2);
  expect([accuracyOf(20, 1), accuracyOf(2, 9)]).toEqual([95, 0]);
});

it("숫자만 이 세션에 남긴다", () => {
  const r = { best: { speed: 300, accuracy: 98.5, at: "12/28" }, erased: 7 };
  saveTyping("a", r);
  expect(loadTyping("a")).toEqual(r);
  expect(loadTyping("b")).toEqual({ best: null, erased: 0 });
  localStorage.setItem(TYPING_KEY, "{");
  expect(loadTyping("a")).toEqual({ best: null, erased: 0 });
});
