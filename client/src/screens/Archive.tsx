// 자료실. 파일을 고르면 종류에 맞는 명령(재생·거꾸로·확대·미리듣기)을 MediaAction으로 보낸다.
// 돌아온 글줄만 보여 준다. 소리·그림 에셋은 사람이 만든 것만 쓴다 (여기서는 글과 잡음 줄뿐).
import { useEffect, useRef, useState } from "react";
import { playSfx } from "../fx/sound";
import type { GameAction } from "../api/types";
import { downloadState, listMark, progressLine, startDownload, syncDownloadSession } from "../game/downloads";
import { useGame } from "../game/GameProvider";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";
import { openPhoto, Photo, type PhotoView } from "./Photo";
import { ServerLog } from "./ServerLog";
import { VoicemailTape } from "./VoicemailTape";
import type { LogLine } from "../game/state";

const PRESENCE = /님이 (입장|퇴장)하셨습니다/;
/** 자료실 파일 화면에 보일 줄: 동작 결과(시스템 줄, 끼워 넣은 글, 독백). 방 대사·입장·퇴장은 뺀다 */
export const isFileLine = (l: LogLine): boolean =>
  (l.kind === "system" || l.kind === "insert" || l.kind === "aside") && !PRESENCE.test(l.text);
import { DAWN_AREA, DawnArchive } from "./DawnArchive";

// download는 서버에 보내지 않는 연출 (game/downloads.ts)
type Verb = "play" | "reverse_play" | "zoom" | "preview" | "play_video" | "download";
type Cmd = { action: Verb; region?: string; label: string };
// 대상 id와 region은 content/acts의 player_action 조건(target, region)을 그대로 따른다.
export const FILES: { id: string; name: string; fromAct?: number; voicemail?: boolean; verbs: Record<string, Cmd> }[] = [
  {
    // 브릿팝이 삐삐 음성사서함에서 받아 올린 메시지 (act2 ev_london_wav). 사서함 안내처럼 보여 준다
    id: "wav_london",
    name: "런던.wav",
    voicemail: true,
    verbs: {
      "1": { action: "preview", label: "미리듣기" },
      "2": { action: "play", label: "재생" },
      "3": { action: "reverse_play", label: "거꾸로" },
      "4": { action: "download", label: "다운로드" },
    },
  },
  {
    id: "photo_a3",
    name: "사진.jpg",
    verbs: {
      "1": { action: "preview", label: "보기" },
      "2": { action: "zoom", label: "확대" },
      "3": { action: "zoom", region: "background", label: "뒤쪽 확대" },
      "4": { action: "download", label: "다운로드" },
    },
  },
  {
    id: "vhs_room",
    name: "동생방.avi",
    verbs: { "1": { action: "preview", label: "미리보기" }, "2": { action: "play_video", label: "재생" }, "3": { action: "download", label: "다운로드" } },
  },
  // 내려받기는 98%에서 끊긴다 (act3 ev_mod_preview). 끝까지 들을 수 있는 건 미리듣기뿐
  { id: "mod222", name: "222.MOD", fromAct: 3, verbs: { "1": { action: "preview", label: "미리듣기" }, "2": { action: "download", label: "다운로드" } } },
];

/** 지금 막에서 보이는 파일 목록 */
export function visibleFiles(act: number) {
  return FILES.filter((f) => (f.fromAct ?? 0) <= act);
}

export function toMedia(files: typeof FILES, fileNo: string, cmd: string): GameAction | null {
  const f = files[Number(fileNo) - 1];
  const c = f?.verbs[cmd];
  if (!f || !c || c.action === "download") return null;
  return { type: "media", action: c.action, target: f.id, ...(c.region ? { region: c.region } : {}) } as GameAction;
}

