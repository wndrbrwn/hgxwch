// 로우폴리 장면 엔진. 방(room.ts)과 골목·PC방(scenes/)이 같이 쓴다. 장면 내용은 여기 넣지 않는다.
// 모양은 단순하게 두고 빛과 그림자로 만든다: 미리 구운 그림자·구석 그늘(bake.ts), 픽셀마다 계산하는 빛, 밉맵 재질.
// 다 그린 그림은 캠코더 테이프처럼 한 번 더 거른다: 빛 번짐, 가로로 번지는 색, 잔 알갱이, 가장자리 어둠.
// 좌표는 미터. x 오른쪽, y 위, z 뒤(카메라 쪽). yaw 0은 -z를 본다. 새 의존성 없이 WebGL2만 쓴다.

import { INK_GLSL, PEN_GLSL } from "./ink";

export type V3 = readonly [number, number, number];
/** 재질 한 장(layer)과 그 안의 칸 (0~1 좌표) */
export interface Tile {
  layer: number;
  u: number;
  v: number;
  w: number;
  h: number;
  /** 사람을 그리는 펜: 1 옷·살 (몸을 감는 선), 2 머리카락 (먹칠에 가는 결). 벽의 빗금 대신 면마다 제 선을 긋는다 */
  pen?: 1 | 2;
}
export interface Camera {
  pos: V3;
  yaw: number;
  /** 위를 보면 + */
  pitch: number;
  /** 세로 시야각 (라디안) */
  fov: number;
}
export interface Light {
  pos: V3;
  /** 밝기까지 곱한 색 */
  color: V3;
  /** 밝기가 1/4로 줄어드는 거리 */
  radius: number;
}

// ---------------------------------------------------------------- 행렬 (열 우선, 순수 함수)

export type Mat4 = Float32Array;
export const identity = (): Mat4 => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r]! * b[c * 4 + k]!;
      o[c * 4 + r] = s;
    }
  return o;
}

export function translation(x: number, y: number, z: number): Mat4 {
  const m = identity();
  m[12] = x;
  m[13] = y;
  m[14] = z;
  return m;
}
export function rotationY(a: number): Mat4 {
  const m = identity();
  m[0] = Math.cos(a);
  m[2] = -Math.sin(a);
  m[8] = Math.sin(a);
  m[10] = Math.cos(a);
  return m;
}
export function rotationX(a: number): Mat4 {
  const m = identity();
  m[5] = Math.cos(a);
  m[6] = Math.sin(a);
  m[9] = -Math.sin(a);
  m[10] = Math.cos(a);
  return m;
}
export function rotationZ(a: number): Mat4 {
  const m = identity();
  m[0] = Math.cos(a);
  m[1] = Math.sin(a);
  m[4] = -Math.sin(a);
  m[5] = Math.cos(a);
  return m;
}
/** 역행렬 (투영까지 곱한 행렬용) */
export function invert(m: Mat4): Mat4 {
  const a = Array.from({ length: 4 }, (_, r) => Array.from({ length: 8 }, (_, c) => (c < 4 ? m[c * 4 + r]! : c - 4 === r ? 1 : 0)));
  for (let i = 0; i < 4; i++) {
    let p = i;
    for (let r = i + 1; r < 4; r++) if (Math.abs(a[r]![i]!) > Math.abs(a[p]![i]!)) p = r;
    [a[i], a[p]] = [a[p]!, a[i]!];
    const d = a[i]![i]! || 1e-12;
    for (let c = 0; c < 8; c++) a[i]![c]! /= d;
    for (let r = 0; r < 4; r++) {
      if (r === i) continue;
      const f = a[r]![i]!;
      for (let c = 0; c < 8; c++) a[r]![c]! -= f * a[i]![c]!;
    }
  }
  const o = new Float32Array(16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[c * 4 + r] = a[r]![c + 4]!;
  return o;
}
/** (x,y,z)에 놓고 yaw만큼 돌린다 */
export const place = (x: number, y: number, z: number, yaw = 0): Mat4 => multiply(translation(x, y, z), rotationY(yaw));

export function apply(m: Mat4, [x, y, z]: V3): [number, number, number] {
  return [
    m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
    m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
    m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
  ];
}

export function perspective(fovY: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovY / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) / (near - far);
  m[11] = -1;
  m[14] = (2 * far * near) / (near - far);
  return m;
}

export const NEAR = 0.04;
export const FAR = 40;

export function viewProjection(cam: Camera, aspect: number): Mat4 {
  const view = multiply(multiply(rotationX(-cam.pitch), rotationY(-cam.yaw)), translation(-cam.pos[0], -cam.pos[1], -cam.pos[2]));
  return multiply(perspective(cam.fov, aspect, NEAR, FAR), view);
}

