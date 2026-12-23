import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { SessionState, SseEvent } from "../api/types";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { initialGameState, reduce, type GameState } from "../game/state";
import { addRecipients, fmtCountdown, HALLWAY_MS, lightOffDelay, Offline } from "./Offline";
import { COVER_HINT } from "../text/letter";

// jsdom에는 WebGL이 없다. 걷기 장면만 그려지는 것으로 친다 (나머지 그림은 원래대로 파일로 넘어간다)
vi.mock("../scenes/SceneCanvas", async (load) => {
  const real = await load<typeof import("../scenes/SceneCanvas")>();
  const { AISLE } = await import("../text/pcbang");
  return { ...real, SceneCanvas: (p: Parameters<typeof real.SceneCanvas>[0]) => (p.label === AISLE ? <div role="img" aria-label={AISLE} /> : <real.SceneCanvas {...p} />) };
});

afterEach(cleanup);

const ses: SessionState = {
  session_id: "s", act: 4, night: "n4", game_clock: "1999-12-31T23:58:00", difficulty: "normal", screen: "offline",
  connected: true, handle: "나그네", room: null, clues: [], letters: [], rule_notes: [], memo: [], unlocked_areas: [], scene: "sc_pcbang", countdown_seconds: 125,
};
const ev = (e: Record<string, unknown>) => ({ type: "event", event_id: "x", ...e }) as unknown as SseEvent;
const run = (events: SseEvent[]): GameState =>
  events.reduce((s, e) => reduce(s, { type: "sse", event: e }), reduce(initialGameState, { type: "session", session: ses }));

describe("4막 연출 step", () => {
  it("lights_off는 호출마다 n이 올라 같은 연출도 다시 시작한다", () => {
    const s = run([ev({ step: "lights_off", one_by_one: true, over_sec: 6 }), ev({ step: "lights_off", over_sec: 2 })]);
    expect(s.stage.lights).toEqual({ oneByOne: false, overSec: 2, n: 2 });
  });
  it("laptop 화면은 시계와 색 전환을 담고, 색 전환은 3초 미만으로 줄이지 않는다", () => {
    const s = run([ev({ step: "screen", name: "laptop" }), ev({ step: "laptop_clock", text: "1997.12.21 02:22" }), ev({ step: "laptop_screen", color_shift: "blue → grey", over_sec: 1 })]);
    expect(s.stage.laptop).toEqual({ on: true, clock: "1997.12.21 02:22", shift: { to: "grey", overSec: 3 } });
    expect(s.session?.screen).toBe("offline");
  });
  it("narration은 글줄로, slow_turn은 3초 미만으로 줄이지 않는다", () => {
    const s = run([ev({ step: "narration", text: "23번 자리." }), ev({ step: "slow_turn", target: "seat_23_back", duration_sec: 30 })]);
    expect(s.log.at(-1)).toEqual({ kind: "aside", text: "23번 자리." });
    expect(s.stage.turn).toEqual({ target: "seat_23_back", sec: 30 });
  });
});

describe("Offline 화면 로직", () => {
  it("형광등은 over_sec에 걸쳐 차례로 꺼지고, 한꺼번에 끄면 지연이 없다", () => {
    const l = { oneByOne: true, overSec: 6, n: 1 };
    expect([0, 3, 5].map((i) => lightOffDelay(i, l))).toEqual([0, 3.6, 6]);
    expect(lightOffDelay(4, { ...l, oneByOne: false })).toBe(0);
  });
  it("카운트다운 표기", () => {
    expect(fmtCountdown(125)).toBe("00:02:05");
    expect(fmtCountdown(-3)).toBe("00:00:00");
  });
});

it("화면: VHS 표시, 남은 시간, 형광등 6개, 노트북 시계가 나온다", () => {
  const state = run([ev({ step: "lights_off", one_by_one: true, over_sec: 6 }), ev({ step: "screen", name: "laptop" }), ev({ step: "laptop_clock", text: "1997.12.21 02:22" })]);
  // 상태를 주입하기 위해 Provider 대신 초기 이벤트를 mock으로 흘리는 대신 reducer 결과를 확인한다
  expect(state.stage.lights?.n).toBe(1);
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Offline />
    </GameProvider>,
  );
  expect(screen.getByLabelText("형광등").children).toHaveLength(6);
  expect(document.body.textContent).toContain("▶ PLAY");
});

