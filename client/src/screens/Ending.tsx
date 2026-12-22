// 엔딩 이후 2007년 에필로그: 누리넷 서비스 종료 공지와 마지막 접속.
// 마지막 접속의 글줄은 서버 이벤트(monologue, chat, system_msg 등)가 state.log로 채운다.
// 엔딩별 문안은 content가 정하고, 여기서는 틀(공지, 회원 목록)만 그린다. 아무것도 설명하지 않는다.
import { useEffect, useState } from "react";
import { HR } from "./hr";
import { useGame } from "../game/GameProvider";
import { Line } from "./ChatRoom";
import { Credits } from "./Credits";
import { Finale } from "./Finale";
import { Pick } from "./Pick";

/** 마지막 글줄 뒤 이만큼 조용하면 크레딧으로 넘어갈 수 있다 */
export const QUIET_MS = 8000;

export const NOTICE = "그동안 누리넷을 이용해 주셔서 감사합니다.";

/** 처음 화면으로. 지난 게임의 흔적이 남지 않게 통째로 다시 연다 */
const toTitle = () => window.location.reload();

export function Ending() {
  const { state, timing, endFinale } = useGame();
  const [quiet, setQuiet] = useState(false);
  const [credits, setCredits] = useState(false);
  // 서버 에필로그 줄이 멈추면 "아무 키나"를 보인다. 줄이 새로 오면 다시 기다린다
  useEffect(() => {
    setQuiet(false);
    const t = setTimeout(() => setQuiet(true), timing.fx > 0 ? QUIET_MS : 0);
    return () => clearTimeout(t);
  }, [state.log.length, timing.fx, state.finale]);
  useEffect(() => {
    if (!quiet || credits || state.finale) return;
    const go = () => setCredits(true);
    window.addEventListener("keydown", go);
    return () => window.removeEventListener("keydown", go);
  }, [quiet, credits, state.finale]);
  if (state.finale) return <Finale ending={state.session?.ending ?? ""} lines={state.finale} fx={timing.fx} onDone={endFinale} />;
  if (credits) return <Credits fx={timing.fx} ending={state.session?.ending} onDone={toTitle} />;
  const s = state.session;
  const handle = s?.handle ?? "";
  // 공지는 늘 틀(두 줄 사이) 안에 둔다. 서버 에필로그(system_msg)가 같은 공지를 보내면 그 줄은 아래 글줄에서 뺀다
  // (틀을 비우고 아래에 찍으면 두 줄 사이가 빈 공지가 된다)
  const lines = state.log.filter((l) => !(l.kind === "system" && l.text.includes(NOTICE)));
  return (
    <div className="ep">
      <div className="hi">{"[공지] 누리넷 서비스 종료 안내"}</div>
      <div>{HR}</div>
      <div>{NOTICE}</div>
      {s?.ending === "bad" && (
        <>
          <div> </div>
          <div className="dim">회원 목록</div>
          <div>{`${handle}  탈퇴일 1999.12.30`}</div>
        </>
      )}
      <div>{HR}</div>
      <div role="log" aria-label="마지막 접속">
        {lines.map((l, i) => (
          <Line key={l.kind === "npc" ? l.id : `${l.kind}-${i}`} line={l} />
        ))}
      </div>
      {quiet && (
        <div className="dim">
          <Pick input="" onPick={() => setCredits(true)}>
            [ 아무 키나 누르십시오 ]
          </Pick>
        </div>
      )}
    </div>
  );
}
