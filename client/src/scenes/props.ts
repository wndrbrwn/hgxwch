// 1999년 PC방과 골목의 물건들. 상자 하나로 때우지 않고 실제 구조대로 만든다: 테두리, 다리, 전선, 때 묻는 자리.
// 자리 좌표(people.ts와 같다): 의자 가운데가 원점, -z가 모니터 쪽, 책상 위 y 0.73.
import { type FaceOpts, type MeshBuilder, type Tile, type V3 } from "../room3d/engine";
import { loft, tube } from "./people";

/** 모서리를 깎은 상자. 위아래와 네 귀퉁이가 둥글다 */
export function rbox(b: MeshBuilder, lo: V3, hi: V3, r: number, tile: Tile, o: FaceOpts = {}): void {
  const [x0, y0, z0] = lo;
  const [x1, y1, z1] = hi;
  const k = Math.min(r, (x1 - x0) / 2.01, (y1 - y0) / 2.01, (z1 - z0) / 2.01);
  // 위에서 본 팔각형 (반시계 → loft와 같은 방향)
  const ring = (y: number, d: number): V3[] => {
    const [a, c, e, f] = [x0 + d, x1 - d, z0 + d, z1 - d];
    const q = Math.max(0.0005, k - d);
    return [[c, y, e + q], [c, y, f - q], [c - q, y, f], [a + q, y, f], [a, y, f - q], [a, y, e + q], [a + q, y, e], [c - q, y, e]];
  };
  const rings = [ring(y0, k), ring(y0 + k, 0), ring(y1 - k, 0), ring(y1, k)];
  const opt = { cell: 9, ...o };
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 8; i++) {
      const n = (i + 1) % 8;
      b.quad(rings[j + 1]![n]!, rings[j + 1]![i]!, rings[j]![i]!, rings[j]![n]!, tile, opt);
    }
  b.quad([x0 + k, y1, z0 + k], [x1 - k, y1, z0 + k], [x1 - k, y1, z1 - k], [x0 + k, y1, z1 - k], tile, opt);
  b.quad([x0 + k, y0, z1 - k], [x1 - k, y0, z1 - k], [x1 - k, y0, z0 + k], [x0 + k, y0, z0 + k], tile, opt);
}

export interface PropTiles {
  plastic: Tile;
  dark: Tile;
  metal: Tile;
  wood: Tile;
  cloth: Tile;
  keys: Tile;
  red: Tile;
  white: Tile;
  led: Tile;
}

/** 늘어진 전선. 가운데가 sag만큼 처진다 */
export function cable(b: MeshBuilder, from: V3, to: V3, sag: number, tile: Tile, r = 0.006): void {
  const n = 7;
  const at = (i: number): V3 => {
    const t = i / n;
    return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t - Math.sin(t * Math.PI) * sag, from[2] + (to[2] - from[2]) * t];
  };
  for (let i = 0; i < n; i++) tube(b, at(i), at(i + 1), r, r, tile, {}, 4);
}

/**
 * 배불뚝이 모니터. 화면은 가운데가 앞으로 볼록하고 테두리보다 안쪽에 들어가 있다. 앞면 z = -0.66.
 * tilt는 화면 받침에서 좌우로 돌린 정도(m)
 */
