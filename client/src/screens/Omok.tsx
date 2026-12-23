// 메인 메뉴의 오목. 자리 이름을 치거나 판을 눌러 둔다. 통신 화면답게 돌은 바로 놓이고 움직이지 않는다.
import * as T from "../text/omok";
import { CHOOSE } from "../text/front";
import { NO_SUCH_NUMBER } from "../text/lists";
import { isExit } from "../text/commands";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { keyClick } from "../fx/sound";
import { useGame } from "../game/GameProvider";
import { toKeys } from "../game/hangul";
import { boardOf, cellName, fiveAt, LEVELS, parseCell, resultOf, SIZE, think, turnOf } from "../game/omok";
import { cellsOf, giveUp, loadBook, nightNo, put, reopen, saveBook, type OmokBook, type OmokGame } from "../game/omokGame";
import { BoxMenu } from "./Menu";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";

const CELL = 20;
const EDGE = 20;
const SIDE = EDGE + SIZE * CELL;
/** 옆에 보이는 둔 차례 줄 수 */
const SHOWN = 8;
/** 상대가 한 수에 들이는 시간(ms) */
const THINK_MS = [700, 1900] as const;

const PAL = { wood: "#a85400", line: "#000000", label: "#a8a8a8", black: "#000000", white: "#ffffff", grey: "#a8a8a8", dark: "#545454", last: "#ff5555", five: "#55ffff", pick: "#ffff55" } as const;

/** 도트로 찍은 돌 (반지름 8) */
function stone(c: CanvasRenderingContext2D, x: number, y: number, body: string, rim: string, shine: string) {
  for (let dy = -8; dy <= 8; dy++) {
    const w = Math.floor(Math.sqrt(72 - dy * dy));
    c.fillStyle = rim;
    c.fillRect(x - w, y + dy, w * 2 + 1, 1);
    if (Math.abs(dy) === 8) continue;
    c.fillStyle = body;
    c.fillRect(x - w + 1, y + dy, w * 2 - 1, 1);
  }
  c.fillStyle = shine;
  c.fillRect(x - 4, y - 5, 3, 1);
  c.fillRect(x - 5, y - 4, 1, 2);
}

export function paintBoard(c: CanvasRenderingContext2D, cells: readonly number[], picked: number | null) {
  const px = (i: number) => EDGE + i * CELL + CELL / 2;
  c.clearRect(0, 0, SIDE, SIDE);
  c.fillStyle = PAL.wood;
  c.fillRect(EDGE, EDGE, SIDE - EDGE, SIDE - EDGE);
  c.font = '16px "NeoDunggeunmo", "GulimChe", monospace';
  c.textBaseline = "middle";
  c.textAlign = "center";
  for (let i = 0; i < SIZE; i++) {
    c.fillStyle = PAL.label;
    c.fillText(cellName(i)[0]!, px(i), EDGE / 2);
    c.fillText(String(i + 1), EDGE / 2 - 1, px(i));
    c.fillStyle = PAL.line;
    c.fillRect(px(0), px(i), (SIZE - 1) * CELL + 1, 1);
    c.fillRect(px(i), px(0), 1, (SIZE - 1) * CELL + 1);
  }
  for (const y of [3, 7, 11]) for (const x of [3, 7, 11]) if ((x === 7) === (y === 7)) c.fillRect(px(x) - 1, px(y) - 1, 3, 3);
  const at = (cell: number) => [px(cell % SIZE), px(Math.floor(cell / SIZE))] as const;
  cells.forEach((cell, i) => {
    const [x, y] = at(cell);
    if (i % 2) stone(c, x, y, PAL.white, PAL.dark, PAL.white);
    else stone(c, x, y, PAL.black, PAL.black, PAL.grey);
  });
  const last = cells[cells.length - 1];
  if (last !== undefined) {
    const five = fiveAt(boardOf(cells), last);
    c.fillStyle = five ? PAL.five : PAL.last;
    for (const cell of five ?? [last]) {
      const [x, y] = at(cell);
      c.fillRect(x - 1, y - 1, 3, 3);
    }
  }
  if (picked !== null) {
    const [x, y] = at(picked);
    c.fillStyle = PAL.pick;
    for (const s of [-8, 7]) {
      c.fillRect(x - 8, y + s, 17, 2);
      c.fillRect(x + s, y - 8, 2, 17);
    }
  }
}

function Board(props: { cells: readonly number[]; picked: number | null; onCell(c: number, touch: boolean): void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const touch = useRef(false);
  const { cells, picked } = props;
  useEffect(() => {
    let live = true;
    const draw = () => {
      const c = live ? ref.current?.getContext?.("2d") : null;
      if (c) paintBoard(c, cells, picked);
    };
    draw();
    void document.fonts?.load?.('16px "NeoDunggeunmo"', "A").then(draw, () => undefined);
    return () => {
      live = false;
    };
  }, [cells, picked]);
  const click = (e: MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const x = Math.floor((((e.clientX - r.left) / r.width) * SIDE - EDGE) / CELL);
    const y = Math.floor((((e.clientY - r.top) / r.height) * SIDE - EDGE) / CELL);
    if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) props.onCell(y * SIZE + x, touch.current);
  };
  return (
    <canvas
      ref={ref}
      className="omok-board"
      width={SIDE}
      height={SIDE}
      role="img"
      aria-label={T.BOARD}
      onPointerDown={(e) => {
        touch.current = e.pointerType === "touch";
      }}
      // 입력줄에서 포커스를 뺏지 않는다
      onMouseDown={(e) => e.preventDefault()}
      onClick={click}
    />
  );
}

