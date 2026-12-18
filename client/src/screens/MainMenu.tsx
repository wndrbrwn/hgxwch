import { Menu } from "./Menu";

export function MainMenu() {
  return (
    <Menu
      title="누리넷 메인 메뉴"
      items={[{ key: "1", label: "동호회 - 별빛통신", to: "club" }]}
    />
  );
}