export function crt(b: MeshBuilder, t: PropTiles, screen: Tile, glow: number, seed: number): void {
  const y0 = 0.795;
  const F = -0.655;
  // 받침: 원판과 목
  loft(b, [[0.73, 0.13, 0.115, -0.8], [0.745, 0.135, 0.12, -0.8], [0.757, 0.07, 0.065, -0.8], [y0, 0.09, 0.08, -0.8]], t.plastic, {}, 12);
  // 앞 틀 네 토막 (화면이 안쪽으로 들어가 보인다)
  rbox(b, [-0.235, 1.165, F - 0.055], [0.235, 1.212, F], 0.012, t.plastic);
  rbox(b, [-0.235, y0, F - 0.055], [0.235, y0 + 0.062, F], 0.012, t.plastic);
  rbox(b, [-0.235, y0 + 0.02, F - 0.055], [-0.196, 1.19, F], 0.012, t.plastic);
  rbox(b, [0.196, y0 + 0.02, F - 0.055], [0.235, 1.19, F], 0.012, t.plastic);
  // 몸통과 뒤로 좁아지는 꽁무니
  const back = (z: number, w: number, lo: number, hi: number): V3[] => [[-w, hi, z], [w, hi, z], [w, lo, z], [-w, lo, z]];
  const secs = [back(F - 0.05, 0.226, y0 + 0.008, 1.204), back(F - 0.2, 0.222, y0 + 0.012, 1.196), back(F - 0.33, 0.15, y0 + 0.05, 1.12), back(F - 0.42, 0.13, y0 + 0.07, 1.08)];
  for (let i = 0; i + 1 < secs.length; i++)
    for (let e = 0; e < 4; e++) {
      const n = (e + 1) % 4;
      b.quad(secs[i + 1]![e]!, secs[i + 1]![n]!, secs[i]![n]!, secs[i]![e]!, t.plastic, { cell: 0.2 });
    }
  const end = secs[3]!;
  b.quad(end[1]!, end[0]!, end[3]!, end[2]!, t.plastic);
  // 통풍구
  for (let i = 0; i < 6; i++) b.box([-0.12, 1.198, F - 0.1 - i * 0.017], [0.12, 1.205, F - 0.092 - i * 0.017], t.dark);
  // 볼록한 화면
  const [sx, s0, s1] = [0.198, y0 + 0.058, 1.168];
  const N = 6;
  const p = (i: number, j: number): V3 => {
    const u = (i / N) * 2 - 1;
    const v = (j / N) * 2 - 1;
    return [u * sx, s1 + ((s0 - s1) * j) / N, F - 0.03 + 0.02 * (1 - u * u * 0.55) * (1 - v * v * 0.55)];
  };
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const cut: Tile = { ...screen, u: screen.u + (screen.w * i) / N, v: screen.v + (screen.h * j) / N, w: screen.w / N, h: screen.h / N };
      b.quad(p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1), cut, { cell: 9, glow });
    }
  // 단추 줄과 불 들어온 전원등
  for (let i = 0; i < 4; i++) b.box([-0.03 + i * 0.026, y0 + 0.018, F], [-0.014 + i * 0.026, y0 + 0.028, F + 0.004], t.dark);
  b.box([0.17, y0 + 0.018, F], [0.182, y0 + 0.027, F + 0.004], glow > 0 ? t.led : t.dark, { glow: glow > 0 ? 1 : 0 });
  if (seed % 3 === 0) b.quad([-0.19, 1.2, F + 0.001], [-0.12, 1.2, F + 0.001], [-0.12, 1.172, F + 0.001], [-0.19, 1.172, F + 0.001], t.white); // 붙여 둔 쪽지
}

export function keyboard(b: MeshBuilder, t: PropTiles, x = 0, z = -0.52): void {
  // 뒤가 높은 쐐기
  const p = (sx: number, y: number, sz: number): V3 => [x + sx * 0.225, y, z + sz * 0.08];
  b.quad(p(-1, 0.768, -1), p(1, 0.768, -1), p(1, 0.747, 1), p(-1, 0.747, 1), t.keys, { cell: 9 });
  b.quad(p(-1, 0.747, 1), p(1, 0.747, 1), p(1, 0.73, 1), p(-1, 0.73, 1), t.plastic, { cell: 9 });
  b.quad(p(1, 0.768, -1), p(-1, 0.768, -1), p(-1, 0.73, -1), p(1, 0.73, -1), t.plastic, { cell: 9 });
  b.quad(p(1, 0.747, 1), p(1, 0.768, -1), p(1, 0.73, -1), p(1, 0.73, 1), t.plastic, { cell: 9 });
  b.quad(p(-1, 0.768, -1), p(-1, 0.747, 1), p(-1, 0.73, 1), p(-1, 0.73, -1), t.plastic, { cell: 9 });
  cable(b, [x + 0.08, 0.75, z - 0.08], [0.05, 0.74, -0.86], 0.004, t.dark, 0.004);
}

export function mouse(b: MeshBuilder, t: PropTiles): void {
  rbox(b, [0.27, 0.73, -0.64], [0.47, 0.736, -0.46], 0.002, t.cloth); // 깔개
  loft(b, [[0.736, 0.028, 0.05, -0.55, 0.37], [0.752, 0.03, 0.052, -0.55, 0.37], [0.766, 0.022, 0.04, -0.545, 0.37], [0.772, 0.008, 0.018, -0.54, 0.37]], t.plastic, {}, 10);
  cable(b, [0.37, 0.75, -0.6], [0.16, 0.74, -0.9], 0.006, t.dark, 0.003);
}

