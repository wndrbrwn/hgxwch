import { useEffect, useState } from "react";

/** 모뎀 속도로 글자를 흘린다. cps<=0이면 바로 보여 준다. 줄 단위로 끊지 않고 글자 단위. */
/** from: 이미 찍힌 글자 수 (다른 화면에 갔다 돌아와도 그 자리부터 이어 친다) */
export function useTypewriter(text: string, cps: number, from = 0): string {
  const [n, setN] = useState(cps > 0 ? Math.min(from, text.length) : text.length);
  useEffect(() => {
    if (cps <= 0 || n >= text.length) return;
    const t = setTimeout(() => setN((x) => Math.min(text.length, x + 1)), 1000 / cps);
    return () => clearTimeout(t);
  }, [n, text, cps]);
  return cps <= 0 ? text : text.slice(0, n);
}
