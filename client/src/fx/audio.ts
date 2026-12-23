// 소리 재생기. 층(layer)별 음량을 두고, 효과음·음악은 층을 거쳐서만 나간다 (fx/sound.ts).
// 규칙: 소리는 커지지 않고 사라진다. 내리는 건 바로, 되돌리는 건 천천히. 음량은 상한을 넘지 않는다.
// music은 222.MOD. all·all_but_X에 함께 묶여 무서운 순간엔 같이 사라진다.
// voice는 연출 목소리(play_audio, 예: 거꾸로 튼 런던.wav 속 목소리). 다른 소리가 다 빠진 뒤에 들려야 하므로
// all·all_but_X에 묶이지 않고, 이름으로 부를 때만 줄어든다.
// keyboard_others는 다른 사람들의 타자 소리 (대화방에서 누가 입력 중일 때, PC방의 키보드들).
// game_sfx·crowd는 4막 PC방의 게임 효과음과 웅성거림. 순서는 정전 때 하나씩 꺼지는 순서(act4 audio_duck)와 같다.
export const LAYERS = ["fluorescent", "modem_hiss", "keyboard", "keyboard_others", "game_sfx", "room", "crowd", "music", "voice"] as const;
export type Layer = (typeof LAYERS)[number];
const AMBIENT: readonly Layer[] = LAYERS.filter((l) => l !== "voice");

export const MAX_GAIN = 0.5; // 층 하나의 음량 상한
export const MIN_RESTORE_SEC = 3; // 줄인 소리를 되돌리는 최소 시간
export const ONE_BY_ONE_STEP_SEC = 2; // one_by_one일 때 층 사이 간격

/** 콘텐츠가 쓰는 다른 이름 → 층 (mod = 222.MOD, PC방의 keyboards·fans·voices). voices는 웅성거림이라 연출 목소리(voice)와 다르다 */
export const LAYER_ALIASES: Readonly<Record<string, Layer>> = { mod: "music", keyboards: "keyboard_others", fans: "room", voices: "crowd" };
const canon = (n: string) => LAYER_ALIASES[n] ?? n;

/** duck 대상 이름 → 실제 층. all_but_X는 X만 남기고 모두. 모르는 이름은 건너뛴다. */
export function resolveLayers(names: readonly string[]): Layer[] {
  const out = new Set<Layer>();
  for (const raw of names) {
    const n = raw.startsWith("all_but_") ? `all_but_${canon(raw.slice(8))}` : canon(raw);
    if (n.startsWith("all_but_")) {
      const keep = n.slice(8);
      for (const l of AMBIENT) if (l !== keep) out.add(l);
    } else if (n === "all") {
      for (const l of AMBIENT) out.add(l);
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
type LayerNode = GainLike & { connect(n: unknown): void };

export class AudioEngine {
  private gains = new Map<Layer, LayerNode>();
  /** 플레이어가 방에서 끄고 켜는 형광등. 층 음량(연출, 설정)과 따로 두어 서로의 값을 덮지 않는다 */
  private readonly lamp: LayerNode;
  constructor(private readonly ctx: CtxLike, base = 0.3) {
    this.lamp = ctx.createGain();
    this.lamp.gain.value = 1;
    this.lamp.connect(ctx.destination);
    for (const l of LAYERS) {
      const g = ctx.createGain();
      g.gain.value = clampGain(base);
      g.connect(l === "fluorescent" ? this.lamp : ctx.destination);
      this.gains.set(l, g);
    }
  }

  /** 소리를 이 층에 연결할 때 쓰는 노드. 층 음량(상한 MAX_GAIN)을 반드시 거친다. */
  node(layer: Layer): unknown {
    return this.gains.get(layer)!;
  }

  /** 형광등을 켜고 끈다. 연출이 이 층을 줄여 둔 동안에는 켜도 소리가 나지 않는다 */
  setLamp(on: boolean) {
    this.lamp.gain.value = on ? 1 : 0;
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
