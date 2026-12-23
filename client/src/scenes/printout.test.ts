import { expect, it } from "vitest";
import { parsePrintout } from "./printout";

it("서버가 채운 정지 화면 id에서 수와 대화명을 읽는다", () => {
  expect(parsePrintout("tally_paper:3:붕어빵")).toEqual({ count: "3", handle: "붕어빵" });
  expect(parsePrintout("tally_paper:0:a:b")).toEqual({ count: "0", handle: "a:b" });
  expect(parsePrintout("sysop_back")).toBeNull();
  expect(parsePrintout("tally_paper:{count}:{handle}")).toBeNull();
});
