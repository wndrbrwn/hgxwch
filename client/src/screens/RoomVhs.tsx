// 방 VHS 뷰어. vhs/ 이미지 틀 위에 데크 표시를 얹고, 서버가 돌려준 글줄은 틀 아래에 보여 준다.
// 재생·거꾸로·확대는 서버에 MediaAction으로 보내고, 돌아온 이벤트의 글줄을 그대로 보여 준다.
import { NO_SUCH_NUMBER } from "../text/lists";
import * as T from "../text/tape";
import { isExit } from "../text/commands";
import { isHungUp, presenceOf } from "../text/serverLines";
import { useEffect, useState } from "react";
import { ScrollPane } from "../fx/Monitor";
import { RoomScene } from "../fx/RoomScene";
import { VhsFrame } from "../fx/VhsFrame";
import { useGame } from "../game/GameProvider";
import type { LogLine, Stage } from "../game/state";
import type { GameAction } from "../api/types";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";

/** 영상 아래에 보일 줄. 접속을 끊은 뒤의 것만, 대화방 사람들의 말과 입장·퇴장은 빼고 */
export function tapeLines(log: readonly LogLine[]): LogLine[] {
  const cut = log.map((l) => l.kind === "system" && isHungUp(l.text)).lastIndexOf(true);
  return log.slice(Math.max(0, cut)).filter((l) => l.kind !== "npc" && l.kind !== "me" && l.kind !== "note" && !(l.kind === "system" && presenceOf(l.text)));
}

// 대상 id는 content/acts의 play_video 조건(target: vhs_room, 동생 방 영상)을 따른다.
export const VHS_TARGET = "vhs_room";


/** 입력을 MediaAction으로 바꾼다. 모르는 입력은 null. */
export function parseVhsInput(t: string): GameAction | null {
  const map: Record<string, "play_video" | "reverse_play" | "zoom"> = {
    "1": "play_video",
    "2": "reverse_play",
    "3": "zoom",
  };
  const action = map[t.trim()];
  return action ? ({ type: "media", action, target: VHS_TARGET } as GameAction) : null;
}

/** 데크 카운터 0:00:00 */
export const tapeCounter = (sec: number) => `0:${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;

/** 문틈 빛은 마지막 2초와 멈춘 마지막 장면에만 보인다 (act3 ev_room_video_door: 마지막 프레임) */
export const LIGHT_LAST_SEC = 2;

/** 마지막으로 누른 버튼 → 데크 표시. 거꾸로 틀면 트래킹이 어긋난 화면을 쓴다. */
export const DECK_OSD: Record<string, string> = { "1": "▶ PLAY", "2": "◀ REV", "3": "ZOOM" };

/**
 * 방 VHS 화면 구석 소품. 평소엔 글자가 뭉개져 읽히지 않고, 서버 room_vhs_focus가 오면 다음에 이 화면을 볼 때
 * 잠깐(FOCUS_MS) 초점이 맞아 글자가 읽힌다 (act3 ev_mod_preview: '쌤 곡' 카세트). 흐림 필터 대신 글자를 가린다.
 */
export const FOCUS_LABELS: Record<string, { blurred: string; sharp: string }> = {
  cassette_label: { blurred: "‥ ‥", sharp: T.CASSETTE_LABEL },
};
export const FOCUS_MS = 4000;
export const CASSETTE_IMG = "/assets/props/cassette.png";
export const CASSETTE_FOCUS_IMG = "/assets/props/cassette_focus.png";
// 이미 보여 준 초점 연출 (화면을 다시 열어도 한 번만). 번호는 밤마다 1부터 다시 세므로 연출 자체를 기억한다
const focusSeen = new WeakSet<object>();

function Cassette() {
  const { state } = useGame();
  const f = state.stage.focus;
  const [sharp, setSharp] = useState(false);
  useEffect(() => {
    if (!f || focusSeen.has(f) || !FOCUS_LABELS[f.target]) return;
    setSharp(true);
    const t = setTimeout(() => {
      focusSeen.add(f);
      setSharp(false);
    }, FOCUS_MS);
    return () => clearTimeout(t);
  }, [f]);
  const label = FOCUS_LABELS.cassette_label!;
  // 소품 그림(scripts/gen_props.mjs): 평소엔 낙서 라벨, 초점이 맞으면 손글씨 라벨 그림. 그림이 없으면 글자 그림으로
  const [missing, setMissing] = useState(false);
  const text = sharp ? label.sharp : label.blurred;
  return (
    <div className="rv-cassette" aria-label={T.CASSETTE}>
      {missing ? (
        `[▭ ${text}]`
      ) : (
        <img
          className="rv-cassette-art"
          src={sharp ? CASSETTE_FOCUS_IMG : CASSETTE_IMG}
          alt={sharp ? label.sharp : ""}
          onError={() => setMissing(true)}
        />
      )}
    </div>
  );
}

/** 동생 방 영상 한 번. 길이·카메라·문틈 빛은 서버가 정한 그대로, 처음부터 1초씩 센다 */
export function TapeView({ tape }: { tape: NonNullable<Stage["roomTape"]> }) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    setSec(0);
    const id = setInterval(() => setSec((s) => (s >= tape.durationSec ? s : s + 1)), 1000);
    return () => clearInterval(id);
  }, [tape]);
  return (
    <VhsFrame scene={<RoomScene camera={tape.camera} progress={sec / tape.durationSec} doorLight={tape.doorLight && sec >= tape.durationSec - LIGHT_LAST_SEC} />}>
      {`${sec >= tape.durationSec ? "■ STOP" : "▶ PLAY"} ${tapeCounter(sec)}`}
    </VhsFrame>
  );
}

export function RoomVhs() {
  const { state, act, move, advance } = useGame();
  const [mode, setMode] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const tape = state.stage.roomTape;
  const showTape = mode === "1" && tape !== null;
  const lines = tapeLines(state.log).slice(-8);
  const submit = (t: string) => {
    // 밤이 끝나 접속이 끊긴 뒤의 방이면 테이프를 끄고 다음 밤으로 간다
    if (isExit(t)) return void (state.session?.connected ? move("main_menu") : advance());
    const a = parseVhsInput(t);
    setBad(!a);
    if (!a) return;
    setMode(t.trim());
    void act(a);
  };
  return (
    <div className="rv-play">
      <div className="hi">{T.TITLE}</div>
      {/* 영상은 위에 고정하고 카세트는 오른쪽에. 아래로 쌓으면 화면을 넘쳐 영상이 위로 밀려난다 */}
      <div className="rv-top">
        {showTape ? <TapeView key={tape.n} tape={tape} /> : <VhsFrame tracking={mode === "2"}>{mode ? DECK_OSD[mode] : "■ STOP"}</VhsFrame>}
        <Cassette />
      </div>
      <ScrollPane className="rv-log">
        {lines.map((l, i) => (
          <div key={i}>{"text" in l ? l.text : ""}</div>
        ))}
      </ScrollPane>
      <div>
        {[
          ["1", T.KEYS.play],
          ["2", T.KEYS.reverse],
          ["3", T.KEYS.zoom],
          ["0", T.KEYS.leave],
        ].map(([k, label], i) => (
          <span key={k}>
            {i > 0 && "   "}
            <Pick input={k!} onPick={submit}>
              {label}
            </Pick>
          </span>
        ))}
      </div>
      {bad && <div className="sys">{NO_SUCH_NUMBER}</div>}
      <Prompt onSubmit={submit} onBack={() => submit("0")} />
    </div>
  );
}
