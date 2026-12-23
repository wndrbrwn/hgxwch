import { describe, expect, it } from "vitest";
import { barrelMap, barrelOffset, CURVE_MIN_SCALE, displacementScale, fitScale, keyboardFrame, monitorParams, MONITOR_LIMITS, SCREEN_H, SCREEN_W } from "./crt";
import { barClock, pageStep, wholeLinePad } from "./Monitor";

describe("fitScale", () => {
  it("창에 들어가는 가장 큰 0.5 단위 배율이다", () => {
    expect(fitScale(1280, 800)).toBe(1.5);
    expect(fitScale(1920, 1080)).toBe(2);
    expect(fitScale(2560, 1440)).toBe(2.5);
    expect(fitScale(3840, 2160)).toBe(4);
    expect(fitScale(0, 0)).toBe(1);
    expect(fitScale(Number.NaN, 800)).toBe(1);
  });
  it("1배도 안 들어가는 창에서는 화면이 잘리지 않게 줄인다. 테두리만 모자라면 1배 그대로", () => {
    expect(fitScale(800, 480)).toBe(1);
    expect(fitScale(320, 844)).toBe(0.5);
    expect(fitScale(800, 360)).toBe(0.75);
  });
});

describe("monitorParams", () => {
  it("강도 0이면 평평하고 효과가 없다", () => {
    expect(monitorParams(0)).toEqual({ barrel: 0, fringePx: 0, blurPx: 0 });
    expect(monitorParams(Number.NaN)).toEqual({ barrel: 0, fringePx: 0, blurPx: 0 });
  });
  it("어떤 강도에서도 상한을 넘지 않는다 (글자가 읽혀야 한다)", () => {
    for (const k of [0.1, 0.5, 1, 2, 100]) {
      const p = monitorParams(k);
      expect(p.barrel).toBeLessThanOrEqual(MONITOR_LIMITS.barrel);
      expect(p.fringePx).toBeLessThanOrEqual(MONITOR_LIMITS.fringePx);
      expect(p.blurPx).toBeLessThanOrEqual(MONITOR_LIMITS.blurPx);
    }
  });
  it("곡면은 연출 중 강도가 바뀌어도 출렁이지 않는다", () => {
    expect(monitorParams(0.3, 3).barrel).toBe(monitorParams(1, 3).barrel);
  });
  it("3배보다 작은 화면에서는 글자 곡면을 끈다 (박스 선이 계단지게 끊겨 보인다). 색 번짐은 그대로", () => {
    expect(monitorParams(1, 1).barrel).toBe(0);
    expect(monitorParams(1, 1).fringePx).toBe(monitorParams(1, 2).fringePx);
    expect(monitorParams(1, CURVE_MIN_SCALE).barrel).toBe(MONITOR_LIMITS.barrel);
    expect(monitorParams(1, 2).barrel).toBe(0);
  });
});

describe("곡면", () => {
  const k = MONITOR_LIMITS.barrel;
  it("가운데는 움직이지 않고 모서리는 바깥을 읽는다", () => {
    expect(barrelOffset(SCREEN_W / 2, SCREEN_H / 2, k)).toEqual([0, 0]);
    const [dx, dy] = barrelOffset(SCREEN_W, SCREEN_H, k);
    expect(dx).toBeGreaterThan(0);
    expect(dy).toBeGreaterThan(0);
    const [lx] = barrelOffset(0, SCREEN_H / 2, k);
    expect(lx).toBeLessThan(0);
  });
  it("변위 지도는 8비트 안에 들어가고 가운데가 0.5다", () => {
    const s = displacementScale(k);
    const [dx] = barrelOffset(SCREEN_W, SCREEN_H, k);
    expect(s).toBeGreaterThan(Math.abs(dx) * 2);
    const w = 8,
      h = 6;
    const m = barrelMap(k, w, h);
    expect(m.length).toBe(w * h * 4);
    for (const v of m) expect(v).toBeGreaterThanOrEqual(0);
  });
});

describe("barClock", () => {
  it("게임 시계에서 시:분만 보인다", () => {
    expect(barClock("1999-12-27T23:05:00")).toBe("23:05");
    expect(barClock(null)).toBe("--:--");
    expect(barClock(undefined)).toBe("--:--");
  });
});

describe("wholeLinePad", () => {
  it("칸 높이가 줄 높이로 나눠떨어지게 남는 만큼만 아래 여백을 둔다 (맨 윗줄이 반만 잘리지 않게)", () => {
    expect(wholeLinePad(150, 20)).toBe(10);
    expect(wholeLinePad(160, 20)).toBe(0);
    expect(wholeLinePad(159.6, 20)).toBe(0);
  });
  it("값을 못 읽으면 여백을 두지 않는다", () => {
    expect(wholeLinePad(150, Number.NaN)).toBe(0);
    expect(wholeLinePad(0, 20)).toBe(0);
  });
});

describe("pageStep", () => {
  it("보이는 줄에서 한 줄을 겹쳐 남기고 줄 단위로 넘긴다", () => {
    expect(pageStep(160, 20)).toBe(140);
    expect(pageStep(150, 20)).toBe(120);
    expect(pageStep(20, 20)).toBe(20);
  });
});

describe("휴대폰 화면 자판", () => {
  it("자판이 올라오면 남은 자리 가운데로, 좁으면 입력줄이 보이게 아래를 맞춘다", () => {
    expect(keyboardFrame({ top: 0, height: 844, zoom: 1 }, 844, 0.6)).toBeNull();
    expect(keyboardFrame({ top: 0, height: 790, zoom: 1 }, 844, 0.6)).toBeNull(); // 주소창
    expect(keyboardFrame({ top: 0, height: 400, zoom: 2 }, 844, 0.6)).toBeNull(); // 손가락 확대
    expect(keyboardFrame({ top: 0, height: 510, zoom: 1 }, 844, 0.6)).toEqual({ top: 0, height: 510 });
    expect(keyboardFrame({ top: 20, height: 150, zoom: 1 }, 390, 0.75)).toEqual({ top: -190, height: 360 });
  });
});
