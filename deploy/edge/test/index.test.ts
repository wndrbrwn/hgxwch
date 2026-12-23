import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { handle } from "../src/index.ts";

const env = { ORIGIN: "https://origin.example", EDGE_SECRET: "s".repeat(32) };
type Seen = { url: string; init: RequestInit };

function spy(answer: () => Response): { seen: Seen[]; send: typeof fetch } {
  const seen: Seen[] = [];
  const send = (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    return answer();
  }) as unknown as typeof fetch;
  return { seen, send };
}

test("접속 주소는 Cloudflare가 적은 것만 넘기고 꾸민 헤더는 버린다", async () => {
  const { seen, send } = spy(() => new Response("ok"));
  const headers = {
    "CF-Connecting-IP": "203.0.113.5",
    "X-Client-IP": "127.0.0.1",
    "X-Forwarded-For": "127.0.0.1",
    "X-Edge-Secret": "forged",
    "X-Session-Token": "tok",
    Cookie: "a=b",
  };
  await handle(new Request("https://game.example/api/sessions/x/state?q=1", { headers }), env, send);
  const sent = new Headers(seen[0].init.headers);
  assert.equal(seen[0].url, "https://origin.example/api/sessions/x/state?q=1");
  assert.equal(sent.get("x-client-ip"), "203.0.113.5");
  assert.equal(sent.get("x-edge-secret"), env.EDGE_SECRET);
  assert.equal(sent.get("x-session-token"), "tok");
  assert.equal(sent.get("x-forwarded-for"), null);
  assert.equal(sent.get("cookie"), null);
});

test("/api가 아닌 길, 다른 메서드, 큰 본문, 빈 설정은 서버에 닿지 않는다", async () => {
  const { seen, send } = spy(() => new Response("ok"));
  const go = async (path: string, init: RequestInit = {}, e = env): Promise<number> =>
    (await handle(new Request(`https://game.example${path}`, init), e, send)).status;
  assert.equal(await go("/healthz"), 404);
  assert.equal(await go("/api/x", { method: "DELETE" }), 405);
  assert.equal(await go("/api/x", { method: "POST", body: "x", headers: { "content-length": "700000" } }), 413);
  assert.equal(await go("/api/x", {}, { ORIGIN: "", EDGE_SECRET: "" }), 503);
  assert.equal(seen.length, 0);
});

test("서버에 닿지 못하거나 다른 곳으로 보내면 502", async () => {
  const down = (async () => {
    throw new TypeError("down");
  }) as unknown as typeof fetch;
  const req = (): Request => new Request("https://game.example/api/x");
  assert.equal((await handle(req(), env, down)).status, 502);
  const moved = spy(() => new Response(null, { status: 302, headers: { Location: "https://evil.example" } }));
  assert.equal((await handle(req(), env, moved.send)).status, 502);
  assert.equal(moved.seen[0].init.redirect, "manual");
});

test("SSE는 끝나기 전에 첫 줄이 도착하고 POST 본문도 그대로 간다", async () => {
  let finish = (): void => {};
  let got = "";
  const server = createServer((req, res) => {
    req.on("data", (d) => (got += d));
    req.on("end", () => {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write("data: 1\n\n");
      finish = () => res.end("data: 2\n\n");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const req = new Request("https://game.example/api/m", { method: "POST", body: '{"text":"안녕"}' });
    const res = await handle(req, { ...env, ORIGIN: origin });
    assert.ok(res.body);
    const reader = res.body.getReader();
    const first = await reader.read(); // 서버는 아직 끝내지 않았다
    assert.equal(new TextDecoder().decode(first.value), "data: 1\n\n");
    assert.equal(got, '{"text":"안녕"}');
    finish();
    const second = await reader.read();
    assert.equal(new TextDecoder().decode(second.value), "data: 2\n\n");
  } finally {
    server.close();
  }
});
