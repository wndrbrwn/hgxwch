import { ApiError } from "../api/client";
import type { SseEvent } from "../api/types";
import { keepStream, RETRY_MS, type StreamOpts } from "./stream";

const line = (text: string) => ({ type: "system", text }) as SseEvent;
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

function setup(open: StreamOpts["open"], sync: () => Promise<boolean> = async () => true) {
  const ctrl = new AbortController();
  const said: string[] = [];
  const opts: StreamOpts = {
    open: vi.fn(open), sync: vi.fn(sync), signal: ctrl.signal,
    onEvent: (e) => said.push((e as { text: string }).text),
    onDown: () => said.push("down"), onUp: () => said.push("up"), onGone: () => said.push("gone"),
  };
  return { ctrl, said, opts, done: keepStream(opts) };
}
const untilAbort = (s: AbortSignal) => new Promise<void>((r) => s.addEventListener("abort", () => r()));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("끊기면 알리고, 상태를 맞춘 뒤 다시 잇는다", async () => {
  let n = 0;
  const { said, ctrl, done, opts } = setup(async function* (signal) {
    n += 1;
    if (n === 1) {
      yield line("하나");
      throw new TypeError("network");
    }
    yield line("둘");
    await untilAbort(signal);
  });
  await tick();
  expect(said).toEqual(["하나", "down"]);
  await tick(RETRY_MS[0]);
  expect(opts.sync).toHaveBeenCalledTimes(1);
  expect(said).toEqual(["하나", "down", "up", "둘"]);
  ctrl.abort();
  await done;
});

it("계속 안 되면 간격을 늘리고, 끊겼다는 말은 한 번만 한다", async () => {
  const { said, ctrl, done, opts } = setup(
    async function* () {
      yield* [];
      throw new TypeError("network");
    },
    async () => {
      throw new TypeError("network");
    },
  );
  await tick(RETRY_MS[0] + RETRY_MS[1] + RETRY_MS[2] - 1);
  expect(opts.sync).toHaveBeenCalledTimes(2);
  expect(said).toEqual(["down"]);
  ctrl.abort();
  await done;
});

it("서버에 게임이 없으면 더 잇지 않는다", async () => {
  const { said, done } = setup(async function* () {
    yield* [];
    throw new ApiError(404, null);
  });
  await done;
  expect(said).toEqual(["gone"]);
});

it("서버가 조용히 닫으면 이 창을 건드릴 때까지 빼앗지 않는다", async () => {
  const { said, done, opts } = setup(
    async function* () {
      yield line("하나");
    },
    async () => false,
  );
  await tick(60_000);
  expect(opts.open).toHaveBeenCalledTimes(1);
  window.dispatchEvent(new Event("focus"));
  await done; // sync가 false: 접속이 이미 끝났다
  expect(said).toEqual(["하나"]);
});
