import { EMPTY_SHEET, loadSheet, saveSheet, SHEET_KEY } from "./answerSheet";
import { clearSave } from "./save";

afterEach(() => localStorage.clear());

it("이 세션의 답안지만 읽고, 망가진 것은 버리고, 저장을 지우면 같이 지운다", () => {
  const s = { done: 4, night: 2, tonight: 1 };
  saveSheet("a", s);
  expect([loadSheet("a"), loadSheet("b")]).toEqual([s, EMPTY_SHEET]);
  localStorage.setItem(SHEET_KEY, JSON.stringify({ id: "a", sheet: { done: -1, night: 2, tonight: 1 } }));
  expect(loadSheet("a")).toEqual(EMPTY_SHEET);
  saveSheet("a", s);
  clearSave();
  expect(loadSheet("a")).toEqual(EMPTY_SHEET);
});
