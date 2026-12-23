// 동생 방 영상의 한 장면 (scenes/brotherRoom.ts). 재생 진행에 맞춰 카메라가 문 쪽으로만 걸어 들어간다.
// 사람이 찍은 영상이 오면 바꿀 자리다 (AI_TELLS.md).
import { EMPTY_ROOM } from "../text/tape";
import { useMemo, useRef } from "react";
import type { Camera as ViewCamera } from "../room3d/engine";
import { brotherRoom, DOOR, ROOM } from "../scenes/brotherRoom";
import { SceneCanvas } from "../scenes/SceneCanvas";

export type Camera = "center" | "toward_door" | "at_door";

/** 카메라 위치별 가까워지는 정도 [재생 시작, 재생 끝]. 1은 방 입구, 클수록 문 앞 */
export const ZOOM: Record<Camera, [number, number]> = {
  center: [1, 1],
  toward_door: [1, 1.5],
  at_door: [1.5, 2.6],
};

/** 재생 진행(0~1)에 따른 가까워지는 정도 */
export function zoomAt(camera: Camera, progress: number): number {
  const [a, b] = ZOOM[camera];
  const p = Math.min(1, Math.max(0, progress));
  return Math.round((a + (b - a) * p) * 1000) / 1000;
}

const DOOR_CX = (DOOR.x0 + DOOR.x1) / 2;
/** 문 앞 이만큼에서 멈춘다 (m) */
export const STOP_BEFORE_DOOR = 1.5;

/** 가까워지는 정도 → 카메라. 문을 화면 가운데 쪽에 두고, 다가갈수록 고개를 숙여 문틈이 남는다 */
export function roomCam(zoom: number, t = 0): ViewCamera {
  const k = Math.min(1, Math.max(0, (zoom - 1) / 1.6));
  const x = -0.55 + k * (DOOR_CX + 0.45);
  const z = 0.45 + k * (ROOM.back + STOP_BEFORE_DOOR - 0.45);
  return {
    pos: [x, 1.42 + Math.sin(t * 1.3) * 0.012, z],
    yaw: Math.atan2(x - DOOR_CX, z - ROOM.back) * 0.8 + Math.sin(t * 0.5) * 0.01,
    pitch: -0.1 - k * 0.36 + Math.sin(t * 0.8) * 0.006,
    fov: 1.05,
  };
}

export function RoomScene(props: { camera: Camera; progress: number; doorLight: boolean }) {
  // progress는 1초마다 온다. 그 사이는 천천히 따라가서 걸음처럼 이어진다
  const live = useRef(props);
  live.current = props;
  const def = useMemo(() => {
    let zoom: number | null = null;
    return brotherRoom({
      camera: (t) => {
        const want = zoomAt(live.current.camera, live.current.progress);
        zoom = zoom === null || want < zoom - 0.3 ? want : zoom + (want - zoom) * 0.08;
        return roomCam(zoom, t);
      },
      ink: () => 0.35 + Math.max(0, (zoom ?? 1) - 1) * 0.25,
      doorLight: () => live.current.doorLight,
    });
  }, []);
  return (
    <div className="room-scene" data-door={props.doorLight ? "light" : "dark"}>
      <SceneCanvas def={def} className="room-scene" label={EMPTY_ROOM} fallback={<div className="room-scene" role="img" aria-label={EMPTY_ROOM} />} />
    </div>
  );
}
