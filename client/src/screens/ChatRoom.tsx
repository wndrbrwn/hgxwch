// 대화방. 일반 입력은 대화로 보내고, 일부 명령어는 화면 이동으로 바꾼다.
import { presenceOf } from "../text/serverLines";
import { HR } from "./hr";
import { useEffect, useRef, useState } from "react";
import type { Screen } from "../api/types";
import { InputTracer } from "../game/inputTrace";
import { useGame } from "../game/GameProvider";
import type { LogLine } from "../game/state";
import { ScrollPane } from "../fx/Monitor";
import { useTypewriter } from "../fx/useTypewriter";
import { NoteBox } from "./NoteBox";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";

/** 화면 이동 명령어. 나머지 명령어(/정보 등)는 1단계에서 CommandAction으로 보낸다. */
export const ROOM_COMMANDS: Record<string, Screen> = {
  "/나가기": "club",
  "/q": "club",
  // 한글 자판 그대로 친 /q
  "/ㅂ": "club",
  "/편지": "letter",
  "/규칙": "rule_note",
};

/** 쪽지함 명령. 서버로 보내지 않고 대화방 위에 쪽지함을 연다 */
export const NOTEBOX_COMMANDS = new Set(["/쪽지", "/쪽지함"]);

/** 서버로 그대로 보내는 명령 (1막 ev_saved_typo_log: 저장한 로그). 내용과 단서는 서버 이벤트로 온다 */
export const SERVER_COMMANDS = new Set(["/저장로그"]);
export const NOTHING_SAVED = "*** 열 수 있는 로그가 없습니다 ***";
// 서버는 저장로그 이벤트를 한 번만 보낸다. 받은 줄을 세션마다 기억해 다시 열 때 보인다 (화면 전용)
const savedLines = new Map<string, string[]>();

/** 도움말 명령. 서버로 보내지 않고 화면에만 목록을 보인다. */
export const HELP_COMMANDS = new Set(["/?", "/도움", "/도움말"]);

/** 대화방 위쪽 안내. 각 명령은 눌러도 된다. */
export const ROOM_HINT_ITEMS: { input: string; label: string }[] = [
  { input: "/?", label: "도움말 /?" },
  { input: "/편지", label: "편지 /편지" },
  { input: "/규칙", label: "규칙 /규칙" },
  { input: "/쪽지", label: "쪽지 /쪽지" },
  { input: "/q", label: "나가기 /q" },
];
export const ROOM_HINT = "※ " + ROOM_HINT_ITEMS.map((h) => h.label).join("   ");

/** 귓속말: "/w 대화명 할 말" (또는 /귓). 대화명은 띄어쓰기 없이 */
export function parseWhisper(t: string): { to: string; text: string } | null {
  const m = /^\/(?:w|ㅈ|귓|귓속말)\s+(\S+)\s+(.+)$/i.exec(t.trim());
  return m ? { to: m[1]!, text: m[2]!.trim() } : null;
}

/** 귓속말을 하려다 만 입력 ("/귓 별사탕"). 대화로 새어 나가면 안 된다. \b는 한글 뒤에서 맞지 않아 쓰지 않는다 */
export const isWhisperTry = (t: string): boolean => /^\/(?:w|ㅈ|귓|귓속말)(?:\s|$)/i.test(t.trim());

/** 모르는 명령. 대화로 보내지 않고 알려만 준다 */
export const UNKNOWN_COMMAND = "*** 없는 명령입니다. 도움말은 /? ***";

/** 대화명 바꾸기: "/대화명 새대화명" (또는 /nick). 띄어쓰기 없이 12자까지. 규칙 판정(★)은 서버가 한다 */
export const HANDLE_MAX = 12;
export function parseHandleChange(t: string): string | null | undefined {
  const m = /^\/(?:대화명|nick)(?:\s+(.*))?$/i.exec(t.trim());
  if (!m) return undefined; // 대화명 명령이 아니다
  const h = (m[1] ?? "").trim();
  return h && !/\s/.test(h) && [...h].length <= HANDLE_MAX ? h : null; // null: 형식이 틀렸다
}
export const HANDLE_HELP = "대화명 바꾸기 : /대화명 새대화명 (띄어쓰기 없이 12자까지, ★ 은 ㅁ 을 치고 한자 키)";

