import { ApiError } from "./client";
import { HttpApiClient } from "./http";
import type { CreateSessionResponse, SessionState } from "./types";

const state: SessionState = {
  session_id: "s1",
  act: 1,
  night: "n1",
  game_clock: "1999-12-27T23:00:00",
  difficulty: "normal",
  screen: "member_check",
  connected: false,
  clues: [],
  letters: [],
  rule_notes: [],
  unlocked_areas: [],
};

type Call = { url: string; init: RequestInit };

function fakeFetch(responses: Response[]) {
  const calls: Call[] = [];
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const r = responses.shift();
    if (!r) throw new Error("응답 없음");
    return r;
  }) as typeof fetch;
  return { fn, calls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const created: CreateSessionResponse = { session_id: "s 1", token: "tok", state };

describe("HttpApiClient", () => {
  it("세션 생성 뒤 경로와 X-Session-Token을 붙인다", async () => {
    const { fn, calls } = fakeFetch([json(created, 201), json({ accepted: true, events: [] })]);
    const api = new HttpApiClient("", fn);
    await api.createSession({ difficulty: "normal", record_input: true });
    await api.action({ type: "move", screen: "main_menu" });

    expect(calls[0]?.url).toBe("/api/sessions");
    expect(new Headers(calls[0]?.init.headers).get("X-Session-Token")).toBeNull();
    expect(calls[1]?.url).toBe("/api/sessions/s%201/actions");
    expect(calls[1]?.init.method).toBe("POST");
    const h = new Headers(calls[1]?.init.headers);
    expect(h.get("X-Session-Token")).toBe("tok");
    expect(h.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(calls[1]?.init.body))).toEqual({ type: "move", screen: "main_menu" });
  });

  it("세션 없이 부르면 요청 전에 실패한다", async () => {
    const { fn, calls } = fakeFetch([]);
    await expect(new HttpApiClient("", fn).getState()).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it("오류 응답을 ApiError로 바꾼다", async () => {
    const { fn } = fakeFetch([json(created, 201), json({ code: "session_not_found", message: "x" }, 404)]);
    const api = new HttpApiClient("", fn);
    await api.createSession({ difficulty: "normal", record_input: true });
    const err = await api.getState().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(404);
    expect((err as ApiError).body?.code).toBe("session_not_found");
  });

  it("메시지 응답을 SSE로 읽는다", async () => {
    const sse = new Response(
      'data: {"type":"npc_typing","handle":"0000","typing":true}\n\n',
      { headers: { "Content-Type": "text/event-stream" } },
    );
    const { fn, calls } = fakeFetch([json(created, 201), sse]);
    const api = new HttpApiClient("", fn);
    await api.createSession({ difficulty: "normal", record_input: true });
    const out = [];
    for await (const e of api.sendMessage({ channel: "room", text: "하이", client_msg_id: "c1" })) out.push(e);
    expect(out).toEqual([{ type: "npc_typing", handle: "0000", typing: true }]);
    expect(calls[1]?.url).toBe("/api/sessions/s%201/messages");
    expect(new Headers(calls[1]?.init.headers).get("Accept")).toBe("text/event-stream");
  });
});
