import { useEffect, useState } from "react";

/** 모뎀 속도로 글자를 흘린다. cps<=0이면 바로 보여 준다. 줄 단위로 끊지 않고 글자 단위. */
export function useTypewriter(text: string, cps: number): string {
  const [n, setN] = useState(cps > 0 ? 0 : text.length);
  useEffect(() => {
    if (cps <= 0 || n >= text.length) return;
    const t = setTimeout(() => setN((x) => Math.min(text.length, x + 1)), 1000 / cps);
    return () => clearTimeout(t);
  }, [n, text, cps]);
  return cps <= 0 ? text : text.slice(0, n);
}
