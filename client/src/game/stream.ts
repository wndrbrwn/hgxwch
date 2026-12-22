// 서버 이벤트 스트림을 이어 둔다. 서버는 스트림이 열려 있는 동안만 게임 시계를 흘리므로, 끊긴 채 두면 밤이 멈춘다.
// 통신이 끊기면 간격을 늘려 가며 다시 잇는다. 서버가 조용히 닫은 것이면(다른 창이 같은 게임을 이어받은 때)
// 이 창으로 돌아올 때까지 기다린다. 두 창이 서로 스트림을 빼앗지 않게.
import { ApiError } from "../api/client";
import type { SseEvent } from "../api/types";

export const RETRY_MS = [1000, 2000, 4000, 8000, 15000] as const;

const gone = (err: unknown) => err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 404);

/** ms만큼 기다린다. 창이 닫히면 바로 끝낸다 */
export function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(t);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const t = setTimeout(done, ms);
    signal.addEventListener("abort", done);
  });
}

/** 플레이어가 이 창에서 무언가 누르거나 이 창으로 돌아올 때까지 */
export function untilTouched(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const names = ["focus", "keydown", "pointerdown"] as const;
    const done = () => {
      for (const n of names) window.removeEventListener(n, done);
      signal.removeEventListener("abort", done);
      resolve();
    };
    for (const n of names) window.addEventListener(n, done);
    signal.addEventListener("abort", done);
  });
}

export interface StreamOpts {
  open(signal: AbortSignal): AsyncIterable<SseEvent>;
  /** 다시 잇기 전에 서버 상태를 맞춘다. 더 이을 것이 없으면(접속 종료, 엔딩) false */
  sync(): Promise<boolean>;
  onEvent(e: SseEvent): void;
  /** 끊겼다. 다시 이어질 때까지 한 번만 부른다 */
  onDown(): void;
  onUp(): void;
  /** 서버에 이 게임이 없다. 더 잇지 않는다 */
  onGone(): void;
  signal: AbortSignal;
}

export async function keepStream(o: StreamOpts): Promise<void> {
  let tries = 0;
  let down = false;
  let resync = false;
  while (!o.signal.aborted) {
    try {
      if (resync) {
        if (!(await o.sync()) || o.signal.aborted) return;
        if (down) o.onUp();
        down = false;
      }
      resync = true;
      for await (const e of o.open(o.signal)) {
        if (o.signal.aborted) return;
        tries = 0;
        o.onEvent(e);
      }
      if (!o.signal.aborted) await untilTouched(o.signal);
    } catch (err) {
      if (o.signal.aborted) return;
      if (gone(err)) return o.onGone();
      if (!down) o.onDown();
      down = true;
      await pause(RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]!, o.signal);
    }
  }
}
