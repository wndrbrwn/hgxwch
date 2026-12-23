// 엔딩 뒤 크레딧. 통신 프로그램 화면에 한 줄씩 찍히고 NO CARRIER로 끝난다.
// 확인할 수 있는 것만 적는다 (글꼴·재생기 라이선스, 허구 고지). 만든 사람 줄은 사람이 나중에 넣는다 (AI_TELLS.md).
// 놀래키기 금지: 소리 없음, 줄은 일정한 간격으로만 늘어난다.
import { ANY_KEY } from "../text/frame";
import { useEffect, useMemo, useState } from "react";
import { writeAfter } from "../game/save";
import { alley, LATER } from "../scenes/alley";
import { SceneCanvas } from "../scenes/SceneCanvas";

export const CREDIT_LINES: readonly string[] = [
  "HGXWCH",
  "1999년 12월, 누리넷 별빛통신",
  "",
  "글꼴        Neo둥근모 (SIL Open Font License 1.1)",
  "음악 재생   chiptune3 (MIT), libopenmpt (BSD)",
  "",
  "이 이야기에 나오는 사람, 통신망, 단체는 모두 지어낸 것입니다.",
  "",
  "NO CARRIER",
];
export const CREDIT_STEP_MS = 1200;

/** fx가 0(효과 끔)이면 한 번에 모두 보인다 */
export function Credits(props: { fx: number; ending?: string | null; onDone?: () => void }) {
  // 첫 화면의 그 골목, 2007년 새벽. 무엇이 남아 있는지는 엔딩마다 다르다
  const def = useMemo(() => alley(LATER[props.ending ?? ""] ?? LATER.B), [props.ending]);
  useEffect(() => {
    if (props.ending) writeAfter(props.ending);
  }, [props.ending]);
  const [n, setN] = useState(props.fx > 0 ? 0 : CREDIT_LINES.length);
  useEffect(() => {
    if (n >= CREDIT_LINES.length) return;
    const t = setTimeout(() => setN((v) => v + 1), CREDIT_STEP_MS);
    return () => clearTimeout(t);
  }, [n]);
  // 다 찍힌 뒤 아무 키나 누르면 처음 화면으로. 크레딧을 넘기려고 누르던 키가 바로 먹지 않게 잠깐 뒤부터 받는다
  const [ready, setReady] = useState(false);
  const { onDone } = props;
  useEffect(() => {
    if (n < CREDIT_LINES.length || !onDone) return;
    const t = setTimeout(() => setReady(true), props.fx > 0 ? CREDIT_STEP_MS * 2 : 0);
    return () => clearTimeout(t);
  }, [n, onDone, props.fx]);
  useEffect(() => {
    if (!ready || !onDone) return;
    const go = (e: Event) => {
      if (!(e instanceof KeyboardEvent && e.repeat)) onDone();
    };
    window.addEventListener("keydown", go);
    window.addEventListener("pointerdown", go);
    return () => {
      window.removeEventListener("keydown", go);
      window.removeEventListener("pointerdown", go);
    };
  }, [ready, onDone]);
  return (
    <div className="of-walk credits" aria-label="크레딧">
      {props.fx > 0 && <SceneCanvas def={def} className="of-walk-scene" label="2007년 골목" />}
      <div className="credits-text">
      {CREDIT_LINES.slice(0, n).map((l, i) => (
        <div key={i} className={l === "NO CARRIER" ? "sys" : undefined}>
          {l || " "}
        </div>
      ))}
      </div>
      {ready && <span className="of-walk-skip">{ANY_KEY}</span>}
    </div>
  );
}
