// 환경 설정: 번호를 누르면 값이 한 칸씩 바뀐다. 현대식 스위치 대신 숫자 메뉴 (style-guide 2.2).
import { useGame } from "../game/GameProvider";
import { bar, cycle } from "../game/settings";
import { boxLines } from "./Menu";
import { Prompt } from "./Prompt";

export function Settings({ onClose }: { onClose(): void }) {
  const { settings, setSettings } = useGame();
  const rows = [
    `1. 소리          ${bar(settings.sound)}`,
    `2. 화면 효과     ${bar(settings.fx)}`,
    `3. 입력 기록 남기기   ${settings.record ? "예" : "아니오"}`,
    "0. 돌아가기",
  ];
  return (
    <div>
      <div>{boxLines("환경 설정", rows).join("\n")}</div>
      <div> </div>
      <div className="dim">번호를 누를 때마다 한 칸씩 바뀝니다.</div>
      <Prompt
        label="선택 > "
        maxLength={10}
        onSubmit={(t) => {
          if (t === "0" || t === "/나가기") return onClose();
          if (t === "1") setSettings({ ...settings, sound: cycle(settings.sound) });
          else if (t === "2") setSettings({ ...settings, fx: cycle(settings.fx) });
          else if (t === "3") setSettings({ ...settings, record: !settings.record });
        }}
      />
    </div>
  );
}
