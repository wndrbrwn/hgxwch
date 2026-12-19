import { bar, cycle, DEFAULT_SETTINGS, fxIntensity, LEVELS, parseSettings, soundGain } from "./settings";
import { MAX_GAIN } from "../fx/audio";

describe("환경 설정", () => {
  it("깨진 값은 기본값으로", () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("{망가짐")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{"sound":99,"fx":-1,"record":"예"}')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{"sound":2,"fx":0,"record":false}')).toEqual({ sound: 2, fx: 0, record: false });
  });
  it("번호를 누르면 한 칸씩 오르고 끝에서 0으로", () => {
    expect([0, 4, LEVELS].map(cycle)).toEqual([1, 5, 0]);
    expect(bar(2)).toBe("●●○○○");
  });
  it("기본 화면 효과는 예전 기본값 0.6, 소리는 상한을 넘지 않는다", () => {
    expect(fxIntensity(DEFAULT_SETTINGS.fx)).toBeCloseTo(0.6);
    expect(fxIntensity(0)).toBe(0);
    expect(soundGain(LEVELS)).toBeLessThanOrEqual(MAX_GAIN);
    expect(soundGain(0)).toBe(0);
  });
});
