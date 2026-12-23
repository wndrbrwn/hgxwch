// 브라우저 안에서 서버를 흉내 내는 mock. 화면 전환과 이벤트 흐름 확인용이다.
// 판정 로직(규칙, 단서, 엔딩)은 흉내 내지 않는다. 그건 서버의 몫이다.
import type { ApiClient } from "../client";
import { ApiError } from "../client";
import type {
  ActionResult,
  BbsSearchResponse,
  AdvanceResponse,
  ChoiceRequest,
  ChoiceResponse,
  CreateSessionRequest,
  CreateSessionResponse,
  GameAction,
  HomepagePage,
  LetterView,
  Screen,
  SendMessageRequest,
  SessionState,
  SessionStatePatch,
  SseEvent,
} from "../types";
import { SCREENS } from "../types";
import { GUEST_PAGE, withGuests, type GuestRow } from "./guestbook";
import { MOCK_POSTS, MOCK_HOMEPAGE, MOCK_SERVER_LOG_MONTHS, MOCK_LOG_IDS, MOCK_LETTERS, MOCK_LINES, MOCK_PRESENT, MOCK_ROOM_ID, MOCK_START_CLOCK } from "./data";

export interface MockOptions {
  /** 연출 지연(ms). 테스트에서는 0 */
  delayMs?: number;
  /** 대사 고르기. 테스트에서 고정할 수 있게 둔다 */
  random?: () => number;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    if (ms <= 0) return resolve();
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(signal.reason);
    });
  });

/** 접속하면 옆에 붙는 할 일 종이 (모의 화면용) */
const MOCK_MEMO = [
  { id: "mock_club", text: "동호회 대화방에 들어가 보기", done: true },
  { id: "mock_letter", text: "받은 편지 다시 읽어 보기", done: false },
];

export class MockApiClient implements ApiClient {
  private state: SessionState | null = null;
  private seq = 0;
  private readonly unlocked = new Set<string>();
  private readonly readPosts = new Set<string>();
  private roomViews = 0;
  private guests: GuestRow[] = [];
  private readonly delayMs: number;
  private readonly random: () => number;

  constructor(opts: MockOptions = {}) {
    this.delayMs = opts.delayMs ?? 400;
    this.random = opts.random ?? Math.random;
  }

  async createSession(req: CreateSessionRequest): Promise<CreateSessionResponse> {
    this.state = {
      session_id: "mock-session",
      act: 1,
      night: "n1",
      game_clock: MOCK_START_CLOCK,
      difficulty: req.difficulty,
      screen: "member_check",
      connected: false,
      countdown_seconds: null,
      handle: null,
      room: null,
      clues: [],
      letters: ["v1"],
      rule_notes: [], memo: [],
      unlocked_areas: ["wav_london", "photo_a2", "homepage_galaxy"],
    };
    return { session_id: "mock-session", token: "mock-token", state: structuredClone(this.state) };
  }

  async getState(): Promise<SessionState> {
    return structuredClone(this.need());
  }

