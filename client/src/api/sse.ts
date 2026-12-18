// text/event-stream 파서. 서버는 data: 줄에 SseEvent JSON 하나를 담는다.
// 판별은 JSON 안의 type 필드로 하고, event: 줄은 무시한다.
import type { SseEvent } from "./types";

export async function* parseSse(
  stream: ReadableStream<Uint8Array>,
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
      const { value, done } = await reader.read();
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
