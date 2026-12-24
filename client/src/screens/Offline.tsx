// 오프라인 장면 (4막 PC방). VHS로 찍은 화면 위에 날짜·재생 표시, 형광등, 노트북, 대화창이 얹힌다.
// 정전은 조용히: 형광등은 하나씩 꺼지고, 소리·번쩍임·부드러운 전환은 없다 (horror_direction).
import { HR } from "./hr";
import * as T from "../text/pcbang";
import { MEMO, memoSheet } from "../text/memo";
import { NO_SUCH_NUMBER } from "../text/lists";
import { type CSSProperties, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ScrollPane } from "../fx/Monitor";
import { PcbangWalk } from "../fx/PcbangWalk";
import { nightEnd, NIGHT_ENDS } from "../scenes/nightEnd";
import { hallway } from "../scenes/hallway";
import { notebook, NOTEBOOKS, RULE_NOTE } from "../scenes/notebook";
import { LAPTOP_SHOTS, pcbang, SEAT_GIFTS, SHOTS, type SeatGift } from "../scenes/pcbang";
import { parsePrintout, printout } from "../scenes/printout";
import { SceneCanvas } from "../scenes/SceneCanvas";
import { useGame } from "../game/GameProvider";
import { HALLWAY, PHONE_STILL, RULE_NOTE_STILL, SCREEN_STILLS, STILL_ZOOM, TURN_STILL, WALK_STILL } from "../game/stills";
import { firstTime } from "../game/save";
import type { Stage } from "../game/state";
import { Line } from "./ChatRoom";
import { Letter } from "./Letter";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";
import { RuleNote } from "./RuleNote";

const LIGHTS = 6;
// 뒷모습이 고개를 돌리는 단계. 얼굴은 끝내 그리지 않는다.
const TURN_FRAMES = ["▀██▀", "▀██▄", "▀█▌▄", "▀▌ ▄", "▀▌ ▖"];

export function fmtCountdown(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

/** i번째 형광등이 꺼지는 시각(초). one_by_one이면 over_sec에 걸쳐 차례로, 아니면 한꺼번에. */
export function lightOffDelay(i: number, lights: NonNullable<Stage["lights"]>): number {
  return lights.oneByOne ? (lights.overSec * i) / Math.max(1, LIGHTS - 1) : 0;
}

function Lights({ lights }: { lights: Stage["lights"] }) {
  return (
    <div aria-label={T.LABEL.lights} className="of-lights" key={lights?.n ?? 0}>
      {Array.from({ length: LIGHTS }, (_, i) => (
        <span
          key={i}
          className={lights ? "of-light off" : "of-light"}
          style={lights ? { animationDelay: `${lightOffDelay(i, lights)}s` } : undefined}
        >
          ▭
        </span>
      ))}
    </div>
  );
}

function Turn({ turn }: { turn: NonNullable<Stage["turn"]> }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    setI(0);
    const step = (turn.sec * 1000) / (TURN_FRAMES.length - 1);
    const id = setInterval(() => setI((v) => Math.min(TURN_FRAMES.length - 1, v + 1)), step);
    return () => clearInterval(id);
  }, [turn]);
  return (
    <div className="dim" aria-label={turn.target}>
      {TURN_FRAMES[i]}
    </div>
  );
}

/** 23번 자리 고개 돌리기 단계 수. 한 단계씩 끊어 움직인다 (부드럽게 돌지 않는다) */
export const TURN_STEPS = 8;
/** 끝까지 가도 이만큼만 돈다. 귀와 턱 윤곽까지, 얼굴은 보이지 않는다 */
export const TURN_MAX = 0.7;

/** 예비 그림으로 볼 때 고개가 도는 그림 수 (seat_23_back_1~4.png, scripts/gen_stills.mjs) */
export const TURN_PICTURES = 4;

