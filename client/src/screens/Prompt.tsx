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

export function Prompt(props: {
  label?: string;
  maxLength?: number;
  onSubmit(text: string): void;
  onChange?(text: string): void;
  /** 뒤로 가기 ([뒤로] 버튼·Esc). 없으면 이 화면에선 뒤로 갈 곳이 없다 */
  onBack?(): void;
}) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const back = useRef(props.onBack);
  back.current = props.onBack;
  const hasBack = props.onBack !== undefined;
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
