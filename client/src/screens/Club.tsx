import * as T from "../text/front";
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
      title={T.CLUB.title}
      art={<MenuArt paint={paint} label={T.CLUB.art} />}
      side={{ title: T.CLUB.sysop, rows: T.CLUB.rules }}
      items={[
        { key: "1", label: T.CLUB.bbs, to: "bbs" },
        { key: "2", label: T.CLUB.archive, to: "archive" },
        { key: "3", label: T.CLUB.room, to: "chat_room" },
        { key: "0", label: T.CLUB.back, to: "main_menu" },
      ]}
    />
  );
}