/** 카메라가 보는 방향 (단위 벡터) */
export function forward(yaw: number, pitch: number): [number, number, number] {
  return [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
}

// ---------------------------------------------------------------- 상자·면 쌓기

/** 꼭짓점 하나: 위치3 법선3 uv2 재질1 색3 스스로빛남1 윤기1 구석그늘1 빛가림4 */
export const STRIDE = 19;
export const AO = 14;
export const VIS = 15;

export interface FaceOpts {
  /** 곱하는 색 (기본 흰색) */
  tint?: V3;
  /** 0이면 빛을 받고, 1이면 제 색 그대로 (모니터, 창밖 가로등) */
  glow?: number;
  /** 텍스처 한 장이 덮는 크기(m). 없으면 면 전체에 한 장 */
  size?: number;
  /** 나누는 칸 크기(m). 그림자를 구울 면은 이 간격으로 그늘이 맺힌다 */
  cell?: number;
  /** 윤기 0~1 (장판, 플라스틱, 유리) */
  gloss?: number;
}
export type BoxTiles = Tile | { top?: Tile | null; bottom?: Tile | null; front?: Tile | null; back?: Tile | null; left?: Tile | null; right?: Tile | null; all?: Tile };

const sub = (a: V3, b: V3): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const isTile = (t: BoxTiles): t is Tile => "u" in t;

export class MeshBuilder {
  readonly data: number[] = [];
  private stack: Mat4[] = [identity()];

  /** fn 안에서 쌓는 것은 모두 m만큼 옮겨진다 */
  at(m: Mat4, fn: () => void): this {
    this.stack.push(multiply(this.stack[this.stack.length - 1]!, m));
    fn();
    this.stack.pop();
    return this;
  }

  /** fn에서 쌓은 면들의 이음새를 둥글린다: 같은 자리에서 만나는 법선을 섞되, limit(도)보다 꺾인 모서리는 남긴다 */
  smooth(fn: () => void, limit = 65): this {
    const from = this.data.length;
    fn();
    const d = this.data;
    const spots = new Map<string, number[]>();
    for (let i = from; i < d.length; i += STRIDE) {
      const k = `${Math.round(d[i]! * 4000)},${Math.round(d[i + 1]! * 4000)},${Math.round(d[i + 2]! * 4000)}`;
      const at = spots.get(k);
      if (at) at.push(i);
      else spots.set(k, [i]);
    }
    const cos = Math.cos((limit * Math.PI) / 180);
    const src = d.slice(from);
    const n = (i: number, a: number) => src[i - from + 3 + a]!;
    for (const at of spots.values())
      for (const i of at) {
        let [x, y, z] = [0, 0, 0];
        for (const j of at) {
          if (n(i, 0) * n(j, 0) + n(i, 1) * n(j, 1) + n(i, 2) * n(j, 2) < cos) continue;
          x += n(j, 0);
          y += n(j, 1);
          z += n(j, 2);
        }
        const l = Math.hypot(x, y, z);
        if (l > 1e-6) {
          d[i + 3] = x / l;
          d[i + 4] = y / l;
          d[i + 5] = z / l;
        }
      }
    return this;
  }

  /** 네 점짜리 면. 보이는 쪽에서 왼쪽 위 → 오른쪽 위 → 오른쪽 아래 → 왼쪽 아래 */
  quad(tl: V3, tr: V3, br: V3, bl: V3, tile: Tile, o: FaceOpts = {}): this {
    const m = this.stack[this.stack.length - 1]!;
    const w = len(sub(tr, tl));
    const h = len(sub(bl, tl));
    const cell = o.cell ?? 0.45;
    const nx = Math.max(1, Math.ceil(w / cell));
    const ny = Math.max(1, Math.ceil(h / cell));
    const e1 = sub(bl, tl);
    // 세모(위 두 점이 같음)면 아랫변으로 법선을 구한다. 0이면 빛을 못 받아 까맣게 나온다
    const e2 = w > 1e-6 ? sub(tr, tl) : sub(br, bl);
    const n: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const nl = len(n) || 1;
    const o0 = apply(m, [0, 0, 0]);
    const nw = sub(apply(m, [n[0] / nl, n[1] / nl, n[2] / nl]), o0);
    // 면 전체에 한 장일 때는 끝 줄에 반대쪽이 번지지 않게 아주 조금 안쪽만 쓴다
    const pad = o.size || tile.w < 1 || tile.h < 1 ? 0 : 0.004;
    const su = o.size ? w / o.size : 1 - pad * 2;
    const sv = o.size ? h / o.size : 1 - pad * 2;
    const tint = o.tint ?? [1, 1, 1];
    const lerp = (s: number, t: number): V3 => {
      const k = (i: 0 | 1 | 2) => (tl[i] * (1 - s) + tr[i] * s) * (1 - t) + (bl[i] * (1 - s) + br[i] * s) * t;
      return apply(m, [k(0), k(1), k(2)]);
    };
    const push = (i: number, j: number) => {
      const s = i / nx;
      const t = j / ny;
      this.data.push(...lerp(s, t), ...nw, tile.u + (pad + s * su) * tile.w, tile.v + (pad + t * sv) * tile.h, tile.layer, ...tint, o.glow ?? 0, tile.pen ? -tile.pen : (o.gloss ?? 0), 1, 1, 1, 1, 1);
    };
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        push(i, j);
        push(i, j + 1);
        push(i + 1, j);
        push(i + 1, j);
        push(i, j + 1);
        push(i + 1, j + 1);
      }
    return this;
  }

  /** 축에 나란한 상자. 면마다 다른 칸을 쓰거나 null로 뺀다 */
  box(a: V3, b: V3, tiles: BoxTiles, o: FaceOpts = {}): this {
    const [x0, y0, z0] = a;
    const [x1, y1, z1] = b;
    const t = (k: "top" | "bottom" | "front" | "back" | "left" | "right") => (isTile(tiles) ? tiles : tiles[k] === undefined ? tiles.all : tiles[k]);
    const f = (tile: Tile | null | undefined, tl: V3, tr: V3, br: V3, bl: V3) => tile && this.quad(tl, tr, br, bl, tile, o);
    f(t("front"), [x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1]);
    f(t("back"), [x1, y1, z0], [x0, y1, z0], [x0, y0, z0], [x1, y0, z0]);
    f(t("left"), [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [x0, y0, z0]);
    f(t("right"), [x1, y1, z1], [x1, y1, z0], [x1, y0, z0], [x1, y0, z1]);
    f(t("top"), [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]);
    f(t("bottom"), [x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]);
    return this;
  }

  /** 모서리를 깎은 상자 (r은 깎는 폭 m). 깎은 면이 빛을 받아 덩어리가 살아난다 */
  rbox(a: V3, b: V3, r: number, tiles: BoxTiles, o: FaceOpts = {}): this {
    const lo = a;
    const hi = b;
    const k = Math.min(r, ...[0, 1, 2].map((i) => (hi[i]! - lo[i]!) * 0.45));
    const t = (n: "top" | "bottom" | "front" | "back" | "left" | "right") => (isTile(tiles) ? tiles : tiles[n] === undefined ? tiles.all : tiles[n]);
    const edge = isTile(tiles) ? tiles : (tiles.all ?? t("front") ?? t("top"));
    /** 축 ax의 s쪽 면 위의 점. 다른 두 축은 k만큼 안쪽 */
    const p = (ax: number, s: readonly [number, number, number]): V3 => [0, 1, 2].map((i) => (s[i]! > 0 ? hi[i]! - (i === ax ? 0 : k) : lo[i]! + (i === ax ? 0 : k))) as unknown as V3;
    const [x0, y0, z0] = [lo[0] + k, lo[1] + k, lo[2] + k];
    const [x1, y1, z1] = [hi[0] - k, hi[1] - k, hi[2] - k];
    const f = (tile: Tile | null | undefined, tl: V3, tr: V3, br: V3, bl: V3) => tile && this.quad(tl, tr, br, bl, tile, o);
    f(t("front"), [x0, y1, hi[2]], [x1, y1, hi[2]], [x1, y0, hi[2]], [x0, y0, hi[2]]);
    f(t("back"), [x1, y1, lo[2]], [x0, y1, lo[2]], [x0, y0, lo[2]], [x1, y0, lo[2]]);
    f(t("left"), [lo[0], y1, z0], [lo[0], y1, z1], [lo[0], y0, z1], [lo[0], y0, z0]);
    f(t("right"), [hi[0], y1, z1], [hi[0], y1, z0], [hi[0], y0, z0], [hi[0], y0, z1]);
    f(t("top"), [x0, hi[1], z0], [x1, hi[1], z0], [x1, hi[1], z1], [x0, hi[1], z1]);
    f(t("bottom"), [x0, lo[1], z1], [x1, lo[1], z1], [x1, lo[1], z0], [x0, lo[1], z0]);
    if (!edge) return this;
    const strip: Tile = { ...edge, u: edge.u + edge.w * 0.02, v: edge.v + edge.h * 0.02, w: edge.w * 0.06, h: edge.h * 0.06 };
    const eo = { ...o, size: undefined };
    const out = (q: readonly [V3, V3, V3, V3], dir: V3) => {
      const n = [0, 1, 2].map((i) => {
        const [j, l] = [(i + 1) % 3, (i + 2) % 3];
        return (q[3][j]! - q[0][j]!) * (q[2][l]! - q[3][l]!) - (q[3][l]! - q[0][l]!) * (q[2][j]! - q[3][j]!);
      });
      const up = n[0]! * dir[0] + n[1]! * dir[1] + n[2]! * dir[2] >= 0;
      if (up) this.quad(q[0], q[1], q[2], q[3], strip, eo);
      else this.quad(q[1], q[0], q[3], q[2], strip, eo);
    };
    for (const [i, j, l] of [[0, 1, 2], [1, 2, 0], [2, 0, 1]] as const)
      for (const si of [-1, 1])
        for (const sj of [-1, 1]) {
          const at = (sl: number): [number, number, number] => {
            const v: [number, number, number] = [0, 0, 0];
            v[i] = si;
            v[j] = sj;
            v[l] = sl;
            return v;
          };
          const d = at(0);
          out([p(i, at(-1)), p(i, at(1)), p(j, at(1)), p(j, at(-1))], d);
        }
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const v = [sx, sy, sz] as const;
      out([p(1, v), p(1, v), p(0, v), p(2, v)], v);
    }
    return this;
  }

  /** 두 점을 잇는 가늘어지는 대 (팔, 다리, 묶은 머리) */
  limb(a: V3, b: V3, ra: number, rb: number, tile: Tile, o: FaceOpts = {}, n = 6): this {
    const d = sub(b, a);
    const l = len(d) || 1;
    const w: V3 = [d[0] / l, d[1] / l, d[2] / l];
    const up: V3 = Math.abs(w[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const cross = (p: V3, q: V3): V3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    const u0 = cross(up, w);
    const ul = len(u0) || 1;
    const u: V3 = [u0[0] / ul, u0[1] / ul, u0[2] / ul];
    const v = cross(w, u);
    const at = (c: V3, r: number, i: number): V3 => {
      const t = (i / n) * Math.PI * 2;
      const [cs, sn] = [Math.cos(t) * r, Math.sin(t) * r];
      return [c[0] + u[0] * cs + v[0] * sn, c[1] + u[1] * cs + v[1] * sn, c[2] + u[2] * cs + v[2] * sn];
    };
    const f = { ...o, cell: 9 };
    return this.smooth(() => {
    for (let i = 0; i < n; i++) {
      this.quad(at(b, rb, i), at(b, rb, i + 1), at(a, ra, i + 1), at(a, ra, i), tile, f);
      this.quad(b, b, at(b, rb, i + 1), at(b, rb, i), tile, f);
      this.quad(a, a, at(a, ra, i), at(a, ra, i + 1), tile, f);
    }
    });
  }

  /** 늘어진 줄 (전선, 끈). 점들을 차례로 잇는다 */
  cord(pts: readonly V3[], r: number, tile: Tile, o: FaceOpts = {}): this {
    for (let i = 0; i + 1 < pts.length; i++) this.limb(pts[i]!, pts[i + 1]!, r, r, tile, o, 5);
    return this;
  }

  /** 휘는 천 한 장 (이불, 커튼, 종이). f(s,t)가 자리를 준다: s는 왼→오른, t는 위→아래 (보이는 쪽 기준) */
  sheet(nx: number, ny: number, f: (s: number, t: number) => V3, tile: Tile, o: FaceOpts & { repeat?: readonly [number, number] } = {}): this {
    const [ru, rv] = o.repeat ?? [1, 1];
    return this.smooth(() => {
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const [s0, s1, t0, t1] = [i / nx, (i + 1) / nx, j / ny, (j + 1) / ny];
        const part: Tile = { ...tile, u: tile.u + s0 * ru * tile.w, v: tile.v + t0 * rv * tile.h, w: (tile.w * ru) / nx, h: (tile.h * rv) / ny };
        this.quad(f(s0, t0), f(s1, t0), f(s1, t1), f(s0, t1), part, { ...o, size: undefined, cell: 9 });
      }
    }, 80);
  }

  /** 여러 모로 깎은 기둥 (컵, 전등, 손잡이). r0은 아래, r1은 위 반지름 */
  cylinder(cx: number, y0: number, cz: number, r0: number, r1: number, h: number, side: Tile, cap: Tile | null, o: FaceOpts = {}, n = 8): this {
    const p = (i: number, r: number, y: number): V3 => [cx + Math.cos((i / n) * Math.PI * 2) * r, y, cz + Math.sin((i / n) * Math.PI * 2) * r];
    return this.smooth(() => {
    for (let i = 0; i < n; i++) {
      const s: Tile = { layer: side.layer, u: side.u + (side.w * i) / n, v: side.v, w: side.w / n, h: side.h };
      this.quad(p(i + 1, r1, y0 + h), p(i, r1, y0 + h), p(i, r0, y0), p(i + 1, r0, y0), s, o);
      if (cap) this.quad([cx, y0 + h, cz], [cx, y0 + h, cz], p(i, r1, y0 + h), p(i + 1, r1, y0 + h), cap, { ...o, cell: 9 });
    }
    });
  }
}

// ---------------------------------------------------------------- 재질

/** 재질 한 장의 크기 (모든 장이 같다). 작게 칠한 그림은 부드럽게 늘려 담는다 */
export const TILE_PX = 256;

export type Paint = (c: CanvasRenderingContext2D, w: number, h: number) => void;

/** 재질 묶음. 칸 이름은 장면이 갖고, 여기서는 장 번호만 준다 */
export class Atlas {
  /** 캔버스를 쓸 수 있는지 보는 용도 */
  readonly canvas: HTMLCanvasElement;
  readonly layers: HTMLCanvasElement[] = [];
  /** 다시 칠한 장 (엔진이 가져가 GPU에 올린다) */
  dirty = new Set<number>();
  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.width = this.canvas.height = 1;
  }
  add(w: number, h: number, paint: Paint): Tile {
    const tile: Tile = { layer: this.layers.length, u: 0, v: 0, w: 1, h: 1 };
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    this.layers.push(cv);
    this.repaint(tile, paint);
    return tile;
  }
  repaint(tile: Tile, paint: Paint): void {
    const cv = this.layers[tile.layer];
    const c = cv?.getContext("2d", { willReadFrequently: true });
    if (!cv || !c) return;
    c.save();
    c.clearRect(0, 0, cv.width, cv.height);
    c.imageSmoothingEnabled = false;
    paint(c, cv.width, cv.height);
    c.restore();
    this.dirty.add(tile.layer);
  }
}

