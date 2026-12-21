// 동생 방 영상의 한 장면. 사람이 찍은 영상이 오기 전까지 쓰는 대체 그림이다 (AI_TELLS.md).
// 텅 빈 방, 책상, 의자, 벽의 포스터 자국, 닫힌 문. 카메라는 문 쪽으로만 다가가고, 문은 열리지 않는다.
// 움직임은 초 단위 계단식(부드러운 전환 없음), 밝기는 고정. 문틈 빛만 마지막에 희미하게 든다.

export type Camera = "center" | "toward_door" | "at_door";

/** 확대 기준점: 문 아래쪽. 가장 가까이 가도 문틈이 화면 안에 남는다 */
const DOOR = { x: 222, y: 150 };

/** 카메라 위치별 확대 범위 [재생 시작, 재생 끝] */
export const ZOOM: Record<Camera, [number, number]> = {
  center: [1, 1],
  toward_door: [1, 1.5],
  at_door: [1.5, 2.6],
};

/** 재생 진행(0~1)에 따른 확대 배율. 소수 둘째 자리에서 끊어 계단처럼 움직인다. */
export function zoomAt(camera: Camera, progress: number): number {
  const [a, b] = ZOOM[camera];
  const p = Math.min(1, Math.max(0, progress));
  return Math.round((a + (b - a) * p) * 100) / 100;
}

export function RoomScene(props: { camera: Camera; progress: number; doorLight: boolean }) {
  const z = zoomAt(props.camera, props.progress);
  const tf = `translate(${DOOR.x} ${DOOR.y}) scale(${z}) translate(${-DOOR.x} ${-DOOR.y})`;
  return (
    <svg className="room-scene" viewBox="0 0 320 240" role="img" aria-label="빈 방">
      <rect width="320" height="240" fill="#111" />
      <g transform={tf}>
        {/* 천장, 바닥, 옆벽 */}
        <polygon points="0,0 320,0 250,70 110,70" fill="#1c1c1e" />
        <polygon points="0,240 320,240 250,180 110,180" fill="#26241f" />
        <polygon points="0,0 110,70 110,180 0,240" fill="#232326" />
        <polygon points="320,0 250,70 250,180 320,240" fill="#202023" />
        {/* 안쪽 벽 */}
        <rect x="110" y="70" width="140" height="110" fill="#2b2b2e" />
        {/* 포스터 자국: 벽보다 조금 밝은 네모 두 개 */}
        <rect x="122" y="84" width="26" height="36" fill="#323235" />
        <rect x="154" y="90" width="20" height="26" fill="#303033" />
        {/* 닫힌 문 */}
        <rect x="205" y="95" width="35" height="85" fill="#1a1918" stroke="#141313" />
        <rect x="233" y="138" width="3" height="3" fill="#3a3a3a" />
        {props.doorLight && <rect className="room-door-light" x="206" y="178" width="33" height="2" fill="#8a8470" />}
        {/* 책상과 의자 (왼쪽 벽 쪽) */}
        <polygon points="40,160 100,150 100,158 40,170" fill="#33302b" />
        <rect x="44" y="170" width="3" height="30" fill="#2a2824" />
        <rect x="95" y="158" width="3" height="26" fill="#2a2824" />
        <rect x="112" y="168" width="18" height="3" fill="#302d29" />
        <rect x="128" y="150" width="3" height="20" fill="#302d29" />
        <rect x="113" y="171" width="2" height="16" fill="#2a2824" />
        <rect x="127" y="171" width="2" height="16" fill="#2a2824" />
      </g>
    </svg>
  );
}
