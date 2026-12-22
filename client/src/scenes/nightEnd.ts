// 밤이 끝난 뒤의 내 방. 불은 꺼져 있고 아무도 앉아 있지 않다. 방은 room3d/room.ts 그대로, 카메라만 정해 둔다.
import { translation, type Camera, type Light } from "../room3d/engine";
import { buildChair, buildCurtain, buildDoor, buildFlake, buildFurniture, buildLamp, buildShell, CHAIR_OUT, doorModel, FLAKES, flakeAt } from "../room3d/room";
import { calendarPaint, paintRoom, screenPaint, type RoomTiles } from "../room3d/textures";
import type { SceneDef } from "./SceneCanvas";

export interface NightEnd {
  camera: Camera;
  /** 모니터가 아직 켜져 있다 */
  screen: boolean;
  /** 문이 벌어진 정도 (라디안) */
  door: number;
}
/** 정지 화면 id (screens/Modem.tsx NIGHT_END_STILLS) → 컷 */
export const NIGHT_ENDS: Readonly<Record<string, NightEnd>> = {
  // 첫 밤이 시작되기 전. 아직 앉기 전의 방
  room_n0: { camera: { pos: [1.1, 1.45, 1.35], yaw: 0.48, pitch: -0.16, fov: 1.0 }, screen: true, door: 0 },
  room_n1: { camera: { pos: [-0.75, 1.35, 0.35], yaw: -0.42, pitch: -0.2, fov: 0.95 }, screen: true, door: 0 },
  room_n2: { camera: { pos: [0.55, 1.4, -0.3], yaw: -0.2, pitch: 0.02, fov: 0.8 }, screen: false, door: 0 },
  room_n3: { camera: { pos: [0.35, 1.05, -0.35], yaw: -1.62, pitch: -0.3, fov: 0.9 }, screen: false, door: 0 },
  // 달력과, 닫아 두었던 문
  room_n4: { camera: { pos: [-0.35, 1.45, 0.1], yaw: -2.45, pitch: -0.1, fov: 1.0 }, screen: false, door: 0.22 },
};

export function nightEnd(shot: NightEnd, today: number): SceneDef {
  let t: RoomTiles;
  return {
    prepaint(a) {
      t = paintRoom(a);
      a.repaint(t.calendar, calendarPaint(1999, today));
      a.repaint(t.screen, shot.screen ? screenPaint("누리넷", shot === NIGHT_ENDS.room_n0 ? ["ATZ", "OK"] : ["접속을 종료합니다.", "", "NO CARRIER"], true) : (c, w, h) => {
        c.fillStyle = "#0a0c10";
        c.fillRect(0, 0, w, h);
      });
    },
    build(mesh) {
      const still = [
        { mesh: mesh(buildShell(t)) }, { mesh: mesh(buildFurniture(t)) }, { mesh: mesh(buildLamp(t, false)) },
        { mesh: mesh(buildDoor(t)), model: doorModel(shot.door) }, { mesh: mesh(buildChair(t)), model: CHAIR_OUT }, { mesh: mesh(buildCurtain(t, false)) },
      ];
      const flake = mesh(buildFlake(t));
      const lights: Light[] = [
        { pos: [0.92, 1.5, -1.7], color: [1.5, 0.95, 0.45], radius: 1.8 }, // 창밖 가로등
        { pos: [0.6, 1.2, 0.2], color: [0.22, 0.28, 0.48], radius: 2.6 },
        { pos: [1.1, 1.4, 2.5], color: shot.door > 0 ? [1.5, 1.05, 0.55] : [0, 0, 0], radius: 0.9 },
      ];
      if (shot.screen) lights.push({ pos: [0, 1.05, -1.1], color: [0.38, 0.6, 2.0], radius: 1.2 });
      return (time) => ({
        scene: {
          camera: { ...shot.camera, yaw: shot.camera.yaw + Math.sin(time * 0.35) * 0.008 },
          lights, ambient: [0.13, 0.145, 0.24], fog: { color: [0.015, 0.015, 0.03], near: 2.5, far: 9 }, ink: 0.35 + (today - 27) * 0.1, time,
        },
        items: [...still, ...Array.from({ length: FLAKES }, (_, n) => ({ mesh: flake, model: translation(...flakeAt(n, time)) }))],
      });
    },
  };
}