/** 같은 씨앗이면 늘 같은 난수 (텍스처가 켤 때마다 바뀌지 않게) */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- 셰이더

export const MAX_LIGHTS = 5;

const VERT = `#version 300 es
layout(location=0) in vec3 aPos;layout(location=1) in vec3 aNrm;layout(location=2) in vec3 aUv;
layout(location=3) in vec4 aCol;layout(location=4) in vec2 aMat;layout(location=5) in vec4 aVis;
uniform mat4 uVP;uniform mat4 uModel;
out vec3 vPos;out vec3 vNrm;out vec3 vUv;out vec4 vCol;out vec2 vMat;out vec4 vVis;out float vDepth;out vec3 vObj;
void main(){
  vObj=aPos;
  vec4 w=uModel*vec4(aPos,1.);vPos=w.xyz;vNrm=mat3(uModel)*aNrm;vUv=aUv;vCol=aCol;vMat=aMat;vVis=aVis;
  gl_Position=uVP*w;vDepth=gl_Position.w;
}`;

const FRAG = `#version 300 es
precision highp float;precision highp sampler2DArray;
in vec3 vPos;in vec3 vNrm;in vec3 vUv;in vec4 vCol;in vec2 vMat;in vec4 vVis;in float vDepth;in vec3 vObj;
uniform sampler2DArray uTex;uniform vec3 uEye;uniform vec3 uAmb;uniform vec3 uGlow;uniform vec3 uFogC;uniform vec2 uFogR;
uniform vec3 uLp[${MAX_LIGHTS}];uniform vec3 uLc[${MAX_LIGHTS}];uniform float uLr[${MAX_LIGHTS}];
layout(location=0) out vec4 o;layout(location=1) out vec4 oGeo;
${PEN_GLSL}
void main(){
  vec4 t=texture(uTex,vec3(vUv.xy,floor(vUv.z+.5)));
  if(t.a<.5)discard;
  vec3 n=normalize(vNrm);vec3 e=normalize(uEye-vPos);
  float ao=vMat.y;
  // 바닥 쪽보다 천장 쪽 환경광이 조금 밝다
  vec3 l=uAmb*ao*(.86+.14*n.y);vec3 sp=vec3(0.);
  float vis[${MAX_LIGHTS}]=float[${MAX_LIGHTS}](vVis.x,vVis.y,vVis.z,vVis.w,1.);
  for(int i=0;i<${MAX_LIGHTS};i++){
    vec3 d=uLp[i]-vPos;float r=length(d);d/=max(r,.01);float k=r/uLr[i];
    float f=vis[i]/(1.+3.*k*k);
    // 그늘진 뒷면에도 되비친 빛이 조금 남는다
    l+=uLc[i]*f*(.14*ao+.86*max(0.,dot(n,d)));
    if(vMat.x>0.){float h=max(0.,dot(n,normalize(d+e)));sp+=uLc[i]*f*vMat.x*(pow(h,70.)*.9+pow(h,12.)*.1);}
  }
  vec3 c=t.rgb*vCol.rgb*mix(l,uGlow,vCol.a)+sp*(1.-vCol.a);
  float mark=vCol.a;
  if(vMat.x<-.5){c=penPerson(t.rgb*vCol.rgb,l,n,e);mark=PEN_MARK;}
  c=mix(c,uFogC,clamp((vDepth-uFogR.x)/(uFogR.y-uFogR.x),0.,1.));
  // 1보다 밝은 값까지 8비트에 담는다 (후처리에서 푼다)
  o=vec4(sqrt(clamp(c,0.,3.)/3.),1.);
  oGeo=vec4(n*.5+.5,mark);
}`;

