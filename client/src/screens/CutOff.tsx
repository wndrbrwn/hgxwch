// 접속이 끊긴 화면. 규칙을 한 밤에 세 번 어기거나(difficulty.yaml forced_disconnect: 그날 밤 종료) 통신 중에 밤이 다 가면
// 서버는 화면 이름을 그대로 둔 채 connected만 끈다. 그 뒤로는 말도 이동도 받지 않으므로 다음 밤으로 가는 길을 준다.
import * as T from "../text/front";
import { useRef } from "react";
import type { SessionState, Screen } from "../api/types";
import { useGame } from "../game/GameProvider";
import { Line } from "./ChatRoom";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";

/** 접속하지 않고도 있는 화면 */
const OFF_LINE: ReadonlySet<Screen> = new Set<Screen>(["member_check", "modem", "room_vhs", "offline", "ending"]);
export const isCutOff = (s: SessionState) => !s.connected && !s.ending && !OFF_LINE.has(s.screen);

/** 끊기기 직전까지 화면에 있던 줄 수 */
const LAST_LINES = 14;

export function CutOff() {
  const { state, advance } = useGame();
  const busy = useRef(false);
  // 치던 글을 그대로 보내도 넘어가지 않게 번호만 받는다
  const submit = async (raw: string) => {
    if (busy.current || !/^[01]$/.test(raw.trim())) return;
    busy.current = true;
    await advance();
    busy.current = false;
  };
  return (
    <div>
      <div role="log">
        {state.log.slice(-LAST_LINES).map((l, i) => (
          <Line key={l.kind === "npc" ? l.id : `${l.kind}-${i}`} line={l} />
        ))}
      </div>
      <div> </div>
      <div>NO CARRIER</div>
      <div> </div>
      <div className="hi">
        <Pick input="1" onPick={(t) => void submit(t)}>
          {T.STOP_TONIGHT}
        </Pick>
      </div>
      <Prompt label={T.CHOOSE} onSubmit={(t) => void submit(t)} />
    </div>
  );
}
