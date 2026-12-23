import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ApiClient } from "./api/client";
import { GameProvider, useGame, type Timing } from "./game/GameProvider";
import { MemoPaper } from "./fx/MemoPaper";
import { Monitor } from "./fx/Monitor";
import { AMBIENCE, MOD_ASSETS, QUIET_GAIN, armAudioUnlock, audioEngine, onAudioReady, othersClick, playLoop, playModCue, playSfx } from "./fx/sound";
import { CREEP_FADE_SEC, CREEP_NIGHT, FX_BOOST, ramp } from "./fx/crt";
import { lineOf, phoneBill } from "./game/phone";
import { soundGain } from "./game/settings";
import { roomInfo } from "./room3d/info";
import { prepareRoom, Room } from "./room3d/Room";
import { Dropped } from "./screens/Dropped";
import { ScreenRouter } from "./screens/ScreenRouter";
import { Title } from "./screens/Title";

/**
 * 게임 중 모니터. 서버가 fx_ramp를 올리면 정해진 시간 동안 천천히 화면이 거칠어지고 유리에 빗금이 번진다.
 * 소리가 돌아오면(audio_release) 같은 속도로 걷힌다.
 */
function GameMonitor(props: { children: ReactNode }) {
  const { state, timing, advance } = useGame();
  const fx = state.fx;
  const [level, setLevel] = useState(0);
  const at = useRef(0);
  useEffect(() => {
    const target = fx && FX_BOOST[fx.to] ? 1 : 0;
    const sec = target ? (fx?.sec ?? 0) : CREEP_FADE_SEC;
    if (at.current === target) return;
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      at.current = ramp(at.current, target, sec, (now - last) / 1000);
      last = now;
      setLevel(at.current);
      if (at.current === target) clearInterval(id);
    }, 100);
    return () => clearInterval(id);
  }, [fx]);
  const s = state.session;
  const info = roomInfo(state);
  return (
    <Room info={info} onSleep={async () => (await advance()) === "next"}>
      <Monitor screen={s ? s.screen : undefined} clock={s?.game_clock} bill={phoneBill(lineOf(s))} intensity={timing.fx > 0 ? Math.min(1, timing.fx + FX_BOOST.vhs_light! * level) : 0}
        creep={level * (CREEP_NIGHT[s?.night ?? ""] ?? 0.45)}
      >
        {props.children}
      </Monitor>
      {s && !info.elsewhere && <MemoPaper key={s.session_id} lines={s.memo ?? []} instant={timing.fx <= 0} />}
    </Room>
  );
}

/** 서버 연출(audio_duck, audio_release, sfx)을 소리로 옮긴다. 첫 입력 뒤에야 소리를 켠다(브라우저 규칙). */
function AudioLayer() {
  const { state, clearSfx, settings } = useGame();
  const base = soundGain(settings.sound);
  const baseRef = useRef(base);
  baseRef.current = base;
  const [ready, setReady] = useState(() => audioEngine() !== null);
  const prevDuck = useRef(state.duck);
  const duckRef = useRef(state.duck);
  duckRef.current = state.duck;
  useEffect(() => armAudioUnlock(() => baseRef.current), []);
  useEffect(() => onAudioReady(() => setReady(true)), []);
  useEffect(() => {
    const e = audioEngine();
    const d = state.duck;
    if (e && d) e.duck(d.layers, d.sec, d.oneByOne);
    else if (e && prevDuck.current && !d) e.release(state.releaseSec, baseRef.current);
    prevDuck.current = d;
  }, [state.duck, state.releaseSec]);
  // 소리가 켜지거나 설정에서 소리를 바꾸면 층 음량을 맞춘다. 줄여 둔 동안에는 건드리지 않고, 켜지기 전에 이미 줄인 층은 바로 끈다
  useEffect(() => {
    const e = audioEngine();
    if (!e) return;
    if (!duckRef.current) e.release(0, base);
  }, [base, ready]);
  useEffect(() => {
    if (ready && duckRef.current) audioEngine()?.duck(duckRef.current.off, 0);
  }, [ready]);
  // 방 소리: 게임 중(세션이 있고 엔딩 전)에는 형광등·방 울림을, 접속 중에는 전화선 잡음까지 깐다
  const s = state.session;
  const inGame = ready && !!s && s.screen !== "ending";
  const online = inGame && !!s?.connected;
  useEffect(() => {
    if (!inGame) return;
    const stops = AMBIENCE.filter((a) => !a.connectedOnly && !a.pcbangOnly).map((a) => playLoop(a.file, a.layer, a.gain));
    return () => stops.forEach((st) => st?.(2));
  }, [inGame]);
  const pcbang = inGame && s?.screen === "offline" && s.scene === "sc_pcbang";
  useEffect(() => {
    if (!pcbang) return;
    const stops = AMBIENCE.filter((a) => a.pcbangOnly).map((a) => playLoop(a.file, a.layer, a.gain));
    return () => stops.forEach((st) => st?.(2));
  }, [pcbang]);
  // 대화방에서 누가 입력 중이면 작게 타자 소리가 난다 (불규칙한 간격)
  const othersTyping = online && s?.screen === "chat_room" && state.typing.length > 0;
  useEffect(() => {
    if (!othersTyping) return;
    let t: ReturnType<typeof setTimeout>;
    const tick = () => {
      othersClick();
      t = setTimeout(tick, 90 + Math.random() * 160);
    };
    tick();
    return () => clearTimeout(t);
  }, [othersTyping]);
  useEffect(() => {
    if (!online) return;
    const stops = AMBIENCE.filter((a) => a.connectedOnly).map((a) => playLoop(a.file, a.layer, a.gain));
    return () => stops.forEach((st) => st?.(1));
  }, [online]);
  // 서버 sfx는 아는 이름만 튼다. 소리가 꺼져 있으면 큐만 비운다
  useEffect(() => {
    if (!state.sfx.length) return;
    for (const c of state.sfx) {
      const gain = c.quiet ? QUIET_GAIN : 1;
      if (!MOD_ASSETS.has(c.name)) {
        playSfx(c.name, { duration: c.sec, gain });
        continue;
      }
      // 222.MOD 미리듣기·전체 (act3 ev_mod_preview 30초, act4 ev_mod_names). sec가 있으면 그만큼 뒤 천천히 끈다
      playModCue({ gain, sec: c.sec });
    }
    clearSfx();
  }, [state.sfx, clearSfx]);
  return null;
}

export function App(props: { api: ApiClient; timing?: Partial<Timing>; title?: boolean }) {
  // 타이틀은 실제 실행(main.tsx)에서만 켠다. 세션은 타이틀을 지나야 만든다
  const [started, setStarted] = useState(!props.title);
  const [resume, setResume] = useState(false);
  // 타이틀을 보는 동안 방을 미리 준비한다 (WebGL2가 없는 환경에서는 아무 일도 없다)
  useEffect(() => {
    if (props.title && typeof WebGL2RenderingContext !== "undefined") void prepareRoom();
  }, [props.title]);
  if (!started)
    return (
      <Title
        onStart={(again) => {
          setResume(again);
          setStarted(true);
        }}
      />
    );
  return (
    <Dropped>
    <GameProvider api={props.api} timing={props.timing} resume={resume}>
      <GameMonitor>
        <ScreenRouter />
      </GameMonitor>
      <AudioLayer />
    </GameProvider>
    </Dropped>
  );
}
