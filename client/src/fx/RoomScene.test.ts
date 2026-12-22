import { project } from "./proj";
import { roomCam, zoomAt } from "./RoomScene";

it("카메라는 문 쪽으로만 다가가고, 가장 가까이 가도 문틈(문 아래)이 화면 안에 남는다", () => {
  const start = roomCam(zoomAt("center", 0), 0);
  const mid = roomCam(zoomAt("toward_door", 1), 1);
  const end = roomCam(zoomAt("at_door", 1), 1);
  expect(start.z).toBeLessThan(mid.z);
  expect(mid.z).toBeLessThan(end.z);
  // 문 아래 가운데 (x 0.9, 바닥 1.2, 안쪽 벽 4.4)
  const gap = project([0.9, 1.2, 4.4], end)!;
  expect(gap).not.toBeNull();
  expect(gap[1]).toBeLessThan(240);
  expect(gap[0]).toBeGreaterThan(40);
  expect(gap[0]).toBeLessThan(280);
});
