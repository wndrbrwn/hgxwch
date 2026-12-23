// 통신 화면을 둘러싼 방. 앉아 있으면 모니터(DOM) 뒤로 책상과 벽이 보이고, 일어나면 1인칭으로 방을 돌아다닌다.
// 통신 화면은 그대로 붙어 있어서(치던 글도 남는다) 일어나 있는 동안에도 대화는 흘러가고, 3D 모니터에 비친다.
// WebGL을 못 쓰면 방 없이 통신 화면만 보인다.
import * as T from "../text/room";
import { cells } from "../text/cells";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { fitScale, SCREEN_H } from "../fx/crt";
import { audioEngine, playMod, playSfx } from "../fx/sound";
import { bake, bakeAll, Occluders } from "./bake";
import { Atlas, createEngine, place, translation, type Camera, type Light, type Mesh, type MeshBuilder, type V3 } from "./engine";
import { EMPTY_SHEET, loadSheet, saveSheet } from "../game/answerSheet";
import { loadGlass, saveGlass } from "../game/glass";
import { answers, chores, label, newNight, settle, steamy, TAPE_SEC, twice, use, type Ctx, type RoomState } from "./chores";
import {
  BAKE_LIGHTS, LAMPS, buildChair, buildCurtain, buildDoor, buildFlake, buildFog, buildFoot, buildFootShadow, buildFurniture, buildLamp, buildRamen, buildShell, buildSlips, buildStars, CHAIR_IN, CHAIR_OUT, CARD_AT,
  deskCamera, doorModel, FLAKES, flakeAt, GROUND_Y, LIE, STAND, type SpotId,
} from "./room";
import { useGlRestore } from "./glRestore";
import { airNow, hissAt, nextOnAir, RADIO_GAP_MS, type Heard, type Hiss } from "./radio";
import { beep, footstep, murmur, mySteps, radioHiss, roomSound, type HissNode } from "./roomSound";
import { INK_RISE_SEC } from "./ink";
import { canSleep, inkOf, knocking, strange } from "./strange";
import { boilerPaint, calendarPaint, fogPaint, memoPaint, moldPaint, paintRoom, radioPaint, sheetPaint, SCREEN_COLS, screenPaint, wallpaperPaint, type RoomTiles } from "./textures";
import { bobbed, crouched, facing, feetAt, inWindow, look, mix, pick, stepCamera } from "./walk";

export interface RoomInfo {
  night: string;
  clock: string | null;
  connected: boolean;
  /** 3D 모니터에 비칠 제목과 줄 */
  title: string;
  lines: readonly string[];
  /** 형광등을 끄는 연출 중 */
  dim: boolean;
  /** 지금 일어날 수 있다 */
  canStand: boolean;
  /** 방이 아닌 곳(PC방, 2007년)이라 방을 그리지 않는다 */
  elsewhere: boolean;
  clues: readonly { id: string; name: string }[];
  /** 내 대화명 */
  handle: string | null;
  /** 세션 id. 창에 쓴 것을 이 세션의 것으로 남긴다 */
  session: string | null;
}

/** 모니터 폭에 맞춰 줄을 나눈다 */
export function wrapCols(line: string, cols = SCREEN_COLS): string[] {
  const out: string[] = [];
  let cur = "";
  let n = 0;
  for (const ch of line) {
    const w = cells(ch);
    if (n + w > cols - 1) {
      out.push(cur);
      cur = "";
      n = 0;
    }
    cur += ch;
    n += w;
  }
  return [...out, cur];
}

/** 캠코더 날짜: 1999.12.28 AM 2:22 */
export function osdClock(clock: string | null): string {
  const m = clock ? /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(clock) : null;
  if (!m) return "";
  const h = Number(m[4]);
  return `${m[1]}.${m[2]}.${m[3]}  ${h < 12 ? "AM" : "PM"}${String(h % 12 || 12).padStart(3)}:${m[5]}`;
}