  async action(action: GameAction): Promise<ActionResult> {
    const s = this.need();
    switch (action.type) {
      case "signup": {
        const name = action.real_name.trim();
        const handle = action.handle.trim();
        if (!name || !handle || name.length > 10 || handle.length > 12) {
          return { accepted: false, events: [] };
        }
        return this.apply({ handle, screen: "modem" });
      }
      case "move": {
        if (!(SCREENS as readonly Screen[]).includes(action.screen)) {
          return { accepted: false, events: [] };
        }
        if (s.handle == null && action.screen !== "member_check") {
          return { accepted: false, events: [] };
        }
        if (action.screen === "chat_room") return this.enterRoom();
        const patch: SessionStatePatch = { screen: action.screen };
        if (action.screen === "main_menu" && !s.connected) Object.assign(patch, { connected: true, memo: structuredClone(MOCK_MEMO) });
        const res = this.apply(patch);
        if (s.room) {
          // 대화방을 나가면 room은 비운다
          s.room = null;
          res.events.push({ type: "state_patch", patch: { room: null } });
        }
        return res;
      }
      case "letter_edit":
        // 받은 편지만. 위반 판정과 편지가 남는지는 실서버가 정한다 (흉내 내지 않는다)
        return { accepted: s.letters.includes(action.version), events: [] };
      case "change_handle": {
        // 실서버처럼 접속 중에만. 대화방이면 회원 목록의 내 이름도 바뀐다
        const handle = action.handle.trim();
        if (!s.connected || !handle || [...handle].length > 12) return { accepted: false, events: [] };
        s.handle = handle;
        if (!s.room) return { accepted: true, events: [] };
        s.room = { ...s.room, members: [handle, ...s.room.members.slice(1)] };
        return { accepted: true, events: [{ type: "state_patch", patch: { room: structuredClone(s.room) } }] };
      }
      case "password": {
        // 판정은 서버 몫이다. mock은 임시 값으로만 흉내 낸다.
        if (action.target === "dawn_archive") {
          if (!s.unlocked_areas.includes("dawn_archive") || action.value !== "0412") return { accepted: false, events: [] };
          this.unlocked.add("dawn_archive_open");
          return { accepted: true, events: [] };
        }
        if (action.target !== "homepage_secret" || action.value !== "1004") return { accepted: false, events: [] };
        this.unlocked.add("hp_secret");
        return { accepted: true, events: [] };
      }
      case "sign_guestbook":
        if (this.guests.length) return { accepted: false, events: [] };
        this.guests = [[s.handle ?? "", s.game_clock.slice(5, 10).replace("-", "/"), action.text]];
        return { accepted: true, events: [] };
      case "rule_note": {
        const e = action.entry;
        s.rule_notes = [...s.rule_notes.filter((n) => n.rule_no !== e.rule_no), e];
        return { accepted: true, events: [] };
      }
      case "accuse": {
        // 판정은 서버 몫이다. mock은 한 번 썼다는 표시만 남기고 인정하지 않는다.
        const n = s.rule_notes.find((x) => x.rule_no === action.rule_no);
        if (s.act !== 4) throw new ApiError(409, { code: "not_act4", message: "4막 아님" });
        if (n?.accused) throw new ApiError(409, { code: "already_accused", message: "이미 지목" });
        const base = n ?? { rule_no: action.rule_no, status: "unknown" as const, author_guess: null, memo: "", accused: false };
        s.rule_notes = [...s.rule_notes.filter((x) => x.rule_no !== action.rule_no), { ...base, accused: true }];
        return { accepted: false, events: [] };
      }
      case "list_logs": {
        // 서버는 act3.yaml dawn_archive.files와 content/logs의 일상 로그를 날짜순으로 준다. mock은 몇 개만
        if (!this.unlocked.has("dawn_archive_open")) return { accepted: false, events: [] };
        return { accepted: true, events: [], log_ids: [...MOCK_LOG_IDS] };
      }
      case "open_log": {
        // 서버는 content 요약 속 인용 대사만 준다. mock은 줄 하나로 흉내 낸다
        if (!this.unlocked.has("dawn_archive_open")) return { accepted: false, events: [] };
        return { accepted: true, events: [], log: { id: action.log_id, lines: ["0000: 정모 공지 ※"] } };
      }
      case "read_post": {
        const post = MOCK_POSTS.find((p) => p.id === action.post_id);
        if (!post) return { accepted: false, events: [] };
        this.readPosts.add(post.id);
        return { accepted: true, events: [], post: { ...post } };
      }
      case "view_server_logs": {
        // 3막부터 열린다. 단서 판정은 서버 몫이라 mock은 목록만 돌려준다.
        if (s.act < 3) return { accepted: false, events: [] };
        const months = MOCK_SERVER_LOG_MONTHS.map((m) => ({ ...m }));
        return { accepted: true, events: [], server_log: { months, opened: action.month ?? null } };
      }
      case "media": {
        // 동생 방 영상: 볼 때마다 길어지고 카메라가 문 쪽으로 (act2 ev_room_video_1 note). 실제 값은 서버가 정한다.
        if (action.action === "reverse_play" && action.target === "wav_london") {
          // act2 ev_london_reversed: 소리를 빼고 작은 목소리를 얹은 뒤 천천히 되돌린다
          const id = "ev_london_reversed";
          return {
            accepted: true,
            events: [
              { type: "event", event_id: id, step: "audio_duck", layers: ["all"], sec: 2 },
              { type: "event", event_id: id, step: "play_audio", asset: "london_reversed" },
              { type: "event", event_id: id, step: "audio_release", sec: 5 },
            ],
          };
        }
        // 사진 보기·확대: 실서버처럼 받기만 한다 (단서 판정은 서버 몫이라 흉내 내지 않는다)
        if (action.target === "photo_a3") return { accepted: true, events: [] };
        if (action.action !== "play_video" || action.target !== "vhs_room") return { accepted: false, events: [] };
        const n = ++this.roomViews;
        const [duration_sec, camera] = n === 1 ? [40, "center" as const] : n === 2 ? [55, "toward_door" as const] : [70, "at_door" as const];
        return {
          accepted: true,
          events: [{ type: "event", event_id: "ev_room_video_1", step: "room_vhs_play", duration_sec, camera, door_light: n >= 3 }],
        };
      }
      default:
        // 다른 행동은 뼈대 단계에서 흉내 내지 않는다
        return { accepted: false, events: [] };
    }
  }

