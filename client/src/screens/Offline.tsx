// 오프라인 장면 (4막 PC방). VHS로 찍은 화면 위에 날짜·재생 표시, 형광등, 노트북, 대화창이 얹힌다.
// 정전은 조용히: 형광등은 하나씩 꺼지고, 소리·번쩍임·부드러운 전환은 없다 (horror_direction).
import { useEffect, useState } from "react";
import { useGame } from "../game/GameProvider";
import type { Stage } from "../game/state";
import { Line } from "./ChatRoom";
import { Prompt } from "./Prompt";

const PLACES: Record<string, string> = { sc_pcbang: "신촌 사거리 PC방", sc_home: "집" };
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
    <div aria-label="형광등" className="of-lights" key={lights?.n ?? 0}>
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

function Laptop({ laptop }: { laptop: Stage["laptop"] }) {
  const to = laptop.shift?.to ?? "blue";
  return (
    <div
      className={`of-laptop of-${to === "grey" || to === "gray" ? "grey" : "blue"}`}
      style={laptop.shift ? { transitionDuration: `${laptop.shift.overSec}s` } : undefined}
      role="region"
      aria-label="노트북"
    >
      <div>{laptop.clock ?? ""}</div>
    </div>
  );
}

export function Offline() {
  const { state, say } = useGame();
  const s = state.session;
  const stage = state.stage;
  const [left, setLeft] = useState<number | null>(s?.countdown_seconds ?? null);
  useEffect(() => {
    setLeft(s?.countdown_seconds ?? null);
    if (s?.countdown_seconds == null) return;
    const id = setInterval(() => setLeft((v) => (v == null ? v : Math.max(0, v - 1))), 1000);
    return () => clearInterval(id);
  }, [s?.countdown_seconds]);

  const place = s?.scene ? (PLACES[s.scene] ?? "") : "";
  return (
    <div className="of-vhs">
      <div className="dim">{`▶ PLAY  SP   ${(s?.game_clock ?? "").replace("T", " ").slice(0, 16)}${place ? `   ${place}` : ""}`}</div>
      {left != null && <div className="hi">{`남은 시간 ${fmtCountdown(left)}`}</div>}
      <Lights lights={stage.lights} />
      {stage.turn && <Turn turn={stage.turn} />}
      {stage.laptop.on && <Laptop laptop={stage.laptop} />}
      <div>{"─".repeat(60)}</div>
      <div role="log">
        {state.log.map((l, i) => (
          <Line key={l.kind === "npc" ? l.id : `${l.kind}-${i}`} line={l} />
        ))}
      </div>
      <Prompt onSubmit={(t) => void say(t)} />
    </div>
  );
}
