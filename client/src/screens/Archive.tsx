// 자료실. 파일을 고르면 종류에 맞는 명령(재생·거꾸로·확대·미리듣기)을 MediaAction으로 보낸다.
// 돌아온 글줄만 보여 준다. 소리·그림 에셋은 사람이 만든 것만 쓴다 (여기서는 글과 잡음 줄뿐).
import * as T from "../text/archive";
import { DAWN_TITLE, LEAVE_HINT, NO_SUCH_NUMBER, SERVER_LOG_TITLE } from "../text/lists";
import { isExit } from "../text/commands";
import { presenceOf } from "../text/serverLines";
import { useEffect, useRef, useState } from "react";
import { bgmClock } from "../fx/bgm";
import { MOD_PREVIEW_SEC, playModCue, playSfx } from "../fx/sound";
import type { GameAction } from "../api/types";
import { BYTES_PER_SEC, downloadState, FILE_BYTES, listMark, progressLine, startDownload, syncDownloadSession } from "../game/downloads";
import { useGame } from "../game/GameProvider";
import { useGoHome } from "../game/goHome";
import { TEXT_FILES, type TextFile } from "../game/textFiles";
import { HR } from "./hr";
import { padCells } from "../text/cells";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";
import { openPhoto, Photo, type PhotoView } from "./Photo";
import { RoomScene } from "../fx/RoomScene";
import { VhsFrame } from "../fx/VhsFrame";
import { TapeView } from "./RoomVhs";
import { ServerLog } from "./ServerLog";
import { VoicemailTape } from "./VoicemailTape";
import type { LogLine } from "../game/state";

/** 자료실 파일 화면에 보일 줄: 동작 결과(시스템 줄, 끼워 넣은 글, 독백). 방 대사·입장·퇴장은 뺀다 */
export const isFileLine = (l: LogLine): boolean =>
  (l.kind === "system" || l.kind === "insert" || l.kind === "aside") && !presenceOf(l.text);
import { DAWN_AREA, DawnArchive } from "./DawnArchive";

// download는 서버에 보내지 않는 연출 (game/downloads.ts)
type Verb = "play" | "reverse_play" | "zoom" | "preview" | "play_video" | "download";
type Cmd = { action: Verb; region?: string; label: string };
// 대상 id와 region은 content/acts의 player_action 조건(target, region)을 그대로 따른다.
export const FILES: { id: string; name: string; fromAct?: number; voicemail?: boolean; verbs: Record<string, Cmd> }[] = [
  {
    // 브릿팝이 삐삐 음성사서함에서 받아 올린 메시지 (act2 ev_london_wav). 사서함 안내처럼 보여 준다
    id: "wav_london",
    name: T.FILE_NAME.wav_london,
    voicemail: true,
    verbs: {
      "1": { action: "preview", label: T.VERB.listen },
      "2": { action: "play", label: T.VERB.play },
      "3": { action: "reverse_play", label: T.VERB.reverse },
      "4": { action: "download", label: T.VERB.download },
    },
  },
  {
    id: "photo_a3",
    name: T.FILE_NAME.photo_a3,
    verbs: {
      "1": { action: "preview", label: T.VERB.view },
      "2": { action: "zoom", label: T.VERB.zoom },
      "3": { action: "zoom", region: "background", label: T.VERB.zoomBack },
      "4": { action: "download", label: T.VERB.download },
    },
  },
  {
    id: "vhs_room",
    name: T.FILE_NAME.vhs_room,
    verbs: { "1": { action: "preview", label: T.VERB.previewVideo }, "2": { action: "play_video", label: T.VERB.play }, "3": { action: "download", label: T.VERB.download } },
  },
  // 내려받기는 98%에서 끊긴다 (act3 ev_mod_preview). 끝까지 들을 수 있는 건 미리듣기뿐
  { id: "mod222", name: T.FILE_NAME.mod222, fromAct: 3, verbs: { "1": { action: "preview", label: T.VERB.listen }, "2": { action: "download", label: T.VERB.download } } },
];

/** 목록 한 줄: 이름 40칸, 종류 12칸, 크기 10칸, 받는 데 걸리는 시간 */
export const fileRow = (name: string, kind: string, size: string, time: string) => ` ${padCells(name, 40)}${padCells(kind, 12)}${size.padStart(8)}  ${time}`;
const sizeText = (id: string) => `${Math.round((FILE_BYTES[id] ?? 0) / 1024).toLocaleString("en-US")}K`;
const eta = (id: string) => {
  const s = Math.ceil((FILE_BYTES[id] ?? 0) / BYTES_PER_SEC);
  return s < 60 ? T.seconds(s) : T.minutes(Math.round(s / 60));
};

