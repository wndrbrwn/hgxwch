import { useState } from "react";
import { Menu } from "./Menu";
import { Settings } from "./Settings";

export function MainMenu() {
  const [open, setOpen] = useState(false);
  if (open) return <Settings onClose={() => setOpen(false)} />;
  return (
    <Menu
      title="누리넷 메인 메뉴"
      items={[
        { key: "1", label: "동호회 - 별빛통신", to: "club" },
        { key: "9", label: "환경 설정", run: () => setOpen(true) },
      ]}
    />
  );
}
