// 모니터 오른쪽 테두리에 붙여 둔 할 일 종이. 줄은 서버가 정하고(state.memo) 여기서는 손글씨로 옮겨 적기만 한다.
// 한 글자씩 기울기·크기·높이를 흔들고 획 가장자리를 일그러뜨린다. 흔들림은 줄 id로 정해져 다시 그려도 같다.
import { useEffect, useRef, useState } from "react";
import { memoAloud, MEMO_TITLE, type MemoLine } from "../text/memo";
import { BEZEL, fitScale, SCREEN_W } from "./crt";

/** 종이를 붙이려면 모니터 옆에 이만큼(px)은 있어야 한다. 모자라면 대화방 안내에 "할 일"을 둔다 */
export const MEMO_SIDE_MIN = 140;
const PAPER_MAX = 280;
/** 한 글자 적는 시간(ms) */
export const PEN_MS = 85;

/** 모니터 오른쪽에 남는 폭(px) */
export function sideRoom(viewW: number, viewH: number): number {
  return Math.max(0, (viewW - (SCREEN_W + BEZEL * 2) * fitScale(viewW, viewH)) / 2);
}

/** 종이 자리. 테두리에 조금 걸쳐 붙인다. 자리가 없으면 null */
export function memoPlace(viewW: number, viewH: number): { left: number; width: number; font: number } | null {
  const side = sideRoom(viewW, viewH);
  if (side < MEMO_SIDE_MIN) return null;
  const over = (BEZEL - 4) * fitScale(viewW, viewH);
  const width = Math.min(PAPER_MAX, Math.floor(side + over - 6));
  return { left: Math.round(viewW - side - over), width, font: Math.max(14, Math.min(23, Math.floor(width / 11))) };
}

export function useMemoPlace() {
  const read = () => memoPlace(window.innerWidth, window.innerHeight);
  const [place, setPlace] = useState(read);
  useEffect(() => {
    const on = () => setPlace(read());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return place;
}

/** 0..1. 같은 줄 같은 글자는 늘 같은 값 */
export function wobble(key: string, n: number): number {
  let h = 2166136261 ^ n;
  for (const ch of key) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** 한 줄. shown은 적은 글자 수 (띄어쓰기 포함) */
function Line({ line, shown }: { line: MemoLine; shown: number }) {
  let n = 0;
  return (
    <li className={line.done && shown >= line.text.length ? "done" : undefined} aria-label={memoAloud(line)} style={{ transform: `rotate(${((wobble(line.id, 0) - 0.5) * 2.4).toFixed(2)}deg)` }}>
      {line.text.split(" ").map((word, w) => {
        const start = n;
        n += word.length + 1;
        return (
          <span key={w} aria-hidden="true">
            {w > 0 && " "}
            <span className="memo-word">
              {[...word].map((ch, i) => {
                const k = (start + i) * 4;
                const [a, b, c] = [wobble(line.id, k + 1), wobble(line.id, k + 2), wobble(line.id, k + 3)].map((v) => v * 2 - 1) as [number, number, number];
                return (
                  <span
                    key={i}
                    className="memo-ch"
                    style={{
                      visibility: start + i < shown ? undefined : "hidden",
                      transform: `translateY(${(b * 0.07).toFixed(3)}em) skewX(-7deg) rotate(${(a * 5).toFixed(1)}deg) scale(${(1 + c * 0.1).toFixed(3)}, ${(1 + a * b * 0.1).toFixed(3)})`,
                    }}
                  >
                    {ch}
                  </span>
                );
              })}
            </span>
          </span>
        );
      })}
    </li>
  );
}

/** instant면 새 줄도 바로 다 적혀 있다 (효과를 끈 사람) */
export function MemoPaper({ lines, instant = false }: { lines: readonly MemoLine[]; instant?: boolean }) {
  const place = useMemoPlace();
  // 종이를 처음 볼 때 이미 있던 줄은 다 적힌 채로, 뒤에 생긴 줄은 한 글자씩 적는다
  const [written, setWritten] = useState<Readonly<Record<string, number>>>(() => Object.fromEntries(lines.map((l) => [l.id, l.text.length])));
  const next = instant ? undefined : lines.find((l) => (written[l.id] ?? 0) < l.text.length);
  const pen = useRef(next);
  pen.current = next;
  const nextId = next?.id;
  useEffect(() => {
    if (nextId === undefined) return;
    const t = setInterval(() => {
      const l = pen.current;
      if (l) setWritten((w) => ({ ...w, [l.id]: (w[l.id] ?? 0) + 1 }));
    }, PEN_MS);
    return () => clearInterval(t);
  }, [nextId]);

  if (!place || lines.length === 0) return null;
  return (
    <div className="memo-paper" style={{ left: place.left, width: place.width, fontSize: place.font }} onMouseDown={(e) => e.preventDefault()}>
      <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute" }}>
        <filter id="memo-hand" x="-5%" y="-5%" width="110%" height="110%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="0.35" result="s" />
          <feTurbulence type="fractalNoise" baseFrequency="0.07" numOctaves="2" seed="13" result="t" />
          <feDisplacementMap in="s" in2="t" scale="2.4" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      <ul aria-label={MEMO_TITLE}>
        {lines.map((l) => (
          <Line key={l.id} line={l} shown={instant ? l.text.length : (written[l.id] ?? 0)} />
        ))}
      </ul>
    </div>
  );
}
