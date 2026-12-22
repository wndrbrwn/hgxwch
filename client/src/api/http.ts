// 실제 서버(FastAPI) 클라이언트. 경로와 헤더는 shared/openapi.json을 따른다.
import { ApiError, type ApiClient } from "./client";
import { parseSse } from "./sse";
import type {
  ActionResult,
  BbsSearchResponse,
  AdvanceResponse,
  CreateSessionRequest,
  CreateSessionResponse,
  ErrorBody,
  GameAction,
  HomepagePage,
  LetterView,
  SendMessageRequest,
  SessionState,
  SseEvent,
  ChoiceRequest,
  ChoiceResponse,
} from "./types";

type FetchFn = typeof fetch;

export class HttpApiClient implements ApiClient {
  private sessionId: string | null = null;
  private token: string | null = null;

  constructor(
    private readonly baseUrl = "",
    private readonly fetchFn: FetchFn = (...args) => fetch(...args),
  ) {}

  async createSession(req: CreateSessionRequest): Promise<CreateSessionResponse> {
    const res = await this.request("/api/sessions", { method: "POST", body: req }, false);
    const out = (await res.json()) as CreateSessionResponse;
    this.sessionId = out.session_id;
    this.token = out.token;
    return out;
  }

  async resume(id: string, token: string): Promise<SessionState> {
    this.sessionId = id;
    this.token = token;
    try {
      return await this.getState();
    } catch (err) {
      this.sessionId = null;
      this.token = null;
      throw err;
    }
  }

  credentials(): { id: string; token: string } | null {
    return this.sessionId && this.token ? { id: this.sessionId, token: this.token } : null;
  }

  async getState(): Promise<SessionState> {
    const res = await this.request(this.path("/state"), { method: "GET" });
    return (await res.json()) as SessionState;
  }

  async action(action: GameAction): Promise<ActionResult> {
    const res = await this.request(this.path("/actions"), { method: "POST", body: action });
    return (await res.json()) as ActionResult;
  }

  async advance(): Promise<AdvanceResponse> {
    const res = await this.request(this.path("/advance"), { method: "POST" });
    return (await res.json()) as AdvanceResponse;
  }

  async getLetter(version: string): Promise<LetterView> {
    const res = await this.request(this.path(`/letters/${encodeURIComponent(version)}`), { method: "GET" });
    return (await res.json()) as LetterView;
  }

  async choose(req: ChoiceRequest): Promise<ChoiceResponse> {
    const res = await this.request(this.path("/choices"), { method: "POST", body: req });
    return (await res.json()) as ChoiceResponse;
  }

  async searchBbs(q: string, page: number): Promise<BbsSearchResponse> {
    const qs = new URLSearchParams({ q, page: String(page) });
    const res = await this.request(`${this.path("/bbs/search")}?${qs.toString()}`, { method: "GET" });
    return (await res.json()) as BbsSearchResponse;
  }

  async getHomepage(page: string): Promise<HomepagePage> {
    const res = await this.request(this.path(`/homepage/${encodeURIComponent(page)}`), { method: "GET" });
    return (await res.json()) as HomepagePage;
  }

  async *sendMessage(req: SendMessageRequest, signal?: AbortSignal): AsyncGenerator<SseEvent> {
    const res = await this.request(this.path("/messages"), {
      method: "POST",
      body: req,
      signal,
      accept: "text/event-stream",
    });
    if (!res.body) return;
    yield* parseSse(res.body);
  }

  async *events(signal?: AbortSignal): AsyncGenerator<SseEvent> {
    // EventSource는 X-Session-Token 헤더를 못 보내므로 fetch 스트림을 직접 읽는다.
    const res = await this.request(this.path("/events"), {
      method: "GET",
      signal,
      accept: "text/event-stream",
    });
    if (!res.body) return;
    yield* parseSse(res.body);
  }

  private path(suffix: string): string {
    if (!this.sessionId) throw new Error("세션이 없다. createSession을 먼저 호출한다.");
    return `/api/sessions/${encodeURIComponent(this.sessionId)}${suffix}`;
  }

  private async request(
    path: string,
    opts: { method: string; body?: unknown; signal?: AbortSignal; accept?: string },
    auth = true,
  ): Promise<Response> {
    const headers: Record<string, string> = { Accept: opts.accept ?? "application/json" };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (auth && this.token) headers["X-Session-Token"] = this.token;
    const res = await this.fetchFn(this.baseUrl + path, {
      method: opts.method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: opts.signal,
    });
    if (!res.ok) {
      let body: ErrorBody | null = null;
      try {
        const j = (await res.json()) as Partial<ErrorBody> & { detail?: unknown };
        if (typeof j.code === "string" && typeof j.message === "string") {
          body = { code: j.code, message: j.message };
        } else if (typeof j.detail === "string") {
          // FastAPI HTTPException 모양 {"detail": "quit_interrupted"}
          body = { code: j.detail, message: j.detail };
        }
      } catch {
        // 본문이 JSON이 아니면 상태 코드만 남긴다
      }
      throw new ApiError(res.status, body);
    }
    return res;
  }
}