const QUAD = `#version 300 es
out vec2 v;void main(){v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(v*2.-1.,0.,1.);}`;

/** 밝은 곳만 남겨 번지게 한다. dir이 0이면 첫 단계 (골라내기) */
const BLUR = `#version 300 es
precision highp float;in vec2 v;uniform sampler2D uSrc;uniform vec2 uDir;uniform float uPick;out vec4 o;
void main(){
  vec3 s=vec3(0.);float ws=0.;
  for(int i=-6;i<=6;i++){float w=exp(-float(i*i)/14.);vec3 c=texture(uSrc,v+uDir*float(i)).rgb;
    if(uPick>0.){c=c*c*3.;float m=max(c.r,max(c.g,c.b));c*=smoothstep(.62,1.25,m);c=sqrt(clamp(c,0.,3.)/3.);}
    s+=c*w;ws+=w;}
  o=vec4(s/ws,1.);
}`;

/** 펜선: 밝기 그림 위에 윤곽과 빗금을 긋는다 (ink.ts). 결과는 같은 방식으로 담아 비디오 단계로 넘긴다 */
const INK = `#version 300 es
precision highp float;in vec2 v;uniform sampler2D uSrc;uniform sampler2D uGeo;uniform highp sampler2D uDepth;
uniform mat4 uInvVP;uniform vec3 uEye;uniform vec2 uPx;uniform float uTime;uniform float uInk;out vec4 o;
vec3 get(vec2 p){vec3 c=texture(uSrc,p).rgb;return c*c*3.;}
vec3 worldAt(vec2 p){vec4 q=uInvVP*vec4(vec3(p,texture(uDepth,p).r)*2.-1.,1.);return q.xyz/q.w;}
${INK_GLSL}
void main(){vec3 c=inkPass(get(v),v,uInk);o=vec4(sqrt(clamp(c,0.,3.)/3.),1.);}`;

