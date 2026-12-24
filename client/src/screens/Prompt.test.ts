import { expect, it } from "vitest";
import { typed } from "./Prompt";

it("눈에 보이지 않는 글자뿐이면 빈 줄로 본다", () => {
  for (const t of ["", "  ", "\u200b", " \u3164 ", "\u202e\ufeff"]) expect(typed(t)).toBe("");
  expect(typed(" 안녕 ")).toBe("안녕");
  expect(typed("ㅎ")).toBe("ㅎ");
  expect(typed("👨‍👩‍👧")).toBe("👨‍👩‍👧");
});