const BAR = 30;
/** 222.MOD 미리듣기가 흐르는 동안의 줄. 끝나면 사라진다 */
function ModPreview({ name }: { name: string }) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    const from = performance.now();
    const id = setInterval(() => setSec((performance.now() - from) / 1000), 500);
    return () => clearInterval(id);
  }, []);
  if (sec >= MOD_PREVIEW_SEC) return null;
  const full = Math.floor((sec / MOD_PREVIEW_SEC) * BAR);
  return <div role="status">{T.playingRow(name, bgmClock(sec), bgmClock(MOD_PREVIEW_SEC), "█".repeat(full) + "░".repeat(BAR - full))}</div>;
}

/** 지금 막에서 보이는 파일 목록 */
export function visibleFiles(act: number, areas?: readonly string[]) {
  return FILES.filter((f) => (f.fromAct ?? 0) <= act && (!areas || (POSTED[f.id]?.some((a) => areas.includes(a)) ?? true)));
}
/** 회원이 올린 뒤에야 목록에 생기는 파일 → 그때 열리는 영역 (content/acts unlock_area). 올리기 전에는 보이지 않는다 */
export const POSTED: Readonly<Record<string, readonly string[]>> = {
  wav_london: ["wav_london"],
  photo_a3: ["photo_a2", "photo_a3"],
  vhs_room: ["homepage_galaxy"],
};

export function toMedia(files: typeof FILES, fileNo: string, cmd: string): GameAction | null {
  const f = files[Number(fileNo) - 1];
  const c = f?.verbs[cmd];
  if (!f || !c || c.action === "download") return null;
  return { type: "media", action: c.action, target: f.id, ...(c.region ? { region: c.region } : {}) } as GameAction;
}

