import { readFileSync, readdirSync } from "node:fs";
import { initialGameState, reduce } from "../game/state";
import { isExit } from "./commands";
import { isHungUp, joinedLine, leftLine, noteFrom, OUTSIDE, presenceOf } from "./serverLines";

it("스스로 만든 입장·퇴장 줄과 콘텐츠의 줄을 모두 알아본다", () => {
  expect(presenceOf(joinedLine("0000"))).toEqual({ handle: "0000", joined: true });
  expect(presenceOf(leftLine("별사탕★"))).toEqual({ handle: "별사탕★", joined: false });
  expect(presenceOf("[별사탕] 은하수님이 퇴장하셨습니다")).toBeNull();
  const dir = "../content/acts/";
  const lines = readdirSync(dir).flatMap((f) => [...readFileSync(dir + f, "utf8").matchAll(/system_msg: "([^"]*님이 [입퇴]장[^"]*)"/g)].map((m) => m[1]!));
  expect(lines.length).toBeGreaterThan(5);
  for (const l of lines) expect(presenceOf(l), l).not.toBeNull();
});

it("쪽지 도착과 접속 종료 줄을 알아본다", () => {
  expect(noteFrom("쪽지가 도착했습니다. (보낸 사람: HGXWCH)")).toBe("HGXWCH");
  expect(noteFrom("쪽지가 도착했습니다. (보낸 사람: )")).toBe("");
  expect(noteFrom("다른 알림")).toBeNull();
  expect(isHungUp("접속을 종료합니다. ")).toBe(true);
});

it("게임 밖 안내의 머리말은 서버와 같다", () => {
  expect(readFileSync("../server/app/ai/written.py", "utf8")).toContain(`OUTSIDE = "${OUTSIDE}"`);
});

it("나가기 명령은 어느 화면에서나 같다", () => {
  for (const t of ["0", "/나가기", "/q", "/Q", " /ㅂ "]) expect(isExit(t), t).toBe(true);
  for (const t of ["", "q", "00", "나가기"]) expect(isExit(t), t).toBe(false);
});

it("따라 치던 사람이 나가면 어느 쪽 알림으로 와도 따라 치기를 멈춘다", () => {
  const s = { ...initialGameState, mirror: "은하수" };
  const run = (event: object) => reduce(s, { type: "sse", event } as never).mirror;
  expect(run({ type: "event", event_id: "x", step: "system_msg", text: "*** 은하수 님이 퇴장하셨습니다 ***" })).toBeNull();
  expect(run({ type: "npc_leave", handle: "은하수" })).toBeNull();
  expect(run({ type: "npc_leave", handle: "0000" })).toBe("은하수");
});
