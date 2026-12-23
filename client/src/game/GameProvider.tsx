import { LINE_CLOSED, LINE_DOWN, LINE_GONE, LINE_RETRY, LINE_UP } from "../text/line";
import { createContext, useState, useCallback, useContext, useEffect, useMemo, useReducer, useRef, type ReactNode } from "react";
import { ApiError, isMisconfigured, type ApiClient } from "../api/client";
import type { ActionResult, ChoiceRequest, GameAction, BbsSearchResponse, HomepagePage, LetterView, Screen, SendMessageRequest, SessionStatePatch, SseEvent } from "../api/types";
import { loadSettings, saveSettings, fxIntensity, type Settings } from "./settings";
import { finaleLines } from "../screens/Finale";
import { clearSave, loadSave, loadView, writeSave, writeSealed, writeView } from "./save";
import { nightNo } from "./omokGame";
import { noteUse } from "./usage";
import { keepStream } from "./stream";
import { initialGameState, LOCAL_SCREENS, reduce, type GameState } from "./state";

export interface Timing {
  /** 모뎀 접속 화면에 머무는 시간(ms) */
  modemMs: number;
  /** 대화 글자 흐름 속도(글자/초). 0이면 바로 표시 */
  typeCps: number;
  /** CRT 효과 강도 0~1 (환경 설정) */
  fx: number;
}

interface GameApi {
  state: GameState;
  timing: Timing;
  settings: Settings;
  setSettings(s: Settings): void;
  /** 이동이 받아들여졌으면 true */
  move(screen: Screen): Promise<boolean>;
  /** 자정 선택. 성공하면 엔딩 화면으로 넘어가고 2007 에필로그가 이어진다. 실패하면 false. */
  choose(req: ChoiceRequest): Promise<boolean>;
  act(action: GameAction): Promise<ActionResult | null>;
  /** channel: 기본은 대화방. 4막 PC방(오프라인 장면)에서는 "offline" */
  say(text: string, channel?: "room" | "offline"): Promise<void>;
  /** 서버 상태를 다시 읽는다 (단서 목록처럼 patch로 오지 않는 것). 실패하면 그대로 둔다 */
  refresh(): Promise<void>;
  /** 게임 밖 안내를 닫는다 */
  closeOutside(): void;
  /** 귓속말 (/w 대화명 말). 규칙 판정은 서버가 한다 */
  whisper(to: string, text: string): Promise<void>;
  /** 입력창 흔적을 보낸다. 화면에 아무것도 남기지 않고, 실패해도 조용히 넘어간다. */
  trace(t: Extract<GameAction, { type: "input_trace" }>): void;
  /** 받은 편지 본문 읽기 (화면 전용 조회) */
  getLetter(version: string): Promise<LetterView>;
  /** 홈페이지 페이지 읽기 (화면 전용 조회) */
  getHomepage(page: string): Promise<HomepagePage>;
  /** 게시판 목록·검색 (화면 전용 조회) */
  searchBbs(q: string, page: number): Promise<BbsSearchResponse>;
  /** 소리 재생기가 효과음 큐를 비운다 */
  clearSfx(): void;
  /** 막 전환 테이프 라벨을 보여 줬다고 적는다 */
  markActSeen(act: number): void;
  /** 쪽지함 정리 (화면 전용, 서버에 알리지 않는다) */
  readNote(n: number): void;
  deleteNote(n: number): void;
  /** 오프라인 정지 화면을 다시 띄운다 (화면 전용) */
  showStill(id: string): void;
  /** 엔딩 장면을 다 봤다 */
  endFinale(): void;
  /**
   * 접속 종료, 다음 밤으로. 서버가 종료를 가로막으면(quit_interrupted) 그대로 머물고 연출은 이벤트 스트림으로 온다.
   * 넘어갔으면 "next", 가로막혔으면 "held", 더 넘어갈 밤이 없거나 실패하면 "no".
   */
  advance(): Promise<"next" | "held" | "no">;
}

const Ctx = createContext<GameApi | null>(null);

