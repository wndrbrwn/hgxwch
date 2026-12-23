// 화면(정적 파일)과 같은 주소에서 /api를 서버로 넘기는 앞단. 정적 파일은 Cloudflare가 바로 주므로 여기 오지 않는다.
// 접속 주소는 Cloudflare가 적는 CF-Connecting-IP만 믿고, 플레이어가 보낸 주소 헤더는 버린다.

export interface Env {
  ORIGIN: string; // 서버 주소. 예: https://이름.onrender.com
  EDGE_SECRET: string; // 서버의 EDGE_SECRET과 같은 값 (wrangler secret put)
}

const MAX_BODY = 600_000; // 서버의 /api/sessions/restore 상한과 같다
const PASS = ["accept", "content-type", "content-length", "x-session-token"];

function problem(status: number, code: string): Response {
  return Response.json({ code, message: code }, { status, headers: { "Cache-Control": "no-store" } });
}

export function forwardHeaders(from: Headers, secret: string): Headers {
  const out = new Headers();
  for (const name of PASS) {
    const value = from.get(name);
    if (value !== null) out.set(name, value);
  }
  out.set("X-Edge-Secret", secret);
  out.set("X-Client-IP", from.get("CF-Connecting-IP") ?? "unknown");
  return out;
}

export async function handle(request: Request, env: Env, send: typeof fetch = fetch): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/")) return problem(404, "not_found");
  if (request.method !== "GET" && request.method !== "POST") return problem(405, "method_not_allowed");
  if (!env.ORIGIN || !env.EDGE_SECRET) return problem(503, "edge_not_configured");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return problem(413, "body_too_large");
  const target = new URL(env.ORIGIN);
  target.pathname = url.pathname;
  target.search = url.search;
  const init: RequestInit & { duplex?: "half" } = {
    method: request.method,
    headers: forwardHeaders(request.headers, env.EDGE_SECRET),
    redirect: "manual", // 비밀값이 다른 주소로 따라가지 않게
    signal: request.signal, // 화면을 닫으면 서버 쪽 스트림도 닫는다
  };
  if (request.method === "POST" && request.body) {
    init.body = request.body;
    init.duplex = "half";
  }
  let answer: Response;
  try {
    answer = await send(target.toString(), init);
  } catch {
    return problem(502, "origin_unreachable");
  }
  if (answer.status >= 300 && answer.status < 400) return problem(502, "origin_redirect");
  // 본문은 받는 대로 흘려보낸다 (SSE). 모아 두지 않는다
  const headers = new Headers(answer.headers);
  headers.set("Cache-Control", "no-store, no-transform");
  return new Response(answer.body, { status: answer.status, headers });
}

export default {
  fetch: (request: Request, env: Env): Promise<Response> => handle(request, env),
};
