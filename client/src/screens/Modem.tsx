// 모뎀 접속. 잠시 머문 뒤 메인 메뉴로 간다. 접속음은 화면을 떠나도 끊지 않고 천천히 줄인다.
import { useEffect } from "react";
import { playSfx } from "../fx/sound";
import { useGame } from "../game/GameProvider";

export const MODEM_FADE_SEC = 3;

export function Modem() {
  const { move, timing } = useGame();
  useEffect(() => {
    const t = setTimeout(() => void move("main_menu"), timing.modemMs);
    return () => clearTimeout(t);
  }, [move, timing.modemMs]);
  useEffect(() => {
    const stop = playSfx("modem_connect");
    return () => stop?.(MODEM_FADE_SEC);
  }, []);

  return (
    <div>
      <div>ATZ</div>
      <div>OK</div>
      <div>ATDT</div>
      <div> </div>
      <div className="dim">접속 중입니다. 잠시만 기다리십시오...</div>
    </div>
  );
}
