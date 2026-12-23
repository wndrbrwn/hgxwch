// text/event-stream 파서. 서버는 data: 줄에 SseEvent JSON 하나를 담는다.
// 판별은 JSON 안의 type 필드로 하고, event: 줄은 무시한다.
import type { SseEvent } from "./types";

/** 서버는 조용해도 15초마다 주석 줄을 보낸다. 이만큼 아무것도 없으면 선이 죽은 것으로 본다(ms) */
export const SILENCE_MS = 45_000;

/** 절전이나 망 전환으로 죽은 연결은 오류도 끝도 알려 주지 않는다. silenceMs 동안 한 바이트도 없으면 오류로 끝낸다 */
async function readOrGiveUp(reader: ReadableStreamDefaultReader<Uint8Array>, silenceMs: number) {
  if (silenceMs <= 0) return reader.read();
  let t: ReturnType<typeof setTimeout> | undefined;
  const silent = new Promise<never>((_, reject) => {
    t = setTimeout(() => reject(new TypeError("스트림이 조용하다")), silenceMs);
  });
  try {
    return await Promise.race([reader.read(), silent]);
  } catch (err) {
    reader.cancel().catch(() => undefined);
    throw err;
  } finally {
    clearTimeout(t);
  }
}

export async function* parseSse(
  stream: ReadableStream<Uint8Array>,
  silenceMs = 0,
): AsyncGenerator<SseEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let data: string[] = [];

  const flush = function* (): Generator<SseEvent> {
    if (data.length === 0) return;
    const raw = data.join("\n");
    data = [];
    yield JSON.parse(raw) as SseEvent;
  };

  try {
    for (;;) {
      const { value, done } = await readOrGiveUp(reader, silenceMs);
      buf += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.search(/\r\n|\r|\n/)) !== -1) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + (buf.startsWith("\r\n", nl) ? 2 : 1));
        if (line === "") {
          yield* flush();
        } else if (line.startsWith("data:")) {
          data.push(line.slice(line.startsWith("data: ") ? 6 : 5));
        }
        // ':' 주석, event:, id:, retry: 는 쓰지 않는다
      }
      if (done) {
        if (buf.startsWith("data:")) data.push(buf.slice(buf.startsWith("data: ") ? 6 : 5));
        yield* flush();
        return;
      }
    }
  } finally {
    reader.releaseLock();
  }
}
