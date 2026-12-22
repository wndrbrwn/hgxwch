// 음성사서함 메시지 재생 줄. 소리 에셋 없이 테이프 카운터와 잡음 글자만 단계적으로 바꾼다.
// 놀래키기 금지: 글자 수·밝기는 고정, 바뀌는 건 잡음 모양과 카운터뿐 (common.yaml horror_direction).
import { useEffect, useState } from "react";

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

export function VoicemailTape(props: { mode: "play" | "reverse_play"; run: number; fx: number }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    setStep(0);
    if (props.fx <= 0) return void setStep(TAPE_STEPS); // 효과 끔: 바로 끝 상태
    const id = setInterval(() => setStep((s) => (s >= TAPE_STEPS ? s : s + 1)), STEP_MS);
    return () => clearInterval(id);
  }, [props.run, props.fx]);
  const done = step >= TAPE_STEPS;
  const reverse = props.mode === "reverse_play";
  const t = reverse ? TAPE_STEPS - step : step;
  return (
    <div className="vm-tape">
      {reverse ? "◀◀" : "▶"} {counter(t)} {noiseLine(step)}
      {done && <div className="dim">메시지가 끝났습니다. 다른 번호를 누르세요.</div>}
    </div>
  );
}
