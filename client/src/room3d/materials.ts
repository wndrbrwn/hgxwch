// 재질 칠하기 (256×256, 이어 붙는 무늬). 방과 골목·PC방이 같이 쓴다.
// 매끈한 단색 면은 만들지 않는다: 큰 얼룩, 중간 결, 잔 알갱이를 겹쳐 쓰던 물건처럼 보이게 한다.
import { rng, type Paint } from "./engine";

export type RGB = readonly [number, number, number];
const N = 256;
const M = N - 1;

/** 이어 붙는 값 잡음 (0~1). 칸 수가 period */
function valueNoise(period: number, seed: number): Float32Array {
  const r = rng(seed);
  const g = Float32Array.from({ length: period * period }, () => r());
  const out = new Float32Array(N * N);
  const k = period / N;
  const ease = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < N; y++) {
    const fy = y * k;
    const y0 = Math.floor(fy);
    const ty = ease(fy - y0);
    for (let x = 0; x < N; x++) {
      const fx = x * k;
      const x0 = Math.floor(fx);
      const tx = ease(fx - x0);
      const at = (i: number, j: number) => g[((y0 + j) % period) * period + ((x0 + i) % period)]!;
      out[y * N + x] = (at(0, 0) * (1 - tx) + at(1, 0) * tx) * (1 - ty) + (at(0, 1) * (1 - tx) + at(1, 1) * tx) * ty;
    }
  }
  return out;
}
let cache: { big: Float32Array; mid: Float32Array; fine: Float32Array; grit: Float32Array } | null = null;
/** 큰 얼룩 / 중간 결 / 잔결 / 알갱이. 처음 한 번만 만든다 */
function fields() {
  if (cache) return cache;
  const mix = (ps: readonly (readonly [number, number, number])[]) => {
    const out = new Float32Array(N * N);
    let sum = 0;
    for (const [p, w, s] of ps) {
      const n = valueNoise(p, s);
      sum += w;
      for (let i = 0; i < out.length; i++) out[i]! += n[i]! * w;
    }
    for (let i = 0; i < out.length; i++) out[i]! /= sum;
    return out;
  };
  cache = {
    big: mix([[3, 1, 1], [6, 0.6, 2], [13, 0.3, 3]]),
    mid: mix([[12, 1, 4], [25, 0.7, 5], [51, 0.4, 6]]),
    fine: mix([[40, 1, 7], [83, 0.8, 8], [128, 0.5, 9]]),
    grit: mix([[256, 1, 10]]),
  };
  return cache;
}
const at = (f: Float32Array, x: number, y: number) => f[(y & M) * N + (x & M)]!;

/** 픽셀마다 색을 정해 칠한다. 그림 크기와 상관없이 256 격자로 센다 */
export function pixels(c: CanvasRenderingContext2D, w: number, h: number, fn: (x: number, y: number) => RGB): void {
  const img = c.createImageData?.(w, h);
  if (!img) return;
  const sx = N / w;
  const sy = N / h;
  let i = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = fn(Math.floor(x * sx), Math.floor(y * sy));
      img.data[i++] = r;
      img.data[i++] = g;
      img.data[i++] = b;
      img.data[i++] = 255;
    }
  c.putImageData(img, 0, 0);
}
const lit = ([r, g, b]: RGB, k: number): RGB => [r * k, g * k, b * k];
const blend = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const hex = (s: string): RGB => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];

/** 회벽·천장·종이처럼 고른 면. grime은 때 탄 정도 */
export const plaster = (base: RGB, seed = 1, grime = 0.5): Paint => (c, w, h) => {
  const f = fields();
  pixels(c, w, h, (x, y) => {
    const dirt = clamp01((at(f.big, x + seed * 37, y + seed * 91) - 0.5) * 2.4) * grime;
    const k = 0.93 + at(f.fine, x + seed * 11, y) * 0.09 + (at(f.grit, x, y + seed * 7) - 0.5) * 0.05;
    return blend(lit(base, k), [base[0] * 0.62, base[1] * 0.56, base[2] * 0.44], dirt * 0.5);
  });
};

/** 나무. 결은 가로(u)로 흐른다. planks면 널 사이 홈 수 */
export const wood = (base: RGB, seed = 1, planks = 0): Paint => (c, w, h) => {
  const f = fields();
  const ph = planks ? N / planks : N;
  pixels(c, w, h, (x, y) => {
    const p = Math.floor(y / ph);
    const off = p * 71 + seed * 53;
    // 길게 늘인 잡음이 나이테가 된다. 옹이 근처에서 휜다
    const warp = at(f.big, (x >> 1) + off, y * 2 + off) * 26;
    const ring = Math.sin((y + warp + at(f.mid, (x >> 2) + off, y + off) * 9) * 0.55);
    const pore = at(f.grit, (x >> 4) + off, y * 3 + off);
    let k = 0.84 + ring * 0.07 + (at(f.fine, (x >> 3) + off, y + off) - 0.5) * 0.3 + (pore > 0.8 ? -0.09 : 0) + (planks ? ((p * 7919 + seed) % 5) * 0.035 - 0.07 : 0);
    const e = y % ph;
    if (planks && (e < 1.5 || (x + p * 97) % N < 1.5)) k *= 0.42;
    else if (planks && e < 3) k *= 1.12;
    return blend(lit(base, k), lit([base[0] * 0.5, base[1] * 0.38, base[2] * 0.28], 1), clamp01(-ring) * 0.25);
  });
};

