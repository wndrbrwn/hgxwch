// 2007년 서비스 종료일의 마지막 접속. 엔딩마다 content/acts/act4.yaml epilogue_2007에 적힌 일을 화면으로 보여 준다.
// 무슨 일인지는 말하지 않는다. 소리도 갑작스러운 변화도 없다. 줄은 하나씩만 늘어난다.
import { ANY_KEY } from "../text/frame";
import { typingLine } from "../text/chatRoom";
import { useEffect, useMemo, useState } from "react";
import { HR } from "./hr";
import { nickClass } from "./ChatRoom";
import { padCells } from "./Menu";

export const CLOSED = "*** 누리넷 서비스가 종료되었습니다 ***";
const LEFT = "물고기자리";
/** 일곱 명. 마지막 한 자리는 내 대화명이다 */
export const SEVEN = ["0000", "별사탕", "브릿팝", "출근중", "새벽세시", "은하수"] as const;
export const A_LINE = "왔어? 기다렸는데.";
export const C_LINES = ["찾았다.", "생각보다 가까이 있었다."] as const;

/** 한 장면의 시간표(초). end가 되면 서비스가 끝난다 */
export const TIMES: Readonly<Record<string, { end: number }>> = { A: { end: 26 }, B: { end: 30 }, C: { end: 18 }, D: { end: 24 } };
export const hasLastLogin = (ending: string | null | undefined): boolean => !!ending && ending in TIMES;

/** 입력창에 스스로 쳐지는 글자 수. 1.4초에 한 자, 다 치기 전에 끝나도 그대로 끊긴다 */
export const typedAt = (sec: number, from: number): number => Math.max(0, Math.floor((sec - from) / 1.4));

function Room(props: { members: readonly string[]; children?: React.ReactNode }) {
  return (
    <>
      <div className="hi">{`[대화방 3] 새벽 수다방 (${props.members.length}명)`}</div>
      <div className="dim">
        {props.members.map((m, i) => (
          <span key={`${m}-${i}`}>
            {i > 0 && "  "}
            <span className={nickClass(m)}>{m}</span>
          </span>
        ))}
      </div>
      <div>{HR}</div>
      {props.children}
    </>
  );
}

function SceneA({ t, me }: { t: number; me: string }) {
  const all = [...SEVEN, me];
  const shown = Math.min(all.length, Math.max(0, Math.floor((t - 2) / 1.6)));
  return (
    <Room members={all}>
      {all.slice(0, shown).map((m, i) => (
        <div key={i} className={i === 6 ? "hi" : undefined}>{`${padCells(m, 14)}접속 2000-01-01 00:00   종료 --:--`}</div>
      ))}
      {t >= 16 && t < 20 && <div className="dim">{typingLine([me])}</div>}
      {t >= 20 && (
        <>
          <div> </div>
          <div className="hi">{`[${me}] ${A_LINE}`}</div>
        </>
      )}
    </Room>
  );
}

function SceneB({ t, me, words }: { t: number; me: string; words: string }) {
  const chars = Array.from(words);
  return (
    <>
      <Room members={[me]} />
      <div className="ll-gap" />
      <div className="dim">{t >= 6 ? typingLine([LEFT]) : " "}</div>
      <div className="ll-input" aria-label="입력창">
        {`> ${chars.slice(0, typedAt(t, 11)).join("")}`}
        <span className="cursor">█</span>
      </div>
    </>
  );
}

function SceneC({ t }: { t: number }) {
  return (
    <>
      <div className="hi">게시판</div>
      <div>{HR}</div>
      {t >= 2 && <div>{"대화명 : 은하수"}</div>}
      <div> </div>
      {t >= 5 && <div>{C_LINES[0]}</div>}
      {t >= 9 && <div>{C_LINES[1]}</div>}
    </>
  );
}

function SceneD({ t, me }: { t: number; me: string }) {
  return (
    <Room members={t >= 4 ? [LEFT, me] : [me]}>
      {t >= 4 && <div>{`*** ${LEFT} 님이 접속해 있습니다 ***`}</div>}
      {t >= 9 && <div className="dim">{`${padCells(LEFT, 14)}마지막 접속일 : 오늘`}</div>}
    </Room>
  );
}

const TICK_MS = 200;

export function LastLogin(props: { ending: string; handle: string; words: string | null; fx: number; onDone: () => void }) {
  const { ending, fx, onDone } = props;
  const end = TIMES[ending]?.end ?? 0;
  const [t, setT] = useState(fx > 0 ? 0 : end);
  const over = t >= end;
  useEffect(() => {
    if (over) return;
    const t0 = performance.now() - t * 1000;
    const id = setInterval(() => setT(Math.min(end, (performance.now() - t0) / 1000)), TICK_MS);
    return () => clearInterval(id);
    // 한 번 돌기 시작하면 끝까지 같은 시계를 쓴다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over, end]);
  // 끝난 뒤 잠깐 두었다가 키를 받는다. 장면 도중에는 건너뛰지 않는다 (길어야 30초)
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!over) return;
    const id = setTimeout(() => setReady(true), fx > 0 ? 3000 : 0);
    return () => clearTimeout(id);
  }, [over, fx]);
  useEffect(() => {
    if (!ready) return;
    const go = (e: Event) => {
      if (!(e instanceof KeyboardEvent && e.repeat)) onDone();
    };
    window.addEventListener("keydown", go);
    window.addEventListener("pointerdown", go);
    return () => {
      window.removeEventListener("keydown", go);
      window.removeEventListener("pointerdown", go);
    };
  }, [ready, onDone]);
  const words = useMemo(() => props.words?.trim() || props.handle, [props.words, props.handle]);
  return (
    <div className="ep last" data-ending={ending} role="log" aria-label="마지막 접속">
      <div className="ll-clock">{over ? "02:22" : "02:21"}</div>
      {ending === "A" && <SceneA t={t} me={props.handle} />}
      {ending === "B" && <SceneB t={t} me={props.handle} words={words} />}
      {ending === "C" && <SceneC t={t} />}
      {ending === "D" && <SceneD t={t} me={props.handle} />}
      {over && (
        <>
          <div> </div>
          <div className="sys">{CLOSED}</div>
        </>
      )}
      {ready && <div className="dim">{ANY_KEY}</div>}
    </div>
  );
}
