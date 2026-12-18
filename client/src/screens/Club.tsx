import { Menu } from "./Menu";

export function Club() {
  return (
    <Menu
      title="별빛통신"
      items={[
        { key: "1", label: "게시판", to: "bbs" },
        { key: "2", label: "자료실", to: "archive" },
        { key: "3", label: "대화방 3 - 새벽 수다방", to: "chat_room" },
        { key: "0", label: "이전 메뉴", to: "main_menu" },
      ]}
    />
  );
}
