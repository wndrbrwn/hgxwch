import { ApiError } from "../client";
import type { SseEvent } from "../types";
import { MockApiClient } from "./server";

async function start() {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  await api.createSession({ difficulty: "normal", record_input: true });
  return api;
}

describe("MockApiClient 화면 전환", () => {
  it("회원정보 재확인 → 모뎀 → 메인 메뉴 → 동호회 → 대화방", async () => {
    const api = await start();
    expect((await api.getState()).screen).toBe("member_check");

    const r1 = await api.action({ type: "signup", real_name: "홍길동", handle: "나그네" });
    expect(r1.accepted).toBe(true);
    expect(r1.events).toContainEqual({ type: "state_patch", patch: { handle: "나그네", screen: "modem" } });

    await api.action({ type: "move", screen: "main_menu" });
    expect(await api.getState()).toMatchObject({ screen: "main_menu", connected: true });

    await api.action({ type: "move", screen: "club" });
    const r4 = await api.action({ type: "move", screen: "chat_room" });
    const s = await api.getState();
    expect(s.screen).toBe("chat_room");
    expect(s.room?.members[0]).toBe("나그네");
    expect(s.room?.displayed_count).toBe(s.room?.members.length);
    expect(r4.events.some((e) => e.type === "system")).toBe(true);

    await api.action({ type: "move", screen: "club" });
    expect((await api.getState()).room ?? null).toBeNull();
  });

  it("회원정보 재확인 전에는 이동을 받지 않는다", async () => {
    const api = await start();
    const r = await api.action({ type: "move", screen: "main_menu" });
    expect(r.accepted).toBe(false);
    expect((await api.getState()).screen).toBe("member_check");
  });

  it("본명·대화명 길이를 넘으면 받지 않는다", async () => {
    const api = await start();
    expect((await api.action({ type: "signup", real_name: "가".repeat(11), handle: "a" })).accepted).toBe(false);
    expect((await api.action({ type: "signup", real_name: " ", handle: "a" })).accepted).toBe(false);
  });

  it("대화방 메시지에 입력 중 → 조각 메시지 → done 순으로 반응한다", async () => {
    const api = await start();
    await api.action({ type: "signup", real_name: "홍길동", handle: "나그네" });
    await api.action({ type: "move", screen: "chat_room" });
    const out: SseEvent[] = [];
    for await (const e of api.sendMessage({ channel: "room", text: "하이루", client_msg_id: "c1" })) out.push(e);

    expect(out[0]).toEqual({ type: "npc_typing", handle: "0000", typing: true });
    const msgs = out.filter((e) => e.type === "npc_message");
    expect(msgs.map((m) => m.chunk).join("")).toBe("공지 정리 중임. 나중에.");
    expect(msgs.at(-1)?.done).toBe(true);
    expect(msgs.slice(0, -1).every((m) => !m.done)).toBe(true);
  });

  it("대화방 밖에서 메시지를 보내면 오류", async () => {
    const api = await start();
    const it = api.sendMessage({ channel: "room", text: "a", client_msg_id: "c" });
    await expect(it.next()).rejects.toBeInstanceOf(ApiError);
  });
});
