// 한 줄 입력. 엔터로 보낸다. 브라우저 기본 커서 대신 블록 커서를 그린다.
import { useEffect, useRef, useState } from "react";
import { keyClick } from "../fx/sound";
import { registerBack, triggerBack } from "../game/back";

/** 키 소리를 낼 키. 한글 입력 중인 키(Process)도 친 것으로 본다. 누르고 있는 반복은 뺀다. */
export const isTypingKey = (key: string, repeat: boolean) =>
  !repeat &&
  (key.length === 1 ||
    key === "Backspace" ||
    key === "Enter" ||
    key === "Process");

/** 스스로 쳐지는 글자 한 자 간격(ms) */
export const PREFILL_SLOW_MS = 380;
export const PREFILL_MS = 120;

export function Prompt(props: {
  label?: string;
  maxLength?: number;
  onSubmit(text: string): void;
  onChange?(text: string): void;
  /** 뒤로 가기 ([뒤로] 버튼·Esc). 없으면 이 화면에선 뒤로 갈 곳이 없다 */
  onBack?(): void;
  /** 서버 input_prefill: 입력창에 글자가 스스로 쳐진다. n이 바뀔 때마다 처음부터. 보내지는 않는다 */
  prefill?: { text: string; slow: boolean; n: number } | null;
  /** 0이면 한 번에 채운다 (효과 끔) */
  fx?: number;
}) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const back = useRef(props.onBack);
  back.current = props.onBack;
  const hasBack = props.onBack !== undefined;
  const pre = props.prefill;
  const preN = pre?.n ?? 0;
  useEffect(() => {
    if (!pre) return;
    const { text: full, slow } = pre;
    if ((props.fx ?? 1) <= 0) return void setText(full);
    let i = 0;
    setText("");
    const id = setInterval(() => {
      i += 1;
      setText(Array.from(full).slice(0, i).join(""));
      if (i >= Array.from(full).length) clearInterval(id);
    }, slow ? PREFILL_SLOW_MS : PREFILL_MS);
    return () => clearInterval(id);
    // n이 바뀔 때만 다시 친다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preN]);
  useEffect(
    () => (hasBack ? registerBack(() => back.current?.()) : undefined),
    [hasBack],
  );

  return (
    <>
      {hasBack && (
        <div className="back-row">
          <button
            type="button"
            className="back-btn"
            // 누르는 순간 입력줄에서 포커스를 뺏지 않는다
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => triggerBack()}
          >
            ◀ 뒤로
          </button>
        </div>
      )}
      <form
        className="prompt"
        onSubmit={(e) => {
          e.preventDefault();
          const t = text.trim();
          if (!t) return;
          setText("");
          props.onSubmit(t); // 전송을 먼저 알린다. 흔적 수집기가 비움과 전송을 구분해야 한다.
          props.onChange?.("");
        }}
      >
        <span>{props.label ?? "> "}</span>
        <span className="field">
          <span aria-hidden="true">{text}</span>
          <span className="cursor" aria-hidden="true">
            █
          </span>
          <input
            ref={ref}
            aria-label="입력"
            value={text}
            maxLength={props.maxLength ?? 200}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => {
              setText(e.target.value);
              props.onChange?.(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                triggerBack();
                return;
              }
              if (isTypingKey(e.key, e.repeat)) keyClick();
            }}
            onBlur={(e) => e.currentTarget.focus()}
          />
        </span>
      </form>
    </>
  );
}
