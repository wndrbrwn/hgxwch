// 동생 방 영상의 한 장면. 사람이 찍은 영상이 오기 전까지 쓰는 대체 그림이다 (AI_TELLS.md).
// 텅 빈 방, 책상, 의자, 벽의 포스터 자국, 닫힌 문. 카메라는 문 쪽으로만 걸어 들어가고, 문은 열리지 않는다.
// 로우폴리 원근(fx/proj.ts). 움직임은 계단식(부드러운 전환 없음), 밝기는 고정. 문틈 빛만 마지막에 희미하게 든다.
import { clipPoly, type ProjCam, quadX, quadY, quadZ, type V3 } from "./proj";

export type Camera = "center" | "toward_door" | "at_door";

/** 카메라 위치별 가까워지는 정도 [재생 시작, 재생 끝]. 1은 방 입구, 클수록 문 앞 */
export const ZOOM: Record<Camera, [number, number]> = {
  center: [1, 1],
  toward_door: [1, 1.5],
  at_door: [1.5, 2.6],
};

/** 재생 진행(0~1)에 따른 가까워지는 정도. 소수 둘째 자리에서 끊어 계단처럼 움직인다. */
export function zoomAt(camera: Camera, progress: number): number {
  const [a, b] = ZOOM[camera];
  const p = Math.min(1, Math.max(0, progress));
  return Math.round((a + (b - a) * p) * 100) / 100;
}

// 방 (x 옆, y 아래, z 앞). 눈높이 y=0, 바닥 1.2, 천장 -1.3, 안쪽 벽 z=4.4 (작은 방)
const W = 1.7;
const FLOOR = 1.2;
const CEIL = -1.3;
const BACK = 4.4;
/** 닫힌 문: 안쪽 벽 오른쪽 */
const DOOR = { x0: 0.5, x1: 1.3, top: -0.95 };
const DOOR_CX = (DOOR.x0 + DOOR.x1) / 2;

/** 가까워지는 정도 → 카메라. 문 앞 1.6m에서 멈춘다 (문틈이 화면 아래에 남게). 문을 화면 가운데 쪽에 둔다 */
export function roomCam(zoom: number, progress: number): ProjCam {
  const k = Math.max(0, zoom - 1);
  const x = Math.min(DOOR_CX, (k / 1.6) * 0.6);
  const z = Math.min(BACK - 1.6, 0.3 + k * 1.56);
  const yaw = Math.atan2(DOOR_CX - x, BACK - z) * 0.9;
  // 손에 든 캠코더: 아주 작게 출렁인다 (계단식)
  const bob = Math.round(Math.sin(progress * Math.PI * 14) * (k > 0 ? 1 : 0));
  return { x, z, yaw, bob };
}

function Poly({ w, cam, fill, className }: { w: V3[]; cam: ProjCam; fill: string; className?: string }) {
  const pts = clipPoly(w, cam);
  return pts ? <polygon points={pts} fill={fill} className={className} /> : null;
}

export function RoomScene(props: { camera: Camera; progress: number; doorLight: boolean }) {
  const cam = roomCam(zoomAt(props.camera, props.progress), props.progress);
  const leg = (x: number, z: number, y0: number) => <Poly w={quadZ(z, x - 0.03, x + 0.03, y0, FLOOR)} cam={cam} fill="#2a2824" />;
  return (
    <svg className="room-scene" viewBox="0 0 320 240" role="img" aria-label="빈 방">
      <rect width="320" height="240" fill="#111" />
      {/* 천장, 바닥, 옆벽, 안쪽 벽 */}
      <Poly w={quadY(CEIL, -W, W, 0, BACK)} cam={cam} fill="#1c1c1e" />
      <Poly w={quadY(FLOOR, -W, W, 0, BACK)} cam={cam} fill="#26241f" />
      <Poly w={quadX(-W, CEIL, FLOOR, 0, BACK)} cam={cam} fill="#232326" />
      <Poly w={quadX(W, CEIL, FLOOR, 0, BACK)} cam={cam} fill="#202023" />
      <Poly w={quadZ(BACK, -W, W, CEIL, FLOOR)} cam={cam} fill="#2b2b2e" />
      {/* 포스터 자국: 벽보다 조금 밝은 네모 두 개 */}
      <Poly w={quadZ(BACK - 0.01, -1.3, -0.8, -0.75, -0.05)} cam={cam} fill="#323235" />
      <Poly w={quadZ(BACK - 0.01, -0.6, -0.25, -0.6, -0.12)} cam={cam} fill="#303033" />
      {/* 닫힌 문과 손잡이 */}
      <Poly w={quadZ(BACK - 0.01, DOOR.x0, DOOR.x1, DOOR.top, FLOOR)} cam={cam} fill="#1a1918" />
      <Poly w={quadZ(BACK - 0.02, DOOR.x1 - 0.14, DOOR.x1 - 0.08, 0.18, 0.24)} cam={cam} fill="#3a3a3a" />
      {props.doorLight && (
        <>
          <Poly w={quadZ(BACK - 0.02, DOOR.x0 + 0.02, DOOR.x1 - 0.02, FLOOR - 0.03, FLOOR)} cam={cam} fill="#8a8470" className="room-door-light" />
          <Poly w={quadY(FLOOR - 0.001, DOOR.x0, DOOR.x1, BACK - 0.25, BACK - 0.02)} cam={cam} fill="#3a372e" className="room-door-light" />
        </>
      )}
      {/* 책상 (왼쪽 벽에 붙음)과 밀어 넣은 의자 */}
      {leg(-0.95, 1.6, 0.45)}
      {leg(-0.95, 2.8, 0.45)}
      <Poly w={quadY(0.45, -W, -0.9, 1.5, 2.9)} cam={cam} fill="#33302b" />
      <Poly w={quadX(-0.9, 0.45, 0.52, 1.5, 2.9)} cam={cam} fill="#2b2824" />
      {leg(-0.65, 2.0, 0.75)}
      {leg(-0.65, 2.4, 0.75)}
      <Poly w={quadY(0.75, -1.05, -0.6, 1.95, 2.45)} cam={cam} fill="#302d29" />
      <Poly w={quadX(-0.6, 0.1, 0.75, 1.97, 2.43)} cam={cam} fill="#2c2926" />
    </svg>
  );
}
