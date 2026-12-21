import { act, renderHook } from "@testing-library/react";
import { CRT_FLICKER_HZ, CRT_LIMITS, crtParams, FX_BOOST, fxBoost } from "./crt";
import { useTypewriter } from "./useTypewriter";

describe("crtParams", () => {
  it("강도 1에서도 상한을 넘지 않고, 범위 밖·NaN은 자른다", () => {
    expect(crtParams(1)).toEqual(CRT_LIMITS);
    expect(crtParams(5)).toEqual(CRT_LIMITS);
    expect(crtParams(-1).scanline).toBe(0);
    expect(crtParams(NaN).noise).toBe(0);
    expect(crtParams(0.5).flicker).toBeCloseTo(CRT_LIMITS.flicker / 2);
  });
  it("깜빡임은 작고 느리다 (놀래키기 금지)", () => {
    expect(CRT_LIMITS.flicker).toBeLessThanOrEqual(0.03);
    expect(CRT_FLICKER_HZ).toBeLessThan(1);
  });
});

describe("useTypewriter", () => {
  it("cps 0이면 바로 전체", () => {
    const { result } = renderHook(() => useTypewriter("안녕", 0));
    expect(result.current).toBe("안녕");
  });
  it("글자 단위로 흘러나오고 뒤에 붙은 글도 이어 받는다", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ t }) => useTypewriter(t, 10), { initialProps: { t: "가나" } });
    expect(result.current).toBe("");
    act(() => void vi.advanceTimersByTime(100));
    expect(result.current).toBe("가");
    rerender({ t: "가나다" });
    for (let i = 0; i < 5; i++) act(() => void vi.advanceTimersByTime(100));
    expect(result.current).toBe("가나다");
    vi.useRealTimers();
  });
});

describe("fxBoost", () => {
  it("시간에 따라 천천히 오르고 목표를 넘지 않는다", () => {
    expect(fxBoost("vhs_light", 4, 0)).toBe(0);
    expect(fxBoost("vhs_light", 4, 2)).toBeCloseTo(FX_BOOST.vhs_light! / 2);
    expect(fxBoost("vhs_light", 4, 99)).toBe(FX_BOOST.vhs_light);
    expect(fxBoost("vhs_light", 4, -1)).toBe(0);
  });
  it("3초보다 짧게 올리지 않고, 모르는 이름은 0", () => {
    expect(fxBoost("vhs_light", 0, 1.5)).toBeCloseTo(FX_BOOST.vhs_light! / 2);
    expect(fxBoost("nope", 4, 4)).toBe(0);
    expect(fxBoost("vhs_light", NaN, NaN)).toBe(0);
  });
});