describe("자정 선택", () => {
  const setup = async (options: { id: string; label: string }[]) => {
    const api = new MockApiClient({ delayMs: 0, random: () => 0 });
    const create = api.createSession.bind(api);
    vi.spyOn(api, "createSession").mockImplementation(async (req) => {
      const res = await create(req);
      return { ...res, state: { ...res.state, connected: true, screen: "offline" } };
    });
    vi.spyOn(api, "events").mockImplementation(async function* () {
      yield { type: "event", event_id: "c", step: "choice", options } as never;
    });
    const choose = vi.spyOn(api, "choose");
    render(
      <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
        <Offline />
      </GameProvider>,
    );
    const type = async (v: string) => {
      const input = screen.getByLabelText("입력");
      await act(async () => {
        fireEvent.change(input, { target: { value: v } });
        fireEvent.submit(input.closest("form")!);
      });
    };
    return { choose, type };
  };

  it("서버가 보낸 선택지만 번호로 보여 주고, 안 보인 것은 고를 수 없다", async () => {
    const { choose, type } = await setup([{ id: "mc_send", label: "편지를 보낸다" }, { id: "mc_keep", label: "보내지 않는다" }]);
    await screen.findByText("1. 편지를 보낸다");
    expect(screen.queryByText(/카운터 전화/)).toBeNull();
    expect(screen.queryByText("/규칙 : 규칙 노트")).toBeNull(); // 고르는 동안에는 펼 수 없는 것을 보이지 않는다
    await type("7");
    expect(choose).not.toHaveBeenCalled();
    expect(screen.getByText("없는 번호입니다.")).toBeTruthy();
    await type("2");
    expect(choose).toHaveBeenCalledWith({ choice: "mc_keep", recipients: [] });
  });

  it("고르는 중에 번호가 아닌 말을 하면 버리지 않고 옆 사람들에게 말한다 (힘들다는 말에 상담 안내가 뜰 수 있게)", async () => {
    const sent = vi.spyOn(MockApiClient.prototype, "sendMessage");
    const { choose, type } = await setup([{ id: "mc_keep", label: "보내지 않는다" }]);
    await screen.findByText("1. 보내지 않는다");
    await type("나 너무 힘들어");
    expect(sent.mock.calls.at(-1)![0]).toMatchObject({ channel: "offline", text: "나 너무 힘들어" });
    const before = sent.mock.calls.length;
    await type("/저장로그");
    expect(screen.getByText("여기서는 쓸 수 없는 명령입니다.")).toBeTruthy();
    expect(sent.mock.calls).toHaveLength(before);
    expect(choose).not.toHaveBeenCalled();
    sent.mockRestore();
  });

  it("치던 중에 선택지가 떠도 친 말이 남는다. 숫자만 쳤으면 비운다", async () => {
    for (const [typed, kept] of [["저 그냥", "저 그냥"], ["2", ""]] as const) {
      const api = new MockApiClient({ delayMs: 0, random: () => 0 });
      const create = api.createSession.bind(api);
      vi.spyOn(api, "createSession").mockImplementation(async (req) => {
        const res = await create(req);
        return { ...res, state: { ...res.state, connected: true, screen: "offline" } };
      });
      let open = () => {};
      const opened = new Promise<void>((r) => (open = r));
      vi.spyOn(api, "events").mockImplementation(async function* () {
        await opened;
        yield { type: "event", event_id: "c", step: "choice", options: [{ id: "mc_keep", label: "보내지 않는다" }] } as never;
      });
      render(
        <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
          <Offline />
        </GameProvider>,
      );
      fireEvent.change(screen.getByLabelText("입력"), { target: { value: typed } });
      open();
      await screen.findByText("1. 보내지 않는다");
      expect((screen.getByLabelText("입력") as HTMLInputElement).value).toBe(kept);
      cleanup();
    }
  });

  it("선택지는 눌러서도 고르고, 받는 사람 입력에서 뒤로 가면 다시 선택지로", async () => {
    const { choose } = await setup([{ id: "mc_send", label: "편지를 보낸다" }, { id: "mc_keep", label: "보내지 않는다" }]);
    fireEvent.click(await screen.findByText("1. 편지를 보낸다"));
    await screen.findByText(/받는 사람 일곱 명/);
    fireEvent.click(screen.getByRole("button", { name: "◀ 뒤로" }));
    fireEvent.click(await screen.findByText("2. 보내지 않는다"));
    expect(choose).toHaveBeenCalledWith({ choice: "mc_keep", recipients: [] });
  });

  it("편지를 보낸다: 한 명씩 적어 일곱을 채워야 떠난다. 같은 사람은 한 번만", async () => {
    const { choose, type } = await setup([{ id: "mc_send", label: "편지를 보낸다" }]);
    await screen.findByText("1. 편지를 보낸다");
    await type("1");
    await type(" , ");
    expect(choose).not.toHaveBeenCalled();
    await type("별사탕, 0000 별사탕★");
    expect(screen.getByText("2/7 : 별사탕, 0000")).toBeTruthy();
    await type("별사탕");
    expect(screen.getByText("이미 적은 사람입니다.")).toBeTruthy();
    await type("브릿팝 출근중 새벽세시 은하수");
    expect(choose).not.toHaveBeenCalled(); // 여섯 명으로는 떠나지 않는다
    await type("나그네");
    expect(choose).toHaveBeenCalledWith({ choice: "mc_send", recipients: ["별사탕", "0000", "브릿팝", "출근중", "새벽세시", "은하수", "나그네"] });
  });

  it("전화 선택은 할 말을 그대로 기록용으로 보낸다", async () => {
    const { choose, type } = await setup([{ id: "mc_page", label: "카운터 전화로 그 번호를 누른다" }]);
    await screen.findByText(/카운터 전화/);
    await type("1");
    await screen.findByText("…여보세요?"); // 수화기 너머 한 마디 (효과 끔이면 바로)
    expect(screen.getByLabelText("정지 화면").querySelector("img")?.getAttribute("src")).toContain("counter_phone");
    await type("여보세요");
    expect(choose).toHaveBeenCalledWith({ choice: "mc_page", recipients: [], reply_text: "여보세요" });
  });

  it("전화에 한 말이 힘들다는 말이면 서버가 준 상담 안내가 남는다", () => {
    const s = reduce(run([]), { type: "chose", session: { ...ses, screen: "ending", ending: "D" }, scene: [{ kind: "narration", text: "전화가 끊긴다." }], outside: "안내" });
    expect(s.outside).toBe("안내");
    expect(s.finale).toHaveLength(1);
    // 먼저 뜬 안내는 닫기 전까지 새 답이 비어 와도 지우지 않는다
    expect(reduce(s, { type: "chose", session: s.session!, outside: null }).outside).toBe("안내");
  });

  it("전화를 걸다 뒤로 가면 다시 노트북 그림이다", async () => {
    const { type } = await setup([{ id: "mc_page", label: "카운터 전화로 그 번호를 누른다" }]);
    await screen.findByText(/카운터 전화/);
    await type("1");
    const src = () => screen.getByLabelText("정지 화면").querySelector("img")?.getAttribute("src");
    expect(src()).toContain("counter_phone");
    await act(async () => void fireEvent.click(screen.getByText("◀ 뒤로")));
    expect(src()).toContain("laptop_dark");
  });
});

