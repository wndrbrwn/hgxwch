// 서버와 mock이 같은 모양을 갖도록 하는 인터페이스.
import type {
  BbsSearchResponse,
  ActionResult,
  AdvanceResponse,
  ChoiceRequest,
  ChoiceResponse,
  CreateSessionRequest,
  CreateSessionResponse,
  ErrorBody,
  GameAction,
  HomepagePage,
  LetterView,
  SendMessageRequest,
  SessionState,
  SseEvent,
} from "./types";

export interface ApiClient {
  /** 새 게임. 이후 호출은 이 세션의 id·토큰을 쓴다. */
  createSession(req: CreateSessionRequest): Promise<CreateSessionResponse>;
  /** 지난 세션으로 돌아간다. 서버에 없으면 ApiError. 이어하기가 없는 클라이언트(mock)는 두지 않는다 */
  resume?(id: string, token: string): Promise<SessionState>;
  /** 지금 세션의 id·토큰 (이어서 접속용) */
  credentials?(): { id: string; token: string } | null;
  /** 진행을 봉해 받아 온다. null이면 보관할 것이 없다. 보관하지 않는 클라이언트(mock)는 두지 않는다 */
  save?(): Promise<string | null>;
  /** 서버가 잠들어 사라진 세션을 되살렸을 때 불린다. 화면은 이 상태에 맞춘다 */
  onRestored?: ((session: SessionState) => void) | null;
  getState(): Promise<SessionState>;
  action(action: GameAction): Promise<ActionResult>;
  /** 메시지 전송. 반응 이벤트를 SSE로 받는다. */
  sendMessage(req: SendMessageRequest, signal?: AbortSignal): AsyncIterable<SseEvent>;
  /** 서버가 먼저 보내는 이벤트. 접속 중 계속 열어 둔다. */
  events(signal?: AbortSignal): AsyncIterable<SseEvent>;
  advance(): Promise<AdvanceResponse>;
  /** 받은 편지 본문. 받지 않은 버전은 ApiError(404). */
  getLetter(version: string): Promise<LetterView>;
  /** 홈페이지 페이지. 잠긴 페이지는 ApiError(403). */
  getHomepage(page: string): Promise<HomepagePage>;
  /** 막 결정·엔딩 선택. 보이지 않는 선택지는 ApiError(409). */
  choose(req: ChoiceRequest): Promise<ChoiceResponse>;
  /** 게시판 검색. q를 비우면 최신 글 목록. 본문은 action read_post로 연다. */
  searchBbs(q: string, page: number): Promise<BbsSearchResponse>;
}

/** 배포 설정이 빠졌다는 답. 기다리거나 다시 걸어도 풀리지 않는다 (Worker가 503으로 보낸다) */
export const isMisconfigured = (err: unknown): boolean => err instanceof ApiError && err.body?.code === "edge_not_configured";

/** 서버 오류. message는 개발용이라 게임 화면에 그대로 띄우지 않는다. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: ErrorBody | null,
  ) {
    super(body ? `${status} ${body.code}: ${body.message}` : `HTTP ${status}`);
    this.name = "ApiError";
  }
}