interface RoomKit {
  atlas: Atlas;
  tiles: RoomTiles;
  shell: MeshBuilder;
  furniture: MeshBuilder;
}
let kit: Promise<RoomKit> | null = null;
/** 재질을 칠하고 그림자를 굽는다. 한 번만 한다. 타이틀에서 미리 불러 두면 접속할 때 바로 보인다 */
export function prepareRoom(): Promise<RoomKit> {
  kit ??= (async () => {
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    await fonts?.load?.('16px "NeoDunggeunmo"', "가").catch(() => undefined);
    const atlas = new Atlas();
    const tiles = paintRoom(atlas);
    // 움직이지 않는 것은 그림자를 구워 둔다. 의자·문·커튼은 움직이므로 저희끼리의 구석 그늘만 갖는다
    const shell = buildShell(tiles);
    const furniture = buildFurniture(tiles);
    await bakeAll([shell, furniture], { lights: BAKE_LIGHTS });
    return { atlas, tiles, shell, furniture };
  })();
  return kit;
}

type Mode = "desk" | "rise" | "walk" | "sit" | "lie" | "getup";
const MOVE_MS = 1100;
/** 눕는 데 걸리는 시간과 누워서 천장을 보는 시간 */
const LIE_MS = 2600;
const LIE_HOLD_MS = 2600;
const LINE_MS = 3800;
/** 라디오 잡음 크기와 바뀌는 데 걸리는 시간 (초). 커질 때도 천천히 */
const HISS: Readonly<Record<Hiss, number>> = { static: 0.06, thin: 0.015, none: 0 };
const HISS_SEC = 4;
/** 창에 김이 다 서리는 시간(초)과 나누어 칠하는 단계, 한 자 쓰는 시간 */
const FOG_SEC = 24;
const FOG_STEPS = 24;
const WRITE_MS = 420;
/** 창 쪽으로 시선이 가는 시간 */
const AIM_MS = 1400;
/** 쪼그려 앉았다가 걸으면 일어나는 빠르기 (m/초) */
const RISE_MPS = 1.6;
const toward = (v: number, to: number, step: number): number => v + Math.max(-step, Math.min(step, to - v));
/** 앞 노크 뒤 다음 노크까지 (초) */
const KNOCK_GAPS = [0, 9, 21] as const;
const KEYMAP: Readonly<Record<string, readonly ["forward" | "side" | "turn", number]>> = {
  KeyW: ["forward", 1], ArrowUp: ["forward", 1], KeyS: ["forward", -1], ArrowDown: ["forward", -1],
  KeyA: ["side", -1], KeyD: ["side", 1], ArrowLeft: ["turn", -1], ArrowRight: ["turn", 1],
};
/** 손가락으로 하는 사람에게 보이는 걷기 버튼. 누르고 있는 동안 그 키를 누른 것과 같다 */
const PAD = [["◀", "ArrowLeft", T.PAD.left], ["▲", "KeyW", T.PAD.forward], ["▼", "KeyS", T.PAD.back], ["▶", "ArrowRight", T.PAD.right]] as const;
const USE_KEYS = new Set(["KeyE", "Space", "Enter", "NumpadEnter"]);

