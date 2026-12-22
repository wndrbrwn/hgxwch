// 로우폴리 장면용 아주 작은 원근 투영 (SVG 320x240). 걷기 장면(PcbangWalk), 동생 방(RoomScene)이 같이 쓴다.
// 세상 좌표: x 오른쪽, y 아래, z 앞. 카메라는 x·z 위치와 좌우로 돈 각도(yaw)만 갖는다.
// 카메라 바로 앞(NEAR)보다 가까운 부분은 잘라 내서, 지나가는 물체가 통째로 사라지지 않게 한다.

export interface ProjCam {
  x: number;
  z: number;
  /** 오른쪽으로 돈 각도 (라디안) */
  yaw: number;
  /** 화면 위아래 흔들림 (px) */
  bob: number;
}

export type V3 = [number, number, number];
export type P2 = [number, number];

export const NEAR = 0.2;
export const FOCAL = 120;
export const CX = 160;
export const HORIZON = 118;

export function toCam([x, y, z]: V3, cam: ProjCam): V3 {
  const dx = x - cam.x;
  const dz = z - cam.z;
  const c = Math.cos(cam.yaw);
  const s = Math.sin(cam.yaw);
  return [dx * c - dz * s, y, dx * s + dz * c];
}

export const toScreen = ([x, y, d]: V3, cam: ProjCam): P2 => [Math.round(CX + (x * FOCAL) / d), Math.round(HORIZON + (y * FOCAL) / d + cam.bob)];

/** 한 점. 카메라 뒤(가까운 면 앞)는 null */
export function project(p: V3, cam: ProjCam): P2 | null {
  const v = toCam(p, cam);
  return v[2] < NEAR ? null : toScreen(v, cam);
}

/** 다각형을 가까운 면에서 잘라 SVG points 문자열로. 다 잘려 나가면 null */
export function clipPoly(world: readonly V3[], cam: ProjCam): string | null {
  const vs = world.map((p) => toCam(p, cam));
  const out: V3[] = [];
  vs.forEach((a, i) => {
    const b = vs[(i + 1) % vs.length]!;
    const ain = a[2] >= NEAR;
    const bin = b[2] >= NEAR;
    if (ain) out.push(a);
    if (ain !== bin) {
      const t = (NEAR - a[2]) / (b[2] - a[2]);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, NEAR]);
    }
  });
  return out.length < 3 ? null : out.map((v) => toScreen(v, cam).join(",")).join(" ");
}

/** x가 일정한 세로 면 (z0~z1, y0~y1) */
export const quadX = (x: number, y0: number, y1: number, z0: number, z1: number): V3[] => [
  [x, y0, z0],
  [x, y0, z1],
  [x, y1, z1],
  [x, y1, z0],
];

/** z가 일정한 세로 면 (x0~x1, y0~y1) */
export const quadZ = (z: number, x0: number, x1: number, y0: number, y1: number): V3[] => [
  [x0, y0, z],
  [x1, y0, z],
  [x1, y1, z],
  [x0, y1, z],
];

/** y가 일정한 가로 면 (x0~x1, z0~z1) */
export const quadY = (y: number, x0: number, x1: number, z0: number, z1: number): V3[] => [
  [x0, y, z0],
  [x1, y, z0],
  [x1, y, z1],
  [x0, y, z1],
];
