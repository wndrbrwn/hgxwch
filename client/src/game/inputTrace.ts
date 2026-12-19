// 입력창 흔적 수집기. 지운 문장, 망설인 시간, 타자 속도만 모은다.
// 서버는 세션 안에서만 쓰고 PII 필터를 거친다. 여기서는 보내기만 한다.
import type { GameAction } from "../api/types";

export type InputTrace = Extract<GameAction, { type: "input_trace" }>;

const MIN_DELETED = 2; // 2자 이상 지운 문장만
const MAX_LEN = 200; // 명세 상한

export class InputTracer {
  private since: number; // 입력창이 비어 기다리기 시작한 때
  private first: number | null = null; // 이번 글의 첫 글자
  private last = 0;
  private typed = 0; // 이번 글에서 늘어난 글자 수
  private prev = "";
  private peak = "";

  constructor(
    private readonly emit: (t: InputTrace) => void,
    now: number,
  ) {
    this.since = now;
  }

  /** 입력창 값이 바뀔 때마다. 비워지면(전송 아님) 지운 문장으로 본다. */
  change(value: string, now: number): void {
    if (value.length > this.prev.length) {
      if (this.first === null) this.first = now;
      this.last = now;
      this.typed += value.length - this.prev.length;
    }
    if (value.length > this.peak.length) this.peak = value;
    if (value === "" && this.prev !== "") this.discard(now);
    this.prev = value;
  }

  /** 전송했을 때. 지운 문장 없이 속도와 망설임만 보낸다. */
  send(now: number): void {
    const t = this.stats();
    this.reset(now);
    if (t.hesitation_ms !== null || t.chars_per_sec !== null) this.emit(t);
  }

  private discard(now: number) {
    const text = this.peak.trim();
    const t = this.stats();
    this.reset(now);
    if (text.length >= MIN_DELETED) this.emit({ ...t, deleted_text: text.slice(0, MAX_LEN) });
  }

  private stats(): InputTrace {
    const span = this.first !== null ? (this.last - this.first) / 1000 : 0;
    return {
      type: "input_trace",
      hesitation_ms: this.first !== null ? Math.max(0, Math.round(this.first - this.since)) : null,
      chars_per_sec: span > 0 && this.typed > 1 ? Math.round((this.typed / span) * 10) / 10 : null,
    };
  }

  private reset(now: number) {
    this.since = now;
    this.first = null;
    this.last = 0;
    this.typed = 0;
    this.prev = "";
    this.peak = "";
  }
}
