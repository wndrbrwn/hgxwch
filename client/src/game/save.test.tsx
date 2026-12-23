import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { ApiError } from "../api/client";
import { MockApiClient } from "../api/mock/server";
import { App } from "../App";
import type { SessionState } from "../api/types";
import { initialGameState, reduce } from "./state";
import { loadSave, loadSealed, loadView, parseSave, saveLabel, writeSave, writeView } from "./save";

class SaveApi extends MockApiClient {
  resumed: string | null = null;
  gone = false;
  credentials() {
    return { id: "s1", token: "t1" };
  }
  async resume(id: string): Promise<SessionState> {
    if (this.gone) throw new ApiError(404, null);
    this.resumed = id;
    await super.createSession({ difficulty: "normal", record_input: true });
    return { ...(await this.getState()), screen: "club", handle: "철수", connected: true };
  }
}
const start = async (api: MockApiClient, key: string, code = key) => {
  render(<App api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }} title />);
  fireEvent.keyDown(window, { key: " " });
  await act(async () => void fireEvent.keyDown(window, { key, code }));
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(cleanup);

it("깨진 저장은 없는 것으로 본다", () => {
  expect(parseSave("{")).toBeNull();
  expect(parseSave('{"id":"a"}')).toBeNull();
  expect(saveLabel({ id: "a", token: "b", handle: "철수", clock: "1999-12-29T01:14:00" })).toBe("철수  12월 29일 01:14");
});

it("저장이 있으면 엔터로 지난 세션에 이어서 접속하고, N이면 처음부터 시작한다", async () => {
  writeSave({ id: "s1", token: "t1", handle: "철수", clock: "1999-12-29T01:14:00" });
  const api = new SaveApi({ delayMs: 0, random: () => 0 });
  await start(api, "Enter");
  expect(api.resumed).toBe("s1");
  expect(document.querySelector("[data-screen=club]")).not.toBeNull();
  cleanup();
  const again = new SaveApi({ delayMs: 0, random: () => 0 });
  await start(again, "n", "KeyN");
  expect(again.resumed).toBeNull();
  expect(document.querySelector("[data-screen=member_check]")).not.toBeNull();
});

it("서버에 없는 세션이면 저장을 지우고 처음부터 시작한다", async () => {
  writeSave({ id: "s1", token: "t1", handle: "철수", clock: "" });
  const api = new SaveApi({ delayMs: 0, random: () => 0 });
  api.gone = true;
  await start(api, "Enter");
  expect(document.querySelector("[data-screen=member_check]")).not.toBeNull();
  expect(loadSave()).toBeNull();
});

it("새로 고치기 전 화면(대화 줄, 선택지, PC방)을 같은 세션에만 되돌리고, 스스로 쳐지던 글은 버린다", () => {
  const session = { screen: "offline", ending: null } as unknown as SessionState;
  const before = {
    ...initialGameState,
    session,
    log: [{ kind: "me" as const, handle: "철수", text: "안녕" }],
    stage: { ...initialGameState.stage, choice: [{ id: "mc_keep", label: "보내지 않는다" }], prefill: { text: "지운 말", slow: true, n: 1 } },
  };
  writeView("s1", before);
  expect(loadView("다른 세션")).toBeNull();
  const after = reduce(initialGameState, { type: "resume", session: { ...session, screen: "chat_room" }, view: loadView("s1") });
  expect(after.session?.screen).toBe("offline");
  expect(after.log).toEqual(before.log);
  expect(after.stage.choice).toHaveLength(1);
  expect(after.stage.prefill).toBeNull();
  // 창을 닫으면 대화 줄은 사라지고 장면과 선택지만 남는다
  sessionStorage.clear();
  expect(JSON.stringify(localStorage.getItem("hgxwch.place"))).not.toContain("안녕");
  expect(loadView("s1")).toMatchObject({ log: [], localScreen: "offline", stage: { choice: [{ id: "mc_keep" }] } });
});

it("저장된 시각이 몇째 밤인지 센다 (자정이 지나도 그 밤)", async () => {
  const { nightOf } = await import("./save");
  expect(nightOf("1999-12-27T23:10:00")).toBe("n1");
  expect(nightOf("1999-12-28T02:22:00")).toBe("n1");
  expect(nightOf("1999-12-30T23:00:00")).toBe("n4");
  expect(nightOf("2000-01-01T00:01:00")).toBe("n5");
  expect(nightOf("")).toBe("n1");
});