/** 3D를 못 쓸 때: 고개를 돌린 그림을 원래 그림 위에서 차례로 바꾼다. 미리 다 불러 둬서 깜빡이지 않는다 */
function TurnOnStill({ turn }: { turn: NonNullable<Stage["turn"]> }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    setI(0);
    const id = setInterval(() => setI((v) => Math.min(TURN_PICTURES, v + 1)), (turn.sec * 1000) / TURN_PICTURES);
    return () => clearInterval(id);
  }, [turn]);
  return Array.from({ length: TURN_PICTURES }, (_, k) => (
    <img key={k} src={`${STILL_DIR}/${TURN_STILL}_${k + 1}.png`} alt="" style={{ position: "absolute", inset: 0, visibility: i === k + 1 ? "visible" : "hidden" }} />
  ));
}

function Laptop({ laptop, children }: { laptop: Stage["laptop"]; children?: ReactNode }) {
  const to = laptop.shift?.to ?? "blue";
  return (
    <div
      className={`of-laptop of-${to === "grey" || to === "gray" ? "grey" : "blue"}`}
      style={laptop.shift ? { transitionDuration: `${laptop.shift.overSec}s` } : undefined}
      role="region"
      aria-label={T.LABEL.laptop}
    >
      <div>{laptop.clock ?? ""}</div>
      {children}
    </div>
  );
}

/**
 * VHS 정지 화면. 그림은 /assets/vhs/stills/<id>.png (3D를 못 쓸 때 본다, scripts/gen_stills.mjs).
 * 파일이 없으면 테이프 잡음 화면으로 대신한다. id는 화면에 쓰지 않는다.
 * 어떤 그림을 띄울지는 서버 vhs_still이 먼저, 그 사이는 game/stills.ts가 고른다.
 */
export const STILL_DIR = "/assets/vhs/stills";
export { STILL_ZOOM };

/** 형광등이 꺼지는 만큼 그림도 계단식으로 어두워진다 (등 하나에 한 단계, 부드럽게 번지지 않는다) */
export function stillDimStyle(lights: Stage["lights"]): CSSProperties | undefined {
  if (!lights) return undefined;
  return lights.oneByOne
    ? // 등 i가 overSec*i/(LIGHTS-1)초에 꺼지므로, 한 칸 길이가 그 간격인 LIGHTS 계단 (첫 칸은 0초에)
      { animation: `of-still-dim ${Math.max(0.01, (lights.overSec * LIGHTS) / (LIGHTS - 1))}s steps(${LIGHTS}, start) forwards` }
    : { animation: "of-still-dim 0.01s steps(1) forwards" };
}

export function Flat({ onMount }: { onMount(): void }) {
  useEffect(onMount, [onMount]);
  return null;
}

/** PC방 안의 정지 화면은 걷기 장면과 같은 방을 그 자리 카메라로 찍는다. WebGL이 없으면 그림 파일로 */
function PcbangShot({ id, lights, turn, fallback }: { id: string; lights: Stage["lights"]; turn: Stage["turn"]; fallback: ReactNode }) {
  const now = useRef({ lights, turn, lightsAt: 0, turnAt: 0 });
  const live = now.current;
  const shotId = useRef(id);
  shotId.current = id;
  // 노트북이 같으면 같은 방이다. 말하는 사람이 바뀔 때는 카메라만 옮긴다
  const laptop = LAPTOP_SHOTS[id];
  // 한 번 놓인 것은 다른 사람을 비추는 동안에도 그 자리에 있다
  const placed = useRef<SeatGift | undefined>(undefined);
  placed.current = SEAT_GIFTS[id] ?? placed.current;
  const gift = placed.current;
  if (live.lights !== lights) Object.assign(live, { lights, lightsAt: performance.now() });
  if (live.turn !== turn) Object.assign(live, { turn, turnAt: performance.now() });
  const def = useMemo(() => {
    return pcbang({
      laptop,
      gift,
      camera: (t) => {
        const shot = SHOTS[shotId.current]!;
        return { ...shot, yaw: shot.yaw + Math.sin(t * 0.4) * 0.006, pitch: shot.pitch + Math.sin(t * 0.63) * 0.005 };
      },
      turn: () => {
        const l = now.current;
        if (!l.turn) return 0;
        const p = Math.min(1, (performance.now() - l.turnAt) / 1000 / Math.max(1, l.turn.sec));
        return (Math.floor(p * TURN_STEPS) / TURN_STEPS) * TURN_MAX;
      },
      off: () => {
        const l = now.current;
        if (laptop === "midnight") return 5;
        // 카운터에는 비상등 하나가 남는다. 전화를 거는 동안 화면이 비지 않게
        if (l.lights && shotId.current === PHONE_STILL) return 4;
        if (!l.lights) return 0;
        const sec = (performance.now() - l.lightsAt) / 1000;
        return l.lights.oneByOne ? Math.min(5, Math.floor((sec / Math.max(1, l.lights.overSec)) * 5)) : 5;
      },
      typed: (t) => Math.floor(t * 1.5),
    });
  }, [laptop, gift]);
  return <SceneCanvas def={def} className="room-scene" label={T.LABEL.pcbang} fallback={fallback} />;
}