/** 캠코더와 테이프: 색은 가로로 번지고 밝기는 또렷하다. 어두운 곳은 푸르게, 밝은 곳은 누렇게 */
const VIDEO = `#version 300 es
precision highp float;in vec2 v;uniform sampler2D uSrc;uniform sampler2D uBloom;uniform vec2 uPx;uniform float uTime;out vec4 o;
vec3 get(vec2 p){vec3 c=texture(uSrc,p).rgb;return c*c*3.;}
float h(vec2 p){p=fract(p*vec2(443.897,441.423));p+=dot(p,p.yx+19.19);return fract((p.x+p.y)*p.x);}
const vec3 Y=vec3(.299,.587,.114);
void main(){
  vec2 p=v;
  vec3 c=get(p);
  // 색차만 가로로 흐린다 (VHS 색 대역이 좁다)
  vec3 wide=vec3(0.);float ws=0.;
  for(int i=-4;i<=5;i++){float w=1.-abs(float(i)-.5)/6.;wide+=get(p+vec2(float(i)*1.5,0.)*uPx)*w;ws+=w;}
  wide/=ws;
  float y=dot(c,Y);
  // 밝기는 이웃보다 살짝 또렷하게 (캠코더 윤곽 보정)
  float yb=dot(get(p-vec2(1.3,0.)*uPx)+get(p+vec2(1.3,0.)*uPx),Y)*.5;
  y=max(0.,y+(y-yb)*.55);
  c=max(vec3(0.),y+(wide-dot(wide,Y))*1.08);
  vec3 b=texture(uBloom,p).rgb;c+=b*b*3.*.55;
  // 톤: 밝은 곳은 눕히고 검정은 조금 띄운다
  c=c*1.12;c=(c*(1.+c*.12))/(1.+c*.52);
  float l=dot(c,Y);
  c+=mix(vec3(-.006,.004,.016),vec3(.016,.006,-.014),smoothstep(.05,.6,l));
  vec2 d=v-.5;c*=1.-dot(d,d)*.7;
  float g=h(floor(v/uPx/vec2(1.6,1.))+floor(uTime*18.)*13.7)-.5;
  c+=g*(.045-.02*l);
  o=vec4(clamp(c,0.,1.)*.985+.012,1.);
}`;

