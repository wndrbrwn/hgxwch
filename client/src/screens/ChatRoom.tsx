// 대화방. 일반 입력은 대화로 보내고, 일부 명령어는 화면 이동으로 바꾼다.
import { useMemoPlace } from "../fx/MemoPaper";
import { MEMO, MEMO_LABEL, memoSheet } from "../text/memo";
import { nickClass } from "../game/handles";
import { letterMark, seenBefore } from "../game/save";
import {
  HANDLE_HELP, HANDLE_REFUSED, handleChanged, isWhisperTry, NOTHING_SAVED, noteLine, parseHandleChange, parseWhisper, ROOM_HELP, ROOM_HINT_ITEMS,
  roomCommand, roomTitle, typingLine, UNKNOWN_COMMAND, WHISPER_HELP, whisperFrom, whisperTo,
} from "../text/chatRoom";
import { presenceOf } from "../text/serverLines";
import { HR } from "./hr";
import { useEffect, useRef, useState } from "react";
import { InputTracer } from "../game/inputTrace";
import { useGame } from "../game/GameProvider";
import { useGoHome } from "../game/goHome";
import type { LogLine } from "../game/state";
import { ScrollPane } from "../fx/Monitor";
import { useTypewriter } from "../fx/useTypewriter";
import { NoteBox } from "./NoteBox";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";

// 서버는 저장로그 이벤트를 한 번만 보낸다. 받은 줄을 세션마다 기억해 다시 열 때 보인다 (화면 전용)
const savedLines = new Map<string, string[]>();

// 메시지마다 화면에 찍힌 글자 수. 쪽지함·편지를 보고 돌아와도 이미 나온 대사를 처음부터 다시 치지 않는다
const typedSoFar = new Map<string, number>();

/** 늘 드나드는 회원의 입장·퇴장 줄은 흐리게. 나머지 알림은 눈에 띄게 둔다 */
export const quietNotice = (text: string): boolean => {
  const who = presenceOf(text);
  return !!who && nickClass(who.handle) !== undefined;
};

function NpcLine({ line }: { line: Extract<LogLine, { kind: "npc" }> }) {
  const { timing } = useGame();
  const body = useTypewriter(line.text, timing.typeCps, typedSoFar.get(line.id) ?? 0);
  useEffect(() => {
    typedSoFar.set(line.id, body.length);
    if (typedSoFar.size > 500) typedSoFar.delete(typedSoFar.keys().next().value!);
  }, [line.id, body.length]);
  // 날짜가 찍힌 사람(예: 새벽세시 [97/12/21 01:15])은 서버가 준 날짜·시각을 그대로 앞에 붙인다
  const stamp = line.stamp ? `[${line.stamp}] ` : "";
  if (line.whisper) return <div className="whisper">{`${stamp}${whisperFrom(line.handle)} ${body}`}</div>;
  return (
    <div>
      {stamp}
      <span className={nickClass(line.handle)}>{`[${line.handle}]`}</span>
      {` ${body}`}
    </div>
  );
}

/** 한 글자씩 아주 천천히, 소리 없이 찍힌다. 입력도 대화도 막지 않는다 */
const CARRIER_CPS = 2;
function CarrierLine({ id }: { id: string }) {
  const { timing } = useGame();
  const body = useTypewriter("NO CARRIER", timing.typeCps > 0 ? CARRIER_CPS : 0, typedSoFar.get(id) ?? 0);
  useEffect(() => {
    typedSoFar.set(id, body.length);
  }, [id, body.length]);
  return <div>{body}</div>;
}

export function Line({ line }: { line: LogLine }) {
  switch (line.kind) {
    case "system":
      return <div className={quietNotice(line.text) ? "sys quiet" : "sys"}>{line.text}</div>;
    case "note":
      return <div className="note">{noteLine(line.handle, line.text)}</div>;
    case "insert":
      return <div className="insert">{line.text}</div>;
    case "aside":
      return <div className="dim">{line.text}</div>;
    case "me":
      return line.to ? (
        <div className="whisper">{`${whisperTo(line.to)} ${line.text}`}</div>
      ) : (
        <div className="hi">{`[${line.handle}] ${line.text}`}</div>
      );
    case "carrier":
      return <CarrierLine id={line.id} />;
    case "npc":
      return <NpcLine line={line} />;
  }
}

