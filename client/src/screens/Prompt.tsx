// 한 줄 입력. 엔터로 보낸다. 브라우저 기본 커서 대신 블록 커서를 그린다.
import { useEffect, useRef, useState } from "react";

export function Prompt(props: { label?: string; maxLength?: number; onSubmit(text: string): void; onChange?(text: string): void }) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);

  return (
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
          onBlur={(e) => e.currentTarget.focus()}
        />
      </span>
    </form>
  );
}
