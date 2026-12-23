// 음성사서함 재생기. 메시지의 파형 위로 바늘이 지나간다. 파형을 잡고 밀면 테이프처럼 앞뒤로 들린다.
// 뒤로 길게 밀면 '거꾸로'를 누른 것과 같다 (onRewound). 파형을 못 읽으면 잡음 글자로 대신한다.
// 놀래키기 금지: 글자 수·밝기는 고정, 바뀌는 건 잡음 모양과 카운터뿐 (common.yaml horror_direction).
import { TAPE_DONE, TAPE_LABEL } from "../text/archive";
import { useEffect, useRef, useState } from "react";
import { playSfx } from "../fx/sound";
import { scrubStep, wavPeaks } from "../fx/wave";

const NOISE = "░▒▓";
const WIDTH = 16;
/** 런던.wav 길이(초)와 같다. 카운터 한 칸 = 1초 */
export const TAPE_STEPS = 9;
const STEP_MS = 1000;

/** n번째 단계의 잡음 줄. 같은 n이면 항상 같은 모양 (테스트·재현용) */
export function noiseLine(n: number): string {
  let s = "";
  let x = Math.imul(n + 1, 2654435761) >>> 0;
  for (let i = 0; i < WIDTH; i++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    // 대부분은 옅은 잡음, 가끔만 짙게
    const r = (x >>> 16) % 10;
    s += NOISE[r < 6 ? 0 : r < 9 ? 1 : 2];
  }
  return s;
}

const counter = (n: number) => `00:${String(n).padStart(2, "0")}`;

export const VOICEMAIL_FILE = "/assets/sfx/london.wav";
const W = 304;
const H = 56;
/** 이만큼(전체 길이 비율) 뒤로 밀면 거꾸로 들은 것으로 친다 */
export const REWIND_ENOUGH = 0.6;

function Wave(props: { at: number; reverse: boolean; onRewound?: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [peaks, setPeaks] = useState<Float32Array | null>(null);
  const [hand, setHand] = useState<number | null>(null);
  const drag = useRef({ at: 0, last: 0, back: 0, told: false });
  const stop = useRef<((f?: number) => void) | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.resolve()
      .then(() => fetch(VOICEMAIL_FILE))
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("없음"))))
      .then((b) => live && setPeaks(wavPeaks(b, W / 2)))
      .catch(() => undefined);
    return () => {
      live = false;
      stop.current?.(0.1);
    };
  }, []);
  const at = hand ?? props.at;
  useEffect(() => {
    const c = ref.current?.getContext?.("2d");
    if (!c || !peaks) return;
    c.fillStyle = "#000000";
    c.fillRect(0, 0, W, H);
    c.fillStyle = "#003800";
    for (let x = 0; x < W; x += 34) c.fillRect(x, 0, 1, H);
    c.fillRect(0, H / 2, W, 1);
    peaks.forEach((p, i) => {
      const h = Math.max(1, Math.round((p * (H - 8)) / 2));
      const past = props.reverse && hand === null ? i / peaks.length > at : i / peaks.length < at;
      c.fillStyle = past ? "#55ff55" : "#00a800";
      c.fillRect(i * 2, H / 2 - h, 1, h * 2);
    });
    c.fillStyle = "#ffff55";
    c.fillRect(Math.min(W - 2, Math.round(at * W)), 0, 2, H);
  }, [peaks, at, hand, props.reverse]);
  if (!peaks) return null;
  const where = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - r.left) / (r.width || 1)));
  };
  return (
    <canvas
      ref={ref}
      className="vm-wave"
      width={W}
      height={H}
      role="img"
      aria-label={TAPE_LABEL}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        drag.current = { ...drag.current, at: where(e), last: 0, back: 0 };
        setHand(where(e));
      }}
      onPointerMove={(e) => {
        if (hand === null) return;
        const d = drag.current;
        const x = where(e);
        setHand(x);
        const now = performance.now();
        if (now - d.last < 110) return;
        const s = scrubStep(d.at, x, TAPE_STEPS);
        if (!s) return;
        d.back = s.reverse ? d.back + (d.at - x) : 0;
        d.at = x;
        d.last = now;
        stop.current?.(0.03);
        stop.current = playSfx("london", { offset: s.offset, duration: 0.3, reverse: s.reverse });
        if (d.back >= REWIND_ENOUGH && !d.told) {
          d.told = true;
          props.onRewound?.();
        }
      }}
      onPointerUp={() => setHand(null)}
      onPointerCancel={() => setHand(null)}
    />
  );
}

export function VoicemailTape(props: { mode: "play" | "reverse_play" | null; run: number; fx: number; onRewound?: () => void }) {
  const [step, setStep] = useState(0);
  const still = props.mode === null;
  useEffect(() => {
    setStep(0);
    if (still) return;
    if (props.fx <= 0) return void setStep(TAPE_STEPS); // 효과 끔: 바로 끝 상태
    const id = setInterval(() => setStep((s) => (s >= TAPE_STEPS ? s : s + 1)), STEP_MS);
    return () => clearInterval(id);
  }, [props.run, props.fx, still]);
  const done = !still && step >= TAPE_STEPS;
  const reverse = props.mode === "reverse_play";
  const t = reverse ? TAPE_STEPS - step : step;
  return (
    <div className="vm-tape">
      <Wave at={t / TAPE_STEPS} reverse={reverse} onRewound={props.onRewound} />
      {reverse ? "◀◀" : still ? "■" : "▶"} {counter(t)} {still ? "" : noiseLine(step)}
      {done && <div className="dim">{TAPE_DONE}</div>}
    </div>
  );
}