/** 밤이 끝난 내 방 (Modem). 달력은 그 밤이 끝난 아침 날짜 */
function NightEndShot({ id, fallback }: { id: string; fallback: ReactNode }) {
  const def = useMemo(() => nightEnd(NIGHT_ENDS[id]!, 27 + Number(id.slice(-1))), [id]);
  return <SceneCanvas def={def} className="room-scene" label={T.LABEL.myRoom} fallback={fallback} />;
}

/** 책상 위 수첩. corner면 모서리로 몸을 기울인다 */
function NotebookShot({ id, corner, fallback }: { id: string; corner: boolean; fallback: ReactNode }) {
  const near = useRef(corner);
  near.current = corner;
  const def = useMemo(() => notebook(id, () => near.current), [id]);
  return <SceneCanvas def={def} className="room-scene" label={T.LABEL.notebook} fallback={fallback} />;
}

/** 0000이 내민 프린터 용지. 수와 대화명은 id에 실려 온다 */
function PrintoutShot({ id, fallback }: { id: string; fallback: ReactNode }) {
  const def = useMemo(() => {
    const p = parsePrintout(id)!;
    return printout(p.count, p.handle);
  }, [id]);
  return <SceneCanvas def={def} className="room-scene" label={T.LABEL.printout} fallback={fallback} />;
}

function HallwayShot({ fallback }: { fallback: ReactNode }) {
  const def = useMemo(hallway, []);
  return <SceneCanvas def={def} className="room-scene" label={T.LABEL.hallway} fallback={fallback} />;
}
/** 책상 위에 편 것: 은하수의 수첩이거나 내 규칙 노트 */
const isBook = (id: string) => id in NOTEBOOKS || id === RULE_NOTE;
/** 3D로 찍는 정지 화면인가. 아니면 그림 파일 */
export const isShot = (id: string) => id in SHOTS || id in NIGHT_ENDS || isBook(id) || id === HALLWAY || parsePrintout(id) !== null;

/** 이름으로 부르는 3D 컷: PC방 자리나 내 방 */
export function SceneShot({ id, fallback }: { id: string; fallback: ReactNode }) {
  if (SHOTS[id]) return <PcbangShot id={id} lights={null} turn={null} fallback={fallback} />;
  if (id === HALLWAY) return <HallwayShot fallback={fallback} />;
  if (isBook(id)) return <NotebookShot key={id} id={id} corner={false} fallback={fallback} />;
  return NIGHT_ENDS[id] ? <NightEndShot key={id} id={id} fallback={fallback} /> : null;
}

