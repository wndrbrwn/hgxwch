// 확인용 시험판의 서버 자리. 실제 서버로 다섯 밤을 돌려 적어 둔 것(tour.json, scripts/record_tour.py)을 그 시각에 맞춰 다시 보낸다.
// 판정은 흉내 내지 않는다. 무엇을 해도 이야기는 적힌 대로 간다.
// 시계는 접속하면 흐른다. 이야기 줄은 대화방(또는 PC방)에 있을 때만 나오고, 밖에 있으면 그 앞에서 기다린다.
import type { ApiClient } from "../client";
import { ApiError } from "../client";
import { helpFor } from "./tourHelp";
import { GUEST_PAGE, withGuests, type GuestRow } from "./guestbook";
import type {
  ActionResult,
  AdvanceResponse,
  BbsSearchResponse,
  ChoiceRequest,
  ChoiceResponse,
  CreateSessionResponse,
  GameAction,
  HomepagePage,
  LetterView,
  PostView,
  Screen,
  SendMessageRequest,
  ServerLogView,
  LogView,
  SessionState,
  SseEvent,
} from "../types";

type Timed = [ms: number, event: SseEvent];
interface Pressed {
  action: string;
  target: string;
  region: string | null;
  accepted: boolean;
  events: SseEvent[];
}
export interface TourNight {
  menu: SessionState;
  enter: SseEvent[];
  room: SessionState;
  events: Timed[];
  monologue?: string[];
  next?: SessionState;
  replies: Timed[][];
  saved: ActionResult;
  senders: Record<string, SseEvent[]>;
  letters: Record<string, LetterView>;
  posts: PostView[];
  homepage: Record<string, HomepagePage | { status: number }>;
  media: Pressed[];
  serverLog: ServerLogView | null;
  logs: Record<string, LogView>;
}
export interface TourData {
  /** 적을 때 쓴 대화명·본명·답장. 재생할 때 플레이어가 적은 것으로 바꾼다 */
  handle: string;
  name: string;
  reply: string;
  signup: SseEvent[];
  nights: Record<string, TourNight>;
  endings: Record<string, ChoiceResponse>;
  table: Timed[][];
  zoom: Pressed;
  counter: ActionResult;
}

export type NightId = "n1" | "n2" | "n3" | "n4" | "n5";
/** 어디서 시작하나. signup은 회원정보 확인부터, bad는 끊기는 순간부터 */
export type TourStop = "signup" | NightId | "pcbang" | "midnight" | "bad";
export interface TourPlayer {
  handle: string;
  name: string;
}

const NIGHTS: readonly NightId[] = ["n1", "n2", "n3", "n4", "n5"];
const PASSWORDS: Readonly<Record<string, string>> = { homepage_secret: "1004", dawn_archive: "0412" };
/** 이야기가 흐르는 화면. 편지함과 규칙 노트는 대화방 위에 잠깐 연 것이다 */
const LISTENING: ReadonlySet<Screen> = new Set<Screen>(["chat_room", "offline", "letter", "rule_note"]);
const HOLD_MS = 200;
const PAGE_SIZE = 10;

const no: ActionResult = { accepted: false, events: [] };
const yes = (events: SseEvent[] = []): ActionResult => ({ accepted: true, events });
const patchOf = (e: SseEvent) => (e.type === "state_patch" ? e.patch : null);
/** 시계만 알리는 줄인가 */
function isTick(e: SseEvent): boolean {
  const p = patchOf(e);
  return !!p && Object.keys(p).every((k) => k === "game_clock" || k === "countdown_seconds");
}
/** 건너뛸 때 소리와 화면 효과는 몰아서 내지 않는다 */
const LOUD: ReadonlySet<string> = new Set(["sfx", "play_audio", "audio_duck", "audio_release", "fx_ramp", "typing"]);
const isLoud = (e: SseEvent) => e.type === "npc_typing" || (e.type === "event" && LOUD.has(e.step));

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted || ms <= 0) return resolve();
    const done = () => {
      clearTimeout(t);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const t = setTimeout(done, ms);
    signal?.addEventListener("abort", done);
  });