export interface Scene {
  camera: Camera;
  /** 최대 MAX_LIGHTS개. 남으면 잘린다. 앞의 네 개는 구워 둔 가림(bake.ts)과 순서가 같아야 한다 */
  lights: readonly Light[];
  ambient: V3;
  fog: { color: V3; near: number; far: number };
  /** 스스로 빛나는 면에 곱하는 색 (정전이면 어둡게). 기본 흰색 */
  glow?: V3;
  /** 펜선이 덮는 정도 0~1 (ink.ts). 밤이 갈수록 짙어진다 */
  ink?: number;
  time: number;
}
export interface Mesh {
  readonly vao: WebGLVertexArrayObject;
  readonly buffer: WebGLBuffer;
  readonly count: number;
}
export interface Engine {
  mesh(b: MeshBuilder): Mesh;
  /** 이미 올린 덩어리를 고쳐 올린다 (꼭짓점 수가 같을 때만: 나중에 구운 그림자를 얹을 때) */
  update(m: Mesh, b: MeshBuilder): void;
  free(m: Mesh): void;
  /** 안쪽 해상도를 정한다 (세로 LINES줄 기준) */
  resize(cssW: number, cssH: number): void;
  draw(scene: Scene, items: readonly { mesh: Mesh; model?: Mat4 }[]): void;
  dispose(): void;
  /** 느린 기계라 가볍게 그리는 중 */
  readonly light: boolean;
}

/** 세로 줄 수. 느린 기계에서는 LINES_LOW로 내려간다 */
export const LINES = 540;
export const LINES_LOW = 300;
/** 화면 비율에 맞춘 안쪽 해상도 */
export function innerSize(cssW: number, cssH: number, lines = LINES): [number, number] {
  if (!(cssW > 0 && cssH > 0)) return [Math.round((lines * 4) / 3), lines];
  const h = Math.min(lines, Math.max(240, Math.round(cssH)));
  return [Math.max(240, Math.min(Math.round(h * 2.4), Math.round((cssW / cssH) * h))), h];
}

/** 그래픽 장치 없이 CPU로 그리는 브라우저인가. 처음부터 가볍게 그린다 */
function software(gl: WebGL2RenderingContext): boolean {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}
/** 한 번 느리다고 판단한 기계에서는 다음 장면도 가벼운 쪽으로 시작한다 */
let slowMachine = false;