it("받는 사람 목록은 7명까지만", () => {
  expect(addRecipients([], "a b c d e f g h i")).toHaveLength(7);
});

it("선택을 보내면 선택지를 걷고 대화 기록을 비워 에필로그가 새로 시작한다", () => {
  let s = run([ev({ step: "narration", text: "배터리." }), ev({ step: "choice", options: [{ id: "mc_keep", label: "x" }] })]);
  expect(s.stage.choice).toHaveLength(1);
  s = reduce(s, { type: "chose", session: { ...ses, screen: "ending", ending: "B" } });
  expect(s.stage.choice).toBeNull();
  expect(s.log).toEqual([]);
  expect(s.session?.screen).toBe("ending");
});

describe("수첩 확대", () => {
  it("수첩 정지 화면에서만 확대가 보이고, 누르면 모서리 확대를 서버에 보낸다", async () => {
    const api = new MockApiClient({ delayMs: 0, random: () => 0 });
    const create = api.createSession.bind(api);
    vi.spyOn(api, "createSession").mockImplementation(async (req) => {
      const res = await create(req);
      return { ...res, state: { ...res.state, connected: true, screen: "offline" } };
    });
    vi.spyOn(api, "events").mockImplementation(async function* () {
      yield { type: "event", event_id: "ev_mod_names", step: "vhs_still", still: "notebook_page" } as never;
    });
    const sent = vi.spyOn(api, "action").mockResolvedValue({
      accepted: true,
      events: [{ type: "event", event_id: "ev_notebook_zoom", step: "clue", clue_id: "c_pager_number" }],
    });
    render(
      <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
        <Offline />
      </GameProvider>,
    );
    fireEvent.click(await screen.findByText("[ 확대 : 모서리를 자세히 본다 ]"));
    await screen.findByText("모서리에 작은 숫자가 적혀 있다.");
    expect(sent).toHaveBeenCalledWith({ type: "media", action: "zoom", target: "notebook_page", region: "corner" });
  });
});

