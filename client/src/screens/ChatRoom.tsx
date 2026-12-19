// 대화방. 일반 입력은 대화로 보내고, 일부 명령어는 화면 이동으로 바꾼다.
import { useEffect, useRef, useState } from "react";
import type { Screen } from "../api/types";
import { InputTracer } from "../game/inputTrace";
import { useGame } from "../game/GameProvider";
import type { LogLine } from "../game/state";
import { useTypewriter } from "../fx/useTypewriter";
import { Prompt } from "./Prompt";

/** 화면 이동 명령어. 나머지 명령어(/정보 등)는 1단계에서 CommandAction으로 보낸다. */
export const ROOM_COMMANDS: Record<string, Screen> = {
  "/나가기": "club",
  "/편지": "letter",
  "/규칙": "rule_note",
};

function NpcLine({ line }: { line: Extract<LogLine, { kind: "npc" }> }) {
  const { timing } = useGame();
  const body = useTypewriter(line.text, timing.typeCps);
  return <div>{`${line.stamp ? `${line.stamp} ` : ""}[${line.handle}] ${body}`}</div>;
}

export function Line({ line }: { line: LogLine }) {
  switch (line.kind) {
    case "system":
      return <div className="sys">{line.text}</div>;
    case "aside":
      return <div className="dim">{line.text}</div>;
    case "me":
      return <div className="hi">{`[${line.handle}] ${line.text}`}</div>;
    case "npc":
      return <NpcLine line={line} />;
  }
}

export function ChatRoom() {
  const { state, move, say, trace } = useGame();
  const tracer = useRef<InputTracer | null>(null);
  useEffect(() => {
    tracer.current = new InputTracer(trace, Date.now());
    return () => {
      tracer.current = null;
    };
  }, [trace]);
  const room = state.session?.room;
  const [typingNow, setTypingNow] = useState(false);
  // 플레이어가 치는 동안 같이 켜지고 꺼진다. 소리 없음.
  const typers = state.mirror && typingNow && !state.typing.includes(state.mirror) ? [...state.typing, state.mirror] : state.typing;
  return (
    <div>
      <div className="hi">
        {`[대화방 3] 새벽 수다방 (${room?.displayed_count ?? 0}명)`}
      </div>
      <div className="dim">{room?.members.join("  ") ?? ""}</div>
      <div>{"─".repeat(60)}</div>
      <div role="log">
        {state.log.map((l, i) => (
          <Line key={l.kind === "npc" ? l.id : `${l.kind}-${i}`} line={l} />
        ))}
      </div>
      {typers.length > 0 && <div className="dim">{`${typers.join(", ")}님이 입력 중…`}</div>}
      <Prompt
        onChange={(t) => {
          setTypingNow(t.length > 0);
          tracer.current?.change(t, Date.now());
        }}
        onSubmit={(t) => {
          tracer.current?.send(Date.now());
          const to = ROOM_COMMANDS[t];
          if (to) void move(to);
          else void say(t);
        }}
      />
    </div>
  );
}
