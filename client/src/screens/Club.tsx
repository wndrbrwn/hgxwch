import { useCallback } from "react";
import { useGame } from "../game/GameProvider";
import { Menu } from "./Menu";
import { MenuArt, paintStars } from "./MenuArt";

export function Club() {
  const { state } = useGame();
  const night = state.session?.night ?? "n1";
  const paint = useCallback((c: CanvasRenderingContext2D) => paintStars(c, night), [night]);
  return (
    <Menu
      title="별빛통신"
      art={<MenuArt paint={paint} label="별자리" />}
      side={{ title: "시삽 0000 알림", rows: ["게시판 도배 금지", "대화명 도용 금지", "자료실 바이러스 검사 필수", "남은 시간은 공지 참고 ※"] }}
      items={[
        { key: "1", label: "게시판", to: "bbs" },
        { key: "2", label: "자료실", to: "archive" },
        { key: "3", label: "대화방 3 - 새벽 수다방", to: "chat_room" },
        { key: "0", label: "이전 메뉴", to: "main_menu" },
      ]}
    />
  );
}
