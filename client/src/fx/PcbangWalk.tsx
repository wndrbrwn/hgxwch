// 4막 PC방: 입구에서 자리까지 걸어가는 30초 1인칭 장면 (act4.yaml ev_arrive optional_first_person).
// 사람이 만든 로우폴리 영상이 오기 전까지 쓰는 대체 그림이다 (AI_TELLS.md).
// 통로 양쪽에 모니터와 손님 뒷모습이 늘어서 있고, 끝에서 오른쪽 빈자리(양복 윗도리, 움직이는 커서)로 고개를 돌린다.
// 움직임은 1/4초 계단식(부드러운 전환 없음), 밝기는 고정, 소리는 따로 내지 않는다. 얼굴은 그리지 않는다.
import { useEffect, useState } from "react";

export const WALK_SEC = 30;
/** 한 칸 움직이는 간격. 캠코더처럼 끊겨 보이게 */
export const WALK_STEP_MS = 250;

/** 통로 자리 줄 (깊이). 빈자리는 오른쪽 EMPTY_ROW번째 */
const ROWS = [3, 5, 7, 9, 11, 13, 15];
export const EMPTY_ROW = 15;
const FOCAL = 120;
const HORIZON = 118;

export interface WalkCamera {
  /** 앞으로 간 거리 */
  z: number;
  /** 오른쪽으로 돌린 정도 (0~1) */
  pan: number;
  /** 걸음에 따른 위아래 흔들림 (px) */
  bob: number;
}

/**
 * 진행(0~1)에 따른 카메라. 0~0.7 걷기, 0.7~0.85 빈자리 앞에서 오른쪽으로 돌기, 나머지는 멈춰 본다.
 * 소수 둘째 자리에서 끊어 계단처럼 움직인다.
 */
export function walkCamera(progress: number): WalkCamera {
  const p = Math.min(1, Math.max(0, progress));
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const walk = Math.min(1, p / 0.7);
  const z = r2((EMPTY_ROW - 0.5) * walk);
  const pan = r2(Math.min(1, Math.max(0, (p - 0.7) / 0.15)));
  const bob = walk < 1 ? Math.round(Math.sin(walk * Math.PI * 18) * 2) : 0;
  return { z, pan, bob };
}

/** 끝에서 오른쪽으로 도는 최대 각도 (라디안, 약 72도). 빈자리 모니터를 마주 본다 */
export const MAX_YAW = 1.25;

/** 카메라 바로 앞 자르는 거리. 이보다 가까운 부분은 잘라 낸다 (통째로 사라지지 않게) */
const NEAR = 0.2;

type V = [number, number, number];
type P = [number, number];

/** 세상 좌표(x 옆, y 아래, z 앞) → 카메라 좌표 [옆, 아래, 깊이]. 오른쪽으로 돌면 오른쪽 것이 가운데로 온다 */
function toCam(x: number, y: number, z: number, cam: WalkCamera): V {
  const yaw = cam.pan * MAX_YAW;
  const d0 = z - cam.z;
  return [x * Math.cos(yaw) - d0 * Math.sin(yaw), y, x * Math.sin(yaw) + d0 * Math.cos(yaw)];
}

const toScreen = ([x, y, d]: V, cam: WalkCamera): P => [Math.round(160 + (x * FOCAL) / d), Math.round(HORIZON + (y * FOCAL) / d + cam.bob)];

/** 세상 좌표를 화면으로. 카메라 뒤(가까운 면 앞)는 null */
export function project(x: number, y: number, z: number, cam: WalkCamera): P | null {
  const v = toCam(x, y, z, cam);
  return v[2] < NEAR ? null : toScreen(v, cam);
}