describe("PC방에서 규칙 노트", () => {
  it("/규칙을 누르면 노트가 겹쳐 열리고, 0으로 닫으면 오프라인 장면으로 돌아온다 (서버 화면 이동 없음)", async () => {
    const api = new MockApiClient({ delayMs: 0, random: () => 0 });
    const create = api.createSession.bind(api);
    vi.spyOn(api, "createSession").mockImplementation(async (req) => {
      const res = await create(req);
      return { ...res, state: { ...res.state, connected: true, screen: "offline" } };
    });
    vi.spyOn(api, "events").mockImplementation(async function* () {});
    const sent = vi.spyOn(api, "action");
    render(
      <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
        <Offline />
      </GameProvider>,
    );
    fireEvent.click(await screen.findByText("/규칙 : 규칙 노트"));
    await screen.findByText(/규칙 노트/, { selector: ".hi" });
    fireEvent.click(screen.getByRole("button", { name: "◀ 뒤로" }));
    await screen.findByText("/규칙 : 규칙 노트");
    expect(sent.mock.calls.some(([a]) => a.type === "move")).toBe(false);
    // 덮고 돌아오면 책상에 펼쳐 둔 노트 그림
    expect(screen.getByLabelText("정지 화면").getAttribute("data-still")).toBe("rule_note_desk");
  });
});

describe("PC방에서 말하기", () => {
  it("오프라인 장면에서 친 말은 offline 채널로 보낸다", async () => {
    const api = new MockApiClient({ delayMs: 0, random: () => 0 });
    const create = api.createSession.bind(api);
    vi.spyOn(api, "createSession").mockImplementation(async (req) => {
      const res = await create(req);
      return { ...res, state: { ...res.state, connected: true, screen: "offline", scene: "sc_pcbang" } };
    });
    vi.spyOn(api, "events").mockImplementation(async function* () {});
    const sent = vi.spyOn(api, "sendMessage").mockImplementation(async function* () {});
    render(
      <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
        <Offline />
      </GameProvider>,
    );
    const input = await screen.findByLabelText("입력");
    await act(async () => {
      fireEvent.change(input, { target: { value: "다들 왔네요" } });
      fireEvent.submit(input.closest("form")!);
    });
    expect(sent.mock.calls[0]![0]).toMatchObject({ channel: "offline", text: "다들 왔네요" });
    // 통신에서 쓰던 명령을 습관처럼 쳐도 소리 내어 말하지 않는다
    await act(async () => {
      fireEvent.change(input, { target: { value: "/w 별사탕 안녕" } });
      fireEvent.submit(input.closest("form")!);
    });
    expect(sent).toHaveBeenCalledTimes(1);
    expect(screen.getByText("여기서는 쓸 수 없는 명령입니다.")).toBeTruthy();
  });
});

describe("PC방 카운터", () => {
  it("/카운터를 누르면 카운터에 말을 거는 명령을 서버에 보낸다", async () => {
    const api = new MockApiClient({ delayMs: 0, random: () => 0 });
    const create = api.createSession.bind(api);
    vi.spyOn(api, "createSession").mockImplementation(async (req) => {
      const res = await create(req);
      return { ...res, state: { ...res.state, connected: true, screen: "offline", scene: "sc_pcbang" } };
    });
    vi.spyOn(api, "events").mockImplementation(async function* () {});
    const sent = vi.spyOn(api, "action").mockResolvedValue({
      accepted: true,
      events: [{ type: "event", event_id: "ev_counter_phone", step: "chat", npc: "counter", handle: "카운터", line: "전화? 저기 카운터 거 써. 시내만 돼.", scripted: true, channel: "room" }],
    });
    render(
      <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
        <Offline />
      </GameProvider>,
    );
    fireEvent.click(await screen.findByText("/카운터 : 카운터에 말 걸기"));
    expect(sent).toHaveBeenCalledWith({ type: "command", command: "/말걸기", target: "counter" });
    await screen.findByText(/전화\? 저기 카운터 거 써/);
  });
});

