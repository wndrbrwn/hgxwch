import { act, cleanup, render, waitFor } from "@testing-library/react";
import { App } from "../App";
import { MockApiClient } from "../api/mock/server";
import type { SseEvent } from "../api/types";

// 소리 엔진만 가짜로 바꿔, 서버 연출이 어떤 차례로 층에 닿는지 본다
const h = vi.hoisted(() => ({ engine: null as null | { duck: ReturnType<typeof vi.fn>; release: ReturnType<typeof vi.fn> }, ready: [] as (() => void)[] }));
vi.mock("./sound", async (orig) => ({
  ...(await orig<typeof import("./sound")>()),
  audioEngine: () => h.engine,
  armAudioUnlock: () => () => {},
  onAudioReady: (f: () => void) => {
    h.ready.push(f);
    return () => {};
  },
  playLoop: () => null,
}));
afterEach(cleanup);

it("소리가 켜지기 전에 줄인 층은 켜지자마자 끄고, 되돌릴 때는 서버가 정한 시간을 쓴다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  const make = api.createSession.bind(api);
  vi.spyOn(api, "createSession").mockImplementation(async (r) => {
    const res = await make(r);
    return { ...res, state: { ...res.state, connected: true, handle: "철수", screen: "chat_room" } };
  });
  let send!: (e: SseEvent) => void;
  vi.spyOn(api, "events").mockImplementation(async function* () {
    for (;;) yield await new Promise<SseEvent>((r) => (send = r));
  });
  render(<App api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }} />);
  await waitFor(() => expect(send).toBeTruthy());
  const story = (e: object) => act(async () => send({ type: "event", event_id: "x", ...e } as unknown as SseEvent));
  await story({ step: "audio_duck", layers: ["fluorescent"], sec: 4 });

  h.engine = { duck: vi.fn(), release: vi.fn() };
  await act(async () => h.ready.forEach((f) => f()));
  expect(h.engine.duck).toHaveBeenCalledWith(["fluorescent"], 0);
  expect(h.engine.release).not.toHaveBeenCalled();

  await story({ step: "audio_release", sec: 8 });
  expect(h.engine.release.mock.calls.map((c) => c[0])).toEqual([8]);
});
