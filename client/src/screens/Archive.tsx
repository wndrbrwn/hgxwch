// 자료실. 파일을 고르면 종류에 맞는 명령(재생·거꾸로·확대·미리듣기)을 MediaAction으로 보낸다.
// 돌아온 글줄만 보여 준다. 소리·그림 에셋은 사람이 만든 것만 쓴다 (여기서는 글과 잡음 줄뿐).
import { useState } from "react";
import type { GameAction } from "../api/types";
import { useGame } from "../game/GameProvider";
import { Prompt } from "./Prompt";
import { ServerLog } from "./ServerLog";

type Verb = "play" | "reverse_play" | "zoom" | "preview" | "play_video";
// 대상 id는 content/acts/act3.yaml(런던.wav, 사진)과 truth.yaml(동생 방 영상)을 따른 임시 이름이다.
export const FILES: { id: string; name: string; verbs: Partial<Record<string, Verb>> }[] = [
  { id: "london_wav", name: "런던.wav", verbs: { "1": "preview", "2": "play", "3": "reverse_play" } },
  { id: "photo", name: "사진.jpg", verbs: { "1": "preview", "2": "zoom" } },
  { id: "room_video", name: "동생방.avi", verbs: { "1": "preview", "2": "play_video" } },
];
const VERB_LABEL: Record<Verb, string> = { preview: "미리듣기", play: "재생", reverse_play: "거꾸로", zoom: "확대", play_video: "재생" };

export function toMedia(fileNo: string, cmd: string): GameAction | null {
  const f = FILES[Number(fileNo) - 1];
  const action = f?.verbs[cmd];
  return f && action ? ({ type: "media", action, target: f.id } as GameAction) : null;
}

export function Archive() {
  const { state, act, move } = useGame();
  const [sel, setSel] = useState<string | null>(null);
  const [logs, setLogs] = useState(false);
  // 서버 로그는 3막부터 (shared ViewServerLogsAction). 파일 번호 다음 번호로 둔다.
  const logNo = (state.session?.act ?? 0) >= 3 ? String(FILES.length + 1) : null;
  const f = sel ? FILES[Number(sel) - 1] : null;
  if (logs) return <ServerLog onExit={() => setLogs(false)} />;
  return (
    <div>
      <div className="hi">자료실</div>
      {!f
        ? [
            ...FILES.map((x, i) => <div key={x.id}>{`${i + 1}. ${x.name}`}</div>),
            logNo && <div key="logs">{`${logNo}. 누리넷 서버 로그`}</div>,
          ]
        : [
            <div key="n">{f.name}</div>,
            ...Object.entries(f.verbs).map(([k, v]) => <div key={k}>{`${k}. ${VERB_LABEL[v as Verb]}`}</div>),
          ]}
      {f && state.log.slice(-6).map((l, i) => <div key={i}>{"text" in l ? l.text : ""}</div>)}
      <div className="dim">0 또는 /나가기 : 이전 화면</div>
      <Prompt
        onSubmit={(t) => {
          if (t === "0" || t === "/나가기") {
            if (sel) return setSel(null);
            return void move("club");
          }
          if (!sel && t === logNo) return setLogs(true);
          if (!sel) return void (FILES[Number(t) - 1] && setSel(t));
          const a = toMedia(sel, t);
          if (a) void act(a);
        }}
      />
    </div>
  );
}