/** 책상: 상판, 옆판, 가로대, 아래 본체(플로피 두 칸, 전원등), 뒤로 떨어지는 전선 */
export function desk(b: MeshBuilder, t: PropTiles, seed: number): void {
  rbox(b, [-0.93, 0.695, -1.16], [0.93, 0.73, -0.4], 0.008, t.wood, { size: 0.8, cell: 0.6 });
  for (const x of [-0.9, 0.87]) b.box([x, 0, -1.12], [x + 0.03, 0.695, -0.46], t.wood, { size: 0.8 });
  b.box([-0.87, 0.52, -1.12], [0.87, 0.695, -1.1], t.wood, { size: 0.8 });
  const x = -0.74;
  rbox(b, [x, 0.03, -1.02], [x + 0.19, 0.45, -0.58], 0.008, t.plastic);
  b.box([x + 0.02, 0.36, -0.58], [x + 0.17, 0.4, -0.574], t.dark);
  b.box([x + 0.03, 0.31, -0.58], [x + 0.16, 0.335, -0.574], t.dark);
  b.box([x + 0.07, 0.2, -0.58], [x + 0.12, 0.23, -0.572], t.metal);
  b.box([x + 0.14, 0.22, -0.58], [x + 0.15, 0.23, -0.572], t.led, { glow: 1 });
  cable(b, [0.1, 0.71, -1.08], [x + 0.1, 0.3, -1.04], 0.16 + (seed % 3) * 0.05, t.dark);
  cable(b, [0.2, 0.71, -1.08], [0.85, 0.12, -1.09], 0.12, t.dark);
  cable(b, [x + 0.05, 0.2, -1.03], [-0.85, 0.02, -1.0], 0.02, t.dark, 0.008);
}

/** 사무용 의자: 다섯 발, 바퀴, 기둥, 앞이 둥근 방석, 휜 등받이 */
export function chair(b: MeshBuilder, t: PropTiles): void {
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const e: V3 = [Math.sin(a) * 0.25, 0.06, Math.cos(a) * 0.25];
    tube(b, [0, 0.1, 0], e, 0.022, 0.014, t.dark, {}, 5);
    loft(b, [[0, 0.018, 0.026, e[2], e[0]], [0.025, 0.026, 0.03, e[2], e[0]], [0.052, 0.014, 0.016, e[2], e[0]]], t.dark, {}, 7);
  }
  tube(b, [0, 0.08, 0], [0, 0.4, 0], 0.024, 0.017, t.metal, {}, 7);
  loft(b, [[0.39, 0.17, 0.17, 0.0], [0.405, 0.225, 0.22, -0.005], [0.435, 0.235, 0.232, -0.01], [0.458, 0.2, 0.2, -0.005]], t.cloth, {}, 14);
  tube(b, [0, 0.4, 0.12], [0, 0.45, 0.235], 0.014, 0.014, t.dark, {}, 5);
  tube(b, [0, 0.45, 0.235], [0, 0.58, 0.222], 0.014, 0.012, t.dark, {}, 5);
  // 휜 등받이
  const H: readonly [number, number][] = [[0.52, 0.12], [0.55, 0.17], [0.63, 0.185], [0.71, 0.175], [0.75, 0.13]];
  const at = (k: number, i: number, off: number): V3 => {
    const [y, w] = H[k]!;
    const u = (i / 6) * 2 - 1;
    return [u * w, y, 0.215 - u * u * 0.035 + off];
  };
  for (let k = 0; k + 1 < H.length; k++)
    for (let i = 0; i < 6; i++) {
      b.quad(at(k + 1, i, 0.018), at(k + 1, i + 1, 0.018), at(k, i + 1, 0.018), at(k, i, 0.018), t.cloth, { cell: 9 });
      b.quad(at(k + 1, i + 1, -0.012), at(k + 1, i, -0.012), at(k, i, -0.012), at(k, i + 1, -0.012), t.cloth, { cell: 9 });
    }
}

