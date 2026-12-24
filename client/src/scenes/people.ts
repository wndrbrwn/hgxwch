// 앉아 있는 사람들. 몸은 단면을 이어 깎고 팔다리는 가는 통이다. 회원마다 체형·자세·머리·소지품이 다르다.
// (act4.yaml offline_cast). 얼굴에는 아무것도 그리지 않는다. 뒤에서 봤을 때 누군지 알아볼 수 있어야 한다.
// 자리 좌표: 의자 가운데가 원점, -z가 모니터 쪽, 키보드는 y 0.76, z -0.55.
import { MeshBuilder, rng, type Atlas, type FaceOpts, type Paint, type Tile, type V3 } from "../room3d/engine";
import { grain, layers, text } from "./paint";

// ---------------------------------------------------------------- 깎기

/** 단면 하나: 높이, 가로·세로 반지름, 가운데 */
export type Ring = readonly [y: number, rx: number, rz: number, cz?: number, cx?: number];

/** 단면을 아래에서 위로 이어 붙인다 */
export function loft(b: MeshBuilder, rings: readonly Ring[], tile: Tile, o: FaceOpts = {}, n = 10): void {
  const p = ([y, rx, rz, cz = 0, cx = 0]: Ring, i: number): V3 => {
    const a = (i / n) * Math.PI * 2;
    return [cx + Math.cos(a) * rx, y, cz + Math.sin(a) * rz];
  };
  // 천 한 장을 한 바퀴 두른다. 높이에 맞춰 이어 붙여 결이 끊기지 않게
  const [lo, hi] = [rings[0]![0], rings[rings.length - 1]![0]];
  const at = (y: number) => Math.min(1, Math.max(0, (hi - y) / (hi - lo || 1)));
  b.smooth(() => {
  for (let k = 0; k + 1 < rings.length; k++)
    for (let i = 0; i < n; i++) {
      const [v0, v1] = [at(rings[k + 1]![0]), at(rings[k]![0])];
      const part: Tile = { ...tile, u: tile.u + (tile.w * i) / n, w: tile.w / n, v: tile.v + tile.h * v0, h: tile.h * Math.max(0.02, v1 - v0) };
      b.quad(p(rings[k + 1]!, i + 1), p(rings[k + 1]!, i), p(rings[k]!, i), p(rings[k]!, i + 1), part, { cell: 9, ...o });
    }
  const top = rings[rings.length - 1]!;
  const c: V3 = [top[4] ?? 0, top[0], top[3] ?? 0];
  for (let i = 0; i < n; i++) b.quad(c, c, p(top, i), p(top, i + 1), { ...tile, h: tile.h * 0.1 }, { cell: 9, ...o });
  });
}