export function Archive() {
  const { state, act, move, timing } = useGame();
  const [sel, setSel] = useState<string | null>(null);
  const [tape, setTape] = useState<{ mode: "play" | "reverse_play"; run: number } | null>(null);
  // 지금 울리는 사서함 메시지. 다시 누르거나 나가면 천천히 끈다
  const stopClip = useRef<((fadeSec?: number) => void) | null>(null);
  const clip = (opts: { reverse?: boolean; duration?: number }) => {
    stopClip.current?.(0.3);
    stopClip.current = playSfx("london", opts);
  };
  useEffect(() => () => stopClip.current?.(0.5), []);
  const [logs, setLogs] = useState(false);
  // 사진.jpg: 서버가 받은 뒤 열린 사진을 보인다 (보기 = 전체, 확대·뒤쪽 확대 = 그 부분)
  const [photo, setPhoto] = useState<{ id: string; view: PhotoView } | null>(null);
  // 서버 로그는 3막부터 (shared ViewServerLogsAction). 파일 번호 다음 번호로 둔다.
  const actNo = state.session?.act ?? 0;
  const files = visibleFiles(actNo);
  const logNo = actNo >= 3 ? String(files.length + 1) : null;
  // 새벽세시 자료실: 주소를 알게 된 뒤에만 (서버 unlocked_areas). 서버 로그 다음 번호
  const [dawn, setDawn] = useState(false);
  const dawnNo = state.session?.unlocked_areas.includes(DAWN_AREA) ? String(files.length + (logNo ? 2 : 1)) : null;
  const f = sel ? files[Number(sel) - 1] : null;
  // 파일을 연 뒤에 들어온 줄만 보여 준다. 그 전 로그와 대화방 소식(입장·퇴장, 방 대사)은 이 화면 것이 아니다
  const [before, setBefore] = useState<ReadonlySet<object>>(() => new Set());
  const fileLines = state.log.filter((l) => !before.has(l) && isFileLine(l)).slice(-6);
  syncDownloadSession(state.session?.session_id);
  // 받는 중인 파일이 있으면 1초마다 다시 그린다 (진행은 시작 시각에서 계산)
  const [, setTick] = useState(0);
  const receiving = files.some((x) => {
    const d = downloadState(x.id);
    return d !== null && !d.done && !d.failed;
  });
  useEffect(() => {
    if (!receiving) return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [receiving]);
  const dl = f ? downloadState(f.id) : null;
  const submit = (t: string) => {
    if (t === "0" || t === "/나가기") {
      setTape(null);
      setPhoto(null);
      stopClip.current?.(0.5);
      stopClip.current = null;
      if (sel) return setSel(null);
      return void move("club");
    }
    if (!sel && t === logNo) return setLogs(true);
    if (!sel && t === dawnNo) return setDawn(true);
    if (!sel) {
      if (!files[Number(t) - 1]) return;
      setBefore(new Set(state.log));
      return setSel(t);
    }
    const verb = files[Number(sel) - 1]?.verbs[t]?.action;
    if (verb === "download" && f) {
      const d = downloadState(f.id);
      if (d && !d.done && !d.failed) return;
      startDownload(f.id);
      return setTick((n) => n + 1);
    }
    const a = toMedia(files, sel, t);
    if (!a) return;
    if (f?.voicemail && (verb === "play" || verb === "reverse_play")) {
      setTape((p) => ({ mode: verb, run: (p?.run ?? 0) + 1 }));
      clip({ reverse: verb === "reverse_play" });
    } else if (f?.voicemail && verb === "preview") clip({ duration: 3 });
    const pid = f?.id === "photo_a3" ? openPhoto(state.session?.unlocked_areas) : null;
    const view: PhotoView = a.type === "media" && a.region === "background" ? "background" : verb === "zoom" ? "zoom" : "full";
    void act(a).then((res) => {
      if (pid && res?.accepted) setPhoto({ id: pid, view });
    });
  };
  const row = (input: string, text: string) => (
    <Pick key={input} block input={input} onPick={submit}>
      {text}
    </Pick>
  );
  if (logs) return <ServerLog onExit={() => setLogs(false)} />;
  if (dawn) return <DawnArchive onExit={() => setDawn(false)} />;
  return (
    <div>
      <div className="hi">자료실</div>
      {!f
        ? [
            ...files.map((x, i) => row(String(i + 1), `${i + 1}. ${x.name}${listMark(downloadState(x.id))}`)),
            logNo && row(logNo, `${logNo}. 누리넷 서버 로그`),
            dawnNo && row(dawnNo, `${dawnNo}. 새벽세시 자료실`),
          ]
        : [
            <div key="n">{f.name}</div>,
            ...(f.voicemail
              ? [
                  <div key="vm" className="vm-head">
                    [ 음성사서함 ] 저장된 메시지 1건
                    <br />
                    원하시는 번호를 누르세요.
                  </div>,
                ]
              : []),
            ...Object.entries(f.verbs).map(([k, v]) => row(k, f.voicemail ? `${k}번 : ${v.label}` : `${k}. ${v.label}`)),
          ]}
      {f && dl && (
        <div>
          <div className="dim">{`ZMODEM 받는 중 : ${f.name}`}</div>
          <div>{progressLine(dl)}</div>
          {dl.failed && <div className="sys">NO CARRIER</div>}
        </div>
      )}
      {f && photo && <Photo key={`${photo.id}-${photo.view}`} id={photo.id} view={photo.view} />}
      {f?.voicemail && tape && <VoicemailTape mode={tape.mode} run={tape.run} fx={timing.fx} />}
      {f && fileLines.map((l, i) => <div key={i}>{"text" in l ? l.text : ""}</div>)}
      <div className="dim">
        <Pick input="0" onPick={submit}>
          0 또는 /나가기 : 이전 화면
        </Pick>
      </div>
      <Prompt onSubmit={submit} onBack={() => submit("0")} />
    </div>
  );
}