export function ashtray(b: MeshBuilder, t: PropTiles, x: number, z: number, y = 0.73): void {
  loft(b, [[y, 0.035, 0.035, z, x], [y + 0.022, 0.052, 0.052, z, x], [y + 0.022, 0.04, 0.04, z, x], [y + 0.008, 0.032, 0.032, z, x]], t.metal, {}, 10);
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7 + x * 9;
    tube(b, [x + Math.cos(a) * 0.012, y + 0.012, z + Math.sin(a) * 0.012], [x + Math.cos(a) * 0.045, y + 0.03, z + Math.sin(a) * 0.045], 0.004, 0.004, t.white, {}, 4);
  }
}
/** 컵라면: 뚜껑이 반쯤 열리고 나무젓가락이 걸쳐 있다 */
export function ramen(b: MeshBuilder, t: PropTiles, x: number, z: number, y = 0.73): void {
  loft(b, [[y, 0.036, 0.036, z, x], [y + 0.085, 0.05, 0.05, z, x], [y + 0.092, 0.053, 0.053, z, x], [y + 0.092, 0.047, 0.047, z, x]], t.red, {}, 12);
  b.quad([x - 0.05, y + 0.15, z - 0.055], [x + 0.045, y + 0.15, z - 0.055], [x + 0.05, y + 0.095, z - 0.03], [x - 0.05, y + 0.095, z - 0.03], t.white, { cell: 9 });
  for (const d of [0, 0.012]) tube(b, [x - 0.09, y + 0.1, z + 0.03 + d], [x + 0.1, y + 0.1, z + 0.005 + d], 0.003, 0.003, t.wood, {}, 4);
}
export function can(b: MeshBuilder, t: PropTiles, x: number, z: number, y = 0.73): void {
  loft(b, [[y, 0.022, 0.022, z, x], [y + 0.008, 0.027, 0.027, z, x], [y + 0.09, 0.027, 0.027, z, x], [y + 0.098, 0.022, 0.022, z, x]], t.metal, {}, 10);
}

/** 등이 둘 든 천장 형광등. 갓 끝이 비스듬하다 */
export function fixture(b: MeshBuilder, t: PropTiles, light: Tile, z: number, y: number): void {
  const [w, d] = [0.62, 0.13];
  b.quad([-w, y, z - d], [w, y, z - d], [w - 0.03, y - 0.06, z - 0.05], [-w + 0.03, y - 0.06, z - 0.05], t.white, { cell: 0.4 });
  b.quad([w, y, z + d], [-w, y, z + d], [-w + 0.03, y - 0.06, z + 0.05], [w - 0.03, y - 0.06, z + 0.05], t.white, { cell: 0.4 });
  b.box([-w + 0.03, y - 0.062, z - 0.05], [w - 0.03, y - 0.056, z + 0.05], t.white);
  for (const s of [-1, 1]) {
    tube(b, [-w + 0.05, y - 0.075, z + s * 0.075], [w - 0.05, y - 0.075, z + s * 0.075], 0.014, 0.014, light, { glow: 1 }, 7);
    for (const e of [-1, 1]) b.box([e * (w - 0.04) - 0.012, y - 0.095, z + s * 0.075 - 0.02], [e * (w - 0.04) + 0.012, y - 0.05, z + s * 0.075 + 0.02], t.white);
  }
}

/** 음료 냉장고. 안이 환하고 유리문 안에 캔이 줄지어 있다 */
export function fridge(b: MeshBuilder, t: PropTiles, light: Tile, colors: readonly Tile[], x: number, z: number): void {
  const [w, h, d] = [0.62, 1.75, 0.5];
  b.box([x, 0, z], [x + 0.04, h, z + d], t.white, { size: 0.8 });
  b.box([x + w - 0.04, 0, z], [x + w, h, z + d], t.white, { size: 0.8 });
  b.box([x, 0, z], [x + w, 0.22, z + d], t.white, { size: 0.8 });
  b.box([x, h - 0.22, z], [x + w, h, z + d], { front: light, all: t.white }, { glow: 0.75, cell: 9 });
  b.quad([x + 0.04, h - 0.22, z + 0.04], [x + w - 0.04, h - 0.22, z + 0.04], [x + w - 0.04, 0.22, z + 0.04], [x + 0.04, 0.22, z + 0.04], light, { glow: 0.55, cell: 9 });
  for (let s = 0; s < 4; s++) {
    const y = 0.24 + s * 0.31;
    b.box([x + 0.04, y - 0.012, z + 0.05], [x + w - 0.04, y, z + d - 0.05], t.metal);
    for (let i = 0; i < 7; i++) {
      if ((s * 7 + i) % 11 === 4) continue; // 팔린 자리
      const cx = x + 0.09 + i * 0.073;
      const tile = colors[(s * 2 + (i >> 1)) % colors.length]!;
      loft(b, [[y, 0.026, 0.026, z + 0.34, cx], [y + 0.12, 0.028, 0.028, z + 0.34, cx], [y + 0.13, 0.02, 0.02, z + 0.34, cx]], tile, { glow: 0.35 }, 8);
    }
  }
  for (const [x0, x1] of [[x + 0.03, x + 0.06], [x + w - 0.06, x + w - 0.03]] as const) b.box([x0, 0.2, z + d - 0.03], [x1, h - 0.2, z + d], t.metal);
  b.box([x + w - 0.1, 0.8, z + d], [x + w - 0.08, 1.15, z + d + 0.035], t.dark);
}

