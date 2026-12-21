// 자료실. 파일을 고르면 종류에 맞는 명령(재생·거꾸로·확대·미리듣기)을 MediaAction으로 보낸다.
// 돌아온 글줄만 보여 준다. 소리·그림 에셋은 사람이 만든 것만 쓴다 (여기서는 글과 잡음 줄뿐).
import { useState } from "react";
import type { GameAction } from "../api/types";
import { useGame } from "../game/GameProvider";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";
import { ServerLog } from "./ServerLog";

type Verb = "play" | "reverse_play" | "zoom" | "preview" | "play_video";
type Cmd = { action: Verb; region?: string; label: string };
// 대상 id와 region은 content/acts의 player_action 조건(target, region)을 그대로 따른다.
export const FILES: { id: string; name: string; fromAct?: number; verbs: Record<string, Cmd> }[] = [
  {
    id: "wav_london",
    name: "런던.wav",
    verbs: { "1": { action: "preview", label: "미리듣기" }, "2": { action: "play", label: "재생" }, "3": { action: "reverse_play", label: "거꾸로" } },
  },
  {
    id: "photo_a3",
    name: "사진.jpg",
    verbs: { "1": { action: "preview", label: "보기" }, "2": { action: "zoom", label: "확대" }, "3": { action: "zoom", region: "background", label: "뒤쪽 확대" } },
  },
  { id: "vhs_room", name: "동생방.avi", verbs: { "1": { action: "preview", label: "미리보기" }, "2": { action: "play_video", label: "재생" } } },
  // 내려받기는 98%에서 끊긴다 (act3 ev_mod_preview). 미리듣기만 둔다.
  { id: "mod222", name: "222.MOD", fromAct: 3, verbs: { "1": { action: "preview", label: "미리듣기" } } },
];

/** 지금 막에서 보이는 파일 목록 */
export function visibleFiles(act: number) {
  return FILES.filter((f) => (f.fromAct ?? 0) <= act);
}

export function toMedia(files: typeof FILES, fileNo: string, cmd: string): GameAction | null {
  const f = files[Number(fileNo) - 1];
  const c = f?.verbs[cmd];
  if (!f || !c) return null;
  return { type: "media", action: c.action, target: f.id, ...(c.region ? { region: c.region } : {}) } as GameAction;
}

export function Archive() {
  const { state, act, move } = useGame();
  const [sel, setSel] = useState<string | null>(null);
  const [logs, setLogs] = useState(false);
  // 서버 로그는 3막부터 (shared ViewServerLogsAction). 파일 번호 다음 번호로 둔다.
  const actNo = state.session?.act ?? 0;
  const files = visibleFiles(actNo);
  const logNo = actNo >= 3 ? String(files.length + 1) : null;
  const f = sel ? files[Number(sel) - 1] : null;
  const submit = (t: string) => {
    if (t === "0" || t === "/나가기") {
      if (sel) return setSel(null);
      return void move("club");
    }
    if (!sel && t === logNo) return setLogs(true);
    if (!sel) return void (files[Number(t) - 1] && setSel(t));
    const a = toMedia(files, sel, t);
    if (a) void act(a);
  };
  const row = (input: string, text: string) => (
    <Pick key={input} block input={input} onPick={submit}>
      {text}
    </Pick>
  );
  if (logs) return <ServerLog onExit={() => setLogs(false)} />;
  return (
    <div>
      <div className="hi">자료실</div>
      {!f
        ? [
            ...files.map((x, i) => row(String(i + 1), `${i + 1}. ${x.name}`)),
            logNo && row(logNo, `${logNo}. 누리넷 서버 로그`),
          ]
        : [
            <div key="n">{f.name}</div>,
            ...Object.entries(f.verbs).map(([k, v]) => row(k, `${k}. ${v.label}`)),
          ]}
      {f && state.log.slice(-6).map((l, i) => <div key={i}>{"text" in l ? l.text : ""}</div>)}
      <div className="dim">
        <Pick input="0" onPick={submit}>
          0 또는 /나가기 : 이전 화면
        </Pick>
      </div>
      <Prompt onSubmit={submit} />
    </div>
  );
}