export function Archive() {
  const { state, act, move, timing } = useGame();
  // 연 파일의 id. 번호로 기억하면 그사이 다른 파일이 올라올 때 보던 파일이 바뀐다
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
  // 동생방.avi: 재생은 서버가 정한 길이로 튼다. 미리보기는 첫 장면에서 멈춰 있다
  const [video, setVideo] = useState<"still" | "play" | null>(null);
  // 222.MOD 미리듣기를 누른 횟수 (다시 누르면 처음부터)
  const [mod, setMod] = useState(0);
  // 사진.jpg: 서버가 받은 뒤 열린 사진을 보인다 (보기 = 전체, 확대·뒤쪽 확대 = 그 부분)
  const [photo, setPhoto] = useState<{ id: string; view: PhotoView } | null>(null);
  // 서버 로그는 3막부터 (shared ViewServerLogsAction). 파일 번호 다음 번호로 둔다.
  const actNo = state.session?.act ?? 0;
  const files = visibleFiles(actNo, state.session?.unlocked_areas ?? []);
  const logNo = actNo >= 3 ? String(files.length + 1) : null;
  // 새벽세시 자료실: 주소를 알게 된 뒤에만 (서버 unlocked_areas). 서버 로그 다음 번호
  const [dawn, setDawn] = useState(false);
  const dawnNo = state.session?.unlocked_areas.includes(DAWN_AREA) ? String(files.length + (logNo ? 2 : 1)) : null;
  // 글 파일은 그 뒤 번호. 서버에 묻지 않는다
  const firstText = files.length + (logNo ? 1 : 0) + (dawnNo ? 1 : 0) + 1;
  const [doc, setDoc] = useState<TextFile | null>(null);
  const at = files.findIndex((x) => x.id === sel);
  const f = files[at] ?? null;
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
  const [note, setNote] = useState<string | null>(null);
  const go = useGoHome(setNote);
  const submit = (t: string) => {
    setNote(null);
    if (isExit(t)) {
      setTape(null);
      setPhoto(null);
      setVideo(null);
      setMod(0);
      stopClip.current?.(0.5);
      stopClip.current = null;
      if (doc) return setDoc(null);
      if (sel) return setSel(null);
      return void move("club");
    }
    if (doc) return setNote(NO_SUCH_NUMBER); // 읽는 중인 글 파일에는 고를 번호가 없다
    if (!sel && t === logNo) return setLogs(true);
    if (!sel && t === dawnNo) return setDawn(true);
    const picked = !sel ? TEXT_FILES[Number(t) - firstText] : undefined;
    if (picked) return setDoc(picked);
    if (!sel) {
      const file = files[Number(t) - 1];
      if (!file) return setNote(NO_SUCH_NUMBER);
      setBefore(new Set(state.log));
      return setSel(file.id);
    }
    const verb = f?.verbs[t]?.action;
    if (verb === "download" && f) {
      const d = downloadState(f.id);
      if (d && !d.done && !d.failed) return;
      startDownload(f.id);
      return setTick((n) => n + 1);
    }
    const a = toMedia(files, String(at + 1), t);
    if (!a) return setNote(NO_SUCH_NUMBER);
    if (f?.voicemail && (verb === "play" || verb === "reverse_play")) {
      setTape((p) => ({ mode: verb, run: (p?.run ?? 0) + 1 }));
      clip({ reverse: verb === "reverse_play" });
    } else if (f?.voicemail && verb === "preview") clip({ duration: 3 });
    if (f?.id === "vhs_room") setVideo(verb === "play_video" ? "play" : "still");
    const pid = f?.id === "photo_a3" ? openPhoto(state.session?.unlocked_areas) : null;
    const view: PhotoView = a.type === "media" && a.region === "background" ? "background" : verb === "zoom" ? "zoom" : "full";
    void act(a).then((res) => {
      if (pid && res?.accepted) setPhoto({ id: pid, view });
      if (res && f?.id === "mod222" && verb === "preview") setMod((n) => n + 1);
      // 미리듣기는 언제 눌러도 들린다. 서버 연출(play_audio)은 한 번뿐이라, 오지 않았으면 여기서 튼다
      if (res && f?.id === "mod222" && verb === "preview" && !res.events.some((e) => "step" in e && e.step === "play_audio")) playModCue({ sec: MOD_PREVIEW_SEC });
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
      <div className="hi">{f ? T.TITLE : T.LIST_TITLE}</div>
      {doc && <div className="dim">{T.uploadedBy(doc.name, doc.by)}</div>}
      {doc ? null : !f
        ? [
            <div key="head" className="dim">{fileRow(T.COLUMNS.name, T.COLUMNS.kind, T.COLUMNS.size, T.COLUMNS.time)}</div>,
            <div key="hr">{HR}</div>,
            ...files.map((x, i) => row(String(i + 1), fileRow(`${i + 1}. ${x.name}${listMark(downloadState(x.id))}`, T.KIND[x.id] ?? "", sizeText(x.id), eta(x.id)))),
            logNo && row(logNo, fileRow(`${logNo}. ${SERVER_LOG_TITLE}`, T.READ_ONLY, "", "")),
            dawnNo && row(dawnNo, fileRow(`${dawnNo}. ${DAWN_TITLE}`, T.NEEDS_PASSWORD, "", "")),
            ...TEXT_FILES.map((x, i) => row(String(firstText + i), fileRow(`${firstText + i}. ${x.name}`, T.TEXT_KIND, "1K", T.seconds(1)))),
            <div key="hr2">{HR}</div>,
          ]
        : [
            <div key="n">{f.name}</div>,
            ...(f.voicemail
              ? [
                  <div key="vm" className="vm-head">
                    {T.VOICEMAIL[0]}
                    <br />
                    {T.VOICEMAIL[1]}
                  </div>,
                ]
              : []),
            ...Object.entries(f.verbs).map(([k, v]) => row(k, f.voicemail ? T.voicemailKey(k, v.label) : `${k}. ${v.label}`)),
          ]}
      {doc && (
        <div className="lt-paper doc" role="document" aria-label={doc.name}>
          {doc.lines.map((l, i) => (
            <div key={i}>{l || " "}</div>
          ))}
        </div>
      )}
      {f && dl && (
        <div>
          <div className="dim">{T.receiving(f.name)}</div>
          <div>{progressLine(dl)}</div>
          {dl.failed && <div className="sys">NO CARRIER</div>}
        </div>
      )}
      {f?.id === "photo_a3" && photo && <Photo key={`${photo.id}-${photo.view}`} id={photo.id} view={photo.view} />}
      {f?.id === "vhs_room" && video && (
        <div className="ar-video">
          {video === "play" && state.stage.roomTape ? (
            <TapeView key={state.stage.roomTape.n} tape={state.stage.roomTape} />
          ) : (
            <VhsFrame scene={video === "still" ? <RoomScene camera="center" progress={0} doorLight={false} /> : undefined}>❚❚ STILL</VhsFrame>
          )}
        </div>
      )}
      {f?.id === "mod222" && mod > 0 && <ModPreview key={mod} name={f.name} />}
      {f?.voicemail && (
        <VoicemailTape
          mode={tape?.mode ?? null}
          run={tape?.run ?? 0}
          fx={timing.fx}
          // 손으로 끝까지 되감아 들은 것도 거꾸로 재생이다. 무엇을 알게 되는지는 서버가 정한다
          onRewound={() => void act({ type: "media", action: "reverse_play", target: f.id })}
        />
      )}
      {f && fileLines.map((l, i) => <div key={i}>{"text" in l ? l.text : ""}</div>)}
      <div className="dim">
        <Pick input="0" onPick={submit}>
          {LEAVE_HINT}
        </Pick>
      </div>
      {note && <div className="sys">{note}</div>}
      <Prompt label={go.label} onSubmit={(t) => void (go.take(t) || submit(t))} onBack={go.asking ? go.cancel : () => submit("0")} />
    </div>
  );
}