/** WebGL2를 못 쓰면 null. 그러면 부르는 쪽은 장면 없이 간다 */
export function createEngine(canvas: HTMLCanvasElement, atlas: Atlas): Engine | null {
  const gl = canvas.getContext?.("webgl2", { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: false });
  if (!gl) return null;
  const program = (vs: string, fs: string) => {
    const prog = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error(gl.getShaderInfoLog(sh));
      gl.attachShader(prog, sh);
      gl.deleteShader(sh);
    }
    gl.linkProgram(prog);
    return gl.getProgramParameter(prog, gl.LINK_STATUS) ? prog : null;
  };
  const main = program(VERT, FRAG);
  const blur = program(QUAD, BLUR);
  const inked = program(QUAD, INK);
  const video = program(QUAD, VIDEO);
  if (!main || !blur || !inked || !video) return null;
  const at = (p: WebGLProgram, ...names: string[]) => names.map((n) => gl.getUniformLocation(p, n));
  const [uVP, uModel, uEye, uAmb, uGlow, uFogC, uFogR, uLp, uLc, uLr] = at(main, "uVP", "uModel", "uEye", "uAmb", "uGlow", "uFogC", "uFogR", "uLp", "uLc", "uLr");
  const [uSrc, uDir, uPick] = at(blur, "uSrc", "uDir", "uPick");
  const [iSrc, iGeo, iDepth, iInv, iEye, iPx, iTime, iInk] = at(inked, "uSrc", "uGeo", "uDepth", "uInvVP", "uEye", "uPx", "uTime", "uInk");
  const [vSrc, vBloom, vPx, vTime] = at(video, "uSrc", "uBloom", "uPx", "uTime");
  const empty = gl.createVertexArray();

  // 재질: 같은 크기 여러 장. 밉맵과 비등방 거르기로 멀리서도 자글거리지 않는다
  const tex = gl.createTexture();
  const shelf = document.createElement("canvas");
  shelf.width = shelf.height = TILE_PX;
  const depth = Math.max(1, atlas.layers.length);
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(TILE_PX) + 1, gl.RGBA8, TILE_PX, TILE_PX, depth);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  const upload = () => {
    if (!atlas.dirty.size) return;
    const c = shelf.getContext("2d")!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    for (const i of atlas.dirty) {
      const src = atlas.layers[i];
      if (!src || i >= depth) continue;
      c.clearRect(0, 0, TILE_PX, TILE_PX);
      c.imageSmoothingEnabled = true;
      c.imageSmoothingQuality = "high";
      c.drawImage(src, 0, 0, TILE_PX, TILE_PX);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, TILE_PX, TILE_PX, 1, gl.RGBA, gl.UNSIGNED_BYTE, shelf);
    }
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    atlas.dirty.clear();
  };
  for (let i = 0; i < depth; i++) atlas.dirty.add(i);

  // 그림판: 계단 없는 장면(MSAA) → 한 장으로 → 번짐 두 장
  interface Target {
    fb: WebGLFramebuffer;
    tex: WebGLTexture;
    w: number;
    h: number;
  }
  let W = 0;
  let H = 0;
  let lines: number = slowMachine || software(gl) ? LINES_LOW : LINES;
  let css: [number, number] = [0, 0];
  let ms: { fb: WebGLFramebuffer; color: WebGLRenderbuffer; geo: WebGLRenderbuffer; depth: WebGLRenderbuffer } | null = null;
  let flat: Target | null = null;
  /** 법선(+빛남)과 깊이. 펜선이 읽는다 */
  let geo: Target | null = null;
  let deep: WebGLTexture | null = null;
  let drawn: Target | null = null;
  let soft: [Target, Target] | null = null;
  const target = (w: number, h: number): Target => {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, val);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { fb, tex: t, w, h };
  };
  const drop = () => {
    if (ms) {
      gl.deleteFramebuffer(ms.fb);
      gl.deleteRenderbuffer(ms.color);
      gl.deleteRenderbuffer(ms.geo);
      gl.deleteRenderbuffer(ms.depth);
    }
    if (deep) gl.deleteTexture(deep);
    deep = null;
    for (const t of [flat, geo, drawn, ...(soft ?? [])]) if (t) {
      gl.deleteFramebuffer(t.fb);
      gl.deleteTexture(t.tex);
    }
    ms = flat = geo = drawn = soft = null;
  };
  const size = () => {
    const [w, h] = innerSize(css[0], css[1], lines);
    if (w === W && h === H && ms) return;
    drop();
    [W, H] = [w, h];
    canvas.width = w;
    canvas.height = h;
    const samples = lines === LINES ? Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number) : 0;
    const rb = (format: number) => {
      const r = gl.createRenderbuffer()!;
      gl.bindRenderbuffer(gl.RENDERBUFFER, r);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
      return r;
    };
    ms = { color: rb(gl.RGBA8), geo: rb(gl.RGBA8), depth: rb(gl.DEPTH_COMPONENT24), fb: gl.createFramebuffer()! };
    gl.bindFramebuffer(gl.FRAMEBUFFER, ms.fb);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, ms.color);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.RENDERBUFFER, ms.geo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, ms.depth);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    geo = target(w, h);
    drawn = target(w, h);
    flat = target(w, h);
    deep = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, deep);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, deep, 0); // flat에 붙인다
    const [bw, bh] = [Math.max(1, w >> 2), Math.max(1, h >> 2)];
    soft = [target(bw, bh), target(bw, bh)];
  };

  const I = identity();
  let slow = 0;
  let frames = 0;
  const probe = new Uint8Array(4);
  const pass = (to: Target | null, from: WebGLTexture, unit = 0) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.fb ?? null);
    gl.viewport(0, 0, to?.w ?? W, to?.h ?? H);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, from);
  };
  return {
    get light() {
      return lines === LINES_LOW;
    },
    mesh(b) {
      const vao = gl.createVertexArray()!;
      const buffer = gl.createBuffer()!;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(b.data), gl.STATIC_DRAW);
      ([[3, 0], [3, 3], [3, 6], [4, 9], [2, 13], [4, VIS]] as const).forEach(([n, off], loc) => {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, n, gl.FLOAT, false, STRIDE * 4, off * 4);
      });
      gl.bindVertexArray(null);
      return { vao, buffer, count: b.data.length / STRIDE };
    },
    update(m, b) {
      if (b.data.length / STRIDE !== m.count) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, m.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(b.data));
    },
    free(m) {
      gl.deleteVertexArray(m.vao);
      gl.deleteBuffer(m.buffer);
    },
    resize(w, h) {
      css = [w, h];
      size();
    },
    draw(s, items) {
      const t0 = performance.now();
      size();
      if (!ms || !flat || !geo || !drawn || !deep || !soft) return;
      gl.activeTexture(gl.TEXTURE0);
      upload();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, ms.fb);
      gl.viewport(0, 0, W, H);
      const [fr, fg, fb] = s.fog.color;
      const enc = (v: number) => Math.sqrt(Math.min(3, Math.max(0, v)) / 3);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.clearBufferfv(gl.COLOR, 0, [enc(fr), enc(fg), enc(fb), 1]);
      gl.clearBufferfv(gl.COLOR, 1, [0.5, 0.5, 0.5, 0]);
      gl.clearBufferfv(gl.DEPTH, 0, [1]);
      gl.useProgram(main);
      const vp = viewProjection(s.camera, W / H);
      gl.uniformMatrix4fv(uVP!, false, vp);
      gl.uniform3f(uEye!, ...s.camera.pos);
      gl.uniform3f(uAmb!, ...s.ambient);
      gl.uniform3f(uGlow!, ...(s.glow ?? [1, 1, 1]));
      gl.uniform3f(uFogC!, fr, fg, fb);
      gl.uniform2f(uFogR!, s.fog.near, s.fog.far);
      const lp = new Float32Array(MAX_LIGHTS * 3);
      const lc = new Float32Array(MAX_LIGHTS * 3);
      const lr = new Float32Array(MAX_LIGHTS).fill(1);
      s.lights.slice(0, MAX_LIGHTS).forEach((l, i) => {
        lp.set(l.pos, i * 3);
        lc.set(l.color, i * 3);
        lr[i] = l.radius;
      });
      gl.uniform3fv(uLp!, lp);
      gl.uniform3fv(uLc!, lc);
      gl.uniform1fv(uLr!, lr);
      for (const it of items) {
        gl.uniformMatrix4fv(uModel!, false, it.model ?? I);
        gl.bindVertexArray(it.mesh.vao);
        gl.drawArrays(gl.TRIANGLES, 0, it.mesh.count);
      }
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, ms.fb);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, flat.fb);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, geo.fb);
      gl.readBuffer(gl.COLOR_ATTACHMENT1);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      // 펜선, 번짐, 비디오
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(empty);
      gl.useProgram(inked);
      pass(drawn, deep, 2);
      pass(drawn, geo.tex, 1);
      pass(drawn, flat.tex, 0);
      gl.uniform1i(iSrc!, 0);
      gl.uniform1i(iGeo!, 1);
      gl.uniform1i(iDepth!, 2);
      gl.uniformMatrix4fv(iInv!, false, invert(vp));
      gl.uniform3f(iEye!, ...s.camera.pos);
      gl.uniform2f(iPx!, 1 / W, 1 / H);
      gl.uniform1f(iTime!, s.time);
      gl.uniform1f(iInk!, Math.min(1, Math.max(0, s.ink ?? 0.35)));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.useProgram(blur);
      gl.uniform1i(uSrc!, 0);
      const step = (to: Target, from: WebGLTexture, dx: number, dy: number, pick: number) => {
        pass(to, from);
        gl.uniform2f(uDir!, dx, dy);
        gl.uniform1f(uPick!, pick);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      const [a, b] = soft;
      step(a, drawn.tex, 1.4 / a.w, 0, 1);
      step(b, a.tex, 0, 1.4 / a.h, 0);
      step(a, b.tex, 2.6 / a.w, 0, 0);
      step(b, a.tex, 0, 2.6 / a.h, 0);
      gl.useProgram(video);
      pass(null, b.tex, 1);
      pass(null, drawn.tex, 0);
      gl.uniform1i(vSrc!, 0);
      gl.uniform1i(vBloom!, 1);
      gl.uniform2f(vPx!, 1 / W, 1 / H);
      gl.uniform1f(vTime!, s.time);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.activeTexture(gl.TEXTURE0);
      // 가끔 한 점을 읽어 정말 다 그려질 때까지 걸린 시간을 잰다. 느린 기계면 한 단계씩 가볍게
      // 첫 장은 셰이더를 엮느라 늘 느리다. 둘째 장부터 바로 재서, 느린 기계가 오래 버벅이지 않게 한다
      if (++frames > 1 && (frames <= 4 || frames % 12 === 0) && lines !== LINES_LOW) {
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, probe);
        slow = performance.now() - t0 > 40 ? slow + 1 : 0;
        if (slow >= 2) {
          lines = LINES_LOW;
          slowMachine = true;
        }
      }
    },
    // 컨텍스트를 강제로 버리지 않는다: 같은 캔버스를 StrictMode가 다시 쓴다
    dispose() {
      drop();
      for (const p of [main, blur, inked, video]) gl.deleteProgram(p);
      gl.deleteTexture(tex);
      gl.deleteVertexArray(empty);
    },
  };
}