export function Omok({ onClose, thinkMs = THINK_MS }: { onClose(): void; thinkMs?: readonly [number, number] }) {
  const { state } = useGame();
  const s = state.session;
  const id = s?.session_id ?? "";
  const night = nightNo(s?.night);
  const [book, setBook] = useState<OmokBook>(() => {
    const b = loadBook(id);
    return b.game ? { ...b, game: reopen(b.game, night) } : b;
  });
  const [note, setNote] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => saveBook(id, book), [id, book]);
  const clock = useRef("");
  clock.current = s?.game_clock?.slice(11, 16) ?? "--:--";

  const { game } = book;
  const [lo, hi] = thinkMs;
  useEffect(() => {
    if (!game) return;
    const cells = cellsOf(game);
    if (turnOf(cells) !== 2 || resultOf(cells) !== null) return;
    const t = setTimeout(() => {
      const c = think(cells, game.level);
      if (c === null) return;
      setBook((b) => (b.game === game ? put(b, c, clock.current) : b));
      keyClick();
    }, lo + Math.random() * (hi - lo));
    return () => clearTimeout(t);
  }, [game, lo, hi]);

  const lay = useCallback(
    (c: number) => {
      setPicked(null);
      if (!game) return;
      const cells = cellsOf(game);
      if (resultOf(cells) !== null || turnOf(cells) !== 1) return;
      if (cells.includes(c)) return setNote(T.TAKEN);
      setNote(null);
      setBook((b) => (b.game === game ? put(b, c, clock.current) : b));
    },
    [game],
  );

  if (!game) {
    const choose = (t: string) => {
      if (isExit(t)) return onClose();
      const level = LEVELS.find((l) => String(l) === t);
      if (!level) return setNote(NO_SUCH_NUMBER);
      setNote(null);
      setBook((b) => ({ ...b, game: { level, moves: [], night, watch: 0 } }));
    };
    const rows = LEVELS.map((l) => ({ input: String(l), text: T.levelRow(String(l), l, ...book.tally[l]) }));
    return (
      <div>
        <BoxMenu title={T.TITLE} rows={[...rows, { input: "0", text: T.BACK_ROW }]} onPick={choose} />
        <div> </div>
        {T.RULE_LINES.map((l) => (
          <div key={l} className="dim">
            {l}
          </div>
        ))}
        {note && <div className="sys">{note}</div>}
        <Prompt key="level" label={CHOOSE} maxLength={10} onSubmit={choose} onBack={onClose} />
      </div>
    );
  }

  const cells = cellsOf(game);
  const result = resultOf(cells);
  const submit = (t: string) => {
    if (asking) {
      setAsking(false);
      if (t === "1") setBook(giveUp);
      return;
    }
    setPicked(null);
    if (isExit(t)) return onClose();
    if (t === "1") {
      setNote(null);
      if (result === null && cells.length) return setAsking(true);
      return setBook(giveUp);
    }
    // 한/영 전환을 잊고 친 "ㅗ8"도 받는다
    const c = parseCell(toKeys(t));
    if (c === null) return setNote(T.BAD_CELL);
    lay(c);
  };
  const tap = (c: number, touch: boolean) => {
    if (asking) return;
    // 손가락은 칸보다 굵다. 고른 자리를 먼저 보여 주고 한 번 더 누르면 둔다
    if (touch && picked !== c && result === null && !cells.includes(c)) {
      setNote(null);
      return setPicked(c);
    }
    lay(c);
  };
  const unread = state.notes.filter((n) => !n.read).length;
  return (
    <div>
      <div className="omok">
        <Board cells={cells} picked={picked} onCell={tap} />
        <div className="omok-side">
          <div className="hi">{T.TITLE}</div>
          <div>{T.opponentRow(game.level)}</div>
          <div>{T.watchRow(game.watch)}</div>
          <div> </div>
          <MoveList game={game} />
          <div> </div>
          <div role="status" className="hi">
            {result === null ? (turnOf(cells) === 1 ? T.YOUR_TURN : T.THEIR_TURN) : result === 1 ? T.WON : result === 2 ? T.LOST : T.DRAWN}
          </div>
          {unread > 0 && <div className="sys">{T.unreadNotes(unread)}</div>}
        </div>
      </div>
      <div className={asking || note || picked !== null ? "sys" : "dim"}>{asking ? T.ASK_RESIGN : (note ?? (picked !== null ? T.tapAgain(cellName(picked)) : result === null ? T.HINT : T.OVER))}</div>
      <div className="dim">
        <Pick input="1" onPick={submit}>
          {T.NEW_ROW}
        </Pick>
        {"   "}
        <Pick input="0" onPick={submit}>
          {T.LEAVE_ROW}
        </Pick>
      </div>
      <Prompt key="put" label={asking ? CHOOSE : T.PUT} maxLength={10} onSubmit={submit} onBack={() => submit("0")} />
    </div>
  );
}

function MoveList({ game }: { game: OmokGame }) {
  const from = Math.max(0, game.moves.length - SHOWN);
  return (
    <div className="omok-moves" aria-label={T.MOVES}>
      {game.moves.slice(from).map((m, i) => (
        <div key={from + i}>{T.moveRow(from + i + 1, (from + i) % 2 ? 2 : 1, cellName(m.c), m.t)}</div>
      ))}
    </div>
  );
}