/** 적힌 대화명과 본명을 플레이어의 것으로 바꾼다 */
export function nameTour(data: TourData, player: TourPlayer): TourData {
  const inJson = (s: string) => JSON.stringify(s).slice(1, -1);
  let text = JSON.stringify(data);
  // 바꾼 이름이 다시 바뀌지 않게 한 번에 훑는다
  const to = new Map([[inJson(data.handle), inJson(player.handle)], [inJson(data.name), inJson(player.name)]]);
  text = text.replace(new RegExp([...to.keys()].map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g"), (m) => to.get(m)!);
  return JSON.parse(text) as TourData;
}

const REPLIES = "[꼬리말]";
const REPLY_AT = /\((\d\d)\/(\d\d) (\d\d:\d\d)\)\s*$/;
/** now에 보이는 본문. 아직 달리지 않은 꼬리말은 뺀다 (서버 ai/rag.py body_at과 같다) */
export function bodyAt(body: string, date: string, now: string): string {
  const cut = body.indexOf(REPLIES);
  if (cut < 0) return body;
  const year = Number(date.slice(0, 4));
  const kept = body.slice(cut + REPLIES.length).split("\n").filter((line) => {
    const m = REPLY_AT.exec(line);
    // 해를 넘긴 꼬리말은 다음 해다
    return !m || `${m[1]! < date.slice(5, 7) ? year + 1 : year}-${m[1]}-${m[2]} ${m[3]}` <= now;
  });
  if (kept.some((line) => line.trim())) return body.slice(0, cut) + REPLIES + kept.join("\n");
  return body.slice(0, cut).trimEnd().replace(/---$/, "").trimEnd();
}

export interface TourOptions {
  stop?: TourStop;
  player?: TourPlayer;
  /** 재생 빠르기. 테스트에서는 크게 둔다 */
  speed?: number;
  /** 플레이어가 이름을 적거나 바꿨다 */
  onPlayer?(p: TourPlayer): void;
}

/** 방명록 답글. 글을 고치는 일은 서버 몫이라 여기서는 고치지 않는 답글만 단다 (content/config/guestbook.yaml unread) */
const GUEST_REPLY = { handle: "은하수", text: "-> 읽었습니다." } as const;
/** 첫 밤이 12월 27일이다 */
const guestDate = (at: number): string => `12/${27 + at}`;

let sessions = 0;

export class TourApiClient implements ApiClient {
  private data: TourData;
  private player: TourPlayer;
  private state: SessionState;
  private night: NightId = "n1";
  private started = false;
  private room: SessionState["room"] = null;
  /** 다음에 보낼 줄 번호와, 그 밤에 흐른 시간(ms) */
  private pos = 0;
  private at = 0;
  private entered = false;
  private stream = 0;
  private bad = false;
  private seq = 0;
  private readonly said = new Map<string, number>();
  private readonly pressed = new Map<string, number>();
  private readonly opened = new Set<string>();
  private readonly read = new Set<string>();
  private readonly guests: { night: NightId; handle: string; text: string; answered: boolean }[] = [];
  readonly id = `tour-${Date.now().toString(36)}-${++sessions}`;
  private readonly speed: number;

  constructor(
    private readonly source: TourData,
    private readonly opts: TourOptions = {},
  ) {
    this.speed = opts.speed ?? 1;
    this.player = opts.player ?? { handle: source.handle, name: source.name };
    this.data = nameTour(source, this.player);
    this.state = this.own(this.data.nights.n1!.menu);
    this.go(opts.stop ?? "signup");
  }

  async createSession(): Promise<CreateSessionResponse> {
    return { session_id: this.id, token: this.id, state: await this.getState() };
  }

  async getState(): Promise<SessionState> {
    return structuredClone(this.state);
  }

  async action(a: GameAction): Promise<ActionResult> {
    const s = this.state;
    const night = this.data.nights[this.night]!;
    switch (a.type) {
      case "signup": {
        const [handle, name] = [a.handle.trim(), a.real_name.trim()];
        if (!handle || !name || [...handle].length > 12 || [...name].length > 10) return no;
        this.rename({ handle, name });
        Object.assign(s, { handle, screen: "modem" });
        return yes(this.data.signup.filter((e) => e.type === "event"));
      }
      case "move":
        return this.move(a.screen);
      case "change_handle": {
        const handle = a.handle.trim();
        if (!s.connected || !handle || [...handle].length > 12) return no;
        const was = this.player.handle;
        this.rename({ ...this.player, handle });
        s.handle = handle;
        const swap = (r: SessionState["room"]) => r && { ...r, members: r.members.map((m) => (m === was ? handle : m)) };
        this.room = swap(this.room);
        s.room = swap(s.room ?? null);
        return yes(s.room ? [{ type: "state_patch", patch: { room: structuredClone(s.room) } }] : []);
      }
      case "password":
        if (PASSWORDS[a.target] !== a.value.trim()) return no;
        this.opened.add(a.target);
        return yes();
      case "read_post": {
        const post = night.posts.find((p) => p.id === a.post_id);
        if (!post) return no;
        this.read.add(post.id);
        return { ...yes(), post: { ...post, body: bodyAt(post.body, post.date, this.now()) } };
      }
      case "list_logs":
        return this.opened.has("dawn_archive") ? { ...yes(), log_ids: Object.keys(night.logs) } : no;
      case "open_log": {
        const log = night.logs[a.log_id];
        return log ? { ...yes(), log } : no;
      }
      case "view_server_logs":
        return night.serverLog ? { ...yes(), server_log: { ...night.serverLog, opened: a.month ?? null } } : no;
      case "media":
        return this.press(a.action, a.target, a.region ?? null);
      case "command":
        return this.command(a.command, a.target ?? null);
      case "rule_note":
        s.rule_notes = [...s.rule_notes.filter((n) => n.rule_no !== a.entry.rule_no), a.entry];
        return yes();
      case "letter_edit":
        return s.letters.includes(a.version) ? yes() : no;
      case "sign_guestbook": {
        const help = helpFor(a.text);
        const events: SseEvent[] = help !== null ? [{ type: "system", text: help }] : [];
        if (this.guests.some((g) => g.night === this.night)) return { ...no, events };
        this.guests.unshift({ night: this.night, handle: this.player.handle, text: a.text, answered: help === null });
        return yes(events);
      }
      case "input_trace":
        return yes();
      default:
        return no;
    }
  }

  async *sendMessage(req: SendMessageRequest, signal?: AbortSignal): AsyncGenerator<SseEvent> {
    const help = helpFor(req.text);
    if (help !== null) yield { type: "system", text: help };
    const offline = req.channel === "offline";
    const pool = offline ? this.data.table : this.data.nights[this.night]!.replies;
    const here = this.state.room?.members ?? [];
    const speaks = (lines: Timed[], ok: (handle: string) => boolean) => lines.some(([, e]) => e.type === "npc_message") && lines.every(([, e]) => !("handle" in e) || !e.handle || ok(e.handle));
    const fit = pool.filter((lines) => speaks(lines, (h) => (req.channel === "whisper" ? h === req.to : offline || here.includes(h))));
    if (!fit.length) return;
    const key = `${this.night}/${req.channel}/${req.to ?? ""}`;
    const n = this.said.get(key) ?? 0;
    this.said.set(key, n + 1);
    const run = ++this.seq;
    let at = 0;
    for (const [ms, e] of fit[n % fit.length]!) {
      await wait((ms - at) / this.speed, signal);
      if (signal?.aborted) return;
      at = ms;
      yield e.type === "npc_message" ? { ...e, channel: req.channel, message_id: `${e.message_id}-${run}` } : e;
    }
  }

  async *events(signal?: AbortSignal): AsyncGenerator<SseEvent> {
    const mine = ++this.stream;
    const live = () => !signal?.aborted && mine === this.stream && this.state.connected && !this.state.ending;
    while (live()) {
      const item = this.data.nights[this.night]!.events[this.pos];
      if (this.bad) {
        await wait(1500 / this.speed, signal);
        if (!live()) return;
        yield this.take({ type: "state_patch", patch: { connected: false, screen: "ending", ending: "bad" } });
        return;
      }
      if (!item) {
        // 자정 뒤에는 고를 때까지 더 올 줄이 없다
        await wait(HOLD_MS, signal);
        continue;
      }
      const [ms, e] = item;
      if (!isTick(e) && !(this.entered && LISTENING.has(this.state.screen))) {
        await wait(HOLD_MS, signal);
        continue;
      }
      if (ms > this.at) {
        const step = Math.min(ms - this.at, HOLD_MS * this.speed);
        await wait(step / this.speed, signal);
        if (!live()) return;
        this.at += step;
        if (this.at < ms) continue;
        // 기다리는 사이에 방을 나갔으면 그 자리에서 다시 본다
        if (this.data.nights[this.night]!.events[this.pos] !== item || (!isTick(e) && !LISTENING.has(this.state.screen))) continue;
      }
      this.pos++;
      yield this.take(e);
    }
  }

  async advance(): Promise<AdvanceResponse> {
    if (this.state.ending) throw new ApiError(409, { code: "game_over", message: "" });
    const night = this.data.nights[this.night]!;
    if (!night.next) {
      // 마지막 밤에 끊으면 그 길로 집을 나선다
      const leave = night.events.findIndex(([, e]) => e.type === "event" && e.event_id === "ev_leave_home");
      const going = this.state.connected && leave >= this.pos;
      if (going) this.skipTo(leave);
      throw new ApiError(409, { code: going ? "quit_interrupted" : "last_night", message: "" });
    }
    const monologue = night.monologue ?? [];
    this.arrive(NIGHTS[NIGHTS.indexOf(this.night) + 1]!, night.next);
    return { monologue, state: await this.getState() };
  }

  async getLetter(version: string): Promise<LetterView> {
    const letter = this.state.letters.includes(version) ? this.data.nights[this.night]!.letters[version] : undefined;
    if (!letter) throw new ApiError(404, { code: "letter_not_found", message: "" });
    return structuredClone(letter);
  }

  async getHomepage(page: string): Promise<HomepagePage> {
    if (page === "hp_secret" && !this.opened.has("homepage_secret")) throw new ApiError(403, { code: "locked", message: "" });
    const got = this.data.nights[this.night]!.homepage[page];
    if (!got || "status" in got) throw new ApiError(404, { code: "page_not_found", message: "" });
    if (page !== GUEST_PAGE) return got;
    const rows = this.guests.flatMap((g): GuestRow[] => {
      const at = NIGHTS.indexOf(g.night);
      const row: GuestRow = [g.handle, guestDate(at), g.text];
      return g.answered && NIGHTS.indexOf(this.night) > at ? [row, [GUEST_REPLY.handle, guestDate(at + 1), GUEST_REPLY.text]] : [row];
    });
    return { ...got, html: withGuests(got.html, rows) };
  }

  /** 게임 시각을 글 날짜와 같은 꼴로 */
  private now(): string {
    return this.state.game_clock.replace("T", " ").slice(0, 16);
  }

  async searchBbs(q: string, page: number): Promise<BbsSearchResponse> {
    // 아직 오지 않은 시각의 글은 목록에 없다
    const now = this.now();
    const hits = this.data.nights[this.night]!.posts.filter((p) => p.date <= now && (!q || p.title.includes(q) || bodyAt(p.body, p.date, now).includes(q) || p.handle.includes(q)));
    const posts = hits.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((p) => ({ id: p.id, board: p.board, handle: p.handle, date: p.date, title: p.title, read: this.read.has(p.id) }));
    return { query: q, total: hits.length, posts };
  }

  async choose(req: ChoiceRequest): Promise<ChoiceResponse> {
    const got = this.data.endings[req.choice];
    if (!got) throw new ApiError(409, { code: "choice_hidden", message: "" });
    this.state = this.own(got.state);
    // 적을 때 전화에 대고 한 말 자리에 지금 한 말을 넣는다
    const put = (e: SseEvent): SseEvent => ("text" in e && e.text === this.data.reply && req.reply_text ? { ...e, text: req.reply_text } : e);
    return { ...structuredClone(got), scene: (got.scene ?? []).map((e) => put(e as SseEvent)) as ChoiceResponse["scene"], outside_help: req.reply_text ? helpFor(req.reply_text) : null, state: await this.getState() };
  }

  // ---------------------------------------------------------------- 안쪽

  private go(stop: TourStop): void {
    if (stop === "signup") {
      Object.assign(this.state, { handle: null, screen: "member_check", connected: false, room: null });
      return;
    }
    if (stop === "n1") {
      Object.assign(this.state, { screen: "modem", connected: false, room: null });
      return;
    }
    const night: NightId = stop === "bad" ? "n3" : stop === "pcbang" || stop === "midnight" ? "n5" : stop;
    this.arrive(night, this.data.nights[NIGHTS[NIGHTS.indexOf(night) - 1]!]!.next!);
    if (stop === night) return;
    // 밤 중간에서 시작한다. 그 앞의 줄은 스트림을 열 때 한꺼번에 지나간다
    this.move("main_menu");
    this.move("chat_room");
    if (stop === "bad") {
      this.bad = true;
      return;
    }
    const first = stop === "pcbang" ? "ev_leave_home" : "ev_seat_23";
    this.skipTo(this.data.nights[night]!.events.findIndex(([, e]) => e.type === "event" && e.event_id === first));
  }

  /** n번째 줄까지는 소리 없이 바로 지나가게 한다 */
  private skipTo(n: number): void {
    const events = this.data.nights[this.night]!.events;
    if (n < this.pos) return;
    const ahead = events.slice(this.pos, n).filter(([, e]) => !isLoud(e));
    const at = events[n]?.[0] ?? this.at;
    events.splice(this.pos, n - this.pos, ...ahead.map(([, e]): Timed => [at, e]));
    this.at = Math.max(this.at, at);
  }

  private arrive(night: NightId, state: SessionState): void {
    this.night = night;
    this.state = this.own({ ...state, rule_notes: this.state.rule_notes });
    Object.assign(this, { pos: 0, at: 0, entered: false, started: false, room: null });
  }

  private own(state: SessionState): SessionState {
    return { ...structuredClone(state), session_id: this.id, handle: this.player.handle };
  }

  private rename(p: TourPlayer): void {
    this.player = p;
    // 이미 지나간 줄 번호는 그대로 맞는다. 건너뛴 밤이면 앞을 줄여 둔 목록을 그대로 쓴다
    const cut = this.data.nights[this.night]!.events.length !== this.source.nights[this.night]!.events.length;
    const was = this.data;
    this.data = nameTour(this.source, p);
    if (cut) this.data.nights[this.night]!.events = was.nights[this.night]!.events;
    this.opts.onPlayer?.(p);
  }

  private move(screen: Screen): ActionResult {
    const s = this.state;
    if (s.ending || (s.handle == null && screen !== "member_check")) return no;
    const night = this.data.nights[this.night]!;
    if (!s.connected) {
      if (screen !== "main_menu") return no;
      if (this.started) return no; // 끊긴 밤에는 다시 들어갈 수 없다
      this.started = true;
      this.state = this.own({ ...night.menu, rule_notes: s.rule_notes });
      return yes();
    }
    s.screen = screen;
    if (screen !== "chat_room") {
      if (!LISTENING.has(screen)) s.room = null;
      return yes();
    }
    this.room ??= structuredClone(night.room.room);
    s.room = structuredClone(this.room);
    const first = !this.entered;
    this.entered = true;
    return yes(first ? structuredClone(night.enter) : [{ type: "state_patch", patch: { room: structuredClone(s.room) } }]);
  }

  /** 보내는 줄이 바꾸는 상태를 이쪽에도 적는다 */
  private take(e: SseEvent): SseEvent {
    const p = patchOf(e);
    if (!p) return e;
    for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null) (this.state as Record<string, unknown>)[k] = structuredClone(v);
    if (p.room) this.room = structuredClone(p.room);
    if (this.state.screen === "offline") this.state.room = null;
    return e;
  }

  private press(action: string, target: string, region: string | null): ActionResult {
    const key = `${action}/${target}/${region ?? ""}`;
    const all = [...this.data.nights[this.night]!.media, this.data.zoom].filter((m) => `${m.action}/${m.target}/${m.region ?? ""}` === key);
    if (!all.length) return no;
    const n = this.pressed.get(key) ?? 0;
    this.pressed.set(key, n + 1);
    const got = all[Math.min(n, all.length - 1)]!;
    return { accepted: got.accepted, events: structuredClone(got.events) };
  }

  private command(command: string, target: string | null): ActionResult {
    const night = this.data.nights[this.night]!;
    if (command === "/정보") return yes(structuredClone(night.senders[target?.replace(/_sender$/, "") ?? ""] ?? []));
    if (command === "/저장로그") return structuredClone(night.saved);
    if (command === "/말걸기" && target === "counter") {
      // 한 번만 대답한다. 상태 줄은 적을 때의 시각이라 뺀다
      if (this.pressed.has("counter")) return yes();
      this.pressed.set("counter", 1);
      return yes(this.data.counter.events.filter((e) => e.type !== "state_patch"));
    }
    return no;
  }
}