/** 마지막에 한 일이 서버에 닿지 않았는가. 게임 밖(타이틀, 테스트)에서는 늘 아니다 */
export const useMissed = (): boolean => useContext(Ctx)?.state.missed ?? false;

export function useGame(): GameApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("GameProvider 밖");
  return v;
}

/** 진행을 봉해 두는 간격(ms) */
export const SEAL_MS = 60_000;
/** 게임을 열지 못했을 때 다시 거는 간격(ms) */
export const START_RETRY_MS = [4000, 8000, 15_000, 30_000] as const;

/** 답이 오기 전에 또 부르면 새로 보내지 않고 앞서 보낸 것의 답을 같이 기다린다 (두 번 누르기) */
export function onceAtATime<A extends unknown[], R>(fn: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  let going: Promise<R> | null = null;
  return (...args) => {
    going ??= fn(...args).finally(() => {
      going = null;
    });
    return going;
  };
}

/** 서버가 거절한 것(4xx)이 아니면, 서버가 하고도 답만 끊겼을 수 있다 */
const maybeDone = (err: unknown) => !(err instanceof ApiError) || err.status >= 500;

/** 어느 답에나 곁들여 오는 패치(할 일, 전화선, 시각)뿐인가. 한 일의 결과가 아니므로 상태는 따로 읽어야 한다 */
const ASIDE_FIELDS: ReadonlySet<string> = new Set(["memo", "line", "game_clock"] satisfies (keyof SessionStatePatch)[]);
const onlyAside = (patch: SessionStatePatch) => Object.entries(patch).every(([k, v]) => v == null || ASIDE_FIELDS.has(k));

let msgSeq = 0;
const newMsgId = () => `c${Date.now().toString(36)}-${(++msgSeq).toString(36)}`;