describe("세션마다 한 번만 보여 줄 장면", () => {
  it("창을 새로 고쳐도(모듈을 새로 읽어도) 되풀이하지 않고, 다른 세션이면 다시 처음이다", async () => {
    vi.resetModules();
    const a = await import("./save");
    expect(a.firstTime("one", "walk")).toBe(true);
    expect(a.firstTime("one", "hallway")).toBe(true);
    vi.resetModules();
    const b = await import("./save");
    expect(b.firstTime("one", "walk")).toBe(false);
    expect(b.firstTime("one", "hallway")).toBe(false);
    expect(b.firstTime("two", "walk")).toBe(true);
  });
});

describe("진행 보관", () => {
  const hide = async (state: "hidden" | "visible") => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
  };
  afterEach(() => vi.restoreAllMocks());

  it("탭이 가려지면 봉한 진행을 적어 두고, null을 받으면 있던 것을 덮어쓰지 않는다", async () => {
    writeSave({ id: "s1", token: "t1", handle: "철수", clock: "" });
    const save = vi.fn<() => Promise<string | null>>().mockResolvedValueOnce("B1").mockResolvedValue(null);
    const api = Object.assign(new SaveApi({ delayMs: 0, random: () => 0 }), { save });
    await start(api, "Enter");
    await hide("visible");
    expect(save).not.toHaveBeenCalled();
    await hide("hidden");
    expect(loadSealed("s1")).toBe("B1");
    await hide("hidden");
    expect(save).toHaveBeenCalledTimes(2);
    expect(loadSealed("s1")).toBe("B1");
    // 다른 세션에는 쓰지 않고, 새 게임이 자리를 잡으면 버린다
    expect(loadSealed("s2")).toBeNull();
    writeSave({ id: "s2", token: "t2", handle: "영희", clock: "" });
    expect(loadSealed("s1")).toBeNull();
  });

  it("되살린 세션의 상태로 화면을 맞춘다", async () => {
    writeSave({ id: "s1", token: "t1", handle: "철수", clock: "" });
    const api = new SaveApi({ delayMs: 0, random: () => 0 }) as SaveApi & { onRestored?: ((s: SessionState) => void) | null };
    await start(api, "Enter");
    const now = await api.getState();
    await act(async () => api.onRestored?.({ ...now, handle: "철수", connected: true, screen: "main_menu" }));
    expect(document.querySelector("[data-screen=main_menu]")).not.toBeNull();
  });
});

it("첫 세션이 늦으면 전화를 다시 거는 화면을 보이고, 이어지면 걷는다", async () => {
  vi.useFakeTimers();
  try {
    const api = new MockApiClient({ delayMs: 0, random: () => 0 });
    const made = api.createSession.bind(api);
    let open = () => {};
    vi.spyOn(api, "createSession").mockImplementation((req) => new Promise((ok) => (open = () => void made(req).then(ok))));
    render(<App api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }} />);
    const text = () => document.body.textContent ?? "";
    expect(text()).not.toContain("ATDT");
    await act(async () => vi.advanceTimersByTimeAsync(1600));
    expect(text()).toContain("ATDT");
    expect(text()).not.toContain("BUSY");
    await act(async () => vi.advanceTimersByTimeAsync(12_000));
    expect(text()).toContain("BUSY");
    await act(async () => {
      open();
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(document.querySelector("[data-screen=member_check]")).not.toBeNull();
    expect(text()).not.toContain("BUSY");
  } finally {
    vi.useRealTimers();
  }
});

it("새로 고쳐도 게임 밖 안내가 남고, 창을 닫아도 남는 저장에는 적지 않는다", () => {
  sessionStorage.clear();
  localStorage.clear();
  writeView("s9", { ...initialGameState, outside: "[게임 밖 안내] 109" });
  expect(loadView("s9")?.outside).toBe("[게임 밖 안내] 109");
  expect(JSON.stringify(localStorage)).not.toContain("109");
  sessionStorage.clear();
  expect(loadView("s9")?.outside).toBeNull();
});

it("꺼 둔 소리는 새로 고쳐도 꺼져 있고, 창을 닫으면 남기지 않는다", () => {
  const ev = (e: object) => ({ type: "sse", event: { type: "event", event_id: "x", ...e } }) as never;
  let s = reduce(initialGameState, ev({ step: "audio_duck", layers: ["fluorescent"], sec: 4 }));
  s = reduce(s, ev({ step: "audio_duck", layers: ["modem_hiss"], sec: 6, one_by_one: true }));
  expect(s.duck?.layers).toEqual(["modem_hiss"]);
  writeView("s7", s);
  expect(loadView("s7")?.duck).toMatchObject({ layers: ["fluorescent", "modem_hiss"], sec: 0, oneByOne: false });
  sessionStorage.clear();
  expect(loadView("s7")?.duck).toBeNull();
  s = reduce(s, ev({ step: "audio_release", sec: 8 }));
  expect(s).toMatchObject({ duck: null, releaseSec: 8 });
});
