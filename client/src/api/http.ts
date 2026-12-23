// 실제 서버(FastAPI) 클라이언트. 경로와 헤더는 shared/openapi.json을 따른다.
import { ApiError, isMisconfigured, type ApiClient } from "./client";
import { parseSse, SILENCE_MS } from "./sse";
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
  RestoreSessionRequest,
  SaveSessionResponse,
  SendMessageRequest,
  SessionState,
  SseEvent,
  ChoiceRequest,
  ChoiceResponse,
} from "./types";

type FetchFn = typeof fetch;

/** 봉해 둔 진행을 꺼내는 곳 (브라우저 저장소) */
export interface Vault {
  load(id: string): string | null;
  clear(): void;
}
/** 잠든 서버가 깨어나기를 기다리는 한도와 다시 묻는 간격(ms) */
export const WAKE_MS = 90_000;
export const WAKE_RETRY_MS = 4_000;
/** 이만큼 답이 없으면 선이 죽은 것으로 본다(ms). 막 깨어나는 서버도 이 안에는 답한다 */
export const ANSWER_MS = 60_000;
const WAKING: ReadonlySet<number> = new Set([502, 503, 504]);

interface Opts {
  method: string;
  body?: unknown;
  signal?: AbortSignal;
  accept?: string;
  keepalive?: boolean;
  /** 답을 기다리는 한도(ms). 0이면 signal만 따른다 */
  answerMs?: number;
}

export class HttpApiClient implements ApiClient {
  private sessionId: string | null = null;
  private token: string | null = null;
  private restoring: Promise<boolean> | null = null;
  onRestored: ((session: SessionState) => void) | null = null;

  /** 진행 보관을 모르는 서버로 드러났는가 */
  private noSave = false;

  constructor(
    private readonly baseUrl = "",
    private readonly fetchFn: FetchFn = (...args) => fetch(...args),
    private readonly vault: Vault | null = null,
    private readonly wakeRetryMs = WAKE_RETRY_MS,
  ) {}

  async createSession(req: CreateSessionRequest): Promise<CreateSessionResponse> {
    const res = await this.waking("/api/sessions", { method: "POST", body: req }, false);
    const out = (await res.json()) as CreateSessionResponse;
    this.sessionId = out.session_id;
    this.token = out.token;
    return out;
  }

  async resume(id: string, token: string): Promise<SessionState> {
    this.sessionId = id;
    this.token = token;
    try {
      const res = await this.waking(this.path("/state"), { method: "GET" });
      return (await res.json()) as SessionState;
    } catch (err) {
      this.sessionId = null;
      this.token = null;
      throw err;
    }
  }

  credentials(): { id: string; token: string } | null {
    return this.sessionId && this.token ? { id: this.sessionId, token: this.token } : null;
  }

  async save(): Promise<string | null> {
    // 탭이 가려지는 순간에도 보낸다
    if (this.noSave) return null;
    try {
      const res = await this.request(this.path("/save"), { method: "POST", keepalive: true });
      return ((await res.json()) as SaveSessionResponse).blob;
    } catch (err) {
      // 이 길이 없는 서버다 (세션이 사라진 404는 code가 다르다). 다시 묻지 않는다
      if (!(err instanceof ApiError) || err.status !== 404 || err.body?.code === "session_not_found") throw err;
      this.noSave = true;
      return null;
    }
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
    yield* parseSse(res.body, SILENCE_MS);
  }

  private path(suffix: string): string {
    if (!this.sessionId) throw new Error("세션이 없다. createSession을 먼저 호출한다.");
    return `/api/sessions/${encodeURIComponent(this.sessionId)}${suffix}`;
  }

  /** 서버가 자고 있으면 깨어날 때까지 다시 묻는다. 게임을 열 때만 쓴다 */
  private async waking(path: string, opts: Opts, auth = true): Promise<Response> {
    const until = Date.now() + WAKE_MS;
    const signal = AbortSignal.timeout(WAKE_MS);
    for (;;) {
      try {
        return await this.request(path, { ...opts, signal, answerMs: 0 }, auth);
      } catch (err) {
        if (!(err instanceof ApiError) || !WAKING.has(err.status) || isMisconfigured(err) || Date.now() + this.wakeRetryMs >= until) throw err;
        await new Promise((r) => setTimeout(r, this.wakeRetryMs));
      }
    }
  }

  /** 서버에서 세션이 사라졌으면 봉해 둔 진행으로 한 번 되살리고, 하려던 요청을 한 번 더 보낸다 */
  private async request(path: string, opts: Opts, auth = true): Promise<Response> {
    try {
      return await this.send(path, opts, auth);
    } catch (err) {
      if (!auth || !(err instanceof ApiError) || err.status !== 404 || err.body?.code !== "session_not_found") throw err;
      // 여러 요청이 한꺼번에 404를 받아도 되살리기는 한 번만 한다
      this.restoring ??= this.restore().finally(() => {
        this.restoring = null;
      });
      if (!(await this.restoring)) throw err;
      return await this.send(path, opts, auth);
    }
  }

  private async restore(): Promise<boolean> {
    const blob = this.sessionId ? this.vault?.load(this.sessionId) : null;
    if (!blob) return false;
    try {
      const res = await this.send("/api/sessions/restore", { method: "POST", body: { blob } satisfies RestoreSessionRequest }, false);
      const out = (await res.json()) as CreateSessionResponse;
      this.sessionId = out.session_id;
      this.token = out.token;
      this.onRestored?.(out.state);
      return true;
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 422) throw err;
      // 깨졌거나 너무 오래된 것. 버리고 처음부터 시작하게 둔다
      this.vault?.clear();
      return false;
    }
  }

  private async send(path: string, opts: Opts, auth: boolean): Promise<Response> {
    const headers: Record<string, string> = { Accept: opts.accept ?? "application/json" };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (auth && this.token) headers["X-Session-Token"] = this.token;
    // 죽은 연결은 오류도 끝도 알려 주지 않는다. 기다림에 끝이 없으면 그 뒤로 누르는 것이 모두 묶인다
    const ctrl = new AbortController();
    const limit = opts.answerMs ?? ANSWER_MS;
    const timer = limit > 0 ? setTimeout(() => ctrl.abort(new TypeError("답이 없다")), limit) : undefined;
    if (opts.signal?.aborted) ctrl.abort(opts.signal.reason);
    else opts.signal?.addEventListener("abort", () => ctrl.abort(opts.signal?.reason), { once: true });
    const res = await this.fetchFn(this.baseUrl + path, {
      method: opts.method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: ctrl.signal,
      ...(opts.keepalive ? { keepalive: true } : {}),
    }).finally(() => clearTimeout(timer)); // 스트림은 답이 온 뒤로 오래 열려 있다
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
