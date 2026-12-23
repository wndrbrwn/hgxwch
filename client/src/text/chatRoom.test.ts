import { ROOM_HELP, ROOM_HINT_ITEMS, roomCommand } from "./chatRoom";

it("안내에 적힌 명령은 모두 듣고, 숫자 0과 보통 말은 명령이 아니다", () => {
  for (const h of ROOM_HINT_ITEMS) expect(roomCommand(h.input), h.input).not.toBeNull();
  for (const t of ["/나가기", "/q", "/Q", "/ㅂ"]) expect(roomCommand(t)).toEqual({ kind: "move", to: "club" });
  for (const t of ["0", "안녕", "constructor", "/없는명령"]) expect(roomCommand(t), t).toBeNull();
  expect(ROOM_HELP.join()).toContain("/저장로그");
  // 서버가 콘텐츠의 이 값과 맞춰 본다
  expect(roomCommand("/저장로그")).toEqual({ kind: "server", value: "/저장로그" });
});
