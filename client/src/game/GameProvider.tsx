import { createContext, useState, useCallback, useContext, useEffect, useMemo, useReducer, useRef, type ReactNode } from "react";
import { ApiError, type ApiClient } from "../api/client";
import type { ActionResult, ChoiceRequest, GameAction, BbsSearchResponse, HomepagePage, LetterView, Screen, SseEvent } from "../api/types";
import { loadSettings, saveSettings, fxIntensity, type Settings } from "./settings";
import { initialGameState, reduce, type GameState } from "./state";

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
  /**
   * 접속 종료, 다음 밤으로. 서버가 종료를 가로막으면(quit_interrupted) 그대로 머물고 연출은 이벤트 스트림으로 온다.
   * 넘어갔으면 "next", 가로막혔으면 "held", 더 넘어갈 밤이 없거나 실패하면 "no".
   */
  advance(): Promise<"next" | "held" | "no">;
}

const Ctx = createContext<GameApi | null>(null);

export function useGame(): GameApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("GameProvider 밖");
  return v;
}

const CONN_ERROR = "*** 통신 상태가 고르지 않습니다. 다시 시도하십시오 ***";

let msgSeq = 0;
const newMsgId = () => `c${Date.now().toString(36)}-${(++msgSeq).toString(36)}`;

export function GameProvider(props: { api: ApiClient; timing?: Partial<Timing>; children: ReactNode }) {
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

  const feed = useCallback((events: readonly SseEvent[]) => {
    for (const event of events) dispatch({ type: "sse", event });
  }, []);

  // 세션 시작
  useEffect(() => {
    if (started.current) return; // StrictMode 이중 실행 방지
    started.current = true;
    void (async () => {
      try {
        const res = await api.createSession({ difficulty: "normal", record_input: true });
        dispatch({ type: "session", session: res.state });
      } catch (err) {
        console.error(err);
        dispatch({ type: "system", text: CONN_ERROR });
      }
    })();
  }, [api]);

  // 서버 이벤트 스트림은 접속 중일 때만 연다 (접속 전에는 서버가 바로 끝낸다)
  const connected = state.session?.connected ?? false;
  useEffect(() => {
    if (!connected) return;
    const ctrl = new AbortController();
    void (async () => {
      try {
        for await (const e of api.events(ctrl.signal)) dispatch({ type: "sse", event: e });
      } catch (err) {
        if (!ctrl.signal.aborted) {
          console.error(err);
          dispatch({ type: "system", text: CONN_ERROR });
        }
      }
    })();
    return () => ctrl.abort();
  }, [api, connected]);

  const act = useCallback(
    async (action: GameAction) => {
      try {
        const res = await api.action(action);
        feed(res.events);
        // 서버가 상태 변화를 patch로 알리지 않은 행동(가입, 접속)은 상태를 다시 읽어 맞춘다.
        // 지목은 인정되지 않아도(accepted=false) 서버가 "한 번 썼다"고 기록하므로 항상 다시 읽는다.
        // 화면 이동은 서버가 인원(room)만 patch로 보낼 수 있어서 늘 다시 읽는다 (screen이 빠진 patch).
        const changed = res.accepted || action.type === "accuse";
        const patched = res.events.some((e) => e.type === "state_patch");
        if (changed && (!patched || action.type === "move")) {
          // 이동이 아닌 행동은 화면을 바꾸지 않는다. 방 영상·오프라인 화면은 서버 세션에 없는 화면이라 그대로 둔다
          dispatch({ type: "session", session: await api.getState(), keepScreen: action.type !== "move" });
        }
        return res;
      } catch (err) {
        console.error(err);
        dispatch({ type: "system", text: CONN_ERROR });
        return null;
      }
    },
    [api, feed],
  );

  const move = useCallback(async (screen: Screen) => (await act({ type: "move", screen }))?.accepted ?? false, [act]);

  const say = useCallback(
    async (text: string, channel: "room" | "offline" = "room") => {
      dispatch({ type: "me", text });
      try {
        for await (const e of api.sendMessage({ channel, text, client_msg_id: newMsgId() })) {
          dispatch({ type: "sse", event: e });
        }
      } catch (err) {
        console.error(err);
        dispatch({ type: "system", text: CONN_ERROR });
      }
    },
    [api],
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
      try {
        for await (const e of api.sendMessage({ channel: "whisper", to, text, client_msg_id: newMsgId() })) {
          dispatch({ type: "sse", event: e });
        }
      } catch (err) {
        console.error(err);
        dispatch({ type: "system", text: CONN_ERROR });
      }
    },
    [api],
  );

  const getLetter = useCallback((version: string) => api.getLetter(version), [api]);
  const choose = useCallback(
    async (req: ChoiceRequest) => {
      try {
        const res = await api.choose(req);
        dispatch({ type: "chose", session: res.state });
        feed(res.epilogue ?? []);
        return true;
      } catch (err) {
        console.error(err);
        dispatch({ type: "system", text: CONN_ERROR });
        return false;
      }
    },
    [api, feed],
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

  const clearSfx = useCallback(() => dispatch({ type: "sfx_clear" }), []);
  const markActSeen = useCallback((n: number) => dispatch({ type: "act_seen", act: n }), []);
  const readNote = useCallback((n: number) => dispatch({ type: "note_read", n }), []);
  const deleteNote = useCallback((n: number) => dispatch({ type: "note_delete", n }), []);
  const showStill = useCallback((id: string) => dispatch({ type: "still_show", id }), []);

  const advance = useCallback(async (): Promise<"next" | "held" | "no"> => {
    try {
      const res = await api.advance();
      dispatch({ type: "night", session: res.state, monologue: res.monologue });
      return "next";
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        if (err.body?.code === "quit_interrupted") return "held";
        return "no"; // last_night, game_over: 끊을 수 없다. 아무 말도 하지 않는다
      }
      console.error(err);
      dispatch({ type: "system", text: CONN_ERROR });
      return "no";
    }
  }, [api]);

  const value = useMemo(
    () => ({ state, timing, settings, setSettings, move, choose, act, say, whisper, refresh, trace, getLetter, getHomepage, searchBbs, clearSfx, markActSeen, readNote, deleteNote, showStill, advance }),
    [state, timing, settings, setSettings, move, choose, act, say, whisper, refresh, trace, getLetter, getHomepage, searchBbs, clearSfx, markActSeen, readNote, deleteNote, showStill, advance],
  );
  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>;
}
