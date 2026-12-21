import { useState } from "react";
import { useGame } from "../game/GameProvider";
import { Menu } from "./Menu";
import { Settings } from "./Settings";

const Y2K = Date.UTC(2000, 0, 1, 0, 0, 0);

/** 게임 시계("1999-12-28T23:00:00", 현지 시각 그대로) → 2000년 1월 1일 0시까지 남은 시간 줄. 지났으면 null */
export function millenniumLine(gameClock: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(gameClock ?? "");
  if (!m) return null;
  const now = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  const min = Math.floor((Y2K - now) / 60000);
  if (min <= 0) return null;
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  return `★ 2000년까지 ${d}일 ${h}시간 ${min % 60}분 ★`;
}

export function MainMenu() {
  const { advance, state } = useGame();
  const y2k = millenniumLine(state.session?.game_clock);
  const [open, setOpen] = useState(false);
  if (open) return <Settings onClose={() => setOpen(false)} />;
  return (
    <Menu
      title="누리넷 메인 메뉴"
      header={y2k ? [y2k] : undefined}
      items={[
        { key: "1", label: "동호회 - 별빛통신", to: "club" },
        { key: "9", label: "환경 설정", run: () => setOpen(true) },
        // 접속 종료 = 오늘 밤을 끝낸다. 서버가 가로막을 수 있다 (act1 ev_quit_before_222)
        { key: "0", label: "접속 종료", run: () => void advance() },
      ]}
    />
  );
}
