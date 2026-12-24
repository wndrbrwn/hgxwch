// 한 줄 입력. 엔터로 보낸다. 브라우저 기본 커서 대신 블록 커서를 그린다.
import { INPUT, PROMPT_BACK } from "../text/frame";
import { useEffect, useRef, useState } from "react";
import { keyClick } from "../fx/sound";
import { useMissed } from "../game/GameProvider";
import { LINE_RETRY } from "../text/line";
import { registerBack, triggerBack } from "../game/back";

/** 키 소리를 낼 키. 한글 입력 중인 키(Process)도 친 것으로 본다. 누르고 있는 반복은 뺀다. */
export const isTypingKey = (key: string, repeat: boolean) =>
  !repeat &&
  (key.length === 1 ||
    key === "Backspace" ||
    key === "Enter" ||
    key === "Process");

/** 보낼 글. 눈에 보이는 글자가 하나도 없으면(폭 없는 글자, 한글 채움 문자) 빈 줄로 본다. 서버도 그런 말은 받지 않는다 */
export const typed = (text: string): string =>
  /[^\s\p{Cf}\p{Cc}\u115f\u1160\u3164\uffa0]/u.test(text) ? text.trim() : "";

/** 스스로 쳐지는 글자 한 자 간격(ms) */
export const PREFILL_SLOW_MS = 380;
export const PREFILL_MS = 120;

/** 앞서 보낸 줄 (↑↓로 다시 부른다). 이 창의 메모리에만 있고, 이름·비밀번호를 묻는 입력줄은 넣지 않는다 */
const sentLines: string[] = [];
const SENT_MAX = 30;
export function recall(lines: readonly string[], at: number, step: -1 | 1): { at: number; text: string } {
  const next = Math.min(lines.length, Math.max(0, at + step));
  return { at: next, text: lines[next] ?? "" };
}

// 이미 스스로 쳐진 글. 편지·쪽지함을 보고 돌아와 입력창이 새로 생겨도 같은 글이 또 쳐지지 않게
const typedOut = new WeakSet<object>();

export function Prompt(props: {
  label?: string;
  maxLength?: number;
  onSubmit(text: string): void;
  onChange?(text: string): void;
  /** 뒤로 가기 ([뒤로] 버튼·Esc). 없으면 이 화면에선 뒤로 갈 곳이 없다 */
  onBack?(): void;
  /** 서버 input_prefill: 입력창에 글자가 스스로 쳐진다. n이 바뀔 때마다 처음부터. 보내지는 않는다 */
  prefill?: { text: string; slow: boolean; n: number } | null;
  /** 처음부터 적혀 있을 글. 치던 중에 입력줄이 바뀌어도 친 말을 잃지 않게 */
  initial?: string;
  /** 앞서 보낸 줄을 ↑↓로 다시 부른다 */
  history?: boolean;
  /** 0이면 한 번에 채운다 (효과 끔) */
  fx?: number;
}) {
  const missed = useMissed();
  const [text, setText] = useState(props.initial ?? "");
  const ref = useRef<HTMLInputElement>(null);
  const histAt = useRef(sentLines.length);
  useEffect(() => ref.current?.focus(), []);
  const back = useRef(props.onBack);
  back.current = props.onBack;
  const hasBack = props.onBack !== undefined;
  // 플레이어가 손을 대면 스스로 쳐지던 글은 거기서 멈춘다 (친 글을 덮어쓰지 않는다)
  const stopSelf = useRef<(() => void) | null>(null);
  const pre = props.prefill;
  const preN = pre?.n ?? 0;
  useEffect(() => {
    if (!pre || typedOut.has(pre)) return;
    const { text: full, slow } = pre;
    if ((props.fx ?? 1) <= 0) {
      typedOut.add(pre);
      return void setText(full);
    }
    let i = 0;
    setText("");
    const id = setInterval(() => {
      typedOut.add(pre);
      i += 1;
      setText(Array.from(full).slice(0, i).join(""));
      if (i >= Array.from(full).length) clearInterval(id);
    }, slow ? PREFILL_SLOW_MS : PREFILL_MS);
    stopSelf.current = () => clearInterval(id);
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
      {missed && (
        <div className="sys" role="status">
          {LINE_RETRY}
        </div>
      )}
      {hasBack && (
        <div className="back-row">
          <button
            type="button"
            className="back-btn"
            // 누르는 순간 입력줄에서 포커스를 뺏지 않는다
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => triggerBack()}
          >
            {PROMPT_BACK}
          </button>
        </div>
      )}
      <form
        className="prompt"
        onSubmit={(e) => {
          e.preventDefault();
          const t = typed(text);
          if (!t) return;
          stopSelf.current?.();
          if (props.history) {
            if (sentLines[sentLines.length - 1] !== t) sentLines.push(t);
            if (sentLines.length > SENT_MAX) sentLines.shift();
            histAt.current = sentLines.length;
          }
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
            aria-label={INPUT}
            value={text}
            maxLength={props.maxLength ?? 200}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => {
              stopSelf.current?.();
              setText(e.target.value);
              props.onChange?.(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                triggerBack();
                return;
              }
              if (props.history && !e.nativeEvent.isComposing && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
                e.preventDefault();
                if (e.key === "ArrowUp" && !sentLines.length) return;
                stopSelf.current?.();
                const r = recall(sentLines, histAt.current, e.key === "ArrowUp" ? -1 : 1);
                histAt.current = r.at;
                setText(r.text);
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
