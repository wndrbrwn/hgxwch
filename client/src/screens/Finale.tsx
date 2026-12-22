// 자정에 고른 직후의 장면. 서버가 준 줄(ChoiceResponse.scene)을 한 줄씩, 그 줄에 맞는 컷 위에 보여 준다.
// 읽을 만큼 머문 뒤 저절로 넘어가고, 아무 키나 눌러도 다음 줄로 간다. 다 끝나면 2007년 공지로 이어진다.
import { useEffect, useState } from "react";
import { RoomScene } from "../fx/RoomScene";
import { Flat, SceneShot } from "./Offline";

export interface FinaleLine {
  kind: "say" | "text" | "screen" | "system" | "narration" | "thought";
  text: string;
  who?: string;
}

/** 서버 장면 이벤트 → 화면 줄. 독백은 줄마다 나눈다. 모르는 단계는 건너뛴다 */
export function finaleLines(events: readonly unknown[]): FinaleLine[] {
  return events.flatMap((raw): FinaleLine[] => {
    const e = raw as { step?: string; text?: string; line?: string; handle?: string; lines?: string[] };
    switch (e.step) {
      case "chat": return [{ kind: "say", text: e.line ?? "", who: e.handle ?? "" }];
      case "narration": return [{ kind: "narration", text: e.text ?? "" }];
      case "text_insert": return [{ kind: "text", text: e.text ?? "" }];
      case "screen_insert": return [{ kind: "screen", text: e.text ?? "" }];
      case "system_msg": return [{ kind: "system", text: e.text ?? "" }];
      case "monologue": return (e.lines ?? []).map((text) => ({ kind: "thought", text }));
      default: return [];
    }
  });
}

/**
 * 배드 엔딩의 장면. 서버가 고른 순간이 아니라 접속이 끊기며 오므로 클라이언트가 갖고 있다.
 * 발자국은 타이틀의 골목에 난 그것이다. 무슨 일인지는 말하지 않는다. ai_tell: 에이전트가 씀
 */
export const BAD_SCENE: readonly FinaleLine[] = [
  { kind: "screen", text: "NO CARRIER" },
  { kind: "narration", text: "다시 건다. 신호가 가지 않는다." },
  { kind: "narration", text: "전화선은 꽂혀 있다." },
  { kind: "narration", text: "눈이 그쳤다. 발자국이 창 앞에서 끝나 있다." },
  { kind: "narration", text: "엄마가 방문을 연다." },
  { kind: "narration", text: "불을 켜 보고, 끄고, 닫는다." },
  { kind: "narration", text: "나는 의자에 앉아 있다." },
];

/** 엔딩별 컷. content/acts/act4.yaml endings.scene의 줄 순서와 맞춘다. "tape"는 동생 방, "dark"는 아무것도 없는 화면 */
export const FINALE_SHOTS: Readonly<Record<string, readonly string[]>> = {
  A: ["pcbang_entrance", "chulgeun_seat", "byeolsatang_back", "britpop_back", "sysop_back", "sysop_back", "room_n1", "room_n1", "room_n1", "room_n1"],
  B: ["dark", "chulgeun_seat", "byeolsatang_back", "britpop_back", "britpop_back", "room_n3", "home_hallway"],
  C: ["eunhasu_hands", "tape", "tape", "tape", "tape", "tape", "tape", "chulgeun_seat"],
  bad: ["room_n1", "room_n1", "room_n0", "room_n2", "room_n4", "room_n4", "room_n3"],
  D: ["counter_phone", "dawn3am_back", "dawn3am_back", "dawn3am_back", "eunhasu_hands", "notebook_reply", "notebook_reply"],
};
/** i번째 줄의 컷. 앞에 줄이 더 붙어 오면(은하수가 "응."이라고만 하고 나가는 장면) 그 줄들은 은하수 자리다 */
export function shotFor(ending: string, i: number, total: number): string {
  const shots = FINALE_SHOTS[ending] ?? [];
  const extra = Math.max(0, total - shots.length);
  return i < extra ? "eunhasu_hands" : (shots[i - extra] ?? "dark");
}

/** 한 줄에 머무는 시간. 긴 줄은 더 오래 */
export const lineMs = (text: string): number => 2600 + [...text].length * 75;

export function Finale(props: { ending: string; lines: readonly FinaleLine[]; fx: number; onDone(): void }) {
  const [i, setI] = useState(0);
  const { lines, onDone, fx } = props;
  const line = lines[i];
  useEffect(() => {
    if (!line) return onDone();
    const next = () => setI((n) => n + 1);
    const t = setTimeout(next, lineMs(line.text));
    // 고를 때 누른 엔터가 첫 줄까지 넘기지 않게, 눌러 둔 키의 반복은 뺀다
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing) return;
      e.preventDefault();
      next();
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", next);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointerdown", next);
    };
  }, [line, onDone]);
  if (!line) return null;
  const shot = shotFor(props.ending, i, lines.length);
  return (
    <div className="of-walk finale" data-shot={shot}>
      {fx > 0 && shot === "tape" && <RoomScene camera="toward_door" progress={i / lines.length} doorLight={false} />}
      {fx > 0 && shot !== "tape" && shot !== "dark" && <SceneShot id={shot} fallback={<Flat onMount={() => undefined} />} />}
      <div className={`finale-line finale-${line.kind}`} role="log" aria-label="장면">
        {line.kind === "say" ? `[${line.who}] ${line.text}` : line.text}
      </div>
    </div>
  );
}
