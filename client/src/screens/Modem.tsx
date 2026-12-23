// 모뎀 접속. 잠시 머문 뒤 메인 메뉴로 간다. 접속음은 화면을 떠나도 끊지 않고 천천히 줄인다.
// 다음 밤으로 넘어온 직후라면 지난 밤 끝 독백을 먼저 보여 주고, 읽을 시간만큼 더 머문다.
import { cells } from "../text/cells";
import * as T from "../text/front";
import { useEffect, useState } from "react";
import { TapeLabel, tapeLabelText } from "../fx/TapeLabel";
import { playSfx } from "../fx/sound";
import { useGame } from "../game/GameProvider";
import { Still } from "./Offline";

export const MODEM_FADE_SEC = 3;
/** 독백 한 줄을 읽는 시간(ms). timing.modemMs가 0(테스트)이면 기다리지 않는다 */
export const MONOLOGUE_LINE_MS = 2500;
/** 긴 줄은 칸 수만큼 더 본다 (한 칸에 ms) */
const CELL_MS = 45;
export const lineMs = (text: string): number => Math.max(MONOLOGUE_LINE_MS, cells(text) * CELL_MS);
/** 새 막의 테이프 라벨을 보는 시간(ms) */
export const TAPE_LABEL_MS = 3500;
/** 접속하지 못했을 때 다시 거는 간격(ms) */
export const REDIAL_MS = 4000;

/**
 * 밤 끝 독백 위에 지난 밤이 끝난 내 방 정지 화면 (새 밤 id → 그림). 사람은 손까지만.
 * 3D를 못 쓰면 같은 장면을 찍어 둔 그림(scripts/gen_stills.mjs)을 보인다.
 */
export const NIGHT_END_STILLS: Readonly<Record<string, string>> = {
  n1: "room_n0",
  n2: "room_n1",
  n3: "room_n2",
  n4: "room_n3",
  n5: "room_n4",
};

export function Modem() {
  const { move, timing, state, markActSeen } = useGame();
  const asides = state.log.filter((l) => l.kind === "aside");
  // 새 막에 처음 접속할 때만 테이프 라벨을 보인다 (화면을 떠날 때까지 그대로)
  const act = state.session?.act ?? null;
  const [label] = useState(() => (act != null && state.actSeen !== act && tapeLabelText(act) ? act : null));
  useEffect(() => {
    if (label != null) markActSeen(label);
  }, [label, markActSeen]);
  const [busy, setBusy] = useState(0);
  const wait = timing.modemMs > 0 ? timing.modemMs + asides.reduce((ms, l) => ms + lineMs(l.text), 0) + (label != null ? TAPE_LABEL_MS : 0) : 0;
  useEffect(() => {
    let live = true;
    let t: ReturnType<typeof setTimeout>;
    // 접속하지 못하면 통화 중으로 보고 다시 건다. 여기서 멈추면 게임을 이어 갈 길이 없다
    const dial = async () => {
      if ((await move("main_menu")) || !live) return;
      setBusy((n) => n + 1);
      t = setTimeout(() => void dial(), REDIAL_MS);
    };
    // 독백과 라벨을 다 봤으면 Enter나 스페이스로 기다리지 않고 건다 (한 번만. 다시 거는 간격은 줄이지 않는다)
    const skip = (e: KeyboardEvent) => {
      if (e.repeat || (e.key !== "Enter" && e.key !== " ")) return;
      window.removeEventListener("keydown", skip);
      clearTimeout(t);
      void dial();
    };
    t = setTimeout(() => {
      window.removeEventListener("keydown", skip);
      void dial();
    }, wait);
    window.addEventListener("keydown", skip);
    return () => {
      live = false;
      clearTimeout(t);
      window.removeEventListener("keydown", skip);
    };
  }, [move, wait]);
  useEffect(() => {
    const stop = playSfx("modem_connect");
    return () => stop?.(MODEM_FADE_SEC);
  }, []);

  const still = asides.length > 0 ? NIGHT_END_STILLS[state.session?.night ?? ""] : undefined;
  return (
    <div>
      {/* 새 막 테이프 라벨과 지난 밤 방 그림은 나란히 둔다. 아래로 쌓으면 화면을 넘쳐 라벨이 위로 밀려난다 */}
      {(label != null || still) && (
        <div className="mdm-top">
          {label != null && <TapeLabel act={label} />}
          {still && <Still id={still} />}
        </div>
      )}
      {asides.map((l, i) => (
        <div key={i} className="dim">
          {l.text}
        </div>
      ))}
      {asides.length > 0 && <div> </div>}
      <div>ATZ</div>
      <div>OK</div>
      <div>ATDT</div>
      {busy > 0 && (
        <>
          <div>BUSY</div>
          <div>{T.redial(busy)}</div>
        </>
      )}
      <div> </div>
      <div className="dim">{T.CONNECTING}</div>
    </div>
  );
}
