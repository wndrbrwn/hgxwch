// 문 닫은 PC방 시험판: 보고 있으면 멈추고, 안 보면 다가온다. 규칙은 rules.ts, 방은 scenes/pcbang.ts.
// 깜짝 놀라게 하지 않는다. 가까워지면 발소리가 멎고, 잡히면 화면이 천천히 어두워질 뿐이다.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { playLoop, unlockAudio } from "../fx/sound";
import { footstep, mySteps, roomSound } from "../room3d/roomSound";
import { pcbang } from "../scenes/pcbang";
import { SceneCanvas, type SceneDef } from "../scenes/SceneCanvas";
import { WATCH as T } from "../text/watch";
import { distance, EYE, panOf, start, step, TUNE, type Watch } from "./rules";

const PITCH_MAX = 1.1;
const STRIDE = 0.62;
const MOUSE = 0.0024;
const TOUCH = 0.0062;
/** 엄지로 이만큼 밀면 제 걸음 (px) */
const STICK = 46;
const FOV_Y = 1.0;
/** 세로로 든 휴대폰에서도 옆이 이만큼은 보인다 (가로 반각) */
const HALF_X_MIN = 0.55;

type Screen = "title" | "play" | "paused" | "caught" | "out";
const MOVES: Readonly<Record<string, readonly ["forward" | "side" | "turn", 1 | -1]>> = {
  KeyW: ["forward", 1], ArrowUp: ["forward", 1], KeyS: ["forward", -1], ArrowDown: ["forward", -1],
  KeyA: ["side", -1], KeyD: ["side", 1], ArrowLeft: ["turn", 1], ArrowRight: ["turn", -1],
};
type Tip = keyof typeof T.tips;
const TIP_SEC = 3.2;
const USE = new Set(["KeyE", "Space", "Enter"]);

function lens() {
  const aspect = Math.max(0.3, window.innerWidth / Math.max(1, window.innerHeight));
  const halfY = Math.max(FOV_Y / 2, Math.atan(Math.tan(HALF_X_MIN) / aspect));
  return { fov: halfY * 2, halfY, halfX: Math.atan(Math.tan(halfY) * aspect) };
}

