import { ApiError } from "./client";
import { ANSWER_MS, HttpApiClient } from "./http";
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
  rule_notes: [], memo: [],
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

  it("답이 끝내 없으면 기다림을 끝내고, 답이 온 스트림은 끊지 않는다", async () => {
    vi.useFakeTimers();
    try {
      let signal: AbortSignal | undefined;
      const hang = ((_: string, init?: RequestInit) => {
        signal = init?.signal ?? undefined;
        return new Promise((_ok, no) => signal?.addEventListener("abort", () => no(signal!.reason)));
      }) as unknown as typeof fetch;
      const replies = [() => Promise.resolve(json(created, 201)), hang, () => Promise.resolve(new Response(new ReadableStream()))];
      const api = new HttpApiClient("", ((...a: Parameters<typeof fetch>) => {
        signal = a[1]?.signal ?? undefined;
        return (replies.shift() as typeof fetch)(...a);
      }) as typeof fetch);
      await api.createSession({ difficulty: "normal", record_input: true });
      const lost = expect(api.advance()).rejects.toBeInstanceOf(TypeError);
      await vi.advanceTimersByTimeAsync(ANSWER_MS);
      await lost;
      const ctrl = new AbortController();
      void api.sendMessage({ channel: "room", text: "안녕", client_msg_id: "c1" }, ctrl.signal).next();
      await vi.advanceTimersByTimeAsync(ANSWER_MS * 2);
      expect(signal?.aborted).toBe(false);
      ctrl.abort(); // 밤이 바뀌면 끊는 것은 그대로다
      expect(signal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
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

  const gone = () => json({ code: "session_not_found", message: "x" }, 404);
  const vaultOf = (blob: string | null) => {
    const v = { blob, load: (id: string) => (id === "s 1" ? v.blob : null), clear: () => void (v.blob = null) };
    return v;
  };

  it("세션이 사라졌으면 봉한 진행으로 한 번 되살리고 원래 요청을 다시 보낸다", async () => {
    const back = { ...created, state: { ...state, game_clock: "1999-12-28T01:00:00" } };
    const { fn, calls } = fakeFetch([json(created, 201), gone(), gone(), json(back, 201), json(state), json(state)]);
    const api = new HttpApiClient("", fn, vaultOf("BLOB"));
    const seen: SessionState[] = [];
    api.onRestored = (s) => seen.push(s);
    await api.createSession({ difficulty: "normal", record_input: true });
    // 두 요청이 함께 404를 받아도 되살리기는 한 번
    await Promise.all([api.getState(), api.getState()]);
    const restores = calls.filter((c) => c.url === "/api/sessions/restore");
    expect(restores).toHaveLength(1);
    expect(JSON.parse(String(restores[0]?.init.body))).toEqual({ blob: "BLOB" });
    expect(seen).toEqual([back.state]);
    expect(calls).toHaveLength(6);
  });

  it("되살린 뒤에도 없다고 하면 거기서 멈춘다", async () => {
    const { fn, calls } = fakeFetch([json(created, 201), gone(), json(created, 201), gone()]);
    const api = new HttpApiClient("", fn, vaultOf("BLOB"));
    await api.createSession({ difficulty: "normal", record_input: true });
    await expect(api.getState()).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(4);
  });

  it("봉한 진행이 깨졌으면 버리고 원래 오류를, 자리가 없으면 남겨 두고 그 오류를 낸다", async () => {
    const bad = vaultOf("BLOB");
    const a = new HttpApiClient("", fakeFetch([gone(), json({ code: "save_invalid", message: "x" }, 422)]).fn, bad);
    await expect(a.resume("s 1", "tok")).rejects.toMatchObject({ status: 404 });
    expect(bad.blob).toBeNull();
    const full = vaultOf("BLOB");
    const b = new HttpApiClient("", fakeFetch([gone(), json({ code: "server_full", message: "x" }, 429)]).fn, full);
    await expect(b.resume("s 1", "tok")).rejects.toMatchObject({ status: 429 });
    expect(full.blob).toBe("BLOB");
  });

  it("서버가 깨어나는 동안(502·503·504)에는 세션 생성을 다시 시도한다. 다른 오류는 바로 낸다", async () => {
    const { fn, calls } = fakeFetch([new Response("", { status: 503 }), new Response("", { status: 502 }), json(created, 201), new Response("", { status: 503 })]);
    const api = new HttpApiClient("", fn, null, 1);
    await api.createSession({ difficulty: "normal", record_input: true });
    expect(calls).toHaveLength(3);
    // 게임 중의 행동은 두 번 보내지 않는다
    await expect(api.action({ type: "move", screen: "club" })).rejects.toMatchObject({ status: 503 });
    expect(calls).toHaveLength(4);
  });

  it("진행 보관은 토큰을 붙여 요청하고, 보관할 것이 없으면 null을 준다", async () => {
    const { fn, calls } = fakeFetch([json(created, 201), json({ blob: "X" }), json({ blob: null })]);
    const api = new HttpApiClient("", fn);
    await api.createSession({ difficulty: "normal", record_input: true });
    expect(await api.save()).toBe("X");
    expect(await api.save()).toBeNull();
    expect(calls[1]?.url).toBe("/api/sessions/s%201/save");
    expect(new Headers(calls[1]?.init.headers).get("X-Session-Token")).toBe("tok");
  });

  it("진행 보관을 모르는 서버에는 다시 묻지 않는다", async () => {
    const { fn, calls } = fakeFetch([json(created, 201), json({ detail: "Not Found" }, 404)]);
    const api = new HttpApiClient("", fn);
    await api.createSession({ difficulty: "normal", record_input: true });
    expect(await api.save()).toBeNull();
    expect(await api.save()).toBeNull();
    expect(calls).toHaveLength(2);
  });
});
