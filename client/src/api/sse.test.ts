import { parseSse } from "./sse";
import type { SseEvent } from "./types";

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch));
      c.close();
    },
  });
}

async function collect(chunks: string[]): Promise<SseEvent[]> {
  const out: SseEvent[] = [];
  for await (const e of parseSse(streamOf(chunks))) out.push(e);
  return out;
}

const sys = (text: string): SseEvent => ({ type: "system", text });

describe("parseSse", () => {
  it("빈 줄로 구분된 이벤트를 읽는다", async () => {
    const a = JSON.stringify(sys("a"));
    const b = JSON.stringify(sys("b"));
    expect(await collect([`data: ${a}\n\ndata: ${b}\n\n`])).toEqual([sys("a"), sys("b")]);
  });

  it("조각난 스트림과 한글 바이트 경계를 견딘다", async () => {
    const line = `data: ${JSON.stringify(sys("쪽지가 도착했습니다"))}\n\n`;
    const bytes = new TextEncoder().encode(line);
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < bytes.length; i += 3) c.enqueue(bytes.slice(i, i + 3));
        c.close();
      },
    });
    const out: SseEvent[] = [];
    for await (const e of parseSse(stream)) out.push(e);
    expect(out).toEqual([sys("쪽지가 도착했습니다")]);
  });

  it("CRLF, 주석, event: 줄, 여러 줄 data를 처리한다", async () => {
    const out = await collect([
      ": keepalive\r\n\r\n",
      'event: system\r\ndata: {"type":"system",\r\ndata: "text":"x"}\r\n\r\n',
    ]);
    expect(out).toEqual([sys("x")]);
  });

  it("마지막 빈 줄 없이 끝나도 남은 이벤트를 낸다", async () => {
    expect(await collect([`data: ${JSON.stringify(sys("z"))}`])).toEqual([sys("z")]);
  });

  it("정한 시간 동안 아무것도 오지 않으면 오류로 끝내고, 주석 줄이 오면 더 기다린다", async () => {
    vi.useFakeTimers();
    let push!: (t: string) => void;
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      start: (c) => void (push = (t) => c.enqueue(new TextEncoder().encode(t))),
      cancel,
    });
    let ended: unknown = null;
    void (async () => {
      for await (const _ of parseSse(stream, 1000)) void _;
    })().catch((e: unknown) => (ended = e));
    await vi.advanceTimersByTimeAsync(900);
    push(": ping\n\n");
    await vi.advanceTimersByTimeAsync(900);
    expect(ended).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(ended).toBeInstanceOf(TypeError);
    expect(cancel).toHaveBeenCalled();
    vi.useRealTimers();
  });
});
