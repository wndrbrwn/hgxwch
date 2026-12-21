import { boxLines, cells } from "./Menu";

describe("박스 메뉴", () => {
  it("한글은 두 칸으로 센다", () => {
    expect(cells("ab")).toBe(2);
    expect(cells("별빛")).toBe(4);
  });

  it("모든 줄의 폭이 같다", () => {
    const lines = boxLines("별빛통신", ["1. 게시판", "3. 대화방 3 - 새벽 수다방"]);
    const widths = new Set(lines.map(cells));
    expect(widths.size).toBe(1);
  });
});

describe("GO 명령", () => {
  it("GO HOME과 주소를 읽는다 (대소문자 무시)", async () => {
    const { parseGo } = await import("./Menu");
    expect(parseGo("go home")).toEqual({ address: "" });
    expect(parseGo("GO HOME ~Galaxy")).toEqual({ address: "~galaxy" });
    expect(parseGo("1")).toBeNull();
    expect(parseGo("gohome")).toBeNull();
  });
});