/** 두 점을 잇는 가는 통 (팔, 다리, 끈) */
export function tube(b: MeshBuilder, from: V3, to: V3, r0: number, r1: number, tile: Tile, o: FaceOpts = {}, n = 6): void {
  const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]] as const;
  const l = Math.hypot(...d) || 1;
  const a = [d[0] / l, d[1] / l, d[2] / l] as const;
  const h: V3 = Math.abs(a[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const cross = (p: V3, q: V3): [number, number, number] => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const u0 = cross(a, h);
  const ul = Math.hypot(...u0);
  const u: V3 = [u0[0] / ul, u0[1] / ul, u0[2] / ul];
  const v = cross(u, a); // u × v = -a 가 되어 면이 바깥을 본다
  const p = (c: V3, r: number, i: number): V3 => {
    const s = (i / n) * Math.PI * 2;
    const [x, y] = [Math.cos(s) * r, Math.sin(s) * r];
    return [c[0] + u[0] * x + v[0] * y, c[1] + u[1] * x + v[1] * y, c[2] + u[2] * x + v[2] * y];
  };
  b.smooth(() => {
  for (let i = 0; i < n; i++) {
    b.quad(p(to, r1, i + 1), p(to, r1, i), p(from, r0, i), p(from, r0, i + 1), tile, { cell: 9, ...o });
    // 양 끝을 막는다 (어깨, 손목에서 속이 보이지 않게)
    b.quad(to, to, p(to, r1, i), p(to, r1, i + 1), tile, { cell: 9, ...o });
    b.quad(from, from, p(from, r0, i + 1), p(from, r0, i), tile, { cell: 9, ...o });
  }
  });
}

/** 점들을 잇는 끊김 없는 살. 꺾이는 곳의 고리를 함께 써서 마디에 이음매가 없고, 끝은 둥글게 막는다 */
function flesh(b: MeshBuilder, pts: readonly V3[], radii: readonly number[], tile: Tile, n = 10): void {
  const sub = (p: V3, q: V3): V3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const unit = (p: V3): V3 => {
    const l = Math.hypot(...p) || 1;
    return [p[0] / l, p[1] / l, p[2] / l];
  };
  const cross = (p: V3, q: V3): V3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const last = pts.length - 1;
  const tip = unit(sub(pts[last]!, pts[last - 1]!));
  const along = (p: V3, k: number): V3 => [p[0] + tip[0] * k, p[1] + tip[1] * k, p[2] + tip[2] * k];
  const R = radii[last]!;
  const path = [...pts, along(pts[last]!, R * 0.5), along(pts[last]!, R * 0.85), along(pts[last]!, R)];
  const rad = [...radii, R * 0.86, R * 0.5, 0];
  const first = unit(sub(pts[1]!, pts[0]!));
  let u = unit(cross(first, Math.abs(first[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
  const rings = path.map((c, k): V3[] => {
    const before = k > 0 ? unit(sub(c, path[k - 1]!)) : first;
    const after = k < path.length - 1 ? unit(sub(path[k + 1]!, c)) : before;
    const t = unit([before[0] + after[0], before[1] + after[1], before[2] + after[2]]);
    const d = u[0] * t[0] + u[1] * t[1] + u[2] * t[2];
    u = unit([u[0] - t[0] * d, u[1] - t[1] * d, u[2] - t[2] * d]); // 앞 고리에서 비틀리지 않게 이어 온다
    const v = cross(u, t);
    return Array.from({ length: n }, (_, i): V3 => {
      const [x, y] = [Math.cos((i / n) * Math.PI * 2) * rad[k]!, Math.sin((i / n) * Math.PI * 2) * rad[k]!];
      return [c[0] + u[0] * x + v[0] * y, c[1] + u[1] * x + v[1] * y, c[2] + u[2] * x + v[2] * y];
    });
  });
  b.smooth(() => {
    for (let k = 1; k < rings.length; k++) {
      const [p, q] = [rings[k - 1]!, rings[k]!];
      for (let i = 0; i < n; i++) b.quad(q[(i + 1) % n]!, q[i]!, p[i]!, p[(i + 1) % n]!, tile, { cell: 9 });
    }
  });
}

/** 손가락 마디 길이(m), 뿌리 자리(손목에서 위로, 엄지 쪽으로), 벌어지는 정도. 검지부터 */
const FINGERS = [
  { len: [0.036, 0.022, 0.017], up: 0.083, side: 0.026, fan: 0.13 },
  { len: [0.04, 0.026, 0.018], up: 0.087, side: 0.0085, fan: 0.02 },
  { len: [0.037, 0.024, 0.018], up: 0.083, side: -0.009, fan: -0.1 },
  { len: [0.028, 0.017, 0.015], up: 0.074, side: -0.0255, fan: -0.25 },
] as const;

/**
 * 사진에 크게 나오는 손. 손등뼈마다 살을 붙여 손바닥을 만들고, 손가락은 마디마다 꺾는다.
 * up은 손끝 쪽, thumb은 엄지 쪽, 손바닥은 둘에 직각인 palm 쪽을 본다. curl은 손가락마다 0(편 손)~1(주먹), 다섯 번째가 엄지
 */
export function hand(b: MeshBuilder, wrist: V3, up: V3, thumb: V3, palm: V3, curl: readonly number[], fan: number, tile: Tile): void {
  const at = (p: V3, ...parts: readonly (readonly [V3, number])[]): V3 => {
    const q: [number, number, number] = [p[0], p[1], p[2]];
    for (const [v, k] of parts) for (let i = 0; i < 3; i++) q[i]! += v[i]! * k;
    return q;
  };
  FINGERS.forEach((f, i) => {
    const root = at(wrist, [up, f.up], [thumb, f.side]);
    const pts: V3[] = [at(wrist, [up, -0.004], [thumb, f.side * 0.55]), at(wrist, [up, f.up * 0.6], [thumb, f.side * 0.85]), root];
    const radii = [0.0145, 0.0145, 0.0122];
    const a = f.fan * fan;
    let bend = 0.06;
    let p = root;
    f.len.forEach((l, j) => {
      bend += (curl[i] ?? 0) * [1.45, 1.65, 0.9][j]! + 0.05;
      const along = Math.cos(bend) * l;
      const q = at(p, [up, along * Math.cos(a)], [thumb, along * Math.sin(a)], [palm, Math.sin(bend) * l]);
      // 마디 사이는 조금 가늘고 마디는 조금 굵다
      pts.push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2], q);
      radii.push(0.0102 - j * 0.0009, 0.0102 - j * 0.0014);
      p = q;
    });
    flesh(b, pts, radii, tile);
  });
  // 엄지: 두툼한 뿌리와 두 마디. 접으면 손바닥을 가로지른다
  const c = curl[4] ?? 0;
  const base = at(wrist, [up, 0.012], [thumb, 0.02], [palm, 0.006]);
  const k1 = at(base, [up, 0.034], [thumb, 0.026 - c * 0.02], [palm, 0.006 + c * 0.014]);
  const k2 = at(k1, [up, 0.024], [thumb, 0.018 - c * 0.034], [palm, c * 0.008]);
  flesh(b, [base, k1, k2, at(k2, [up, 0.018 - c * 0.008], [thumb, 0.006 - c * 0.022])], [0.0175, 0.0128, 0.0108, 0.0084], tile);
}

// ---------------------------------------------------------------- 누구인가

export type Hair = "tuft" | "mop" | "pigtails" | "cap" | "long" | "wet" | "short" | "ponytail" | "bleach" | "beanie" | "headset" | "comb" | "ragged";
export interface Look {
  /** 어깨 반폭, 허리 반폭 (m) */
  shoulder: number;
  waist: number;
  /** 앉은키: 어깨 높이 (m) */
  tall: number;
  /** 앞으로 숙인 정도. 음수면 뒤로 기댄다 (m) */
  lean: number;
  /** 고개를 숙이거나 기울인 정도 */
  nod: number;
  tilt: number;
  hair: Hair;
  coat: string;
  pants: string;
  hairColor: string;
  /** 두 손: 자판 위 / 무릎 / 한 손은 귀 / 그냥 늘어뜨림. 사진용: 눈가에 브이 / 두 손으로 앨범을 들어 얼굴을 가림 / 턱 밑에 꽃받침 / 손바닥으로 렌즈를 막음 */
  hands: "keys" | "lap" | "ear" | "down" | "peace" | "album" | "chin" | "block";
  extra?: "bank" | "scarf" | "padding" | "guard" | "cardigan" | "suit";
}

export const MEMBERS: Readonly<Record<"sysop" | "britpop" | "byeolsatang" | "dawn3am" | "eunhasu" | "seat23", Look>> = {
  // 0000: 마르고 굽은 등, 은행 점퍼, 뻗친 머리와 안경다리
  sysop: { shoulder: 0.155, waist: 0.1, tall: 0.96, lean: 0.17, nod: 0.3, tilt: 0, hair: "tuft", coat: "#22407c", pants: "#2c2c30", hairColor: "#17120e", hands: "keys", extra: "bank" },
  // 브릿팝: 긴 목도리, 덮은 머리, 뒤로 늘어져 한쪽 귀에 이어폰
  britpop: { shoulder: 0.17, waist: 0.115, tall: 0.94, lean: -0.1, nod: -0.08, tilt: 0.16, hair: "mop", coat: "#8a6b42", pants: "#34405a", hairColor: "#4a2c18", hands: "ear", extra: "scarf" },
  // 별사탕: 작은 키, 은빛 패딩, 양 갈래와 별 머리핀
  byeolsatang: { shoulder: 0.15, waist: 0.12, tall: 0.86, lean: 0.06, nod: 0.05, tilt: -0.14, hair: "pigtails", coat: "#c9ced9", pants: "#6a86b8", hairColor: "#3a1d14", hands: "keys", extra: "padding" },
  // 새벽세시: 크고 뻣뻣하다. 근무 모자, 등에 반사 띠
  dawn3am: { shoulder: 0.195, waist: 0.125, tall: 1.03, lean: 0.02, nod: 0.16, tilt: 0, hair: "cap", coat: "#33463c", pants: "#23262c", hairColor: "#111111", hands: "lap", extra: "guard" },
  // 은하수: 자세가 반듯하다. 허리까지 내려오는 곧은 머리
  eunhasu: { shoulder: 0.142, waist: 0.092, tall: 0.94, lean: 0.03, nod: 0.12, tilt: 0, hair: "long", coat: "#5c5a66", pants: "#1d1c22", hairColor: "#0a0809", hands: "keys", extra: "cardigan" },
  // 23번: 목이 조금 길고, 팔을 자판에 올리지 않는다
  seat23: { shoulder: 0.148, waist: 0.088, tall: 0.99, lean: -0.01, nod: 0, tilt: 0, hair: "wet", coat: "#17171b", pants: "#131316", hairColor: "#070707", hands: "down" },
};

/** 출근중: 양복에 넥타이, 단정하게 넘긴 머리. PC방에서는 빈자리라 사진에만 나온다 */
export const CHULGEUN: Look = { shoulder: 0.18, waist: 0.135, tall: 0.97, lean: 0, nod: 0, tilt: 0, hair: "comb", coat: "#2c3140", pants: "#2c3140", hairColor: "#1c1a1a", hands: "down", extra: "suit" };

const pick = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;

/** 모르는 손님. 같은 씨앗이면 늘 같은 사람 */
export function stranger(seed: number): Look {
  const r = rng(seed * 104729 + 57);
  const hair = pick<Hair>(r, ["short", "ponytail", "bleach", "beanie", "headset", "short"]);
  return {
    shoulder: 0.145 + r() * 0.04, waist: 0.095 + r() * 0.03, tall: 0.9 + r() * 0.1, lean: -0.08 + r() * 0.22, nod: r() * 0.25, tilt: (r() - 0.5) * 0.2, hair,
    coat: pick(r, ["#6b2f2f", "#2f5a45", "#7a6a38", "#43435c", "#8a8578", "#2a2a2e", "#5a3f66"]), pants: pick(r, ["#2f3d5c", "#26262a", "#5a5140"]),
    hairColor: hair === "bleach" ? "#b98a3c" : pick(r, ["#14100d", "#241812", "#0d0d0e"]), hands: r() < 0.8 ? "keys" : "lap",
  };
}

// ---------------------------------------------------------------- 텍스처

export interface Skin {
  coat: Tile;
  pants: Tile;
  hair: Tile;
  skin: Tile;
  dark: Tile;
  accent: Tile;
  back: Tile | null;
}

/** 붓펜 한 획: 가운데가 굵고 양 끝이 뾰족하다 */
function stroke(c: CanvasRenderingContext2D, x: number, y: number, dx: number, dy: number, bend: number, w: number): void {
  const n = Math.hypot(dx, dy) || 1;
  const [nx, ny] = [-dy / n, dx / n];
  const [mx, my] = [x + dx / 2 + nx * bend, y + dy / 2 + ny * bend];
  c.beginPath();
  c.moveTo(x, y);
  c.quadraticCurveTo(mx + nx * w, my + ny * w, x + dx, y + dy);
  c.quadraticCurveTo(mx - nx * w, my - ny * w, x, y);
  c.fill();
}
/** 옷감. 밋밋한 바탕에 주름을 먹으로 긋는다: 어깨에서 등골로 모이는 것, 허리에서 접히는 것, 갈라지는 잔선 */
const cloth = (color: string, seed: number, look: Look): Paint => (c, w, h) => {
  grain(color, 0.05, seed)(c, w, h);
  const r = rng(seed * 31 + 7);
  c.fillStyle = "#020204";
  if (look.extra === "padding") {
    // 누빈 줄과 줄마다 우는 잔주름
    for (let k = 0; k < 7; k++) {
      const y = 14 + (k * h) / 7;
      for (let x = -10; x < w; x += 52) stroke(c, x, y, 66, (r() - 0.5) * 5, 3, 1.8);
      for (let i = 0; i < 26; i++) stroke(c, r() * w, y + 2, (r() - 0.5) * 10, 8 + r() * 14, 2, 0.8);
    }
    return;
  }
  const folds = (n: number, y0: number, y1: number, lean: number, long: number) => {
    for (let i = 0; i < n; i++) {
      const x = r() * w;
      const y = h * (y0 + r() * (y1 - y0));
      const dx = (r() - 0.5) * lean * w;
      const dy = long * h * (0.5 + r() * 0.6);
      const thick = 1.4 + r() * 2.6;
      stroke(c, x, y, dx, dy, (r() - 0.5) * 26, thick);
      // 큰 주름 곁에 붙는 잔선
      for (let j = 1; j < 4; j++) stroke(c, x + j * 4 * (dx < 0 ? 1 : -1), y + dy * 0.12 * j, dx * 0.7, dy * (0.75 - j * 0.14), 8, 0.7);
    }
  };
  folds(9, 0.05, 0.3, 0.3, 0.3);
  folds(10, 0.45, 0.62, 0.42, 0.14);
  folds(9, 0.66, 0.8, 0.12, 0.26);
};

export function paintPerson(a: Atlas, look: Look, seed: number): Skin {
  const accent: Paint =
    look.extra === "scarf"
      ? (c, w, h) => {
          grain("#96302a", 0.1, seed)(c, w, h);
          c.fillStyle = "#e6d8b0";
          c.fillRect(0, 3, w, 1);
          c.fillRect(0, 10, w, 1);
          c.fillStyle = "#1f2f4a";
          c.fillRect(4, 0, 2, h);
          c.fillRect(12, 0, 2, h);
        }
      : grain(look.extra === "padding" ? "#ff7fb0" : look.extra === "guard" ? "#d8d24a" : look.hair === "beanie" ? "#7a2f2a" : "#c8c4b8", 0.08, seed);
  const back: Paint | null =
    look.extra === "bank"
      ? (c, w, h) => {
          grain(look.coat, 0.12, seed)(c, w, h);
          text(c, "가온은행", 0, 2, "#e8e4d0", 16);
          c.fillStyle = "#d8b13c";
          c.fillRect(6, 20, w - 12, 2);
        }
      : look.extra === "guard"
        ? layers(grain("#2a3a32", 0.12, seed), (c, w, h) => {
            c.fillStyle = "#e6e27a";
            c.fillRect(0, h - 8, w, 5);
            text(c, "경비", 16, 2, "#d8d8c8", 16);
          })
        : null;
  const pen = (tile: Tile, k: 1 | 2): Tile => ({ ...tile, pen: k });
  return {
    coat: pen(a.add(256, 256, cloth(look.coat, seed, look)), 1),
    pants: pen(a.add(128, 128, cloth(look.pants, seed + 1, { ...look, extra: undefined })), 1),
    hair: pen(a.add(16, 16, grain(look.hairColor, 0.1, seed + 2)), 2),
    // 핏기 없는 종이색. 살구색은 찰흙처럼 보인다
    skin: pen(a.add(8, 8, grain("#d9cfbf", 0.03, seed + 4)), 1),
    dark: pen(a.add(8, 8, grain("#17171a", 0.25, seed + 5)), 1),
    accent: pen(a.add(16, 16, accent), 1),
    back: back && pen(a.add(64, 24, back), 1),
  };
}

// ---------------------------------------------------------------- 몸

/** 어깨 가운데의 z (숙인 만큼 앞으로) */
const shoulderZ = (l: Look) => 0.05 - l.lean;

/** 머리가 놓이는 자리 (목 아래) */
export const neckAt = (l: Look): V3 => [0, l.tall + (l.hair === "wet" ? 0.03 : 0.008), shoulderZ(l) - 0.02 - Math.max(0, l.nod) * 0.08];

export function buildBody(b: MeshBuilder, l: Look, t: Skin): void {
  const sz = shoulderZ(l);
  const at = (k: number) => 0.06 + (sz - 0.06) * k; // 허리에서 어깨로 가며 숙는다
  const H = l.tall;
  const y = (k: number) => 0.46 + (H - 0.46) * k;
  const puff = l.extra === "padding" ? 1.18 : 1;
  const w = l.waist * puff;
  const s = l.shoulder;
  // 엉덩이 → 허리 → 가슴 → 어깨 → 목
  loft(b, [
    [0.44, w * 1.2, 0.105, 0.05], [y(0.2), w * 1.04, 0.085 * puff, at(0.2)], [y(0.5), (w + s * 0.75) / 2, 0.09 * puff, at(0.5) + Math.max(0, l.lean) * 0.18],
    [y(0.8), s * 0.86, 0.092 * puff, at(0.8) + Math.max(0, l.lean) * 0.12], [y(0.94), s * 0.8, 0.07, at(0.95)], [H + 0.015, 0.05, 0.045, sz],
  ], t.coat, {}, 10);
  // 목
  loft(b, [[H - 0.01, 0.036, 0.038, sz], [H + (l.hair === "wet" ? 0.1 : 0.07), 0.034, 0.036, neckAt(l)[2]]], t.skin, {}, 7);
  // 다리: 의자에서 앞으로, 무릎에서 아래로
  const knee = 0.44 + (H - 0.94) * 0.3;
  for (const x of [-1, 1]) {
    tube(b, [x * 0.065, 0.47, 0.03], [x * 0.1, knee + 0.03, -0.4], 0.062, 0.048, t.pants);
    tube(b, [x * 0.1, knee + 0.04, -0.4], [x * 0.105, 0.06, -0.36], 0.046, 0.034, t.pants);
    b.box([x * 0.105 - 0.038, 0, -0.5], [x * 0.105 + 0.038, 0.065, -0.31], t.dark);
  }
  // 팔
  const arm = 0.036 * puff;
  for (const x of [-1, 1]) {
    const sh: V3 = [x * (s - 0.022), y(0.875), at(0.9)];
    tube(b, [x * s * 0.5, y(0.945), at(0.95)], sh, 0.036 * puff, arm * 1.22, t.coat); // 둥근 어깨
    let el: V3;
    let wrist: V3;
    if (l.hands === "ear" && x === 1) {
      el = [x * (s + 0.1), y(0.72), sz - 0.13];
      // 귀에 댄 손바닥
      wrist = [0.112, H + 0.045, sz - 0.075];
      hand(b, wrist, [-0.1, 0.9, 0.42], [0, 0.42, -0.9], [-0.99, -0.1, 0], [0.16, 0.14, 0.16, 0.2, 0], 1, t.skin);
    } else if (l.hands === "peace" && x === 1) {
      el = [s + 0.07, y(0.5), sz - 0.12];
      wrist = [0.115, H + 0.1, sz - 0.13];
      hand(b, wrist, [-0.17, 0.985, 0], [-0.985, -0.17, 0], [0, 0, -1], [0, 0, 0.95, 0.95, 0.9], 1.7, t.skin);
    } else if (l.hands === "block" && x === 1) {
      // 렌즈를 막는 손바닥
      el = [s + 0.05, y(0.62), sz - 0.2];
      wrist = [0.05, H + 0.09, sz - 0.36];
      hand(b, wrist, [-0.13, 0.96, -0.25], [-0.99, -0.13, 0], [0, -0.25, -0.97], [0.1, 0.04, 0.08, 0.16, 0], 1.25, t.skin);
    } else if (l.hands === "album") {
      el = [x * (s + 0.055), y(0.5), sz - 0.13];
      wrist = [x * 0.1, H + 0.0, sz - 0.18];
    } else if (l.hands === "chin") {
      el = [x * (s + 0.02), y(0.42), sz - 0.17];
      wrist = [x * 0.045, H + 0.005, sz - 0.13];
      // 꽃받침: 두 손을 벌려 볼을 받친다
      hand(b, wrist, [x * 0.5, 0.86, 0], [0, 0, -1], [-x * 0.86, 0.5, 0], [0.06, 0.05, 0.08, 0.12, 0], 1, t.skin);
    } else if (l.hands === "lap" || l.hands === "ear" || l.hands === "peace" || l.hands === "block") {
      el = [x * (s + 0.035), y(0.42), sz + 0.0];
      // 허벅지에 얹은 손
      wrist = [x * 0.1, 0.585, -0.19];
      hand(b, wrist, [-x * 0.3, -0.05, -0.95], [-x * 0.95, 0, 0.3], [0, -1, 0.05], [0.14, 0.12, 0.14, 0.18, 0.2], 0.7, t.skin);
    } else if (l.hands === "down") {
      el = [x * (s + 0.012), y(0.4), sz + 0.01];
      wrist = [x * (s + 0.02), 0.4, sz + 0.0];
      hand(b, wrist, [0, -1, 0], [0, 0, -1], [-x, 0, 0], [0.18, 0.22, 0.26, 0.3, 0.1], 0.3, t.skin);
    } else {
      el = [x * (s + 0.045), y(0.46), sz - 0.03];
      // 자판에 얹은 손. 손목은 책상 모서리에 걸치고, 손가락은 저마다 조금씩 다르게 굽는다
      wrist = [x * 0.105, 0.782, -0.395];
      hand(b, wrist, [-x * 0.16, 0.1, -0.98], [-x * 0.98, 0, 0.16], [0, -1, -0.1], x === 1 ? [0.24, 0.34, 0.3, 0.26, 0.1] : [0.34, 0.26, 0.36, 0.3, 0.05], 0.8, t.skin);
    }
    tube(b, [sh[0], sh[1] + 0.02, sh[2]], el, arm * 1.18, arm, t.coat);
    tube(b, el, wrist, arm, arm * 0.72, t.coat);
    const dir = [wrist[0] - el[0], wrist[1] - el[1], wrist[2] - el[2]] as const;
    const dl = Math.hypot(...dir) || 1;
    // 앨범을 든 손은 앨범에 가려 손목만 잇는다. 다른 자세는 위에서 손을 붙였다
    if (l.hands !== "album") continue;
    tube(b, wrist, [wrist[0] + (dir[0] / dl) * 0.075, wrist[1] + (dir[1] / dl) * 0.075, wrist[2] + (dir[2] / dl) * 0.075], 0.021, 0.014, t.skin, {}, 5);
  }
  if (t.back) {
    // 등판 글자 (점퍼 상호, 반사 띠). 등의 굽은 선을 따라 조금 띄운다
    const [y0, y1] = [y(0.52), y(0.82)];
    const [z0, z1] = [at(0.5) + 0.1 + Math.max(0, l.lean) * 0.18, at(0.8) + 0.1 + Math.max(0, l.lean) * 0.12];
    b.quad([-s * 0.62, y1, z1], [s * 0.62, y1, z1], [s * 0.62, y0, z0], [-s * 0.62, y0, z0], t.back, { cell: 1 });
  }
  if (l.extra === "scarf") {
    loft(b, [[H - 0.015, 0.088, 0.085, sz], [H + 0.03, 0.094, 0.09, sz], [H + 0.075, 0.07, 0.07, sz]], t.accent, {}, 9);
    b.box([0.02, y(0.42), at(0.7) + 0.085], [0.09, H + 0.02, at(0.7) + 0.105], t.accent); // 등 뒤로 넘긴 끝
  }
  if (l.hands === "album") {
    // 얼굴 앞에 든 별빛 앨범
    b.box([-0.12, H + 0.0, sz - 0.225], [0.12, H + 0.165, sz - 0.2], t.accent);
    b.box([-0.03, H + 0.06, sz - 0.23], [0.03, H + 0.11, sz - 0.224], t.coat);
  }
  if (l.extra === "suit") {
    // 셔츠 깃과 넥타이, 접은 깃
    loft(b, [[H - 0.012, 0.062, 0.06, sz], [H + 0.028, 0.048, 0.048, sz]], t.accent, {}, 8);
    b.quad([0.055, H - 0.005, sz - 0.085], [-0.055, H - 0.005, sz - 0.085], [-0.008, y(0.55), at(0.6) - 0.105], [0.008, y(0.55), at(0.6) - 0.105], t.accent, { cell: 1 });
    b.box([-0.015, y(0.56), at(0.62) - 0.116], [0.015, H - 0.01, sz - 0.088], t.dark, { tint: [5, 1.2, 1.4] });
  }
  if (l.extra === "cardigan") loft(b, [[H - 0.005, 0.07, 0.066, sz], [H + 0.03, 0.05, 0.05, sz]], t.dark, {}, 8);
  if (l.extra === "padding") loft(b, [[H - 0.005, 0.088, 0.08, sz], [H + 0.045, 0.082, 0.075, sz]], t.coat, {}, 9); // 세운 깃
  if (l.extra === "guard") for (const x of [-1, 1]) b.box([x * s * 0.62 - 0.035, y(0.95), sz - 0.03], [x * s * 0.62 + 0.035, y(0.95) + 0.012, sz + 0.035], t.accent); // 견장
}

/** 이마를 덮는 앞머리 (사진용). 가닥마다 [뿌리 x, 끝 x, 끝 높이] */
const FRINGE: Readonly<Partial<Record<Hair, readonly (readonly [number, number, number])[]>>> = {
  tuft: [[-0.05, -0.062, 0.175], [-0.025, -0.03, 0.155], [0, 0.006, 0.168], [0.025, 0.036, 0.15], [0.05, 0.064, 0.172]],
  mop: [[-0.06, -0.068, 0.128], [-0.038, -0.042, 0.112], [-0.014, -0.016, 0.118], [0.012, 0.012, 0.108], [0.036, 0.04, 0.114], [0.058, 0.068, 0.126]],
  pigtails: [[-0.004, -0.05, 0.158], [-0.008, -0.068, 0.12], [0.004, 0.05, 0.158], [0.008, 0.068, 0.12], [0, -0.022, 0.172]],
  long: [[-0.004, -0.052, 0.14], [-0.01, -0.074, 0.06], [0.004, 0.052, 0.14], [0.01, 0.074, 0.06]],
  comb: [[0.045, -0.02, 0.212], [0.04, -0.05, 0.2], [0.045, 0.064, 0.19], [0.045, 0.02, 0.215]],
  ponytail: [[-0.05, -0.064, 0.15], [-0.02, -0.024, 0.16], [0.01, 0.014, 0.156], [0.04, 0.062, 0.15]],
  bleach: [[-0.045, -0.07, 0.19], [-0.015, -0.03, 0.165], [0.02, 0.022, 0.172], [0.045, 0.074, 0.18]],
  short: [[-0.045, -0.055, 0.185], [-0.015, -0.018, 0.178], [0.015, 0.018, 0.182], [0.045, 0.055, 0.188]],
};

/** 머리통의 높이마다의 반지름 (cap과 같은 모양) */
const SKULL: readonly Ring[] = [[-0.2, 0.05, 0.045, 0.05], [0.02, 0.05, 0.045, 0.045], [0.08, 0.06, 0.055, 0.038], [0.125, 0.076, 0.072, 0.028], [0.17, 0.082, 0.088, 0.018], [0.225, 0.077, 0.088, 0.006], [0.264, 0.054, 0.062, 0.004], [0.287, 0.012, 0.014, 0.006]];
function skullAt(y: number, turn: number, grow: number): V3 {
  let k = 1;
  while (k < SKULL.length - 1 && SKULL[k]![0] < y) k++;
  const [p, q] = [SKULL[k - 1]!, SKULL[k]!];
  const t = Math.min(1, Math.max(0, (y - p[0]) / (q[0] - p[0])));
  const m = (i: 1 | 2 | 3) => p[i]! + (q[i]! - p[i]!) * t;
  return [Math.sin(turn) * m(1) * grow, y, m(3) + Math.cos(turn) * m(2) * grow];
}
/** 한 올씩 떠 있는 머리카락. 가지런한 덩어리는 가발처럼 보인다. low는 끝나는 높이, stray는 삐져나오는 정도 */
function strands(b: MeshBuilder, tile: Tile, n: number, low: number, stray: number, seed: number, grow = 1): void {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const turn = (r() - 0.5) * 3.7;
    const end = low - r() * 0.05 - (r() < 0.2 ? stray : 0);
    const top = 0.283 - r() * 0.09;
    const drift = (r() - 0.5) * 0.7;
    const lift = r() < 0.25 ? stray * r() : 0;
    const N = 5;
    let prev = skullAt(top, turn, grow * 1.01);
    for (let k = 1; k <= N; k++) {
      const t = k / N;
      const p = skullAt(top + (end - top) * t, turn + drift * t * t, grow * (1.03 + r() * 0.02));
      const out = lift * t * t;
      const q: V3 = [p[0] + Math.sin(turn) * out, p[1], p[2] + Math.cos(turn) * out];
      const thick = 0.0024 * (1 - t * 0.75);
      tube(b, prev, q, thick + 0.0007, thick, tile, {}, 3);
      prev = q;
    }
  }
}

/** 머리. 원점은 목 아래(neckAt), -z가 앞. front면 사진용으로 앞머리까지 심는다 */
export function buildHead(l: Look, t: Skin, front = false): MeshBuilder {
  const b = new MeshBuilder();
  const lift = l.hair === "wet" ? 0.03 : 0;
  const y = (v: number) => v + lift;
  // 턱에서 정수리까지
  loft(b, [
    [y(0.03), 0.03, 0.036, -0.03], [y(0.06), 0.052, 0.062, -0.02], [y(0.12), 0.07, 0.083, -0.008], [y(0.18), 0.074, 0.09, 0], [y(0.235), 0.06, 0.074, 0.004], [y(0.262), 0.024, 0.03, 0.006],
  ], t.skin, {}, 10);
  for (const x of [-1, 1]) b.box([x * 0.077 - 0.007, y(0.115), -0.008], [x * 0.077 + 0.007, y(0.162), 0.02], t.skin);
  // 뒤통수를 덮는 머리: 앞(-z)은 비워 둔다
  const cap = (grow: number, low: number, tile = t.hair) =>
    loft(b, [[y(low), 0.05 * grow, 0.045, 0.038], [y(low + 0.045), 0.074 * grow, 0.07, 0.028], [y(0.17), 0.08 * grow, 0.086 * grow, 0.018], [y(0.225), 0.075 * grow, 0.086 * grow, 0.006], [y(0.264), 0.052 * grow, 0.06 * grow, 0.004], [y(0.285), 0.018, 0.02, 0.006]], tile, {}, 10);
  if (front) for (const [x0, x1, y1] of FRINGE[l.hair] ?? []) tube(b, [x0, y(0.25), -0.05], [x1, y(y1), -0.092 + Math.abs(x1) * 0.45], 0.021, 0.009, t.hair, {}, 5);
  switch (l.hair) {
    case "comb":
      cap(1.0, 0.09);
      break;
    case "tuft":
      cap(1.02, 0.075);
      tube(b, [0.01, y(0.27), 0.03], [0.035, y(0.335), 0.065], 0.014, 0.002, t.hair, {}, 4);
      tube(b, [-0.02, y(0.27), 0.03], [-0.035, y(0.318), 0.075], 0.012, 0.002, t.hair, {}, 4);
      for (const x of [-1, 1]) tube(b, [x * 0.081, y(0.15), 0.012], [x * 0.078, y(0.155), -0.088], 0.004, 0.004, t.dark, {}, 4); // 안경다리
      break;
    case "mop":
      // 귀를 덮는 바가지 머리
      loft(b, [[y(0.075), 0.078, 0.066, 0.03], [y(0.1), 0.094, 0.092, 0.012], [y(0.17), 0.098, 0.106, 0], [y(0.23), 0.085, 0.096, 0], [y(0.278), 0.048, 0.056, 0], [y(0.293), 0.012, 0.014, 0]], t.hair, {}, 11);
      tube(b, [-0.099, y(0.125), -0.01], [-0.09, -0.1, 0.055], 0.004, 0.004, t.dark, {}, 4); // 이어폰 줄
      b.box([-0.108, y(0.115), -0.022], [-0.094, y(0.14), 0.004], t.dark);
      break;
    case "pigtails":
      cap(1.06, 0.085);
      for (const x of [-1, 1]) {
        b.box([x * 0.092 - 0.017, y(0.165), 0.012], [x * 0.092 + 0.017, y(0.2), 0.046], t.accent); // 방울
        tube(b, [x * 0.1, y(0.18), 0.03], [x * 0.165, y(0.12), 0.05], 0.022, 0.034, t.hair);
        tube(b, [x * 0.165, y(0.125), 0.05], [x * 0.158, y(-0.03), 0.055], 0.034, 0.006, t.hair);
      }
      b.box([-0.072, y(0.226), 0.05], [-0.034, y(0.244), 0.083], t.accent); // 별 머리핀
      break;
    case "cap": {
      cap(0.98, 0.1);
      loft(b, [[y(0.2), 0.088, 0.1, 0], [y(0.25), 0.09, 0.102, 0], [y(0.276), 0.108, 0.115, -0.006], [y(0.302), 0.09, 0.096, -0.004]], t.coat, {}, 11); // 근무 모자
      loft(b, [[y(0.198), 0.0905, 0.1025, 0], [y(0.222), 0.0915, 0.1035, 0]], t.accent, {}, 11);
      b.box([-0.06, y(0.2), -0.155], [0.06, y(0.21), -0.085], t.dark);
      break;
    }
    case "long":
      cap(1.05, 0.09);
      // 등을 덮고 허리까지. 끝이 자로 자른 듯하다
      loft(b, [[-0.43, 0.082, 0.012, 0.142], [-0.2, 0.095, 0.02, 0.135], [y(0.0), 0.094, 0.036, 0.095], [y(0.1), 0.086, 0.05, 0.05], [y(0.2), 0.078, 0.06, 0.03]], t.hair, {}, 10);
      break;
    case "ragged":
      // 제 손으로 자른 머리. 목덜미를 덮고 끝이 들쭉날쭉하다
      cap(1.05, 0.03);
      break;
    case "wet":
      // 젖은 것처럼 두피에 붙고 목덜미로 몇 가닥 내려온다
      cap(0.97, 0.06);
      for (const [x, d] of [[-0.03, 0.07], [-0.008, 0.1], [0.02, 0.06], [0.036, 0.085]] as const) tube(b, [x, y(0.08), 0.068], [x * 1.05, y(0.08) - d, 0.058], 0.009, 0.002, t.hair, {}, 4);
      break;
    case "ponytail":
      cap(1.03, 0.085);
      b.box([-0.014, y(0.18), 0.096], [0.014, y(0.208), 0.118], t.accent);
      tube(b, [0, y(0.195), 0.11], [0, y(0.13), 0.155], 0.022, 0.03, t.hair);
      tube(b, [0, y(0.135), 0.155], [0.01, y(-0.05), 0.14], 0.03, 0.006, t.hair);
      break;
    case "beanie":
      cap(0.98, 0.075);
      loft(b, [[y(0.165), 0.088, 0.1, 0.003], [y(0.24), 0.084, 0.096, 0.004], [y(0.288), 0.05, 0.058, 0.01], [y(0.308), 0.012, 0.014, 0.014]], t.accent, {}, 10);
      break;
    case "headset":
      cap(1.02, 0.08);
      for (const x of [-1, 1]) b.box([x * 0.093 - 0.014, y(0.105), -0.03], [x * 0.093 + 0.014, y(0.175), 0.036], t.dark);
      for (const x of [-1, 1]) tube(b, [x * 0.094, y(0.17), 0.003], [x * 0.052, y(0.288), 0.003], 0.007, 0.007, t.dark, {}, 4);
      tube(b, [-0.055, y(0.288), 0.003], [0.055, y(0.288), 0.003], 0.007, 0.007, t.dark, {}, 4);
      break;
    default:
      cap(1.02, 0.08);
  }
  const own = Math.round(l.shoulder * 1e4 + l.tall * 1e3);
  if (l.hair === "mop") strands(b, t.hair, 46, 0.07, 0.03, own, 1.2);
  else if (l.hair === "long") strands(b, t.hair, 60, -0.12, 0.05, own, 1.1);
  else if (l.hair === "wet") strands(b, t.hair, 40, 0.0, 0.06, own);
  else if (l.hair === "ragged") strands(b, t.hair, 190, -0.015, 0.085, own, 1.06);
  else if (l.hair !== "beanie" && l.hair !== "cap") strands(b, t.hair, 46, 0.085, l.hair === "comb" ? 0.01 : 0.03, own, 1.03);
  return b;
}
