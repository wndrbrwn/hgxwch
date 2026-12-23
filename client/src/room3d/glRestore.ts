// 그래픽 카드가 초기화되면(절전, 드라이버 재시작, 탭이 너무 많을 때) 브라우저가 WebGL 그림판을 비운다.
// 돌려받겠다고 해 두고, 돌아오면 번호를 올려 장면을 처음부터 다시 짓게 한다. 그동안은 마지막 화면이 까맣게 남을 뿐이다.
import { useEffect, useState, type RefObject } from "react";

/** 그림판을 다시 얻을 때마다 1씩 오르는 번호. 장면을 짓는 effect의 의존값으로 쓴다 */
export function useGlRestore(canvas: RefObject<HTMLCanvasElement | null>): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    // 막지 않으면 브라우저가 돌려주지 않는다
    const lost = (e: Event) => e.preventDefault();
    const restored = () => setN((x) => x + 1);
    el.addEventListener("webglcontextlost", lost);
    el.addEventListener("webglcontextrestored", restored);
    return () => {
      el.removeEventListener("webglcontextlost", lost);
      el.removeEventListener("webglcontextrestored", restored);
    };
  }, [canvas]);
  return n;
}
