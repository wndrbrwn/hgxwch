// SessionState.screen에 따라 화면을 고른다. URL 라우터는 쓰지 않는다.
// 화면 위치의 기준은 서버이고, 클라이언트는 move 행동을 보낸 뒤 state_patch를 따른다.
import type { ReactElement } from "react";
import type { Screen } from "../api/types";
import { useGame } from "../game/GameProvider";
import { ChatRoom } from "./ChatRoom";
import { Archive } from "./Archive";
import { Bbs } from "./Bbs";
import { Club } from "./Club";
import { CutOff, isCutOff } from "./CutOff";
import { Homepage } from "./Homepage";
import { Letter } from "./Letter";
import { MainMenu } from "./MainMenu";
import { MemberCheck } from "./MemberCheck";
import { Modem } from "./Modem";
import { Dialing } from "./Dialing";
import { Ending } from "./Ending";
import { Offline } from "./Offline";
import { OutsideNotice } from "./OutsideNotice";
import { RoomVhs } from "./RoomVhs";
import { RuleNote } from "./RuleNote";

// Record<Screen, …>라서 명세에 화면이 늘면 여기서 타입 오류가 난다.
export const SCREEN_VIEWS: Record<Screen, () => ReactElement> = {
  member_check: () => <MemberCheck />,
  modem: () => <Modem />,
  main_menu: () => <MainMenu />,
  club: () => <Club />,
  chat_room: () => <ChatRoom />,
  bbs: () => <Bbs />,
  archive: () => <Archive />,
  homepage: () => <Homepage />,
  letter: () => <Letter />,
  rule_note: () => <RuleNote />,
  room_vhs: () => <RoomVhs />,
  offline: () => <Offline />,
  ending: () => <Ending />,
};

export function ScreenRouter() {
  const { state } = useGame();
  const s = state.session;
  if (!s && !state.log.length) return <Dialing />;
  if (!s) {
    return (
      <div>
        {state.log.map((l, i) => (
          <div key={i} className="sys">
            {l.kind === "system" ? l.text : ""}
          </div>
        ))}
      </div>
    );
  }
  const cut = isCutOff(s);
  const View = cut ? CutOff : SCREEN_VIEWS[s.screen];
  // key로 화면이 바뀔 때 입력 상태를 새로 시작한다 (즉시 다시 그리기)
  return (
    <>
      <OutsideNotice />
      <div data-screen={cut ? "cut_off" : s.screen} key={cut ? "cut_off" : s.screen}>
        <View />
      </div>
    </>
  );
}