export function ChatRoom() {
  const { state, move, say, whisper, trace, timing, act, refresh } = useGame();
  const tracer = useRef<InputTracer | null>(null);
  useEffect(() => {
    tracer.current = new InputTracer(trace, Date.now());
    return () => {
      tracer.current = null;
    };
  }, [trace]);
  const room = state.session?.room;
  const [typingNow, setTypingNow] = useState(false);
  const [help, setHelp] = useState(false);
  const [memoOpen, setMemoOpen] = useState(false);
  const memo = state.session?.memo ?? [];
  // 옆에 종이를 붙일 자리가 없는 창에서만 안내 줄에 할 일을 둔다
  const besides = useMemoPlace() !== null;
  const [whisperHelp, setWhisperHelp] = useState(false);
  const [noteBox, setNoteBox] = useState(false);
  // 명령 안내·결과 한 줄 (대화명 바꾸기, 저장로그. 화면에만)
  const [notice, setNotice] = useState<string | null>(null);
  const go = useGoHome(setNotice);
  const changeHandle = async (h: string) => {
    const res = await act({ type: "change_handle", handle: h });
    if (!res) return; // 닿지 않은 것은 거절이 아니다
    if (!res.accepted) return setNotice(HANDLE_REFUSED);
    await refresh();
    setNotice(handleChanged(h));
  };
  // 플레이어가 치는 동안 같이 켜지고 꺼진다. 소리 없음.
  /** 명령어면 처리하고 true. 누른 명령과 친 명령이 같은 길을 탄다. */
  const command = (t: string): boolean => {
    const c = roomCommand(t);
    if (!c) return false;
    if (c.kind === "notes") setNoteBox(true);
    if (c.kind === "help") setHelp(true);
    if (c.kind === "memo") setMemoOpen((v) => !v);
    if (c.kind === "move") void move(c.to);
    if (c.kind === "server") {
      // 보여 줄 줄은 서버 이벤트가 대화 줄로 넣는다. 아무것도 안 오면 그렇다고만 알린다
      const sid = state.session?.session_id ?? "";
      void act({ type: "command", command: c.value }).then((res) => {
        if (!res) return;
        const lines = res.events.flatMap((e) => ("step" in e && e.step === "text_insert" ? [e.text] : []));
        if (lines.length) savedLines.set(`${sid}${c.value}`, lines);
        else if (!res.events.length) setNotice(savedLines.get(`${sid}${c.value}`)?.join("\n") ?? NOTHING_SAVED);
      });
    }
    return true;
  };
  const fresh = {
    notes: state.notes.filter((x) => !x.read).length,
    letters: (state.session?.letters ?? []).filter((v) => !seenBefore(state.session?.session_id ?? "", letterMark(v))).length,
  };
  if (noteBox) return <NoteBox onExit={() => setNoteBox(false)} />;
  const typers = state.mirror && typingNow && !state.typing.includes(state.mirror) ? [...state.typing, state.mirror] : state.typing;
  return (
    <div className="cr-play">
      <div className="hi">
        {roomTitle(room?.displayed_count ?? 0)}
      </div>
      <div className="dim">
        {room?.members.map((m, i) => (
          <span key={m}>
            {i > 0 && "  "}
            <span className={nickClass(m)}>{m}</span>
          </span>
        ))}
      </div>
      <div className="dim">
        {"※ "}
        {ROOM_HINT_ITEMS.map((h, i) => (
          <span key={h.input}>
            {i > 0 && "   "}
            <Pick input={h.input} onPick={command}>
              {h.fresh && fresh[h.fresh.of] > 0 ? h.fresh.label(fresh[h.fresh.of]) : h.label}
            </Pick>
          </span>
        ))}
        {!besides && memo.length > 0 && (
          <>
            {"   "}
            <span style={{ whiteSpace: "nowrap" }}>
              <Pick input={MEMO} onPick={command}>
                {MEMO_LABEL}
              </Pick>
            </span>
          </>
        )}
      </div>
      <div>{HR}</div>
      {/* 머리줄과 입력줄은 고정, 대화 줄·도움말·알림만 이 칸에서 스크롤한다 (새 줄이 오면 맨 아래로) */}
      <ScrollPane className="cr-scroll">
        <div role="log">
          {state.log.map((l, i) => (
            <Line key={l.kind === "npc" ? l.id : `${l.kind}-${i}`} line={l} />
          ))}
        </div>
        {help && (
          <div className="sys" role="note">
            {ROOM_HELP.join("\n")}
          </div>
        )}
        {memoOpen && (
          <div className="sys" role="note" style={{ whiteSpace: "pre-wrap" }}>
            {memoSheet(memo)}
          </div>
        )}
        {whisperHelp && <div className="sys">{WHISPER_HELP}</div>}
        {notice && <div className="sys">{notice}</div>}
      </ScrollPane>
      {typers.length > 0 && <div className="dim">{typingLine(typers)}</div>}
      <Prompt
        history
        prefill={state.stage.prefill}
        fx={timing.fx}
        label={go.label}
        onBack={go.asking ? go.cancel : () => command("/q")}
        onChange={(t) => {
          setTypingNow(t.length > 0);
          tracer.current?.change(t, Date.now());
        }}
        onSubmit={(t) => {
          tracer.current?.send(Date.now());
          // 안내는 다음 줄을 치면 걷는다. 두면 새 대화가 그 위로 밀려 보이지 않는다
          setHelp(false);
          setWhisperHelp(false);
          setNotice(null);
          if (go.take(t)) return;
          const h = parseHandleChange(t);
          if (h === null) return void setNotice(HANDLE_HELP);
          if (h) return void changeHandle(h);
          const w = parseWhisper(t);
          if (w) return void whisper(w.to, w.text);
          if (isWhisperTry(t)) return void setWhisperHelp(true);
          if (command(t)) return;
          if (/^\/\S/.test(t.trim())) return void setNotice(UNKNOWN_COMMAND);
          void say(t);
        }}
      />
    </div>
  );
}
