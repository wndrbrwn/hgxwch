// 4막 PC방: 입구에서 자리까지 걸어가는 30초 1인칭 장면 (act4.yaml ev_arrive optional_first_person).
// 통로 양쪽에 손님 뒷모습이 늘어서 있고, 끝에서 오른쪽 빈자리(양복 윗도리, 저 혼자 쳐지는 글자)로 고개를 돌린다.
// 마우스로 조금 둘러볼 수 있다. 아무도 돌아보지 않는다. 장면은 scenes/pcbang.ts.
import { AISLE, EMPTY_SEAT_TEXT, SKIP } from "../text/pcbang";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Camera } from "../room3d/engine";
import { EMPTY_ROW, pcbang } from "../scenes/pcbang";
import { SceneCanvas } from "../scenes/SceneCanvas";

export { EMPTY_ROW };
export const WALK_SEC = 30;
const TICK_MS = 250;

export interface WalkCamera {
  /** 앞으로 간 거리 (m) */
  z: number;
  /** 오른쪽으로 돌린 정도 (0~1) */
  pan: number;
  /** 걸음에 따른 위아래 흔들림 (m) */
  bob: number;
}

/** 진행(0~1)에 따른 카메라. 0~0.7 걷기, 0.7~0.85 빈자리 앞에서 오른쪽으로 돌기, 나머지는 멈춰 본다 */
export function walkCamera(progress: number): WalkCamera {
  const p = Math.min(1, Math.max(0, progress));
  const walk = Math.min(1, p / 0.7);
  return {
    z: (EMPTY_ROW - 0.55) * walk,
    pan: Math.min(1, Math.max(0, (p - 0.7) / 0.15)),
    bob: walk > 0 && walk < 1 ? Math.sin(walk * Math.PI * 38) * 0.022 : 0,
  };
}

/** 끝에서 오른쪽으로 도는 각도 (라디안). 빈자리 모니터를 마주 본다 */
export const MAX_YAW = 1.3;
/** 마우스로 둘러볼 수 있는 각도 */
export const LOOK_YAW = 0.55;

export function walkView(progress: number, look: { x: number; y: number }): Camera {
  const c = walkCamera(progress);
  return {
    pos: [-0.12 * c.pan + Math.sin(c.z * 1.2) * 0.03, 1.55 + c.bob - 0.12 * c.pan, 0.6 - c.z],
    yaw: -c.pan * MAX_YAW - look.x * LOOK_YAW * (1 - c.pan * 0.6),
    pitch: -0.05 - c.pan * 0.22 - look.y * 0.18,
    fov: 1.0 - c.pan * 0.12,
  };
}

/** 장면을 그릴 수 없는 기기에서는 까만 화면으로 기다리게 하지 않고 바로 자리로 간다 */
function Skip({ onMount }: { onMount: () => void }) {
  useEffect(onMount, [onMount]);
  return null;
}

/** 30초 동안 걷고 onDone. 스페이스(입력칸이 비었을 때)·클릭으로 건너뛴다. 효과 끔(fx 0)이면 바로 끝낸다. */
export function PcbangWalk({ fx, onDone }: { fx: number; onDone: () => void }) {
  const [tick, setTick] = useState(0);
  const look = useRef({ x: 0, y: 0 });
  const total = (WALK_SEC * 1000) / TICK_MS;
  const scene = useMemo(
    () =>
      pcbang({
        camera: (t) => walkView(t / WALK_SEC, look.current),
        turn: () => 0,
        off: () => 0,
        typed: (t) => Math.floor(Math.max(0, t / WALK_SEC - 0.8) * EMPTY_SEAT_TEXT.length * 6),
      }),
    [],
  );
  useEffect(() => {
    if (fx <= 0) return onDone();
    const id = setInterval(() => setTick((t) => t + 1), TICK_MS);
    const key = (e: KeyboardEvent) => {
      // 대화창에 글을 치는 중이면 띄어쓰기로 받는다 (빈 입력칸일 때만 건너뛰기)
      const t = e.target;
      if (t instanceof HTMLInputElement && t.value !== "") return;
      if (e.key === " ") {
        e.preventDefault();
        onDone();
      }
    };
    const move = (e: PointerEvent) => {
      look.current = { x: (e.clientX / window.innerWidth) * 2 - 1, y: (e.clientY / window.innerHeight) * 2 - 1 };
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointermove", move);
    return () => {
      clearInterval(id);
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointermove", move);
    };
  }, [fx, onDone]);
  useEffect(() => {
    if (tick >= total) onDone();
  }, [tick, total, onDone]);
  if (fx <= 0) return null;
  return (
    <div className="of-walk" onClick={onDone}>
      <SceneCanvas def={scene} className="of-walk-scene" label={AISLE} fallback={<Skip onMount={onDone} />} />
      <span className="of-still-osd">▶ PLAY</span>
      <span className="of-walk-skip">{SKIP}</span>
    </div>
  );
}