export function Still({ id, lights = null, turn = null, corner = false, children }: { id: string; corner?: boolean; lights?: Stage["lights"]; turn?: Stage["turn"]; children?: ReactNode }) {
  const [missing, setMissing] = useState(false);
  // 정전 뒤 노트북은 어두운 채로 찍혀 있고, 카운터에는 비상등이 남는다
  const style = id === SCREEN_STILLS.laptop ? undefined : lights && id === PHONE_STILL ? { filter: "brightness(0.5)" } : stillDimStyle(lights);
  const [flat, setFlat] = useState(false);
  const flatten = useCallback(() => setFlat(true), []);
  if (isShot(id) && !flat)
    return (
      <div className="of-still shot" aria-label={T.LABEL.still} data-still={id}>
        {parsePrintout(id) ? <PrintoutShot id={id} fallback={<Flat onMount={flatten} />} /> : id === HALLWAY ? <HallwayShot fallback={<Flat onMount={flatten} />} /> : isBook(id) ? <NotebookShot id={id} corner={corner} fallback={<Flat onMount={flatten} />} /> : SHOTS[id] ? <PcbangShot id={id} lights={lights} turn={turn} fallback={<Flat onMount={flatten} />} /> : <NightEndShot id={id} fallback={<Flat onMount={flatten} />} />}
        <span className="of-still-osd">▶ PLAY</span>
      </div>
    );
  return (
    <div className="of-still" aria-label={T.LABEL.still} data-still={id}>
      {missing ? (
        <img src="/assets/vhs/noise_03.png" alt="" style={style} />
      ) : (
        <img src={`${STILL_DIR}/${encodeURIComponent(SEAT_GIFTS[id] ? WALK_STILL : parsePrintout(id) ? "sysop_back" : id)}.png`} alt="" style={style} onError={() => setMissing(true)} />
      )}
      {children && <div style={{ position: "absolute", inset: 0, ...style }}>{children}</div>}
      <span className="of-still-osd">❚❚ STILL</span>
    </div>
  );
}

/** 이름 목록이 한 줄씩 드러난다 (트래커 샘플 이름 칸). 효과 끔이면 한 번에 */
export const REVEAL_STEP_MS = 1500;
function Reveal({ list, fx }: { list: NonNullable<Stage["list"]>; fx: number }) {
  const [n, setN] = useState(fx > 0 ? 0 : list.names.length);
  useEffect(() => {
    if (n >= list.names.length) return;
    const t = setTimeout(() => setN((v) => v + 1), REVEAL_STEP_MS);
    return () => clearTimeout(t);
  }, [n, list.names.length]);
  return (
    <div className="of-list" role="list" aria-label={list.title}>
      <div className="dim">{list.title}</div>
      {list.names.slice(0, n).map((name, i) => (
        <div key={i} role="listitem">{`${String(i + 1).padStart(2, "0")}  ${name}`}</div>
      ))}
    </div>
  );
}

/** 편지는 일곱 통이다. 서버도 꼭 일곱 명일 때만 받는다 */
export const LETTERS = 7;
/** 서버가 같은 사람으로 세는 이름 (전각·★·대소문자만 다른 것) */
const sameName = (h: string) => h.normalize("NFKC").replace(/★/g, "").toLowerCase();
/** 적어 둔 사람들(had)에 입력("a, b c")을 보탠다. 빈 값과 이미 적은 사람은 버리고 일곱까지만 */
export function addRecipients(had: readonly string[], text: string): string[] {
  const out = [...had];
  for (const t of text.split(/[,\s]+/)) if (sameName(t) && out.length < LETTERS && !out.some((h) => sameName(h) === sameName(t))) out.push(t);
  return out;
}

const isNumber = (t: string) => /^\d*$/.test(t.normalize("NFKC").trim());

type Step = { kind: "pick" } | { kind: "send" } | { kind: "page" };

/** 자정 선택. 서버가 보낸(지금 보이는) 선택지만 번호로 보여 준다. */
/** 엔딩 D 통화: 신호가 가고, 수화기 너머 한 마디 (act4 endings.D, pisces 스크립트) 뒤에 입력할 수 있다 */
export const RING_MS = 4000;

function Phone({ fx, onPicked }: { fx: number; onPicked(): void }) {
  const [phase, setPhase] = useState(fx > 0 ? 0 : 2);
  useEffect(() => {
    if (phase >= 2) onPicked();
  }, [phase, onPicked]);
  useEffect(() => {
    if (phase >= 2) return;
    const t = setTimeout(() => setPhase((p) => p + 1), RING_MS);
    return () => clearTimeout(t);
  }, [phase]);
  return (
    <>
      <div className="dim">{T.RINGING}</div>
      {phase >= 1 && <div className="dim">{T.RINGING}</div>}
      {phase >= 2 && <div>{T.PHONE_HELLO}</div>}
    </>
  );
}

