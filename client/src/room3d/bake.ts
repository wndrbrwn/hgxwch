// 그림자 굽기. 움직이지 않는 물건의 꼭짓점마다 구석 그늘(AO)과 빛 네 개의 가림을 미리 광선으로 재어 넣는다.
// 한 번만 계산하고, 불을 끄거나 커튼을 쳐도 다시 굽지 않는다: 빛의 세기는 그릴 때 곱한다.
import { AO, rng, STRIDE, VIS, type MeshBuilder, type V3 } from "./engine";

/** MeshBuilder이거나, 일꾼이 받은 꼭짓점 배열 */
export interface Baked {
  readonly data: number[] | Float32Array;
}
export interface BakeLight {
  pos: V3;
  /** 빛이 나오는 면의 반 크기. 클수록 그림자 가장자리가 부드럽다 */
  half: V3;
}
export interface BakeOpts {
  lights: readonly BakeLight[];
  /** 구석 그늘을 재는 거리 (m) */
  reach?: number;
  aoRays?: number;
  lightRays?: number;
  /** 그늘 세기 0~1 */
  strength?: number;
}

// ---------------------------------------------------------------- 세모 나무 (BVH)

const LEAF = 4;

export class Occluders {
  private readonly tri: Float32Array; // 세모마다 v0, e1, e2
  private readonly order: Uint32Array;
  private readonly box: number[] = []; // 마디마다 min3 max3
  private readonly kids: number[] = []; // 마디마다 [왼쪽 마디 | -1, 시작, 개수]
  constructor(meshes: readonly Baked[]) {
    const n = meshes.reduce((s, m) => s + m.data.length / STRIDE / 3, 0);
    this.tri = new Float32Array(n * 9);
    this.order = new Uint32Array(n).map((_, i) => i);
    let t = 0;
    for (const m of meshes)
      for (let i = 0; i < m.data.length; i += STRIDE * 3, t++) {
        const v = (k: number, a: number) => m.data[i + k * STRIDE + a]!;
        for (let a = 0; a < 3; a++) {
          this.tri[t * 9 + a] = v(0, a);
          this.tri[t * 9 + 3 + a] = v(1, a) - v(0, a);
          this.tri[t * 9 + 6 + a] = v(2, a) - v(0, a);
        }
      }
    if (n) this.split(0, n);
  }
  private split(start: number, count: number): number {
    const id = this.kids.length / 3;
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let i = start; i < start + count; i++) {
      const o = this.order[i]! * 9;
      for (let a = 0; a < 3; a++) {
        const p = this.tri[o + a]!;
        const q = p + this.tri[o + 3 + a]!;
        const r = p + this.tri[o + 6 + a]!;
        lo[a] = Math.min(lo[a]!, p, q, r);
        hi[a] = Math.max(hi[a]!, p, q, r);
      }
    }
    this.box.push(...lo, ...hi);
    this.kids.push(-1, start, count);
    if (count <= LEAF) return id;
    const ax = [0, 1, 2].reduce((m, a) => (hi[a]! - lo[a]! > hi[m]! - lo[m]! ? a : m), 0);
    const mid = (i: number) => this.tri[i * 9 + ax]! + (this.tri[i * 9 + 3 + ax]! + this.tri[i * 9 + 6 + ax]!) / 3;
    this.order.subarray(start, start + count).sort((a, b) => mid(a) - mid(b));
    const half = count >> 1;
    const left = this.split(start, half);
    const right = this.split(start + half, count - half);
    this.kids[id * 3] = left;
    this.kids[id * 3 + 1] = right;
    this.kids[id * 3 + 2] = 0;
    return id;
  }
  private flatBox: Float32Array | null = null;
  private flatKids: Int32Array | null = null;
  private readonly stack = new Int32Array(64);
  /** o에서 d(단위 벡터) 쪽 max 안에 걸리는 가장 가까운 거리. 없으면 Infinity. any면 아무거나 하나. 굽는 시간의 거의 전부라 배열을 만들지 않는다 */
  hit(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, any = true): number {
    if (!this.kids.length) return Infinity;
    const box = (this.flatBox ??= Float32Array.from(this.box));
    const kids = (this.flatKids ??= Int32Array.from(this.kids));
    const { stack, tri: t, order } = this;
    let top = 1;
    stack[0] = 0;
    let best = max;
    let found = Infinity;
    const ix = 1 / dx;
    const iy = 1 / dy;
    const iz = 1 / dz;
    while (top > 0) {
      const id = stack[--top]!;
      const b = id * 6;
      let lo = 0;
      let hi = best;
      let a0 = (box[b]! - ox) * ix;
      let a1 = (box[b + 3]! - ox) * ix;
      if (a0 > a1) { const q = a0; a0 = a1; a1 = q; }
      if (a0 > lo) lo = a0;
      if (a1 < hi) hi = a1;
      a0 = (box[b + 1]! - oy) * iy;
      a1 = (box[b + 4]! - oy) * iy;
      if (a0 > a1) { const q = a0; a0 = a1; a1 = q; }
      if (a0 > lo) lo = a0;
      if (a1 < hi) hi = a1;
      a0 = (box[b + 2]! - oz) * iz;
      a1 = (box[b + 5]! - oz) * iz;
      if (a0 > a1) { const q = a0; a0 = a1; a1 = q; }
      if (a0 > lo) lo = a0;
      if (a1 < hi) hi = a1;
      if (!(lo <= hi)) continue;
      const left = kids[id * 3]!;
      if (left >= 0) {
        stack[top++] = left;
        stack[top++] = kids[id * 3 + 1]!;
        continue;
      }
      const s = kids[id * 3 + 1]!;
      const e = s + kids[id * 3 + 2]!;
      for (let i = s; i < e; i++) {
        const o = order[i]! * 9;
        const e1x = t[o + 3]!;
        const e1y = t[o + 4]!;
        const e1z = t[o + 5]!;
        const e2x = t[o + 6]!;
        const e2y = t[o + 7]!;
        const e2z = t[o + 8]!;
        const px = dy * e2z - dz * e2y;
        const py = dz * e2x - dx * e2z;
        const pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (det < 1e-9 && det > -1e-9) continue;
        const f = 1 / det;
        const sx = ox - t[o]!;
        const sy = oy - t[o + 1]!;
        const sz = oz - t[o + 2]!;
        const u = f * (sx * px + sy * py + sz * pz);
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y;
        const qy = sz * e1x - sx * e1z;
        const qz = sx * e1y - sy * e1x;
        const v = f * (dx * qx + dy * qy + dz * qz);
        if (v < 0 || u + v > 1) continue;
        const h = f * (e2x * qx + e2y * qy + e2z * qz);
        if (h > 0.0015 && h < best) {
          best = found = h;
          if (any) return h;
        }
      }
    }
    return found;
  }
}

