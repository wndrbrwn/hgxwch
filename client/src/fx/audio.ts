// 소리 재생기. 에셋이 없어도 층(layer)별 음량 제어는 동작한다.
// 규칙: 소리는 커지지 않고 사라진다. 내리는 건 바로, 되돌리는 건 천천히. 음량은 상한을 넘지 않는다.
export const LAYERS = ["fluorescent", "modem_hiss", "keyboard", "room"] as const;
export type Layer = (typeof LAYERS)[number];

export const MAX_GAIN = 0.5; // 층 하나의 음량 상한
export const MIN_RESTORE_SEC = 3; // 줄인 소리를 되돌리는 최소 시간
export const ONE_BY_ONE_STEP_SEC = 2; // one_by_one일 때 층 사이 간격

/** duck 대상 이름 → 실제 층. all_but_X는 X만 남기고 모두. 모르는 이름은 건너뛴다. */
export function resolveLayers(names: readonly string[]): Layer[] {
  const out = new Set<Layer>();
  for (const n of names) {
    if (n.startsWith("all_but_")) {
      const keep = n.slice(8);
      for (const l of LAYERS) if (l !== keep) out.add(l);
    } else if (n === "all") {
      for (const l of LAYERS) out.add(l);
    } else if ((LAYERS as readonly string[]).includes(n)) {
      out.add(n as Layer);
    }
  }
  return LAYERS.filter((l) => out.has(l));
}

export const clampGain = (v: number) => (Number.isFinite(v) ? Math.min(MAX_GAIN, Math.max(0, v)) : 0);

interface GainLike {
  gain: { value: number; cancelScheduledValues(t: number): void; setValueAtTime(v: number, t: number): void; linearRampToValueAtTime(v: number, t: number): void };
}
interface CtxLike {
  currentTime: number;
  destination: unknown;
  createGain(): GainLike & { connect(n: unknown): void };
}

export class AudioEngine {
  private gains = new Map<Layer, GainLike>();
  constructor(private readonly ctx: CtxLike, base = 0.3) {
    for (const l of LAYERS) {
      const g = ctx.createGain();
      g.gain.value = clampGain(base);
      g.connect(ctx.destination);
      this.gains.set(l, g);
    }
  }

  /** 층을 줄인다. sec 동안 0으로. sec 0이면 바로. oneByOne이면 하나씩 간격을 두고 끈다. */
  duck(names: readonly string[], sec: number, oneByOne = false) {
    const layers = resolveLayers(names);
    const t0 = this.ctx.currentTime;
    layers.forEach((l, i) => {
      const g = this.gains.get(l)!.gain;
      const start = t0 + (oneByOne ? i * ONE_BY_ONE_STEP_SEC : 0);
      g.cancelScheduledValues(t0);
      g.setValueAtTime(g.value, start);
      g.linearRampToValueAtTime(0, start + Math.max(0, Number.isFinite(sec) ? sec : 0));
    });
  }

  /** 줄인 소리를 천천히 되돌린다. */
  release(sec: number, base = 0.3) {
    const t0 = this.ctx.currentTime;
    const dur = Math.max(MIN_RESTORE_SEC, Number.isFinite(sec) ? sec : MIN_RESTORE_SEC);
    for (const g of this.gains.values()) {
      g.gain.cancelScheduledValues(t0);
      g.gain.setValueAtTime(g.gain.value, t0);
      g.gain.linearRampToValueAtTime(clampGain(base), t0 + dur);
    }
  }
}