  async *sendMessage(req: SendMessageRequest, signal?: AbortSignal): AsyncGenerator<SseEvent> {
    const s = this.need();
    const offline = req.channel === "offline" && s.screen === "offline" && s.scene === "sc_pcbang";
    if (!offline && (s.screen !== "chat_room" || !s.room)) throw new ApiError(409, { code: "not_in_room", message: "대화방 밖" });
    if (req.text.length < 1 || req.text.length > 200) {
      throw new ApiError(422, { code: "invalid_text", message: "길이" });
    }
    // 귓속말은 그 사람만 대답한다 (방에 없는 대화명이면 아무도 대답하지 않는다)
    if (req.channel === "whisper" && !MOCK_PRESENT.some((h) => h === req.to)) return;
    const who =
      req.channel === "whisper"
        ? MOCK_PRESENT.find((h) => h === req.to)!
        : (MOCK_PRESENT[Math.floor(this.random() * MOCK_PRESENT.length)] ?? MOCK_PRESENT[0]);
    const lines = MOCK_LINES[who];
    const line = lines[Math.floor(this.random() * lines.length)] ?? lines[0] ?? "...";
    const id = `m${++this.seq}`;

    yield { type: "npc_typing", handle: who, typing: true };
    await sleep(this.delayMs * 2, signal);
    yield { type: "npc_typing", handle: who, typing: false };
    // 줄 단위가 아니라 글자 덩어리로 나눠 보내 스트리밍 처리를 확인한다
    const parts = line.match(/.{1,4}/gu) ?? [line];
    for (let i = 0; i < parts.length; i++) {
      await sleep(this.delayMs / 4, signal);
      yield {
        type: "npc_message",
        handle: who,
        channel: req.channel === "whisper" ? "whisper" : "room",
        message_id: id,
        chunk: parts[i] ?? "",
        done: i === parts.length - 1,
        stamp: null,
      };
    }
  }

  async *events(signal?: AbortSignal): AsyncGenerator<SseEvent> {
    // mock은 먼저 보내는 이벤트가 없다. 닫힐 때까지 열어만 둔다.
    await new Promise<void>((resolve) => {
      if (!signal || signal.aborted) return resolve();
      signal.addEventListener("abort", () => resolve());
    });
  }

  async advance(): Promise<AdvanceResponse> {
    const s = this.need();
    s.connected = false;
    s.room = null;
    s.screen = "modem";
    return { monologue: [], state: structuredClone(s) };
  }

  async getLetter(version: string): Promise<LetterView> {
    const s = this.need();
    const letter = MOCK_LETTERS[version];
    if (!letter || !s.letters.includes(version)) {
      throw new ApiError(404, { code: "letter_not_found", message: "받지 않은 편지" });
    }
    return structuredClone(letter);
  }

  async choose(req: ChoiceRequest): Promise<ChoiceResponse> {
    const s = this.need();
    const ending = { mc_send: "A", mc_keep: "B", mc_tell: "C", mc_page: "D" } as const;
    if (req.choice === "mc_send" && (req.recipients ?? []).length === 0) {
      throw new ApiError(422, { code: "recipients_required", message: "받는 사람" });
    }
    if (req.choice === "mc_page" && !req.reply_text) throw new ApiError(422, { code: "reply_required", message: "답장" });
    s.screen = "ending";
    s.ending = ending[req.choice];
    return {
      state: structuredClone(s),
      ending: ending[req.choice],
      epilogue: [{ type: "event", event_id: "mock_epilogue", step: "system_msg", text: "*** 그동안 누리넷을 이용해 주셔서 감사합니다. ***" }],
    };
  }

  async searchBbs(q: string, page: number): Promise<BbsSearchResponse> {
    this.need();
    const hits = MOCK_POSTS.filter((p) => !q || p.title.includes(q) || p.body.includes(q)).reverse();
    const posts = hits.slice((page - 1) * 10, page * 10).map((p) => ({ id: p.id, board: p.board, handle: p.handle, date: p.date, title: p.title, read: this.readPosts.has(p.id) }));
    return { query: q, total: hits.length, posts };
  }

  async getHomepage(page: string): Promise<HomepagePage> {
    this.need();
    if (page === "hp_secret" && !this.unlocked.has(page)) throw new ApiError(403, { code: "locked", message: "잠긴 페이지" });
    const html = MOCK_HOMEPAGE[page];
    if (html === undefined) throw new ApiError(404, { code: "page_not_found", message: "없는 페이지" });
    return { page, html: page === GUEST_PAGE ? withGuests(html, this.guests) : html };
  }

  private enterRoom(): ActionResult {
    const s = this.need();
    // 편지함·규칙 노트는 대화방 위에 잠깐 연 화면이라, 돌아올 때 입장 줄을 다시 내지 않는다
    const back = s.screen === "letter" || s.screen === "rule_note" || s.screen === "chat_room";
    const members = [s.handle ?? "", ...MOCK_PRESENT];
    const res = this.apply({
      screen: "chat_room",
      room: { room_id: MOCK_ROOM_ID, members, displayed_count: members.length },
    });
    if (!back) res.events.push({ type: "system", text: `*** ${s.handle ?? ""}님이 입장하셨습니다 ***` });
    return res;
  }

  private apply(patch: SessionStatePatch): ActionResult {
    const s = this.need();
    Object.assign(s, structuredClone(patch));
    return { accepted: true, events: [{ type: "state_patch", patch }] };
  }

  private need(): SessionState {
    if (!this.state) throw new ApiError(404, { code: "session_not_found", message: "mock 세션 없음" });
    return this.state;
  }
}