/** 다각형을 가까운 면에서 잘라 화면 좌표 문자열로. 다 잘려 나가면 null */
export function clipPoly(world: V[], cam: WalkCamera): string | null {
  const vs = world.map(([x, y, z]) => toCam(x, y, z, cam));
  const out: V[] = [];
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
const sideQuad = (x: number, y0: number, y1: number, z0: number, z1: number): V[] => [
  [x, y0, z0],
  [x, y0, z1],
  [x, y1, z1],
  [x, y1, z0],
];

function Poly({ world, cam, fill }: { world: V[]; cam: WalkCamera; fill: string }) {
  const pts = clipPoly(world, cam);
  return pts ? <polygon points={pts} fill={fill} /> : null;
}

/** 한 자리: 책상, 통로 쪽을 보는 모니터, 의자 등판, 손님 뒷모습 (빈자리는 양복 윗도리와 깜박이는 커서) */
function Seat({ side, z, cam, empty, blink }: { side: -1 | 1; z: number; cam: WalkCamera; empty: boolean; blink: boolean }) {
  const x0 = side * 1.1;
  const x1 = side * 2.4;
  const monX = x1 - side * 0.3;
  const chairX = x0 + side * 0.25;
  const desk: V[] = [
    [x0, 0.2, z - 0.6],
    [x1, 0.2, z - 0.6],
    [x1, 0.2, z + 0.6],
    [x0, 0.2, z + 0.6],
  ];
  const head = toCam(x0 + side * 0.45, -0.55, z, cam);
  const s = FOCAL / Math.max(NEAR, head[2]);
  const h = head[2] >= NEAR ? toScreen(head, cam) : null;
  return (
    <g>
      <Poly world={desk} cam={cam} fill="#2d2a26" />
      <Poly world={sideQuad(monX, -0.6, 0.2, z - 0.4, z + 0.4)} cam={cam} fill={empty ? "#1d2a3a" : "#24364d"} />
      {empty && blink && <Poly world={sideQuad(monX - side * 0.01, -0.3, -0.24, z - 0.2, z - 0.16)} cam={cam} fill="#c8c8c8" />}
      <Poly world={sideQuad(chairX, -0.1, 0.55, z - 0.32, z + 0.32)} cam={cam} fill="#1e1d1c" />
      {empty ? (
        // 의자에 걸린 양복 윗도리: 어깨선만
        <Poly world={sideQuad(chairX - side * 0.03, -0.14, 0.3, z - 0.34, z + 0.34)} cam={cam} fill="#2a2c33" />
      ) : (
        // 손님 뒷모습: 머리와 어깨 덩어리. 아무도 돌아보지 않는다
        h && (
          <g fill="#141414">
            <ellipse cx={h[0]} cy={h[1]} rx={s * 0.17} ry={s * 0.2} />
            <ellipse cx={h[0]} cy={h[1] + s * 0.35} rx={s * 0.32} ry={s * 0.2} />
          </g>
        )
      )}
    </g>
  );
}

const BACK_Z = 18;

export function PcbangWalkScene({ progress }: { progress: number }) {
  const cam = walkCamera(progress);
  const blink = Math.floor(progress * WALK_SEC * 2) % 2 === 0;
  // 먼 것부터 그린다
  const seats = [...ROWS]
    .sort((a, b) => b - a)
    .flatMap((z) => [
      <Seat key={`l${z}`} side={-1} z={z} cam={cam} empty={false} blink={blink} />,
      <Seat key={`r${z}`} side={1} z={z} cam={cam} empty={z === EMPTY_ROW} blink={blink} />,
    ]);
  const back: V[] = [
    [-2.6, -1.2, BACK_Z],
    [2.6, -1.2, BACK_Z],
    [2.6, 0.9, BACK_Z],
    [-2.6, 0.9, BACK_Z],
  ];
  return (
    <svg className="room-scene" viewBox="0 0 320 240" role="img" aria-label="PC방 통로">
      {/* 천장과 바닥은 지평선 위아래로 (고개만 옆으로 돌아서 지평선 높이는 그대로), 안쪽 벽은 옛 호프집 나무 벽 */}
      <rect width="320" height={HORIZON + cam.bob} fill="#18181a" />
      <rect y={HORIZON + cam.bob} width="320" height={240 - HORIZON - cam.bob} fill="#211f1b" />
      <Poly world={sideQuad(-2.6, -1.2, 0.9, 0, BACK_Z)} cam={cam} fill="#151517" />
      <Poly world={sideQuad(2.6, -1.2, 0.9, 0, BACK_Z)} cam={cam} fill="#151517" />
      <Poly world={back} cam={cam} fill="#2a231c" />
      {/* 천장 형광등 */}
      {[4, 8, 12, 16].map((z) => (
        <Poly
          key={z}
          world={[
            [-0.35, -1.19, z - 0.3],
            [0.35, -1.19, z - 0.3],
            [0.35, -1.19, z + 0.3],
            [-0.35, -1.19, z + 0.3],
          ]}
          cam={cam}
          fill="#74766f"
        />
      ))}
      {seats}
    </svg>
  );
}

/** 30초 동안 걷고 onDone. 스페이스(입력칸이 비었을 때)·클릭으로 건너뛴다. 효과 끔(fx 0)이면 바로 끝낸다. */
export function PcbangWalk({ fx, onDone }: { fx: number; onDone: () => void }) {
  const [tick, setTick] = useState(0);
  const total = (WALK_SEC * 1000) / WALK_STEP_MS;
  useEffect(() => {
    if (fx <= 0) return onDone();
    const id = setInterval(() => setTick((t) => t + 1), WALK_STEP_MS);
    const key = (e: KeyboardEvent) => {
      // 대화창에 글을 치는 중이면 띄어쓰기로 받는다 (빈 입력칸일 때만 건너뛰기)
      const t = e.target;
      if (t instanceof HTMLInputElement && t.value !== "") return;
      if (e.key === " ") {
        e.preventDefault();
        onDone();
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      clearInterval(id);
      window.removeEventListener("keydown", key);
    };
  }, [fx, onDone]);
  useEffect(() => {
    if (tick >= total) onDone();
  }, [tick, total, onDone]);
  if (fx <= 0) return null;
  return (
    <div className="of-still" onClick={onDone}>
      <PcbangWalkScene progress={Math.min(1, tick / total)} />
      <span className="of-still-osd">▶ PLAY</span>
      <span className="of-walk-skip dim">스페이스 : 건너뛰기</span>
    </div>
  );
}
