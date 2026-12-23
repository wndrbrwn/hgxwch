// 엔딩 이후 2007년 에필로그: 누리넷 서비스 종료 공지와 마지막 접속.
// 마지막 접속의 글줄은 서버 이벤트(monologue, chat, system_msg 등)가 state.log로 채운다.
// 엔딩별 문안은 content가 정하고, 여기서는 틀(공지, 회원 목록)만 그린다. 아무것도 설명하지 않는다.
import * as T from "../text/front";
import { ANY_KEY } from "../text/frame";
import { useCallback, useEffect, useState } from "react";
import { HR } from "./hr";
import { useGame } from "../game/GameProvider";
import { Line } from "./ChatRoom";
import { Credits } from "./Credits";
import { Finale } from "./Finale";
import { hasLastLogin, LastLogin } from "./LastLogin";
import { Pick } from "./Pick";

/** 마지막 글줄 뒤 이만큼 조용하면 크레딧으로 넘어갈 수 있다 */
export const QUIET_MS = 8000;
/** 마지막 접속이 따로 있으면 공지는 짧게 */
export const NOTICE_MS = 4000;

/** 처음 화면으로. 지난 게임의 흔적이 남지 않게 통째로 다시 연다 */
const toTitle = () => window.location.reload();

export function Ending() {
  const { state, timing, endFinale } = useGame();
  const [quiet, setQuiet] = useState(false);
  const [credits, setCredits] = useState(false);
  const [login, setLogin] = useState(false);
  // 공지 다음은 마지막 접속, 그다음이 크레딧. 배드 엔딩은 공지의 회원 목록이 전부다
  const staged = hasLastLogin(state.session?.ending);
  const next = useCallback(() => (staged ? setLogin(true) : setCredits(true)), [staged]);
  const toCredits = useCallback(() => setCredits(true), []);
  // 서버 에필로그 줄이 멈추면 "아무 키나"를 보인다. 줄이 새로 오면 다시 기다린다
  useEffect(() => {
    setQuiet(false);
    const t = setTimeout(() => setQuiet(true), timing.fx > 0 ? (staged ? NOTICE_MS : QUIET_MS) : 0);
    return () => clearTimeout(t);
  }, [state.log.length, timing.fx, state.finale, staged]);
  useEffect(() => {
    if (!quiet || credits || login || state.finale) return;
    // 장면을 넘기며 누르고 있던 키가 공지까지 넘기지 않게 한다
    const go = (e: KeyboardEvent) => {
      if (!e.repeat) next();
    };
    window.addEventListener("keydown", go);
    return () => window.removeEventListener("keydown", go);
  }, [quiet, credits, login, next, state.finale]);
  if (state.finale) return <Finale held={state.outside !== null} ending={state.session?.ending ?? ""} lines={state.finale} fx={timing.fx} onDone={endFinale} />;
  if (credits) return <Credits fx={timing.fx} ending={state.session?.ending} onDone={toTitle} />;
  if (login) return <LastLogin ending={state.session?.ending ?? ""} handle={state.session?.handle ?? ""} words={state.ownWords} fx={timing.fx} onDone={toCredits} />;
  const s = state.session;
  const handle = s?.handle ?? "";
  // 공지는 늘 틀(두 줄 사이) 안에 둔다. 서버 에필로그(system_msg)가 같은 공지를 보내면 그 줄은 아래 글줄에서 뺀다
  // (틀을 비우고 아래에 찍으면 두 줄 사이가 빈 공지가 된다)
  // 마지막 접속을 화면으로 보여 주는 엔딩은 같은 일을 글로 요약한 독백(aside)을 찍지 않는다
  const lines = state.log.filter((l) => !(l.kind === "system" && T.isNotice(l.text)) && !(staged && l.kind === "aside"));
  return (
    <div className="ep">
      <div className="hi">{T.CLOSING_TITLE}</div>
      <div>{HR}</div>
      <div>{T.NOTICE}</div>
      {s?.ending === "bad" && (
        <>
          <div> </div>
          <div className="dim">{T.MEMBER_LIST}</div>
          <div>{T.leftMember(handle)}</div>
        </>
      )}
      <div>{HR}</div>
      <div role="log" aria-label={T.LAST_LOGIN}>
        {lines.map((l, i) => (
          <Line key={l.kind === "npc" ? l.id : `${l.kind}-${i}`} line={l} />
        ))}
      </div>
      {quiet && (
        <div className="dim">
          <Pick input="" onPick={next}>
            {ANY_KEY}
          </Pick>
        </div>
      )}
    </div>
  );
}
