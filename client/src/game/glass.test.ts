import { GLASS_KEY, loadGlass, saveGlass } from "./glass";
import { clearSave } from "./save";

afterEach(() => localStorage.clear());

it("이 세션의 글씨만 읽고, 망가진 것은 버리고, 저장을 지우면 같이 지운다", () => {
  const g = { text: "철수", night: 2, own: false };
  saveGlass("a", g);
  expect([loadGlass("a"), loadGlass("b")]).toEqual([g, null]);
  localStorage.setItem(GLASS_KEY, JSON.stringify({ id: "a", glass: { text: "철수", night: "2", own: true } }));
  expect(loadGlass("a")).toBeNull();
  saveGlass("a", g);
  clearSave();
  expect(loadGlass("a")).toBeNull();
});