/** onSleep: 이부자리에 누웠다. 밤이 끝났으면 true, 아직 잘 수 없으면 false */
export function Room(props: { info: RoomInfo; onSleep?: () => Promise<boolean>; children: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const info = useRef(props.info);
  info.current = props.info;
  const onSleep = useRef(props.onSleep);
  onSleep.current = props.onSleep;
  const [away, setAway] = useState(false);
  const [ready, setReady] = useState(false);
  // 방을 그리고 있나. 그리지 못하면 일어설 수 없다 (일어서면 다시 앉혀 줄 것이 없어 입력이 막힌다)
  const drawing = useRef(false);
  // 마지막으로 만진 것이 손가락인가. 자판이 없으면 버튼이 있어야 걷고 다시 앉는다
  const [touch, setTouch] = useState(false);
  const [hud, setHud] = useState<{ label: string | null; line: string | null }>({ label: null, line: null });
  const world = useRef({
    mode: "desk" as Mode, t0: 0, from: STAND as Camera, cam: STAND as Camera, keys: new Set<string>(), room: newNight(), spot: null as SpotId | null,
    queue: [] as string[], lineAt: 0, doorAngle: 0, ajar: false, satAt: 0, walked: 0, feetVisible: false,
    asked: false, knocks: 0, knockAt: 0, stopTape: null as ((fadeSec?: number) => void) | null, tapeAt: 0,
    heard: {} as Record<string, number>, airAt: 0, onAir: null as string | null, hiss: null as HissNode | null, hissed: null as Hiss | null, fog: 0, wroteAt: 0,
    aim: null as { from: Camera; to: Camera; t0: number } | null,
  });

  const stand = useCallback(() => {
    const w = world.current;
    if (w.mode !== "desk" || !info.current.canStand || !drawing.current) return;
    w.mode = "rise";
    w.t0 = performance.now();
    w.keys.clear();
    setAway(true);
  }, []);
  const sit = useCallback(() => {
    const w = world.current;
    if (w.mode === "desk" || w.mode === "sit") return;
    w.mode = "sit";
    w.aim = null;
    w.t0 = performance.now();
    w.from = w.cam;
    w.queue = [];
    if (document.pointerLockElement === canvas.current) document.exitPointerLock?.();
  }, []);

  const interact = useCallback(() => {
    const w = world.current;
    const now = performance.now();
    if (w.mode !== "walk") return;
    if (w.queue.length) {
      w.queue.shift();
      w.lineAt = now;
      return;
    }
    if (!w.spot) return;
    const u = use(w.spot, w.room, context(w, info.current, now));
    if (w.spot === "door" && w.ajar) w.ajar = false;
    // 형광등을 끄면 웅 소리도 멎는다 (누우려고 끈 것도)
    if (u.state.light !== w.room.light) audioEngine()?.setLamp(u.state.light);
    // 켜고 잠깐 있다가 말이 들린다
    if (u.state.radio && !w.room.radio) w.airAt = now - RADIO_GAP_MS + 1500;
    if (u.state.glass && !w.room.glass) w.wroteAt = now;
    if (u.state.glass && u.state.glass !== w.room.glass) {
      if (info.current.session) saveGlass(info.current.session, u.state.glass);
      // 쓰거나 문지르는 동안 천천히 창을 본다. 걷거나 둘러보면 그만둔다
      w.aim = { from: w.cam, to: facing(w.cam, "window"), t0: now };
    }
    if (w.spot === "sheet") w.aim = { from: w.cam, to: crouched(w.cam, CARD_AT), t0: now };
    if (u.state.sheet !== w.room.sheet && info.current.session) saveSheet(info.current.session, u.state.sheet);
    w.room = u.state;
    if (u.sound) roomSound(u.sound);
    if (u.tape === "play") {
      w.stopTape = playMod({ gain: 0.45 });
      w.tapeAt = now;
    } else if (u.tape === "stop") {
      w.stopTape?.(0.3);
      w.stopTape = null;
    }
    w.queue = [...u.lines];
    w.lineAt = now;
    if (u.sleep && onSleep.current) {
      w.mode = "lie";
      w.t0 = now;
      w.from = w.cam;
      w.asked = false;
    }
    if (u.sit) sit();
  }, [sit]);

  // 새 밤이면 방을 새로 (커튼과 건전지는 어젯밤 그대로)
  useEffect(() => {
    const w = world.current;
    w.room = newNight(w.room);
    audioEngine()?.setLamp(w.room.light);
    w.ajar = false;
    w.fog = 0;
    w.knocks = 0;
    w.stopTape?.(1);
    w.stopTape = null;
    w.doorAngle = 0;
    w.satAt = performance.now();
  }, [props.info.night]);

  // 이어서 접속하면 창에 쓴 것도 돌아온다
  const { session } = props.info;
  useEffect(() => {
    const w = world.current;
    w.room = { ...w.room, glass: session ? loadGlass(session) : null, sheet: session ? loadSheet(session) : EMPTY_SHEET };
  }, [session]);

  // 일어날 수 없는 화면으로 넘어가면 자리로 돌아온다
  const { canStand, elsewhere } = props.info;
  useEffect(() => {
    if (!canStand) sit();
    if (!elsewhere) return;
    // 방을 더 그리지 않으므로 걸어가 앉는 모습 없이 바로 자리다 (입력줄이 잠긴 채 남지 않게)
    world.current.mode = "desk";
    setAway(false);
  }, [canStand, elsewhere, sit]);

  // 새 글이 올라오면 멀리서도 들린다
  const count = props.info.lines.length ? props.info.lines.join("\n") : "";
  const lastBeep = useRef(0);
  useEffect(() => {
    if (!away || !count || performance.now() - lastBeep.current < 1500) return;
    lastBeep.current = performance.now();
    beep();
  }, [count, away]);

  // 입력
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const w = world.current;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (w.mode === "desk") {
        if (e.key === "F2" && info.current.canStand) {
          e.preventDefault();
          e.stopImmediatePropagation();
          stand();
        }
        return;
      }
      if (/^F\d+$/.test(e.key) && e.key !== "F2") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (KEYMAP[e.code]) w.keys.add(e.code);
      else if (e.repeat) return;
      else if (e.key === "F2" || e.key === "Escape") sit();
      else if (USE_KEYS.has(e.code)) interact();
    };
    const up = (e: KeyboardEvent) => void world.current.keys.delete(e.code);
    const blur = () => world.current.keys.clear();
    // 모니터 바깥(책상, 벽)을 누르면 일어난다
    const outside = (e: PointerEvent) => {
      setTouch(e.pointerType === "touch");
      const el = e.target;
      if (world.current.mode === "desk" && el instanceof Element && el.classList.contains("monitor")) stand();
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", blur);
    window.addEventListener("pointerdown", outside);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", blur);
      window.removeEventListener("pointerdown", outside);
    };
  }, [stand, sit, interact]);

  // 그리기
  const restored = useGlRestore(canvas);
  useEffect(() => {
    const cv = canvas.current;
    if (!cv || elsewhere) return;
    let stopped = false;
    let raf = 0;
    let dispose = () => {};
    const start = async () => {
      if (stopped) return;
      const probe = document.createElement("canvas").getContext?.("2d");
      if (!probe) return;
      const { atlas, tiles, shell, furniture } = await prepareRoom();
      if (stopped) return;
      const eng = createEngine(cv, atlas);
      if (!eng) return;
      const selfShade = (x: MeshBuilder) => {
        bake(x, new Occluders([x]), { lights: [], reach: 0.25 });
        return eng.mesh(x);
      };
      const m = {
        shell: eng.mesh(shell), furniture: eng.mesh(furniture), lampOn: eng.mesh(buildLamp(tiles, true)), lampOff: eng.mesh(buildLamp(tiles, false)),
        door: selfShade(buildDoor(tiles)), chair: selfShade(buildChair(tiles)), open: selfShade(buildCurtain(tiles, false)), closed: selfShade(buildCurtain(tiles, true)),
        sneaker: eng.mesh(buildFoot(tiles, false)), dress: eng.mesh(buildFoot(tiles, true)), flake: eng.mesh(buildFlake(tiles)), shadow: eng.mesh(buildFootShadow(tiles)),
        cup: eng.mesh(buildRamen(tiles, false)), cupOpen: eng.mesh(buildRamen(tiles, true)), fog: eng.mesh(buildFog(tiles)),
        stars: eng.mesh(buildStars(tiles, 7, false)), stars8: eng.mesh(buildStars(tiles, 8, false)), glow: eng.mesh(buildStars(tiles, 7, true)), glow8: eng.mesh(buildStars(tiles, 8, true)),
      };
      let slips: Mesh | null = null;
      const painted: Record<string, string> = {};
      const repaint = (key: string, value: string, fn: () => void) => {
        if (painted[key] === value) return;
        painted[key] = value;
        fn();
      };
      let last = 0;
      let lamp = 1;
      let ink = -1;
      let planted = "";
      let stepAt = 0;
      const t00 = performance.now();
      world.current.satAt = t00;

      const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        const w = world.current;
        const i = info.current;
        if (document.hidden || now - last < (w.mode === "desk" ? (eng.light ? 1500 : 110) : eng.light ? 90 : 32)) return;
        const real = Math.min(5, (now - last) / 1000);
        const dt = Math.min(0.1, real);
        last = now;
        const odd = strange(i.night, i.clock);
        const time = (now - t00) / 1000;

        // 카메라
        const vh = window.innerHeight;
        const vw = window.innerWidth;
        const desk = deskCamera(SCREEN_H * fitScale(vw, vh), vh);
        if (w.mode === "desk") w.cam = desk;
        else if (w.mode === "walk") {
          const k = { forward: 0, side: 0, turn: 0 };
          for (const code of w.keys) {
            const [axis, v] = KEYMAP[code]!;
            k[axis] = Math.max(-1, Math.min(1, k[axis] + v));
          }
          if (k.forward || k.side || k.turn) w.aim = null;
          if (w.aim) {
            const t = Math.min(1, (now - w.aim.t0) / AIM_MS);
            w.cam = mix(w.aim.from, w.aim.to, t);
            if (t >= 1) w.aim = null;
          }
          const next = stepCamera(w.cam, k, dt);
          const moved = Math.hypot(next.pos[0] - w.cam.pos[0], next.pos[2] - w.cam.pos[2]);
          w.walked += moved;
          if (w.walked - stepAt > 0.55) {
            stepAt = w.walked;
            mySteps();
          }
          w.cam = { ...next, pos: [next.pos[0], moved > 0 ? toward(w.cam.pos[1], bobbed(w.walked), RISE_MPS * dt) : w.cam.pos[1], next.pos[2]] };
        } else if (w.mode === "lie") {
          w.cam = mix(w.from, LIE, Math.min(1, (now - w.t0) / LIE_MS));
          if (!w.asked && now - w.t0 > LIE_MS + LIE_HOLD_MS) {
            w.asked = true;
            // 넘어갔으면 다음 밤 화면이 오면서 자리로 돌아간다 (canStand). 아니면 도로 일어난다
            void onSleep.current?.().then((ok) => {
              if (ok || w.mode !== "lie") return;
              w.mode = "getup";
              w.t0 = performance.now();
              w.queue = [T.CANT_SLEEP];
              w.lineAt = w.t0;
            });
          }
        } else if (w.mode === "getup") {
          const t = Math.min(1, (now - w.t0) / LIE_MS);
          w.cam = mix(LIE, w.from, t);
          if (t >= 1) w.mode = "walk";
        } else {
          const t = Math.min(1, (now - w.t0) / MOVE_MS);
          w.cam = w.mode === "rise" ? mix(desk, STAND, t) : mix(w.from, desk, t);
          if (t >= 1) {
            if (w.mode === "rise") w.mode = "walk";
            else {
              w.mode = "desk";
              w.satAt = now;
              setAway(false);
            }
          }
        }

        // 테이프는 늘 같은 데서 씹힌다
        if (w.room.playing && now - w.tapeAt > TAPE_SEC * 1000) {
          w.room = { ...w.room, playing: false };
          w.stopTape?.(3);
          w.stopTape = null;
          if (w.mode === "walk") {
            w.queue = [...T.TAPE_END];
            w.lineAt = now;
          }
        }
        // 라디오. 앉아 있는 동안에는 말이 나가지 않고 잡음만 깔린다. 방 소리를 끄는 연출 중에도 기다린다
        if (w.room.radio) {
          const hiss = hissAt(i.night, i.clock);
          w.hiss ??= radioHiss();
          if (w.hiss && w.hissed !== hiss) {
            w.hiss.to(HISS[hiss], HISS_SEC);
            w.hissed = hiss;
          }
          if (w.onAir && now - w.airAt > LINE_MS) w.onAir = null;
          if (w.mode === "walk" && !i.dim && !w.queue.length && now - w.airAt > RADIO_GAP_MS) {
            const said = nextOnAir(i.night, i.clock, w.heard, i.handle);
            if (said) {
              w.heard[said.key] = (w.heard[said.key] ?? 0) + 1;
              w.onAir = said.text;
              w.airAt = now;
              murmur(said.text);
            }
          }
        } else if (w.hiss || w.onAir) {
          w.hiss?.stop();
          w.hiss = null;
          w.hissed = null;
          w.onAir = null;
        }
        // 노크: 세 번까지, 문을 열면 그친다. 작고 드문드문
        if (knocking(i.night, i.clock) && !w.room.opened && w.knocks < KNOCK_GAPS.length && now - w.knockAt > KNOCK_GAPS[w.knocks]! * 1000) {
          w.knocks++;
          w.knockAt = now;
          playSfx("door_knock_soft", { gain: 0.6 });
        }

        // 방 상태. 틀어지는 것은 등지고 앉아 있을 때만 바뀐다
        w.room = settle(w.room, now);
        if (w.mode === "desk") {
          if (odd.ajar > 0 && !w.room.doorOpen && now - w.satAt > 30_000) w.ajar = true;
          repaint("wall", i.night, () => {
            const stage = Math.min(4, Number(i.night.slice(1)) || 1);
            atlas.repaint(tiles.wall, wallpaperPaint(stage));
            atlas.repaint(tiles.mold, moldPaint(stage));
          });
          repaint("calendar", `${odd.calendar}-${i.night}`, () => atlas.repaint(tiles.calendar, calendarPaint(odd.calendar, odd.calendar === 1999 ? 26 + Number(i.night.slice(1) || 1) : 1)));
        }
        const wantDoor = w.room.doorOpen ? 1.25 : w.ajar ? odd.ajar : 0;
        const speed = w.room.doorOpen || !w.ajar ? 2.2 * dt : 9;
        w.doorAngle += Math.max(-speed, Math.min(speed, wantDoor - w.doorAngle));
        const list = chores(w.room, odd);
        repaint("memo", JSON.stringify(list), () => atlas.repaint(tiles.memo, memoPaint(list)));
        const filled = answers(w.room, odd);
        repaint("sheet", filled.join(), () => atlas.repaint(tiles.sheet, sheetPaint(filled)));
        repaint("radio", String(w.room.radio), () => atlas.repaint(tiles.radio, radioPaint(w.room.radio)));
        // 김은 천천히 서리고, 글씨는 한 자씩 써진다
        w.fog = steamy(w.room, now) ? Math.min(1, w.fog + real / FOG_SEC) : 0;
        const glass = w.room.glass;
        const own = glass?.own ? Array.from(glass.text).slice(0, 1 + Math.floor((now - w.wroteAt) / WRITE_MS)).join("") : "";
        const fog = Math.floor(w.fog * FOG_STEPS) / FOG_STEPS;
        const written = { own, other: glass && twice(w.room, i.night) ? glass.text : "" };
        repaint("fog", `${fog}|${JSON.stringify(written)}`, () => atlas.repaint(tiles.fog, fogPaint(fog, written)));
        repaint("boiler", String(w.room.boiler), () => atlas.repaint(tiles.boiler, boilerPaint(w.room.boiler)));
        if (w.mode !== "desk") {
          const blink = Math.floor(now / 500) % 2 === 0;
          repaint("screen", `${blink}|${i.title}|${count_(i.lines)}`, () => atlas.repaint(tiles.screen, screenPaint(i.title, i.lines.flatMap((l) => wrapCols(l)), blink)));
        }
        if (painted.slips !== String(i.clues.length)) {
          painted.slips = String(i.clues.length);
          if (slips) eng.free(slips);
          slips = i.clues.length ? eng.mesh(buildSlips(tiles, i.clues.length)) : null;
        }

        // 펜선은 INK_RISE_SEC에 걸쳐 천천히 번지고 걷힌다
        const wantInk = inkOf(i.night, i.clock, i.dim);
        ink = ink < 0 ? wantInk : ink + Math.max(-dt / INK_RISE_SEC, Math.min(dt / INK_RISE_SEC, wantInk - ink));
        // 빛
        const want = w.room.light && !i.dim ? 1 : 0;
        const rate = i.dim ? dt / 3 : dt * 8;
        lamp += Math.max(-rate, Math.min(rate, want - lamp));
        const f = lamp * (0.97 + 0.03 * Math.sin(time * 5.1));
        const glow = 1 + 0.9 * (1 - f); // 불이 꺼지면 모니터 빛이 방 끝까지 닿는다
        const hall = Math.min(1, w.doorAngle);
        const lights: Light[] = [
          { pos: LAMPS.lamp, color: [1.72 * f, 1.8 * f, 1.46 * f], radius: 2.5 },
          { pos: LAMPS.monitor, color: [0.16 * glow, 0.27 * glow, 0.85 * glow], radius: 0.8 + 0.5 * (1 - f) },
          { pos: LAMPS.street, color: w.room.curtain ? [0.08, 0.05, 0.02] : [3.2, 1.75, 0.6], radius: 1.5 },
          { pos: LAMPS.hall, color: [0.5 * hall, 0.36 * hall, 0.18 * hall], radius: 1.4 },
        ];

        // 창밖
        const walk = feetAt(odd.feet, time);
        const items: { mesh: Mesh; model?: Float32Array }[] = [
          { mesh: m.shell }, { mesh: m.furniture }, { mesh: f > 0.4 ? m.lampOn : m.lampOff }, { mesh: m.door, model: doorModel(w.doorAngle) },
          { mesh: m.chair, model: w.mode === "walk" ? CHAIR_OUT : CHAIR_IN }, { mesh: w.room.curtain ? m.closed : m.open },
        ];
        items.push({ mesh: f > 0.4 ? (odd.stars === 8 ? m.stars8 : m.stars) : odd.stars === 8 ? m.glow8 : m.glow });
        w.feetVisible = false;
        if (walk) {
          const mesh = odd.shoes === "dress" ? m.dress : m.sneaker;
          walk.feet.forEach((ft, n) => {
            const z = -2.38 - n * 0.13;
            const yaw = ft.facing ? -Math.PI / 2 : walk.dir === 1 ? 0 : Math.PI;
            items.push({ mesh, model: place(ft.x, GROUND_Y + ft.y, ft.facing ? -2.4 : z, yaw) });
            if (inWindow(ft.x)) {
              w.feetVisible = true;
              if (w.room.curtain) items.push({ mesh: m.shadow, model: translation(ft.x, ft.y, 0) });
            }
          });
          // 디딜 때마다 발소리. 방에서도 앉아서도 들린다
          const key = walk.moving ? walk.feet.map((ft) => (ft.y > 0.005 ? 1 : 0)).join("") : "";
          if (key && key !== planted && planted) footstep((walk.feet[0].x - 0.9) / 1.8, odd.shoes === "dress");
          planted = key;
        } else planted = "";
        if (!w.room.curtain)
          for (let n = 0; n < FLAKES; n++) {
            const p = flakeAt(n, time);
            if (p[1] > GROUND_Y) items.push({ mesh: m.flake, model: translation(...p) });
          }
        if (w.fog > 0 && !w.room.curtain) items.push({ mesh: m.fog });
        if (slips) items.push({ mesh: slips });
        if (w.room.ramen === "steeping" || w.room.ramen === "ready") items.push({ mesh: m.cup });
        if (w.room.ramen === "eaten") items.push({ mesh: m.cupOpen });

        eng.resize(vw, vh);
        eng.draw({ camera: w.cam, lights, ambient: ambient(f), fog: { color: [0.015, 0.015, 0.03], near: 2.5, far: 9 }, ink, time }, items);

        // 자막
        if (w.queue.length && now - w.lineAt > LINE_MS) {
          w.queue.shift();
          w.lineAt = now;
        }
        w.spot = w.mode === "walk" ? pick(w.cam) : null;
        const text = w.spot && !w.queue.length ? label(w.spot, w.room, context(w, i, now)) : null;
        const line = w.queue[0] ?? (w.onAir && w.mode === "walk" ? T.onAir(w.onAir) : null);
        setHud((h) => (h.label === text && h.line === line ? h : { label: text, line }));
      };
      raf = requestAnimationFrame(frame);
      drawing.current = true;
      setReady(true);
      dispose = () => {
        world.current.stopTape?.(1);
        world.current.stopTape = null;
        world.current.hiss?.stop();
        world.current.hiss = null;
        world.current.hissed = null;
        for (const x of [...Object.values(m), ...(slips ? [slips] : [])]) eng.free(x);
        eng.dispose();
      };
    };
    void start();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      dispose();
      drawing.current = false;
      setReady(false);
    };
  }, [elsewhere, restored]);

  // 자리로 돌아오면 치던 입력줄로
  useEffect(() => {
    if (!away) document.querySelector<HTMLInputElement>(".prompt input")?.focus();
  }, [away]);

  const turnBy = (dx: number, dy: number) => {
    const w = world.current;
    w.aim = null;
    w.cam = look(w.cam, dx, dy);
  };
  const drag = useRef(false);
  const finger = useRef({ x: 0, y: 0 });
  return (
    <div className={`room3d${ready && !elsewhere ? " room-on" : ""}`} data-away={away || undefined}>
      <canvas
        ref={canvas}
        className="room-canvas"
        aria-hidden="true"
        onPointerDown={(e) => {
          if (world.current.mode !== "walk") return;
          if (e.pointerType === "touch") {
            // 손가락은 끌어서 보기만 한다. 만지기는 버튼으로 (볼 때마다 물건을 건드리지 않게)
            drag.current = true;
            finger.current = { x: e.clientX, y: e.clientY };
            return;
          }
          if (document.pointerLockElement === e.currentTarget) return interact();
          drag.current = true;
          interact();
          try {
            // 거절돼도(권한, 너무 이른 재요청) 끌어서 볼 수 있다
            void Promise.resolve(e.currentTarget.requestPointerLock?.()).catch(() => undefined);
          } catch {
            /* 끌어서 본다 */
          }
        }}
        onPointerUp={() => (drag.current = false)}
        onPointerCancel={() => (drag.current = false)}
        onPointerMove={(e) => {
          const w = world.current;
          if (e.pointerType === "touch") {
            // 손가락은 movementX가 오지 않는 브라우저가 있다
            const { x, y } = finger.current;
            finger.current = { x: e.clientX, y: e.clientY };
            if (w.mode === "walk" && drag.current) turnBy(x - e.clientX, y - e.clientY);
            return;
          }
          if (w.mode === "walk" && (drag.current || document.pointerLockElement === e.currentTarget)) turnBy(e.movementX, e.movementY);
        }}
      />
      <div className="room-desk" inert={away}>
        {props.children}
      </div>
      {ready && !elsewhere && !away && canStand && (
        <button type="button" className="room-stand" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={stand}>
          {T.STAND}
        </button>
      )}
      {away && (
        <div className="room-hud">
          <div className="room-osd">
            <span>▶ PLAY</span>
            <span>SP</span>
          </div>
          <div className="room-osd room-osd-date">{osdClock(props.info.clock)}</div>
          <div className="room-dot" />
          {hud.label && <div className="room-label">{touch ? hud.label : `[E] ${hud.label}`}</div>}
          {hud.line && (
            <div className="room-line" role="status">
              {hud.line}
            </div>
          )}
          {touch ? (
            <div className="room-pad">
              {PAD.map(([mark, code, name]) => (
                <button
                  key={code}
                  type="button"
                  aria-label={name}
                  onPointerDown={(e) => {
                    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
                    world.current.keys.add(code);
                  }}
                  onPointerUp={() => world.current.keys.delete(code)}
                  onPointerLeave={() => world.current.keys.delete(code)}
                  onPointerCancel={() => world.current.keys.delete(code)}
                  onContextMenu={(e) => e.preventDefault()}
                >
                  {mark}
                </button>
              ))}
              <button type="button" onClick={interact}>
                {T.TOUCH}
              </button>
              <button type="button" onClick={sit}>
                {T.SIT}
              </button>
            </div>
          ) : (
            <div className="room-keys">{T.KEYS}</div>
          )}
        </div>
      )}
    </div>
  );
}

const count_ = (l: readonly string[]) => l.join("\n");
/** 불을 꺼도 완전히 캄캄하지는 않다 */
const ambient = (f: number): V3 => [0.06 + 0.36 * f, 0.066 + 0.38 * f, 0.125 + 0.28 * f];

function context(w: { ajar: boolean; feetVisible: boolean; knocks: number; room: RoomState; heard: Heard; fog: number }, i: RoomInfo, now: number): Ctx {
  return { night: i.night, connected: i.connected, now, odd: strange(i.night, i.clock), ajar: w.ajar, clues: i.clues, feetVisible: w.feetVisible, knock: w.knocks > 0 && !w.room.opened, sleepy: canSleep(i.clock), air: airNow(i.night, i.clock, w.heard), fogged: w.fog >= 1, handle: i.handle };
}