/** 다이얼 전화. 수화기가 얹혀 있고 줄이 꼬여 늘어진다 */
export function phone(b: MeshBuilder, t: PropTiles, x: number, y: number, z: number): void {
  loft(b, [[y, 0.12, 0.1, z, x], [y + 0.03, 0.12, 0.1, z, x], [y + 0.09, 0.075, 0.05, z - 0.02, x], [y + 0.1, 0.06, 0.035, z - 0.02, x]], t.red, {}, 12);
  loft(b, [[y + 0.05, 0.05, 0.03, z + 0.055, x], [y + 0.07, 0.045, 0.02, z + 0.045, x]], t.white, {}, 12);
  for (const s of [-1, 1]) loft(b, [[y + 0.095, 0.034, 0.034, z - 0.02, x + s * 0.1], [y + 0.12, 0.036, 0.036, z - 0.02, x + s * 0.1], [y + 0.14, 0.02, 0.02, z - 0.02, x + s * 0.1]], t.red, {}, 9);
  tube(b, [x - 0.1, y + 0.13, z - 0.02], [x + 0.1, y + 0.13, z - 0.02], 0.016, 0.016, t.red, {}, 7);
  cable(b, [x - 0.12, y + 0.1, z], [x - 0.09, y + 0.02, z + 0.09], 0.1, t.dark, 0.007);
}

export function extinguisher(b: MeshBuilder, t: PropTiles, x: number, z: number): void {
  loft(b, [[0, 0.06, 0.06, z, x], [0.02, 0.068, 0.068, z, x], [0.34, 0.068, 0.068, z, x], [0.4, 0.03, 0.03, z, x], [0.44, 0.022, 0.022, z, x]], t.red, {}, 11);
  b.box([x - 0.05, 0.44, z - 0.012], [x + 0.06, 0.47, z + 0.012], t.dark);
  cable(b, [x + 0.03, 0.43, z], [x + 0.075, 0.18, z], -0.03, t.dark, 0.009);
}

export function trash(b: MeshBuilder, t: PropTiles, x: number, z: number): void {
  loft(b, [[0, 0.1, 0.1, z, x], [0.3, 0.13, 0.13, z, x], [0.31, 0.135, 0.135, z, x], [0.31, 0.12, 0.12, z, x], [0.24, 0.115, 0.115, z, x]], t.plastic, {}, 12);
  loft(b, [[0.24, 0.05, 0.04, z + 0.03, x + 0.02], [0.33, 0.055, 0.05, z + 0.03, x + 0.03]], t.white, {}, 6);
}

/** 바닥에 내려놓은 가방 */
export function bag(b: MeshBuilder, t: PropTiles, x: number, z: number, tile: Tile): void {
  loft(b, [[0, 0.13, 0.08, z, x], [0.05, 0.155, 0.095, z, x], [0.26, 0.14, 0.075, z, x], [0.33, 0.1, 0.04, z, x]], tile, {}, 10);
  loft(b, [[0.05, 0.09, 0.03, z + 0.09, x], [0.17, 0.085, 0.028, z + 0.083, x]], tile, {}, 8);
  tube(b, [x - 0.05, 0.31, z], [x, 0.4, z + 0.02], 0.01, 0.01, t.dark, {}, 4);
  tube(b, [x, 0.4, z + 0.02], [x + 0.05, 0.31, z], 0.01, 0.01, t.dark, {}, 4);
}
