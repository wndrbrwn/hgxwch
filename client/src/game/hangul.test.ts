import { parseGo } from "../screens/Menu";
import { toKeys } from "./hangul";

it("두벌식으로 친 글을 영문 자판 글자로 되돌린다", () => {
  expect(toKeys("해 ㅗㅐㅡㄷ")).toBe("go home");
  expect(toKeys("ㅎ밈툐")).toBe("galaxy");
  expect(toKeys("ㅂ")).toBe("q");
  expect(toKeys("값")).toBe("rkqt");
  expect(toKeys("~1004 a")).toBe("~1004 a");
});

it("한/영을 바꾸지 않고 친 GO HOME도 알아듣는다", () => {
  expect(parseGo("해 ㅗㅐㅡㄷ")).toEqual({ address: "" });
  expect(parseGo("해 ㅗㅐㅡㄷ ~ㅎ밈툐")).toEqual({ address: "~galaxy" });
  expect(parseGo("안녕")).toBeNull();
});