/** draft: 선택지가 뜨는 순간 치고 있던 말. 숫자만 쳤으면 이어받지 않는다 (엔터 한 번에 결말을 고르지 않게) */
function Choices({ options, draft }: { options: { id: string; label: string }[]; draft: string }) {
  const { state, say, choose, timing, showStill } = useGame();
  const [step, setStep] = useState<Step>({ kind: "pick" });
  // 전화를 걸다 말았으면(뒤로, 새로 고침) 다시 노트북 앞이다
  const atPhone = state.stage.still?.id === PHONE_STILL;
  useEffect(() => {
    if (step.kind === "pick" && atPhone) showStill(SCREEN_STILLS.laptop!);
  }, [step.kind, atPhone, showStill]);
  const [msg, setMsg] = useState<string | null>(null);
  const [to, setTo] = useState<string[]>([]);
  // 받기 전에는 말해도 들리지 않는다
  const [picked, setPicked] = useState(false);
  const onPicked = useCallback(() => setPicked(true), []);
  const send = async (req: Omit<Parameters<typeof choose>[0], "recipients"> & { recipients?: string[] }) => {
    await choose({ recipients: [], ...req });
  };
  const submit = (t: string) => {
    setMsg(null);
    if (step.kind === "send") {
      const recipients = addRecipients(to, t);
      if (recipients.length === to.length && to.length < LETTERS) return setMsg(sameName(t.replace(/[,\s]/g, "")) ? T.WRITTEN_ALREADY : T.ASK_HANDLE);
      setTo(recipients);
      return recipients.length === LETTERS ? void send({ choice: "mc_send", recipients }) : undefined;
    }
    if (step.kind === "page") return picked ? void send({ choice: "mc_page", reply_text: t.slice(0, 200) }) : setMsg(T.NOT_PICKED_UP);
    const o = options[Number(t) - 1];
    // 번호가 아니면 옆 사람들에게 한 말이다. 버리면 힘들다는 말에도 상담 안내가 뜨지 않는다
    if (!o && T.isStrayCommand(t)) return setMsg(T.NOT_HERE);
    if (!o && !isNumber(t)) return void say(t, "offline");
    if (!o) return setMsg(NO_SUCH_NUMBER);
    if (o.id === "mc_send") {
      setTo([]);
      setStep({ kind: "send" });
    }
    else if (o.id === "mc_page") {
      showStill(PHONE_STILL);
      setPicked(false);
      setStep({ kind: "page" });
    }
    else if (o.id === "mc_keep" || o.id === "mc_tell") void send({ choice: o.id });
  };
  return (
    <div>
      {step.kind === "pick" &&
        options.map((o, i) => (
          <div key={o.id} className="hi">
            <Pick input={String(i + 1)} onPick={submit}>{`${i + 1}. ${o.label}`}</Pick>
          </div>
        ))}
      {step.kind === "send" && (
        <>
          <div className="dim">{T.ASK_SEVEN}</div>
          <div className="hi">{T.recipientsLine(to, LETTERS)}</div>
        </>
      )}
      {step.kind === "page" && <Phone fx={timing.fx} onPicked={onPicked} />}
      {msg && <div className="sys">{msg}</div>}
      <Prompt
        label={step.kind === "pick" ? T.CHOOSE_PROMPT : "> "}
        initial={isNumber(draft) ? "" : draft}
        onSubmit={submit}
        onBack={step.kind === "pick" ? undefined : () => setStep({ kind: "pick" })}
      />
    </div>
  );
}

/** 집을 나서는 현관은 PC방 그림이 바로 뒤따라와도 이만큼은 보여 준다 */
export const HALLWAY_MS = 5000;