// ---------------------------------------------------------------- 고르기·부딪히기 (순수 함수)

export interface Aabb {
  min: V3;
  max: V3;
}

/** 광선이 상자에 닿는 거리. 안 닿으면 null */
export function rayBox(o: V3, d: V3, b: Aabb): number | null {
  let t0 = 0;
  let t1 = Infinity;
  for (const i of [0, 1, 2] as const) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < b.min[i] || o[i] > b.max[i]) return null;
      continue;
    }
    const a = (b.min[i] - o[i]) / d[i];
    const c = (b.max[i] - o[i]) / d[i];
    t0 = Math.max(t0, Math.min(a, c));
    t1 = Math.min(t1, Math.max(a, c));
  }
  return t0 <= t1 ? t0 : null;
}

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** 걷기: 축마다 따로 움직여 벽을 타고 미끄러진다. bounds 안에서, solids 밖에서 */
export function slide(x: number, z: number, dx: number, dz: number, bounds: Rect, solids: readonly Rect[], r = 0.18): [number, number] {
  const free = (px: number, pz: number) =>
    px >= bounds.x0 + r && px <= bounds.x1 - r && pz >= bounds.z0 + r && pz <= bounds.z1 - r &&
    !solids.some((s) => px > s.x0 - r && px < s.x1 + r && pz > s.z0 - r && pz < s.z1 + r);
  const nx = free(x + dx, z) ? x + dx : x;
  const nz = free(nx, z + dz) ? z + dz : z;
  return [nx, nz];
}