export function GameProvider(props: { api: ApiClient; timing?: Partial<Timing>; resume?: boolean; children: ReactNode }) {
  const { api } = props;
  const [state, dispatch] = useReducer(reduce, initialGameState);
  const [settings, setSettingsState] = useState<Settings>(loadSettings);
  const setSettings = useCallback((s: Settings) => {
    setSettingsState(s);
    saveSettings(s);
  }, []);
  // 설정의 화면 효과 단계가 기본이고, props.timing(테스트)이 있으면 그것이 우선한다
  const timing = useMemo<Timing>(() => ({ modemMs: 1800, typeCps: 40, fx: fxIntensity(settings.fx), ...props.timing }), [props.timing, settings.fx]);
  const started = useRef(false);
  // 자정에 고른 뒤에는 에필로그만 보인다. 스트림에 남아 있던 PC방 줄이 2007년 화면 뒤에 붙지 않게
  const chosen = useRef(false);

  const feed = useCallback((events: readonly SseEvent[]) => {
    for (const event of events) dispatch({ type: "sse", event });
  }, []);

  // 세션 시작. 되지 않으면 간격을 늘려 가며 다시 건다 (여기서 멈추면 새로 고치는 수밖에 없다)
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const leave = () => {
      alive.current = false;
    };
    if (started.current) return leave; // StrictMode 이중 실행 방지
    started.current = true;
    const open = async () => {
      const save = props.resume ? loadSave() : null;
      if (save && api.resume) {
        try {
          return dispatch({ type: "resume", session: await api.resume(save.id, save.token), view: loadView(save.id) });
        } catch (err) {
          // 서버에서 사라진 세션이면 처음부터. 통신이 끊긴 것이면 저장을 지우지 않는다
          if (!(err instanceof ApiError) || (err.status !== 404 && err.status !== 401 && err.status !== 403)) throw err;
          clearSave();
        }
      }
      const res = await api.createSession({ difficulty: "normal", record_input: true });
      dispatch({ type: "session", session: res.state });
    };
    void (async () => {
      for (let tries = 0; alive.current; tries++) {
        try {
          return await open();
        } catch (err) {
          console.error(err);
          if (isMisconfigured(err)) return dispatch({ type: "system", text: LINE_CLOSED });
          await new Promise((r) => setTimeout(r, START_RETRY_MS[Math.min(tries, START_RETRY_MS.length - 1)]));
        }
      }
    })();
    return leave;
    // resume은 처음 한 번만 본다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  // 가입한 뒤부터 이어서 접속할 수 있게 적어 둔다. 엔딩에 닿으면 지운다
  const s0 = state.session;
  useEffect(() => {
    const c = api.credentials?.();
    if (!c || !s0?.handle) return;
    if (s0.ending || s0.screen === "ending") clearSave();
    else writeSave({ ...c, handle: s0.handle, clock: s0.game_clock });
  }, [api, s0?.handle, s0?.game_clock, s0?.ending, s0?.screen]);

  // 이용 내역에 적을 시각
  useEffect(() => {
    if (s0?.handle && s0.connected) noteUse(s0.session_id, nightNo(s0.night), s0.game_clock);
  }, [s0?.session_id, s0?.handle, s0?.connected, s0?.night, s0?.game_clock]);

  // 창을 새로 고치기 직전의 화면을 탭에 남긴다
  const latest = useRef(state);
  latest.current = state;
  useEffect(() => {
    const keep = () => {
      const c = api.credentials?.();
      const s = latest.current.session;
      if (c && s?.handle && !s.ending && s.screen !== "ending") writeView(c.id, latest.current);
    };
    window.addEventListener("pagehide", keep);
    return () => window.removeEventListener("pagehide", keep);
  }, [api]);

  // 진행을 봉해 브라우저에 둔다. 무료 서버는 한동안 손님이 없으면 잠들고, 그때 세션이 사라진다
  const seal = useCallback(async () => {
    const c = api.credentials?.();
    const playing = () => {
      const s = latest.current.session;
      return !!s?.handle && !s.ending && s.screen !== "ending" && !chosen.current;
    };
    if (!api.save || !c || !playing()) return;
    try {
      const blob = await api.save();
      if (blob && playing()) writeSealed(c.id, blob);
    } catch (err) {
      console.warn(err); // 다음 차례에 다시 한다
    }
  }, [api]);
  const sealing = state.session?.connected ?? false;
  useEffect(() => {
    if (!sealing) return;
    const id = setInterval(() => void seal(), SEAL_MS);
    return () => clearInterval(id);
  }, [seal, sealing]);
  useEffect(() => {
    const hide = () => {
      if (document.visibilityState === "hidden") void seal();
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, [seal]);
  // 되살린 진행은 마지막으로 봉한 때의 것이라 조금 앞일 수 있다. 화면을 서버에 맞춘다
  useEffect(() => {
    api.onRestored = (session) => {
      if (latest.current.session) dispatch({ type: "session", session, keepScreen: true });
    };
    return () => {
      api.onRestored = null;
    };
  }, [api]);

  // 서버 이벤트 스트림은 접속 중일 때만 연다 (접속 전에는 서버가 바로 끝낸다)
  const connected = state.session?.connected ?? false;
  useEffect(() => {
    if (!connected) return;
    const ctrl = new AbortController();
    void keepStream({
      signal: ctrl.signal,
      open: (signal) => api.events(signal),
      sync: async () => {
        // 엔딩 뒤에는 서버가 더 보낼 것이 없다. 다시 읽어 화면을 흔들지 않는다
        if (chosen.current || latest.current.session?.ending) return false;
        const session = await api.getState();
        if (ctrl.signal.aborted) return false;
        dispatch({ type: "session", session, keepScreen: true });
        return session.connected;
      },
      onEvent: (event) => {
        if (!chosen.current) dispatch({ type: "sse", event });
      },
      onDown: () => dispatch({ type: "line_down", text: LINE_DOWN }),
      onUp: () => dispatch({ type: "system", text: LINE_UP }),
      onGone: () => {
        clearSave();
        dispatch({ type: "system", text: LINE_GONE });
      },
    });
    return () => ctrl.abort();
  }, [api, connected]);

  const act = useCallback(
    async (action: GameAction): Promise<ActionResult | null> => {
      dispatch({ type: "missed", on: false });
      try {
        const res = await api.action(action);
        feed(res.events);
        // 서버가 상태 변화를 patch로 알리지 않은 행동(가입, 접속)은 상태를 다시 읽어 맞춘다.
        // 지목은 인정되지 않아도(accepted=false) 서버가 "한 번 썼다"고 기록하므로 항상 다시 읽는다.
        // 화면 이동은 서버가 인원(room)만 patch로 보낼 수 있어서 늘 다시 읽는다 (screen이 빠진 patch).
        const changed = res.accepted || action.type === "accuse";
        const patched = res.events.some((e) => e.type === "state_patch" && !onlyAside(e.patch));
        if (changed && (!patched || action.type === "move" || action.type === "signup")) {
          // 이동이 아닌 행동은 화면을 바꾸지 않는다. 방 영상·오프라인 화면은 서버 세션에 없는 화면이라 그대로 둔다
          const goes = action.type === "move" || action.type === "signup";
          try {
            dispatch({ type: "session", session: await api.getState(), keepScreen: !goes });
          } catch (err) {
            if (goes) throw err;
            // 한 일은 이미 됐다. 답까지 버리면 한 번뿐인 것(지목의 반응)을 다시 볼 수 없다
            console.error(err);
          }
        }
        return res;
      } catch (err) {
        console.error(err);
        // 화면 이동과 가입은 서버가 이미 했으면 한 것으로 친다. 같은 일을 다시 시키면 거절당해 갇힌다
        if (maybeDone(err) && (action.type === "move" || action.type === "signup")) {
          try {
            const session = await api.getState();
            const done = action.type === "move" ? session.screen === action.screen : !!session.handle;
            dispatch({ type: "session", session, keepScreen: !done });
            if (done) return { accepted: true, events: [] };
          } catch (e) {
            console.error(e);
          }
        }
        dispatch({ type: "missed", on: true });
        return null;
      }
    },
    [api, feed],
  );

  const move = useCallback(async (screen: Screen) => (await act({ type: "move", screen }))?.accepted ?? false, [act]);

  // 기다리는 답들. 밤이 바뀌거나 자정에 고르면 끊는다. 지난밤의 늦은 답이 새 화면에 찍히지 않게
  const replies = useRef(new AbortController());
  const dropReplies = useCallback(() => {
    replies.current.abort();
    replies.current = new AbortController();
  }, []);
  const listen = useCallback(
    async (req: Omit<SendMessageRequest, "client_msg_id">) => {
      const { signal } = replies.current;
      try {
        for await (const e of api.sendMessage({ ...req, client_msg_id: newMsgId() }, signal)) {
          if (signal.aborted) return;
          dispatch({ type: "sse", event: e });
        }
      } catch (err) {
        if (signal.aborted) return;
        console.error(err);
        dispatch({ type: "line_down", text: LINE_RETRY });
      }
    },
    [api],
  );

  const say = useCallback(
    async (text: string, channel: "room" | "offline" = "room") => {
      dispatch({ type: "me", text });
      await listen({ channel, text });
    },
    [listen],
  );

  const refresh = useCallback(async () => {
    try {
      dispatch({ type: "session", session: await api.getState(), keepScreen: true });
    } catch (err) {
      console.error(err);
    }
  }, [api]);

  const whisper = useCallback(
    async (to: string, text: string) => {
      dispatch({ type: "me", text, to });
      await listen({ channel: "whisper", to, text });
    },
    [listen],
  );

  const getLetter = useCallback((version: string) => api.getLetter(version), [api]);
  const choose = useMemo(
    () => onceAtATime(async (req: ChoiceRequest) => {
      dispatch({ type: "missed", on: false });
      try {
        const res = await api.choose(req);
        chosen.current = true;
        dropReplies();
        dispatch({ type: "chose", session: res.state, scene: finaleLines(res.scene ?? []), outside: res.outside_help });
        feed(res.epilogue ?? []);
        return true;
      } catch (err) {
        console.error(err);
        dispatch({ type: "missed", on: true });
        return false;
      }
    }),
    [api, feed, dropReplies],
  );

  const trace = useCallback(
    (t: Extract<GameAction, { type: "input_trace" }>) => {
      if (!settings.record) return;
      api.action(t).catch(() => undefined);
    },
    [api, settings.record],
  );

  const getHomepage = useCallback((page: string) => api.getHomepage(page), [api]);
  const searchBbs = useCallback((q: string, page: number) => api.searchBbs(q, page), [api]);

  const closeOutside = useCallback(() => dispatch({ type: "outside_close" }), []);
  const clearSfx = useCallback(() => dispatch({ type: "sfx_clear" }), []);
  const markActSeen = useCallback((n: number) => dispatch({ type: "act_seen", act: n }), []);
  const readNote = useCallback((n: number) => dispatch({ type: "note_read", n }), []);
  const deleteNote = useCallback((n: number) => dispatch({ type: "note_delete", n }), []);
  const endFinale = useCallback(() => dispatch({ type: "finale_done" }), []);
  const showStill = useCallback((id: string) => dispatch({ type: "still_show", id }), []);

  // 넘기라고 했는데 답을 못 받은 밤. 서버는 이미 넘겼을 수 있다
  const unsure = useRef<string | null>(null);
  /** 답만 끊기고 밤은 넘어가 있었으면 그 밤으로 맞추고 true. 밤 끝 독백은 답과 함께 사라졌다 */
  const caughtUp = useCallback(async () => {
    const session = await api.getState();
    const moved = session.night !== unsure.current;
    unsure.current = null;
    if (!moved) return false;
    dropReplies();
    dispatch({ type: "night", session, monologue: [] });
    void seal();
    return true;
  }, [api, dropReplies, seal]);

  // 서버는 부를 때마다 밤을 하나 넘긴다. 두 번 눌러 밤 하나가 통째로 사라지지 않게
  const advance = useMemo(() => onceAtATime(async (): Promise<"next" | "held" | "no"> => {
    const night = latest.current.session?.night ?? null;
    dispatch({ type: "missed", on: false });
    try {
      // 그사이 화면이 서버를 따라잡았으면 더 의심할 것이 없다
      if (unsure.current !== null && unsure.current !== night) unsure.current = null;
      if (unsure.current !== null && (await caughtUp())) return "next";
      const res = await api.advance();
      dropReplies();
      dispatch({ type: "night", session: res.state, monologue: res.monologue });
      void seal();
      return "next";
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        if (err.body?.code === "quit_interrupted") {
          // 끊기지 않고 대화방에 있다. 메뉴에는 대화 줄이 없어서, 여기 두면 막은 일이 보이지 않는다.
          // 서버는 동호회를 거쳐야 대화방에 들여보낸다. 동호회 화면은 그리지 않는다
          const at = latest.current.session?.screen;
          if (at && at !== "chat_room" && !LOCAL_SCREENS.has(at)) {
            try {
              const via = await api.action({ type: "move", screen: "club" });
              // 막힌 순간의 첫 단계(입장 줄, 소리 빼기)가 이 응답에 실려 온다
              feed(via.events);
              if (via.accepted) await move("chat_room");
            } catch (e) {
              console.error(e);
            }
          }
          return "held";
        }
        return "no"; // last_night, game_over: 끊을 수 없다. 아무 말도 하지 않는다
      }
      console.error(err);
      // 서버가 거절한 것(4xx)이 아니면 넘어갔는지 알 수 없다. 지금 물어보고, 그것도 안 되면 다음에 누를 때 먼저 묻는다
      if (maybeDone(err)) {
        unsure.current = night;
        try {
          if (await caughtUp()) return "next";
        } catch (e) {
          console.error(e);
        }
      }
      dispatch({ type: "missed", on: true });
      return "no";
    }
  }), [api, feed, move, seal, dropReplies, caughtUp]);

  const value = useMemo(
    () => ({ state, timing, settings, setSettings, move, choose, act, say, whisper, refresh, closeOutside, trace, getLetter, getHomepage, searchBbs, clearSfx, markActSeen, readNote, deleteNote, showStill, endFinale, advance }),
    [state, timing, settings, setSettings, move, choose, act, say, whisper, refresh, closeOutside, trace, getLetter, getHomepage, searchBbs, clearSfx, markActSeen, readNote, deleteNote, showStill, endFinale, advance],
  );
  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>;
}
