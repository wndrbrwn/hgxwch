import * as T from "../text/front";
import { useCallback, useState } from "react";
import { useSetBarName } from "../game/barName";
import { useGame } from "../game/GameProvider";
import { minutesToY2K } from "../game/y2k";
import { noticesFor } from "../text/notices";
import { Fortune } from "./Fortune";
import { Menu } from "./Menu";
import { MenuArt, paintCity } from "./MenuArt";
import { Omok } from "./Omok";
import { Settings } from "./Settings";
import { Typing } from "./Typing";
import { Usage } from "./Usage";

/** 게임 시계("1999-12-28T23:00:00", 현지 시각 그대로) → 2000년 1월 1일 0시까지 남은 시간 줄. 지났으면 null */
export function millenniumLine(gameClock: string | null | undefined): string | null {
  const min = minutesToY2K(gameClock);
  if (min === null) return null;
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  return T.untilY2K(d, h, min % 60);
}

export function MainMenu() {
  const { advance, state } = useGame();
  const y2k = millenniumLine(state.session?.game_clock);
  const night = state.session?.night ?? "n1";
  const clock = state.session?.game_clock;
  const paint = useCallback((c: CanvasRenderingContext2D) => paintCity(c, night, clock), [night, clock]);
  const [open, setOpen] = useState<"settings" | "omok" | "typing" | "fortune" | "usage" | null>(null);
  useSetBarName(open && T.MAIN[open]);
  if (open === "settings") return <Settings onClose={() => setOpen(null)} />;
  if (open === "typing") return <Typing onClose={() => setOpen(null)} />;
  if (open === "fortune") return <Fortune onClose={() => setOpen(null)} />;
  if (open === "usage") return <Usage onClose={() => setOpen(null)} />;
  if (open === "omok") return <Omok onClose={() => setOpen(null)} />;
  return (
    <Menu
      title={T.MAIN.title}
      art={<MenuArt paint={paint} label={T.MAIN.art} />}
      side={{ title: T.MAIN.notices, rows: noticesFor(night) }}
      header={y2k ? [y2k] : undefined}
      items={[
        { key: "1", label: T.MAIN.club, to: "club" },
        { key: "2", label: T.MAIN.omok, run: () => setOpen("omok") },
        { key: "3", label: T.MAIN.typing, run: () => setOpen("typing") },
        { key: "4", label: T.MAIN.fortune, run: () => setOpen("fortune") },
        { key: "5", label: T.MAIN.usage, run: () => setOpen("usage") },
        { key: "9", label: T.MAIN.settings, run: () => setOpen("settings") },
        // 접속 종료 = 오늘 밤을 끝낸다. 서버가 가로막을 수 있다 (act1 ev_quit_before_222)
        { key: "0", label: T.MAIN.quit, run: () => void advance() },
      ]}
    />
  );
}
