// 모뎀 접속. 잠시 머문 뒤 메인 메뉴로 간다.
import { useEffect } from "react";
import { useGame } from "../game/GameProvider";

export function Modem() {
  const { move, timing } = useGame();
  useEffect(() => {
    const t = setTimeout(() => void move("main_menu"), timing.modemMs);
    return () => clearTimeout(t);
  }, [move, timing.modemMs]);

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