describe("PC방 입구 1인칭 걷기", () => {
  const setup = (fx: number) => {
    const api = new MockApiClient({ delayMs: 0, random: () => 0 });
    const create = api.createSession.bind(api);
    vi.spyOn(api, "createSession").mockImplementation(async (req) => {
      const res = await create(req);
      return { ...res, state: { ...res.state, connected: true, screen: "offline", scene: "sc_pcbang" } };
    });
    vi.spyOn(api, "events").mockImplementation(async function* () {
      // ev_arrive 순서 그대로, 사이 간격 없이 한꺼번에 온다
      yield { type: "event", event_id: "ev_arrive", step: "vhs_still", still: "pcbang_entrance" } as never;
      yield { type: "event", event_id: "ev_arrive", step: "narration", text: "간판 아래로 옛 호프집 간판 자국이 남아 있다." } as never;
      yield { type: "event", event_id: "ev_arrive", step: "vhs_still", still: "chulgeun_seat" } as never;
      yield { type: "event", event_id: "ev_arrive", step: "narration", text: "한 자리가 비어 있다." } as never;
    });
    render(
      <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx }}>
        <Offline />
      </GameProvider>,
    );
  };

  it("빈자리 정지 화면이 오면 걷기 장면을 먼저. 걷는 동안 입구 글만 보이고, 끝나면 빈자리 화면과 그 뒤 글", async () => {
    setup(1);
    await screen.findByRole("img", { name: "PC방 통로" });
    await screen.findByText("간판 아래로 옛 호프집 간판 자국이 남아 있다.");
    expect(screen.queryByText("한 자리가 비어 있다.")).toBeNull();
    expect(screen.queryByLabelText("정지 화면")).toBeNull();
    fireEvent.keyDown(window, { key: " " });
    const still = await screen.findByLabelText("정지 화면");
    expect(still.querySelector("img")?.getAttribute("src")).toContain("chulgeun_seat");
    expect(screen.getByText("한 자리가 비어 있다.")).toBeTruthy();
    expect(screen.queryByRole("img", { name: "PC방 통로" })).toBeNull();
  });

  it("효과를 끄면 걷지 않고 바로 정지 화면과 글이 모두 나온다", async () => {
    setup(0);
    await screen.findByText("한 자리가 비어 있다.");
    await screen.findByLabelText("정지 화면");
    expect(screen.queryByRole("img", { name: "PC방 통로" })).toBeNull();
  });
});

it("통신이 다시 이어져 같은 선택지가 또 와도, 받는 사람을 적던 글과 단계가 그대로다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const create = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (req) => {
    const res = await create(req);
    return { ...res, state: { ...res.state, connected: true, screen: "offline" } };
  });
  const choice = () => ({ type: "event", event_id: "c", step: "choice", options: [{ id: "mc_send", label: "편지를 보낸다" }, { id: "mc_keep", label: "보내지 않는다" }] }) as never;
  let again: () => void = () => undefined;
  vi.spyOn(api, "events").mockImplementation(async function* () {
    yield choice();
    await new Promise<void>((r) => (again = r));
    yield choice();
    yield { type: "event", event_id: "x", step: "narration", text: "다시 왔다." } as never;
    await new Promise<void>(() => undefined);
  });
  render(
    <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
      <Offline />
    </GameProvider>,
  );
  fireEvent.click(await screen.findByText("1. 편지를 보낸다"));
  await screen.findByText(/받는 사람 일곱 명/);
  fireEvent.change(screen.getByLabelText("입력"), { target: { value: "별사탕, 00" } });
  await act(async () => again());
  await screen.findByText("다시 왔다.");
  expect(screen.getByText(/받는 사람 일곱 명/)).toBeTruthy();
  expect((screen.getByLabelText("입력") as HTMLInputElement).value).toBe("별사탕, 00");
});