/** 지금 동작하는 명령어만 적는다. /저장로그·/정보는 아직 대화방에서 보내지 않는다. */
export const ROOM_HELP = [
  "──── 대화방 명령어 ────",
  "/w 대화명 말  귓속말",
  "/편지        받은 편지 보기",
  "/규칙        규칙 노트",
  "/쪽지        쪽지함 (읽기, 지우기)",
  "/대화명 이름 대화명 바꾸기",
  "/저장로그    저장한 로그 보기",
  "/나가기, /q  대화방 나가기",
  "PgUp, PgDn   지난 대화 보기",
  "위아래 키    앞서 친 말 다시 부르기",
];

// 메시지마다 화면에 찍힌 글자 수. 쪽지함·편지를 보고 돌아와도 이미 나온 대사를 처음부터 다시 치지 않는다
const typedSoFar = new Map<string, number>();

/** 회원별 글자색 번호 (styles.css .nick-N). 여기 없는 이름은 색이 없다 */
export const NICK_COLOR: Readonly<Record<string, number>> = { "0000": 0, 별사탕: 1, 브릿팝: 2, 출근중: 3, 새벽세시: 4 };
export const nickClass = (handle: string): string | undefined => {
  const n = NICK_COLOR[handle.replace(/★/g, "").trim()];
  return n === undefined ? undefined : `nick-${n}`;
};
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
  if (line.whisper) return <div className="whisper">{`${stamp}[${line.handle}님의 귓속말] ${body}`}</div>;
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
      return <div className="note">{`┌ 쪽지 (${line.handle}) ┐ ${line.text}`}</div>;
    case "insert":
      return <div className="insert">{line.text}</div>;
    case "aside":
      return <div className="dim">{line.text}</div>;
    case "me":
      return line.to ? (
        <div className="whisper">{`[${line.to}님께 귓속말] ${line.text}`}</div>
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
  const [whisperHelp, setWhisperHelp] = useState(false);
  const [noteBox, setNoteBox] = useState(false);
  // 명령 안내·결과 한 줄 (대화명 바꾸기, 저장로그. 화면에만)
  const [notice, setNotice] = useState<string | null>(null);
  const changeHandle = async (h: string) => {
    const res = await act({ type: "change_handle", handle: h });
    if (!res?.accepted) return setNotice("*** 대화명을 바꿀 수 없습니다 ***");
    await refresh();
    setNotice(`*** 대화명이 ${h}(으)로 바뀌었습니다 ***`);
  };
  // 플레이어가 치는 동안 같이 켜지고 꺼진다. 소리 없음.
  /** 명령어면 처리하고 true. 누른 명령과 친 명령이 같은 길을 탄다. */
  const command = (t: string): boolean => {
    if (NOTEBOX_COMMANDS.has(t)) {
      setNoteBox(true);
      return true;
    }
    if (HELP_COMMANDS.has(t)) {
      setHelp(true);
      return true;
    }
    if (SERVER_COMMANDS.has(t)) {
      // 보여 줄 줄은 서버 이벤트가 대화 줄로 넣는다. 아무것도 안 오면 그렇다고만 알린다
      const sid = state.session?.session_id ?? "";
      void act({ type: "command", command: t }).then((res) => {
        if (!res) return;
        const lines = res.events.flatMap((e) => ("step" in e && e.step === "text_insert" ? [e.text] : []));
        if (lines.length) savedLines.set(`${sid}${t}`, lines);
        else if (!res.events.length) setNotice(savedLines.get(`${sid}${t}`)?.join("\n") ?? NOTHING_SAVED);
      });
      return true;
    }
    const to = ROOM_COMMANDS[t.toLowerCase()];
    if (!to) return false;
    void move(to);
    return true;
  };
  const unread = state.notes.filter((x) => !x.read).length;
  if (noteBox) return <NoteBox onExit={() => setNoteBox(false)} />;
  const typers = state.mirror && typingNow && !state.typing.includes(state.mirror) ? [...state.typing, state.mirror] : state.typing;
  return (
    <div className="cr-play">
      <div className="hi">
        {`[대화방 3] 새벽 수다방 (${room?.displayed_count ?? 0}명)`}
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
              {h.input === "/쪽지" && unread > 0 ? `${h.label} (새 ${unread})` : h.label}
            </Pick>
          </span>
        ))}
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
        {whisperHelp && <div className="sys">귓속말 : /w 대화명 할 말</div>}
        {notice && <div className="sys">{notice}</div>}
      </ScrollPane>
      {typers.length > 0 && <div className="dim">{`${typers.join(", ")}님이 입력 중…`}</div>}
      <Prompt
        history
        prefill={state.stage.prefill}
        fx={timing.fx}
        onBack={() => command("/q")}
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
