// 환경 설정: 번호를 누르면 값이 한 칸씩 바뀐다. 현대식 스위치 대신 숫자 메뉴 (style-guide 2.2).
import { isExit } from "../text/commands";
import { useGame } from "../game/GameProvider";
import { bar, cycle } from "../game/settings";
import { BoxMenu } from "./Menu";
import { Prompt } from "./Prompt";

export function Settings({ onClose }: { onClose(): void }) {
  const { settings, setSettings } = useGame();
  const rows = [
    { input: "1", text: `1. 소리          ${bar(settings.sound)}` },
    { input: "2", text: `2. 화면 효과     ${bar(settings.fx)}` },
    { input: "3", text: `3. 입력 기록 남기기   ${settings.record ? "예" : "아니오"}` },
    { input: "0", text: "0. 돌아가기" },
  ];
  const submit = (t: string) => {
    if (isExit(t)) return onClose();
    if (t === "1") setSettings({ ...settings, sound: cycle(settings.sound) });
    else if (t === "2") setSettings({ ...settings, fx: cycle(settings.fx) });
    else if (t === "3") setSettings({ ...settings, record: !settings.record });
  };
  return (
    <div>
      <BoxMenu title="환경 설정" rows={rows} onPick={submit} />
      <div> </div>
      <div className="dim">번호를 치거나 누를 때마다 한 칸씩 바뀝니다.</div>
      <Prompt
        label="선택 > "
        maxLength={10}
        onSubmit={submit}
        onBack={() => submit("0")}
      />
    </div>
  );
}
