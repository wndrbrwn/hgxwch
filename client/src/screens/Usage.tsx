// 메인 메뉴의 이용 내역.
import * as T from "../text/usage";
import { CHOOSE } from "../text/front";
import { isExit } from "../text/commands";
import { NO_SUCH_NUMBER } from "../text/lists";
import { useState } from "react";
import { useGame } from "../game/GameProvider";
import { nightNo } from "../game/omokGame";
import { loadEnds, usageRows } from "../game/usage";
import { BoxMenu } from "./Menu";
import { Prompt } from "./Prompt";

const dayOf = (iso: string) => `${Number(iso.slice(5, 7))}/${iso.slice(8, 10)}`;
const timeOf = (iso: string) => iso.slice(11, 16);

export function Usage({ onClose }: { onClose(): void }) {
  const s = useGame().state.session;
  const [note, setNote] = useState<string | null>(null);
  const rows = s ? usageRows(nightNo(s.night), s.game_clock, loadEnds(s.session_id)) : [];
  const choose = (t: string) => (isExit(t) ? onClose() : setNote(NO_SUCH_NUMBER));
  return (
    <div>
      <BoxMenu title={T.TITLE} rows={[{ input: "0", text: T.BACK }]} onPick={choose} />
      <div className="dim">{T.HEAD}</div>
      <div data-testid="usage">
        {rows.map((r) => (
          <div key={r.from}>{T.row(dayOf(r.from), timeOf(r.from), r.to && timeOf(r.to), r.minutes)}</div>
        ))}
      </div>
      <div className="hi">{T.total(rows.reduce((n, r) => n + (r.minutes ?? 0), 0))}</div>
      <div> </div>
      {T.FOOT.map((l) => (
        <div key={l} className="dim">{l}</div>
      ))}
      {note && <div className="sys">{note}</div>}
      <Prompt label={CHOOSE} maxLength={10} onSubmit={choose} onBack={onClose} />
    </div>
  );
}