export function WatchGame() {
  const [screen, setScreen] = useState<Screen>("title");
  const [aim, setAim] = useState(false);
  const [touch, setTouch] = useState(() => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches);
  const [end, setEnd] = useState({ left: 0, sec: 0, steps: 0 });
  const [left, setLeft] = useState<number>(TUNE.monitors);
  const [tip, setTip] = useState<Tip | null>(null);
  /** 이미 보여 준 안내. 다시 해도 되풀이하지 않는다 */
  const told = useRef(new Set<Tip>());
  const tipLeft = useRef(0);
  const tipNow = useRef<Tip | null>(null);
  const live = useRef(screen);
  live.current = screen;
  const game = useRef<Watch>(start(Math.random));
  const view = useRef({ yaw: 0, pitch: -0.05 });
  const keys = useRef(new Set<string>());
  const stick = useRef({ x: 0, y: 0 });
  const using = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  const quiet = useRef<((sec?: number) => void) | null>(null);

  // 개발 서버에서만: 화면을 찍어 볼 때 판을 원하는 자리에 놓는다
  if (import.meta.env.DEV) Object.assign(window, { watchDebug: { game, view } });

  const def = useMemo<SceneDef>(() => {
    let mine = 0;
    const tick = (dt: number) => {
      if (live.current !== "play") return;
      const was = game.current;
      const axis = { forward: -stick.current.y, side: stick.current.x, turn: 0 };
      for (const k of keys.current) {
        const m = MOVES[k];
        if (m) axis[m[0]] += m[1];
      }
      view.current.yaw += axis.turn * 2.2 * dt;
      const use = using.current || [...keys.current].some((k) => USE.has(k));
      const l = lens();
      const s = step(was, { forward: axis.forward, side: axis.side, yaw: view.current.yaw, pitch: view.current.pitch, use, halfX: l.halfX, halfY: l.halfY }, dt, Math.random);
      game.current = s;
      mine += Math.hypot(s.x - was.x, s.z - was.z);
      if (mine > STRIDE * 1.2) {
        mine = 0;
        mySteps();
      }
      if (Math.floor(s.walked / STRIDE) !== Math.floor(was.walked / STRIDE)) {
        const d = distance(s);
        if (d > TUNE.hush) footstep(panOf(s) * 0.85, true, Math.min(1.6, 5 / d));
      }
      if (s.lit.length < was.lit.length) {
        roomSound("click");
        setLeft(s.lit.length);
      }
      // 겪은 바로 그때 한 줄. 겹치면 앞의 것이 끝난 뒤에
      tipLeft.current -= dt;
      const due: [Tip, boolean][] = [["moved", s.taught && s.lesson], ["stare", s.taught && s.seen && s.seenFor > 0.6 && distance(s) < 5], ["gone", s.vanished > 0 && !s.it], ["first", s.lit.length === TUNE.monitors]];
      const next = tipLeft.current <= 0 || tipNow.current === "first" ? due.find(([k, on]) => on && !told.current.has(k)) : undefined;
      if (next) {
        told.current.add(next[0]);
        tipNow.current = next[0];
        tipLeft.current = TIP_SEC;
        setTip(next[0]);
      } else if (tipLeft.current <= 0 && tipNow.current) {
        tipNow.current = null;
        setTip(null);
      }
      if ((s.target === null) !== (was.target === null)) setAim(s.target !== null);
      if (s.phase !== "play") {
        quiet.current?.(3);
        quiet.current = null;
        if (s.phase === "out") roomSound("door");
        live.current = s.phase; // 마우스가 풀리는 신호가 화면보다 먼저 와도 멈춤으로 넘어가지 않게
        document.exitPointerLock?.();
        setEnd({ left: s.lit.length, sec: s.time, steps: Math.max(1, Math.round(s.crept / STRIDE)) });
        setScreen(s.phase);
      }
    };
    const room = pcbang({
      camera: () => {
        const s = game.current;
        return { pos: [s.x, EYE, s.z], yaw: view.current.yaw, pitch: view.current.pitch, fov: lens().fov };
      },
      turn: () => 0,
      off: () => 5,
      typed: () => 0,
      closed: {
        screen: (k) => {
          const s = game.current;
          return !s.lit.includes(k) ? 0 : s.target === k ? 1 - Math.min(0.95, s.held) : 1;
        },
        guest: () => {
          const s = game.current;
          return s.it && { ...s.it, yaw: Math.atan2(s.x - s.it.x, s.z - s.it.z) };
        },
        dim: () => game.current.dim,
      },
    });
    return {
      prepaint: room.prepaint,
      build: (mesh, atlas, shade) => {
        const frame = room.build(mesh, atlas, shade);
        return (t, dt) => {
          tick(dt);
          return frame(t, dt);
        };
      },
    };
  }, []);

  const release = useCallback(() => {
    keys.current.clear();
    stick.current = { x: 0, y: 0 };
    using.current = false;
  }, []);
  const pause = useCallback(() => {
    release();
    if (live.current === "play") setScreen("paused");
  }, [release]);

  const enter = (fresh: boolean) => {
    unlockAudio(1);
    if (fresh) {
      // "계속 쳐다보면 사라진다"까지 겪은 사람은 다음 판부터 봐주지 않는다
      game.current = start(Math.random, !told.current.has("gone"));
      view.current = { yaw: 0, pitch: -0.05 };
      setAim(false);
      setLeft(TUNE.monitors);
    }
    quiet.current ??= playLoop("sfx/room_tone.wav", "room", 0.3);
    release();
    setScreen("play");
    // 다른 페이지 안에 들어 있으면 마우스를 붙잡지 못한다. 그때는 끌어서 둘러본다
    if (!touch) void Promise.resolve(box.current?.requestPointerLock?.()).catch(() => undefined);
  };

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (live.current !== "play") return;
      if (e.code === "Escape") return pause();
      if (!MOVES[e.code] && !USE.has(e.code)) return;
      e.preventDefault();
      keys.current.add(e.code);
    };
    const up = (e: KeyboardEvent) => void keys.current.delete(e.code);
    const lock = () => {
      if (!document.pointerLockElement) pause();
    };
    const hidden = () => {
      if (document.hidden) pause();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", pause);
    document.addEventListener("pointerlockchange", lock);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", pause);
      document.removeEventListener("pointerlockchange", lock);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [pause]);

  // 손가락마다 따로: 왼쪽 절반은 걷기, 오른쪽 절반은 둘러보기. 마우스는 끌어서 둘러본다
  const fingers = useRef(new Map<number, { walk: boolean; x: number; y: number }>());
  const turn = (dx: number, dy: number, k: number) => {
    view.current.yaw -= dx * k;
    view.current.pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, view.current.pitch - dy * k));
  };
  const lift = (e: React.PointerEvent) => {
    if (fingers.current.get(e.pointerId)?.walk) stick.current = { x: 0, y: 0 };
    fingers.current.delete(e.pointerId);
  };
  const playing = screen === "play";
  return (
    <div
      className="wt"
      ref={box}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (!playing) return;
        const finger = e.pointerType === "touch";
        if (finger !== touch) setTouch(finger);
        fingers.current.set(e.pointerId, { walk: finger && e.clientX < window.innerWidth / 2, x: e.clientX, y: e.clientY });
      }}
      onPointerMove={(e) => {
        if (!playing) return;
        if (document.pointerLockElement) return turn(e.movementX, e.movementY, MOUSE);
        const f = fingers.current.get(e.pointerId);
        if (!f) return;
        const [dx, dy] = [e.clientX - f.x, e.clientY - f.y];
        if (f.walk) {
          const n = Math.max(STICK, Math.hypot(dx, dy));
          stick.current = { x: dx / n, y: dy / n };
          return;
        }
        turn(dx, dy, TOUCH);
        [f.x, f.y] = [e.clientX, e.clientY];
      }}
      onPointerUp={lift}
      onPointerCancel={lift}
    >
      <SceneCanvas def={def} fps={60} className="wt-scene" label={T.scene} fallback={<p className="wt-hint">{T.noScene}</p>} />
      <div className={`wt-dark${screen === "caught" || screen === "out" ? " on" : ""}`} />
      {playing && <p className="wt-left">{T.left(left)}</p>}
      {playing && tip && <p className="wt-tip" key={tip}>{T.tips[tip]}</p>}
      {playing && !touch && <i className="wt-dot" />}
      {playing && !touch && aim && <p className="wt-hint">{T.offKey}</p>}
      {playing && touch && (
        <button
          className="wt-off"
          disabled={!aim}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            using.current = true;
          }}
          onPointerUp={() => (using.current = false)}
          onPointerCancel={() => (using.current = false)}
        >
          {T.off}
        </button>
      )}
      {(screen === "title" || screen === "paused") && (
        <div className="wt-card">
          <h1>{T.title}</h1>
          <p>{T.goal}</p>
          <small>{touch ? T.touch : T.desk}</small>
          <button onClick={() => enter(screen === "title")}>{screen === "title" ? T.go : T.resume}</button>
        </div>
      )}
      {(screen === "caught" || screen === "out") && (
        <div className="wt-card end">
          <p>{screen === "out" ? T.out : T.caught(end.steps)}</p>
          <small>{screen === "out" ? T.took(end.sec) : T.caughtLeft(end.left, end.sec)}</small>
          <button onClick={() => enter(true)}>{T.again}</button>
        </div>
      )}
    </div>
  );
}
