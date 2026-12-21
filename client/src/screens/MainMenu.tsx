import { useState } from "react";
import { useGame } from "../game/GameProvider";
import { Menu } from "./Menu";
import { Settings } from "./Settings";

export function MainMenu() {
  const { advance } = useGame();
  const [open, setOpen] = useState(false);
  if (open) return <Settings onClose={() => setOpen(false)} />;
  return (
    <Menu
      title="누리넷 메인 메뉴"
      items={[
        { key: "1", label: "동호회 - 별빛통신", to: "club" },
        { key: "9", label: "환경 설정", run: () => setOpen(true) },
        // 접속 종료 = 오늘 밤을 끝낸다. 서버가 가로막을 수 있다 (act1 ev_quit_before_222)
        { key: "0", label: "접속 종료", run: () => void advance() },
      ]}
    />
  );
}
