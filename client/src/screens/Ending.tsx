// 엔딩 이후 2007년 에필로그: 누리넷 서비스 종료 공지와 마지막 접속.
// 마지막 접속의 글줄은 서버 이벤트(monologue, chat, system_msg 등)가 state.log로 채운다.
// 엔딩별 문안은 content가 정하고, 여기서는 틀(공지, 회원 목록)만 그린다. 아무것도 설명하지 않는다.
import { HR } from "./hr";
import { useGame } from "../game/GameProvider";
import { Line } from "./ChatRoom";

export const NOTICE = "그동안 누리넷을 이용해 주셔서 감사합니다.";

export function Ending() {
  const { state } = useGame();
  const s = state.session;
  const handle = s?.handle ?? "";
  // 서버 에필로그(system_msg)가 같은 공지를 이미 보냈으면 틀의 공지는 겹치지 않게 뺀다
  const sent = state.log.some((l) => l.kind === "system" && l.text.includes(NOTICE));
  return (
    <div className="ep">
      <div className="hi">{"[공지] 누리넷 서비스 종료 안내"}</div>
      <div>{HR}</div>
      {!sent && <div>{NOTICE}</div>}
      {s?.ending === "bad" && (
        <>
          <div> </div>
          <div className="dim">회원 목록</div>
          <div>{`${handle}  탈퇴일 1999.12.30`}</div>
        </>
      )}
      <div>{HR}</div>
      <div role="log" aria-label="마지막 접속">
        {state.log.map((l, i) => (
          <Line key={l.kind === "npc" ? l.id : `${l.kind}-${i}`} line={l} />
        ))}
      </div>
    </div>
  );
}