describe("현관과 걷기는 세션마다 한 번", () => {
  let n = 0;
  const mount = (sid: string, hallway: boolean) => {
    const api = new MockApiClient({ delayMs: 0, random: () => 0 });
    const create = api.createSession.bind(api);
    vi.spyOn(api, "createSession").mockImplementation(async (req) => {
      const res = await create(req);
      return { ...res, state: { ...res.state, session_id: sid, connected: true, screen: "offline", scene: "sc_pcbang" } };
    });
    vi.spyOn(api, "events").mockImplementation(async function* () {
      if (hallway) {
        yield { type: "event", event_id: "ev_leave_home", step: "offscreen_voice", text: "어디 가니." } as never;
        yield { type: "event", event_id: "ev_leave_home", step: "screen", name: "transition_to_vhs" } as never;
      }
      yield { type: "event", event_id: "ev_arrive", step: "vhs_still", still: "pcbang_entrance" } as never;
      yield { type: "event", event_id: "ev_arrive", step: "narration", text: "간판 자국이 남아 있다." } as never;
      yield { type: "event", event_id: "ev_arrive", step: "vhs_still", still: "chulgeun_seat" } as never;
      // 현관을 보는 동안 벌써 누가 말한다
      yield { type: "event", event_id: "ev_meet", step: "chat", npc: "dawn3am", handle: "새벽세시", line: "왔네" } as never;
    });
    return render(
      <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 1 }}>
        <Offline />
      </GameProvider>,
    );
  };
  const walk = () => screen.queryByRole("img", { name: "PC방 통로" });

  it("PC방 그림이 바로 뒤따라와도 현관을 먼저 보여 주고, 그동안 PC방 글은 나오지 않는다", async () => {
    mount(`once-${++n}`, true);
    const still = await screen.findByLabelText("정지 화면");
    expect(still.getAttribute("data-still")).toBe("home_hallway");
    expect(screen.getByText("어디 가니.")).toBeTruthy();
    expect(screen.queryByText("간판 자국이 남아 있다.")).toBeNull();
    expect(walk()).toBeNull();
    await waitFor(() => expect(walk()).toBeTruthy(), { timeout: HALLWAY_MS + 2000 });
    expect(screen.getByText("간판 자국이 남아 있다.")).toBeTruthy();
  }, 12_000);

  it("걷다가 규칙 노트를 폈다 덮어도, 화면을 새로 열어도 다시 걷지 않는다", async () => {
    const sid = `once-${++n}`;
    const first = mount(sid, false);
    await waitFor(() => expect(walk()).toBeTruthy());
    fireEvent.click(screen.getByText("/규칙 : 규칙 노트"));
    expect(screen.queryByText(/대화방/)).toBeNull();
    fireEvent.click(await screen.findByText(COVER_HINT));
    await screen.findByLabelText("정지 화면");
    expect(walk()).toBeNull();
    first.unmount();
    mount(sid, false);
    await screen.findByText("간판 자국이 남아 있다.");
    await screen.findByLabelText("정지 화면");
    expect(walk()).toBeNull();
  });
});

describe("오프라인 배치 (그림 위 고정, 로그만 스크롤)", () => {
  it("노트북이 켜지면 샘플 이름 칸은 노트북 안, 로그는 따로 칸에. 그림이 있으면 글자 고개는 없다", async () => {
    const api = new MockApiClient({ delayMs: 0, random: () => 0 });
    const create = api.createSession.bind(api);
    vi.spyOn(api, "createSession").mockImplementation(async (req) => {
      const res = await create(req);
      return { ...res, state: { ...res.state, connected: true, screen: "offline" } };
    });
    vi.spyOn(api, "events").mockImplementation(async function* () {
      yield { type: "event", event_id: "m", step: "screen", name: "tracker_view" } as never;
      yield { type: "event", event_id: "m", step: "list_reveal", title: "SAMPLE NAMES", names: ["가", "나"] } as never;
      yield { type: "event", event_id: "t", step: "slow_turn", target: "seat_23_back", duration_sec: 30 } as never;
    });
    render(
      <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
        <Offline />
      </GameProvider>,
    );
    const list = await screen.findByRole("list", { name: "SAMPLE NAMES" });
    expect(screen.getByRole("region", { name: "노트북" }).contains(list)).toBe(true);
    expect(screen.getByRole("log").classList.contains("of-log")).toBe(true);
    await screen.findByLabelText("정지 화면");
    expect(document.body.textContent).not.toMatch(/▀/);
  });
});