export function Offline() {
  const { state, say, timing, act, showStill } = useGame();
  const s = state.session;
  const stage = state.stage;
  // 확대할 수 있는 그림을 한 번 받았으면, 다른 그림이 떠 있어도 다시 펴서 확대할 수 있다
  const zoomTarget = stage.zoom;
  const zoomRegion = zoomTarget ? STILL_ZOOM[zoomTarget] : undefined;
  const [zoomed, setZoomed] = useState<string | null>(null);
  const zoom = async () => {
    if (!zoomTarget || !zoomRegion) return;
    if (stage.still?.id !== zoomTarget) showStill(zoomTarget);
    const res = await act({ type: "media", action: "zoom", target: zoomTarget, region: zoomRegion });
    if (!res) return; // 닿지 않았으면 본 것이 아니다
    const found = res.events.some((e) => "step" in e && e.step === "clue");
    setZoomed(found ? T.ZOOM_FOUND : T.ZOOM_NOTHING);
  };
  // PC방에서도 규칙 노트(4막 작성자 지목)와 편지함은 화면 위에 겹쳐 연다. 서버 화면은 그대로 오프라인
  const [overlay, setOverlay] = useState<"rule_note" | "letter" | null>(null);
  // PC방 카운터에 말을 건다 (서버가 대답과 효과를 정한다. 한 번만 대답한다)
  const talkCounter = () => void act({ type: "command", command: T.TALK_COMMAND, target: "counter" });
  // 걷다가 펴면 걷기는 거기서 끝난다 (덮은 뒤 입구부터 다시 걷지 않게)
  const open = (o: "rule_note" | "letter") => {
    if (stage.choice) return;
    setWalkLogAt(null);
    setOverlay(o);
  };
  const draft = useRef("");
  const [stray, setStray] = useState(false);
  // 할 일 종이는 집 모니터 옆에 있다. 여기서는 외워 온 것을 떠올리듯 화면에 편다
  const memo = s?.memo ?? [];
  const [memoOpen, setMemoOpen] = useState(false);
  const submit = (t: string) => {
    setStray(false);
    const c = T.pcbangCommand(t.trim());
    if (c === "memo") return setMemoOpen((v) => !v);
    setMemoOpen(false);
    if (c === "counter") return talkCounter();
    if (c === "rule_note" || c === "letter") return open(c);
    // 확대할 것이 없으면 그냥 한 말이다
    if (c === "zoom" && zoomRegion) return void zoom();
    if (T.isStrayCommand(t.trim())) return setStray(true);
    void say(t, "offline");
  };
  const sid = s?.session_id ?? "";
  const [leaving, setLeaving] = useState(false);
  // 걷는 중이면 보여 줄 로그 줄 수 (정지 화면이 온 자리까지)
  const [walkLogAt, setWalkLogAt] = useState<number | null>(null);
  const walking = walkLogAt !== null && !leaving;
  // 빈자리 그림이 오면 입구에서 자리까지 걷는다 (act4 ev_arrive). 걷는 동안에는 그 그림 앞의 글만 보인다.
  // 현관이 먼저, 그다음 걷기. 둘 다 세션마다 한 번 (새로 고쳐도 되풀이하지 않는다)
  useLayoutEffect(() => {
    if (!sid || leaving) return;
    if (stage.hallway && firstTime(sid, "hallway") && timing.fx > 0) return setLeaving(true);
    if (stage.walk && firstTime(sid, "walk") && timing.fx > 0) setWalkLogAt(stage.walk.logAt);
  }, [stage.hallway, stage.walk, sid, timing.fx, leaving]);
  useEffect(() => {
    if (!leaving) return;
    const id = setTimeout(() => setLeaving(false), HALLWAY_MS);
    return () => clearTimeout(id);
  }, [leaving]);
  const endWalk = useCallback(() => setWalkLogAt(null), []);
  const logEnd = leaving ? stage.hallway?.logAt : walkLogAt;
  const shownLog = logEnd == null ? state.log : state.log.slice(0, logEnd);
  const still = leaving ? { id: HALLWAY, n: 0 } : stage.still;
  const [left, setLeft] = useState<number | null>(s?.countdown_seconds ?? null);
  useEffect(() => {
    setLeft(s?.countdown_seconds ?? null);
    if (s?.countdown_seconds == null) return;
    const id = setInterval(() => setLeft((v) => (v == null ? v : Math.max(0, v - 1))), 1000);
    return () => clearInterval(id);
  }, [s?.countdown_seconds]);

  if (overlay && !stage.choice) {
    const close = () => {
      // 규칙 노트를 덮고 돌아오면 책상에 펼쳐 둔 노트가 보인다 (23번 자리·정전 뒤에는 그대로)
      if (overlay === "rule_note" && !stage.turn && !stage.lights) showStill(RULE_NOTE_STILL);
      setOverlay(null);
    };
    return <div className="of-vhs of-over">{overlay === "rule_note" ? <RuleNote onExit={close} /> : <Letter onExit={close} />}</div>;
  }
  // 현관에 서 있는 동안 서버 시각과 장소는 벌써 PC방이다. 그 시각은 도착한 뒤에 보인다
  const place = leaving ? T.PLACES.sc_home! : s?.scene ? (T.PLACES[s.scene] ?? "") : "";
  const clock = leaving ? "" : (s?.game_clock ?? "").replace("T", " ").slice(0, 16);
  return (
    <div className={`of-vhs of-play${stage.choice ? " choosing" : ""}`}>
      <div className="dim">{["▶ PLAY  SP", clock, place].filter(Boolean).join("   ")}</div>
      {left != null && <div className="hi">{T.timeLeft(fmtCountdown(left))}</div>}
      <Lights lights={stage.lights} />
      {/* 그림이 없을 때만 글자로 고개를 돌린다 (정전 뒤 노트북 그림 위에는 남기지 않는다) */}
      {stage.turn && !stage.still && !walking && <Turn turn={stage.turn} />}
      {/* 그림 오른쪽 칸에 확대·노트북을 둔다. 아래로 쌓으면 화면을 넘쳐 그림이 위로 밀려난다 */}
      <div className="of-top">
        {walking ? <PcbangWalk fx={timing.fx} onDone={endWalk} /> : still && (
            <Still key={SHOTS[still.id] ? "pcbang" : still.n} id={still.id} lights={stage.lights} turn={still.id === TURN_STILL ? stage.turn : null} corner={zoomed !== null}>
              {stage.turn && still.id === TURN_STILL && <TurnOnStill turn={stage.turn} />}
            </Still>
          )}
        <div className="of-side">
          {zoomRegion && !stage.choice && (
            <div className="dim">
              <Pick input={T.ZOOM} onPick={submit}>
                {T.ZOOM_HINT}
              </Pick>
            </div>
          )}
          {zoomed && <div className="dim">{zoomed}</div>}
          {stage.laptop.on ? (
            <Laptop laptop={stage.laptop}>{stage.list && <Reveal key={stage.list.n} list={stage.list} fx={timing.fx} />}</Laptop>
          ) : (
            stage.list && <Reveal key={stage.list.n} list={stage.list} fx={timing.fx} />
          )}
        </div>
      </div>
      {/* 자정 선택 중에는 노트와 편지함을 펼 수 없다 */}
      {!stage.choice && (
        <div className="dim">
          <Pick input={T.RULES} onPick={submit}>
            {T.RULES_HINT}
          </Pick>
          {"   "}
          <Pick input={T.LETTERS_BOX} onPick={submit}>
            {T.LETTERS_HINT}
          </Pick>
          {s?.scene === "sc_pcbang" && !leaving && (
            <>
              {"   "}
              <Pick input={T.COUNTER} onPick={submit}>
                {T.COUNTER_HINT}
              </Pick>
            </>
          )}
          {memo.length > 0 && (
            <>
              {"   "}
              <Pick input={MEMO} onPick={submit}>
                {T.MEMO_HINT}
              </Pick>
            </>
          )}
        </div>
      )}
      <div>{HR}</div>
      {/* 그림은 위에 두고 로그 칸만 스크롤한다 (새 줄이 오면 맨 아래로) */}
      <ScrollPane role="log" className="of-log">
        {shownLog.map((l, i) => (
          <Line key={l.kind === "npc" ? l.id : `${l.kind}-${i}`} line={l} />
        ))}
      </ScrollPane>
      {memoOpen && !stage.choice && (
        <div className="sys" role="note" style={{ whiteSpace: "pre-wrap" }}>
          {memoSheet(memo)}
        </div>
      )}
      {stray && !stage.choice && <div className="sys">{T.NOT_HERE}</div>}
      {stage.choice ? <Choices options={stage.choice} draft={draft.current} /> : <Prompt history onChange={(t) => (draft.current = t)} onSubmit={submit} prefill={stage.prefill} fx={timing.fx} />}
    </div>
  );
}