// ---------------------------------------------------------------- 굽기

/** target의 꼭짓점에 그늘과 빛가림을 적는다. occ는 그림자를 드리우는 것 전부 */
export function bake(target: Baked, occ: Occluders, opts: BakeOpts): void {
  const { lights, reach = 0.7, aoRays = 14, lightRays = 6, strength = 0.85 } = opts;
  const d = target.data;
  const seen = new Map<string, readonly number[]>();
  const r = rng(20001);
  // 광선 방향은 모두 같은 묶음을 써서 얼룩이 지지 않게 한다 (코사인 분포)
  const dome = Array.from({ length: aoRays }, (_, i) => {
    const u = (i + 0.5) / aoRays;
    const a = i * 2.399963;
    return [Math.sqrt(u) * Math.cos(a), Math.sqrt(u) * Math.sin(a), Math.sqrt(1 - u)] as const;
  });
  const spots = Array.from({ length: lightRays }, () => [r() * 2 - 1, r() * 2 - 1, r() * 2 - 1] as const);
  for (let i = 0; i < d.length; i += STRIDE) {
    const [px, py, pz, nx, ny, nz] = [d[i]!, d[i + 1]!, d[i + 2]!, d[i + 3]!, d[i + 4]!, d[i + 5]!];
    const key = `${Math.round(px * 500)},${Math.round(py * 500)},${Math.round(pz * 500)},${Math.round(nx * 20)},${Math.round(ny * 20)},${Math.round(nz * 20)}`;
    if (d[i + 12]! > 0.5) continue; // 스스로 빛나는 면은 그늘이 없다
    let v = seen.get(key);
    if (!v) {
      // 붙어 있는 면에 스스로 걸리지 않게 조금 띄우고, 세모 안쪽으로 살짝 당긴다
      const k = Math.floor(i / STRIDE / 3) * 3 * STRIDE;
      const mid = (a: number) => (d[k + a]! + d[k + STRIDE + a]! + d[k + STRIDE * 2 + a]!) / 3;
      const pull = 0.06;
      const ox = px + (mid(0) - px) * pull + nx * 0.006;
      const oy = py + (mid(1) - py) * pull + ny * 0.006;
      const oz = pz + (mid(2) - pz) * pull + nz * 0.006;
      // 법선에 수직인 두 축
      const [ux, uy, uz] = Math.abs(ny) > 0.9 ? norm(0, -nz, ny) : norm(nz, 0, -nx);
      const [wx, wy, wz] = [ny * uz - nz * uy, nz * ux - nx * uz, nx * uy - ny * ux];
      let shade = 0;
      for (const [a, b, c] of dome) {
        const h = occ.hit(ox, oy, oz, ux * a + wx * b + nx * c, uy * a + wy * b + ny * c, uz * a + wz * b + nz * c, reach, false);
        if (h < reach) shade += 1 - (h / reach) * (h / reach) * 0.85;
      }
      const vis = [1, 1, 1, 1];
      lights.slice(0, 4).forEach((l, n) => {
        let open = 0;
        for (const [a, b, c] of spots) {
          const [tx, ty, tz] = [l.pos[0] + l.half[0] * a - ox, l.pos[1] + l.half[1] * b - oy, l.pos[2] + l.half[2] * c - oz];
          const len = Math.hypot(tx, ty, tz) || 1;
          if (occ.hit(ox, oy, oz, tx / len, ty / len, tz / len, len - 0.02) === Infinity) open++;
        }
        vis[n] = open / spots.length;
      });
      v = [1 - (shade / aoRays) * strength, ...vis];
      seen.set(key, v);
    }
    d[i + AO] = v[0]!;
    for (let n = 0; n < 4; n++) d[i + VIS + n] = v[n + 1]!;
  }
}
const norm = (x: number, y: number, z: number): readonly [number, number, number] => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};

