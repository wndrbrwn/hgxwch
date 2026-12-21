// 모뎀 접속. 잠시 머문 뒤 메인 메뉴로 간다. 접속음은 화면을 떠나도 끊지 않고 천천히 줄인다.
// 다음 밤으로 넘어온 직후라면 지난 밤 끝 독백을 먼저 보여 주고, 읽을 시간만큼 더 머문다.
import { useEffect } from "react";
import { playSfx } from "../fx/sound";
import { useGame } from "../game/GameProvider";

export const MODEM_FADE_SEC = 3;
/** 독백 한 줄을 읽는 시간(ms). timing.modemMs가 0(테스트)이면 기다리지 않는다 */
export const MONOLOGUE_LINE_MS = 2500;

export function Modem() {
  const { move, timing, state } = useGame();
  const asides = state.log.filter((l) => l.kind === "aside");
  const wait = timing.modemMs > 0 ? timing.modemMs + asides.length * MONOLOGUE_LINE_MS : 0;
  useEffect(() => {
    const t = setTimeout(() => void move("main_menu"), wait);
    return () => clearTimeout(t);
  }, [move, wait]);
  useEffect(() => {
    const stop = playSfx("modem_connect");
    return () => stop?.(MODEM_FADE_SEC);
  }, []);

  return (
    <div>
      {asides.map((l, i) => (
        <div key={i} className="dim">
          {l.text}
        </div>
      ))}
      {asides.length > 0 && <div> </div>}
      <div>ATZ</div>
      <div>OK</div>
      <div>ATDT</div>
      <div> </div>
      <div className="dim">접속 중입니다. 잠시만 기다리십시오...</div>
    </div>
  );
}
