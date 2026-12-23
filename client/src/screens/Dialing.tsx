// 첫 세션을 기다리는 동안의 모뎀 화면. 무료 서버는 깨어나는 데 1분쯤 걸려서, 그동안 전화를 다시 거는 모습을 보인다.
// 금방 이어지면 아무것도 그리지 않는다 (번쩍이지 않게).
import { useEffect, useState } from "react";

export const DIAL_SHOW_MS = 1500;
export const DIAL_AGAIN_MS = 12_000;

export function Dialing() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setN((x) => x + 1), n === 0 ? DIAL_SHOW_MS : DIAL_AGAIN_MS);
    return () => clearTimeout(t);
  }, [n]);
  if (n === 0) return null;
  return (
    <div>
      <div>ATZ</div>
      <div>OK</div>
      <div>ATDT</div>
      {n > 1 && (
        <>
          <div>BUSY</div>
          <div>{`ATDT${n > 2 ? `   (${n - 1}번째 다시 거는 중)` : ""}`}</div>
        </>
      )}
      <div> </div>
      <div className="dim">접속 중입니다. 잠시만 기다리십시오...</div>
    </div>
  );
}
