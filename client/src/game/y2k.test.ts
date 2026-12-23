import { barCountdown, minutesToY2K } from "./y2k";

it("2000년까지 남은 날을 막대 구석에, 31일은 D-DAY, 지나면 지운다", () => {
  expect(barCountdown("1999-12-27T23:00:00")).toBe("★D-4");
  expect(barCountdown("1999-12-30T23:59:00")).toBe("★D-1");
  expect(barCountdown("1999-12-31T00:00:00")).toBe("★D-DAY");
  expect(barCountdown("1999-12-31T23:59:00")).toBe("★D-DAY");
  expect(barCountdown("2000-01-01T00:00:00")).toBe("");
  expect(barCountdown("2007-03-01T02:22:00")).toBe("");
  expect(barCountdown(null)).toBe("");
  expect(minutesToY2K("1999-12-31T23:58:00")).toBe(2);
});

it("공지는 다섯 밤 모두 그 밤 날짜로 시작한다", async () => {
  const { NOTICES } = await import("../text/notices");
  for (let n = 1; n <= 5; n++) expect(NOTICES[`n${n}`]?.[0]).toMatch(new RegExp(`^12/${26 + n} `));
});