// ---------------------------------------------------------------- 따로 굽기

/** 구운 값(그늘 1 + 빛가림 4)만 꼭짓점 순서대로 돌려준다 */
export function bakeArrays(data: readonly Float32Array[], opts: BakeOpts): Float32Array[] {
  const parts = data.map((d) => ({ data: d }));
  const occ = new Occluders(parts);
  return parts.map((p) => {
    bake(p, occ, opts);
    const n = p.data.length / STRIDE;
    const out = new Float32Array(n * 5);
    for (let i = 0; i < n; i++) for (let k = 0; k < 5; k++) out[i * 5 + k] = p.data[i * STRIDE + AO + k]!;
    return out;
  });
}
const pour = (b: MeshBuilder, v: Float32Array) => {
  for (let i = 0; i * 5 < v.length; i++) for (let k = 0; k < 5; k++) b.data[i * STRIDE + AO + k] = v[i * 5 + k]!;
};

let seq = 0;
/** 여러 덩어리를 서로 그늘지게 굽는다. 일꾼을 쓰므로 화면이 멈추지 않는다. 끝나면 builder들의 data가 채워져 있다 */
export function bakeAll(builders: readonly MeshBuilder[], opts: BakeOpts): Promise<void> {
  const data = builders.map((b) => Float32Array.from(b.data));
  const here = () => bakeArrays(data.map((d) => d.slice()), opts).forEach((v, i) => pour(builders[i]!, v));
  if (typeof Worker === "undefined") return Promise.resolve().then(here);
  return new Promise((done) => {
    const id = ++seq;
    const w = new Worker(new URL("./bakeWorker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<{ id: number; out: Float32Array[] }>) => {
      if (e.data.id !== id) return;
      e.data.out.forEach((v, i) => pour(builders[i]!, v));
      w.terminate();
      done();
    };
    // 일꾼을 못 띄우는 곳(파일로 연 페이지 등)에서는 여기서 굽는다
    w.onerror = () => {
      w.terminate();
      here();
      done();
    };
    w.postMessage({ id, data, opts });
  });
}
