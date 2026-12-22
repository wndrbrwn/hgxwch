import { apply, viewProjection } from "../room3d/engine";
import { ROOM } from "../scenes/brotherRoom";
import { roomCam, STOP_BEFORE_DOOR, zoomAt } from "./RoomScene";

it("카메라는 문 쪽으로만 다가가고, 가장 가까이 가도 문틈(문 아래)이 화면 안에 남는다", () => {
  const start = roomCam(zoomAt("center", 0));
  const mid = roomCam(zoomAt("toward_door", 1));
  const end = roomCam(zoomAt("at_door", 1));
  expect(start.pos[2]).toBeGreaterThan(mid.pos[2]);
  expect(mid.pos[2]).toBeGreaterThan(end.pos[2]);
  expect(end.pos[2] - ROOM.back).toBeCloseTo(STOP_BEFORE_DOOR);
  // 문 아래 가운데
  const vp = viewProjection(end, 4 / 3);
  const [x, y] = apply(vp, [0.9, 0, ROOM.back]);
  const w = vp[3]! * 0.9 + vp[11]! * ROOM.back + vp[15]!;
  expect(w).toBeGreaterThan(0);
  expect(Math.abs(x / w)).toBeLessThan(0.6);
  expect(y / w).toBeGreaterThan(-1);
});
