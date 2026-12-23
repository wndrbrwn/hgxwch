// 환경 설정: 번호를 누르면 값이 한 칸씩 바뀐다. 현대식 스위치 대신 숫자 메뉴 (style-guide 2.2).
import { useState } from "react";
import * as T from "../text/front";
import { NO_SUCH_NUMBER } from "../text/lists";
import { isExit } from "../text/commands";
import { useGame } from "../game/GameProvider";
import { bar, cycle } from "../game/settings";
import { BoxMenu } from "./Menu";
import { Prompt } from "./Prompt";

export function Settings({ onClose }: { onClose(): void }) {
  const { settings, setSettings } = useGame();
  const [bad, setBad] = useState(false);
  const rows = [
    { input: "1", text: T.soundRow(bar(settings.sound)) },
    { input: "2", text: T.fxRow(bar(settings.fx)) },
    { input: "3", text: T.recordRow(settings.record) },
    { input: "0", text: T.SETTINGS_BACK },
  ];
  const submit = (t: string) => {
    if (isExit(t)) return onClose();
    setBad(!["1", "2", "3"].includes(t));
    if (t === "1") setSettings({ ...settings, sound: cycle(settings.sound) });
    else if (t === "2") setSettings({ ...settings, fx: cycle(settings.fx) });
    else if (t === "3") setSettings({ ...settings, record: !settings.record });
  };
  return (
    <div>
      <BoxMenu title={T.SETTINGS_TITLE} rows={rows} onPick={submit} />
      <div> </div>
      <div className="dim">{T.SETTINGS_HINT}</div>
      {bad && <div className="sys">{NO_SUCH_NUMBER}</div>}
      <Prompt
        label={T.CHOOSE}
        maxLength={10}
        onSubmit={submit}
        onBack={() => submit("0")}
      />
    </div>
  );
}
