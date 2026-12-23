// 통신식 GO 명령: "GO HOME ~galaxy", 또는 "GO HOME"만 치고 다음 줄에 주소. 메뉴·대화방·게시판·자료실에서 같이 쓴다.
import { useState } from "react";
import * as T from "../text/front";
import { useGame } from "./GameProvider";
import { toKeys } from "./hangul";

/** 개인 홈페이지 주소 → 열려 있어야 하는 영역. 주소를 아는지는 서버가 준 unlocked_areas로 본다 (서버도 다시 막는다) */
export const HOME_ADDRESSES: Readonly<Record<string, string>> = { "~galaxy": "homepage_galaxy", galaxy: "homepage_galaxy" };

/** "go home", "GO HOME ~galaxy" → { address } (주소가 없으면 ""). GO 명령이 아니면 null */
export function parseGo(t: string): { address: string } | null {
  const m = /^go\s+home(?:\s+(\S+))?$/i.exec(toKeys(t.trim()));
  return m ? { address: (m[1] ?? "").toLowerCase() } : null;
}

/** take는 GO 명령이거나 묻던 주소면 처리하고 true. 모르는 주소면 say로 알린다. label은 주소를 묻는 동안의 입력줄 머리말 */
export function useGoHome(say: (note: string) => void) {
  const { move, state } = useGame();
  const [asking, setAsking] = useState(false);
  const go = (address: string) => {
    setAsking(false);
    const area = Object.hasOwn(HOME_ADDRESSES, address) ? HOME_ADDRESSES[address] : undefined;
    if (area && state.session?.unlocked_areas.includes(area)) void move("homepage");
    else say(T.NO_ADDRESS);
  };
  const take = (t: string): boolean => {
    if (asking) {
      go(parseGo(t)?.address || toKeys(t.trim()).toLowerCase());
      return true;
    }
    const cmd = parseGo(t);
    if (!cmd) return false;
    if (cmd.address) go(cmd.address);
    else setAsking(true);
    return true;
  };
  return { asking, take, cancel: () => setAsking(false), label: asking ? T.ADDRESS : undefined };
}
