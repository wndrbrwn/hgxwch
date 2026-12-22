// 그림자 굽기. 움직이지 않는 물건의 꼭짓점마다 구석 그늘(AO)과 빛 네 개의 가림을 미리 광선으로 재어 넣는다.
// 한 번만 계산하고, 불을 끄거나 커튼을 쳐도 다시 굽지 않는다: 빛의 세기는 그릴 때 곱한다.
import { AO, rng, STRIDE, VIS, type MeshBuilder, type V3 } from "./engine";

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
  constructor(meshes: readonly MeshBuilder[]) {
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
  /** o에서 d(단위 벡터) 쪽 max 안에 걸리는 가장 가까운 거리. 없으면 Infinity. any면 아무거나 하나 */
  hit(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, any = true): number {
    if (!this.kids.length) return Infinity;
    const stack = [0];
    let best = max;
    let found = Infinity;
    const [ix, iy, iz] = [1 / dx, 1 / dy, 1 / dz];
    while (stack.length) {
      const id = stack.pop()!;
      const b = id * 6;
      const x0 = (this.box[b]! - ox) * ix;
      const x1 = (this.box[b + 3]! - ox) * ix;
      const y0 = (this.box[b + 1]! - oy) * iy;
      const y1 = (this.box[b + 4]! - oy) * iy;
      const z0 = (this.box[b + 2]! - oz) * iz;
      const z1 = (this.box[b + 5]! - oz) * iz;
      const near = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), 0);
      const far = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1), best);
      if (!(near <= far)) continue;
      const left = this.kids[id * 3]!;
      if (left >= 0) {
        stack.push(left, this.kids[id * 3 + 1]!);
        continue;
      }
      const s = this.kids[id * 3 + 1]!;
      for (let i = s; i < s + this.kids[id * 3 + 2]!; i++) {
        const o = this.order[i]! * 9;
        const t = this.tri;
        const [e1x, e1y, e1z, e2x, e2y, e2z] = [t[o + 3]!, t[o + 4]!, t[o + 5]!, t[o + 6]!, t[o + 7]!, t[o + 8]!];
        const px = dy * e2z - dz * e2y;
        const py = dz * e2x - dx * e2z;
        const pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-9) continue;
        const f = 1 / det;
        const [sx, sy, sz] = [ox - t[o]!, oy - t[o + 1]!, oz - t[o + 2]!];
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
export function bake(target: MeshBuilder, occ: Occluders, opts: BakeOpts): void {
  const { lights, reach = 0.7, aoRays = 20, lightRays = 7, strength = 0.85 } = opts;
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
