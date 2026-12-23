import { AudioEngine, clampGain, LAYERS, MAX_GAIN, MIN_RESTORE_SEC, resolveLayers } from "./audio";

function fakeCtx() {
  const calls: { layer: number; op: string; v?: number; t: number }[] = [];
  let n = 0;
  return {
    calls,
    ctx: {
      currentTime: 10,
      destination: {},
      createGain() {
        const layer = n++;
        return {
          connect() {},
          gain: {
            value: 0,
            cancelScheduledValues() {},
            setValueAtTime(v: number, t: number) { calls.push({ layer, op: "set", v, t }); },
            linearRampToValueAtTime(v: number, t: number) { calls.push({ layer, op: "ramp", v, t }); },
          },
        };
      },
    },
  };
}

describe("resolveLayers", () => {
  it("콘텐츠의 다른 이름(mod, keyboards, fans, keyboard_others)도 층으로 읽는다", () => {
    expect(resolveLayers(["keyboard_others"])).toEqual(["keyboard_others"]);
    expect(resolveLayers(["keyboards", "game_sfx", "fans", "voices"])).toEqual(["keyboard_others", "game_sfx", "room", "crowd"]);
    expect(resolveLayers(["all_but_mod"])).not.toContain("music");
    expect(resolveLayers(["all_but_mod"])).toContain("fluorescent");
  });

  it("연출 목소리(voice)는 all에 묶이지 않고 이름으로만 줄어든다", () => {
    expect(resolveLayers(["all"])).not.toContain("voice");
    expect(resolveLayers(["all", "voice"])).toContain("voice");
  });

  it("all_but과 모르는 이름을 처리한다", () => {
    expect(resolveLayers(["all_but_fluorescent"])).toEqual(LAYERS.filter((l) => l !== "fluorescent" && l !== "voice"));
    expect(resolveLayers(["fluorescent", "nope"])).toEqual(["fluorescent"]);
  });
});

describe("AudioEngine", () => {
  it("음량은 상한을 넘지 않는다", () => {
    expect(clampGain(9)).toBe(MAX_GAIN);
    expect(clampGain(NaN)).toBe(0);
  });
  it("duck sec 0은 바로 0, one_by_one은 층마다 늦게 시작", () => {
    const { ctx, calls } = fakeCtx();
    const e = new AudioEngine(ctx);
    e.duck(["fluorescent", "modem_hiss"], 0, true);
    const ramps = calls.filter((c) => c.op === "ramp");
    expect(ramps.map((r) => r.v)).toEqual([0, 0]);
    expect(ramps[0]!.t).toBe(10);
    expect(ramps[1]!.t).toBeGreaterThan(10);
  });
  it("되돌리기는 최소 시간 이상 걸리고 상한 이하", () => {
    const { ctx, calls } = fakeCtx();
    const e = new AudioEngine(ctx);
    e.release(0, 5);
    const ramps = calls.filter((c) => c.op === "ramp");
    expect(ramps.length).toBe(LAYERS.length);
    for (const r of ramps) {
      expect(r.t - 10).toBeGreaterThanOrEqual(MIN_RESTORE_SEC);
      expect(r.v).toBeLessThanOrEqual(MAX_GAIN);
    }
  });
});

it("형광등을 껐다 켜도 층 음량은 그대로이고, 연출이 줄인 것과 섞이지 않는다", () => {
  const nodes: { gain: { value: number }; to: unknown[] }[] = [];
  const destination = {};
  const ctx = {
    currentTime: 0,
    destination,
    createGain() {
      const g = { value: 0, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime(v: number) { g.value = v; } };
      const node = { gain: g, to: [] as unknown[], connect(n: unknown) { node.to.push(n); } };
      nodes.push(node);
      return node;
    },
  };
  const e = new AudioEngine(ctx, 0.3);
  const layer = e.node("fluorescent") as (typeof nodes)[number];
  const lamp = layer.to[0] as (typeof nodes)[number];
  expect(lamp.to).toEqual([destination]);
  e.setLamp(false);
  e.setLamp(false); // 불을 끄고 누우면 두 번 꺼진다
  expect(lamp.gain.value).toBe(0);
  e.setLamp(true);
  expect(lamp.gain.value).toBe(1);
  expect(layer.gain.value).toBe(0.3);
  // 연출이 줄여 둔 동안에는 켜도 들리지 않는다
  e.duck(["fluorescent"], 0);
  e.setLamp(true);
  expect(layer.gain.value).toBe(0);
});