/** 옷감. weave는 짜임이 보이는 정도 */
export const fabric = (base: RGB, seed = 1, weave = 0.5): Paint => (c, w, h) => {
  const f = fields();
  pixels(c, w, h, (x, y) => {
    const fold = (at(f.big, x + seed * 61, y + seed * 17) - 0.5) * 0.34;
    const thread = (((x >> 1) + (y >> 1)) & 1 ? 0.06 : -0.06) * weave + (at(f.grit, x, y + seed) - 0.5) * 0.12;
    return lit(base, 0.95 + fold + thread);
  });
};

/** 누렇게 바랜 플라스틱. yellow는 바랜 정도 */
export const plastic = (base: RGB, seed = 1, yellow = 0.5): Paint => (c, w, h) => {
  const f = fields();
  pixels(c, w, h, (x, y) => {
    const age = clamp01(at(f.big, x + seed * 29, y + seed * 43) * 1.5 - 0.35) * yellow;
    const k = 0.965 + (at(f.fine, x + seed * 3, y) - 0.5) * 0.05 + (at(f.grit, x, y) - 0.5) * 0.045;
    return blend(lit(base, k), [base[0] * 0.92, base[1] * 0.8, base[2] * 0.55], age * 0.6);
  });
};

export const concrete = (base: RGB, seed = 1): Paint => (c, w, h) => {
  const f = fields();
  pixels(c, w, h, (x, y) => {
    const pit = at(f.fine, x + seed * 19, y + seed * 5);
    const k = 0.74 + at(f.big, x + seed * 13, y) * 0.3 + (at(f.mid, x, y + seed * 31) - 0.5) * 0.2 + (at(f.grit, x, y) - 0.5) * 0.12 - (pit > 0.68 ? 0.16 : 0);
    return lit(base, k);
  });
};

/** 붉은 벽돌. rows는 한 장에 들어가는 줄 수 (짝수여야 이어진다) */
export const bricks = (base: RGB, seed = 1, rows = 12, mortar: RGB = [96, 88, 80]): Paint => (c, w, h) => {
  const f = fields();
  const bh = N / rows;
  const bw = (N / rows) * 3;
  const cols = Math.max(1, Math.round(N / bw));
  const cw = N / cols;
  pixels(c, w, h, (x, y) => {
    const row = Math.floor(y / bh);
    const sx = (x + (row % 2 ? cw / 2 : 0)) % N;
    const col = Math.floor(sx / cw);
    const ex = Math.min(sx % cw, cw - (sx % cw));
    const ey = Math.min(y % bh, bh - (y % bh));
    const rough = (at(f.fine, x + seed * 7, y) - 0.5) * 2.2;
    const e = Math.min(ex, ey) + rough;
    const id = ((row * 131 + col * 71 + seed * 17) * 2654435761) >>> 0;
    const own = ((id % 100) / 100 - 0.5) * 0.34;
    const grain = 0.9 + own + (at(f.mid, x, y + seed * 3) - 0.5) * 0.3 + (at(f.grit, x, y) - 0.5) * 0.16;
    if (e < 1.3) return lit(mortar, 0.72 + at(f.fine, x, y) * 0.4);
    // 아랫변과 윗변에 두께가 보인다
    const lip = y % bh < 3 ? 1.12 : bh - (y % bh) < 3.4 ? 0.74 : 1;
    return blend(lit(base, grain * lip), [58, 50, 48], clamp01((at(f.big, x + 40, y + seed * 23) - 0.55) * 2.6) * 0.55);
  });
};

/** 밟힌 눈이 깔린 바닥. bare는 드러난 바닥 정도 */
export const snow = (seed = 1, bare = 0.45): Paint => (c, w, h) => {
  const f = fields();
  pixels(c, w, h, (x, y) => {
    const d = at(f.big, x + seed * 9, y + seed * 21) * 0.6 + at(f.mid, x, y + seed) * 0.4;
    const t = clamp01((d - bare) * 7);
    const wet = lit([74, 72, 76], 0.75 + at(f.fine, x, y) * 0.5);
    return blend(wet, lit([206, 210, 226], 0.86 + at(f.mid, x + 90, y) * 0.16 + (at(f.grit, x, y) - 0.5) * 0.08), t);
  });
};

/** 이미 칠한 그림 위에 때와 알갱이를 얹는다 (글자·무늬가 인쇄물처럼 가라앉는다) */
export const aged = (paint: Paint, seed = 1, amount = 1): Paint => (c, w, h) => {
  paint(c, w, h);
  const img = c.getImageData?.(0, 0, w, h);
  if (!img) return;
  const f = fields();
  const d = img.data;
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      const u = Math.floor((x * N) / w);
      const v = Math.floor((y * N) / h);
      const k = 1 + ((at(f.big, u + seed * 41, v + seed * 67) - 0.5) * 0.24 + (at(f.fine, u, v + seed) - 0.5) * 0.1 + (at(f.grit, u + seed, v) - 0.5) * 0.09) * amount;
      d[i] = d[i]! * k;
      d[i + 1] = d[i + 1]! * k * (1 - 0.01 * amount);
      d[i + 2] = d[i + 2]! * k * (1 - 0.035 * amount);
    }
  c.putImageData(img, 0, 0);
};
