// 은하수 홈페이지 렌더러. 서버가 준 HTML 조각을 허용 목록으로 걸러 은빛 프레임 안에 그린다.
// 링크는 번호로도 고를 수 있다. 0 또는 /나가기로 메인 메뉴로 돌아간다.
import * as T from "../text/homepage";
import { LOADING, NO_SUCH_NUMBER, WRONG_PASSWORD } from "../text/lists";
import { LINE_NOISY } from "../text/line";
import { isExit } from "../text/commands";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { usePageKeys } from "../fx/Monitor";
import { useGame } from "../game/GameProvider";
import { renderHomepage } from "../homepage/render";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";

/** 글을 남길 수 있는 쪽과 글 길이 (서버 game/guestbook.py) */
const GUEST_PAGE = "hp_guestbook";
const GUEST_MAX = 60;

type View = { kind: "loading" } | { kind: "locked"; page: string; note?: string } | { kind: "page"; html: string } | { kind: "error"; text: string };

export function Homepage() {
  const { move, act, getHomepage } = useGame();
  const [page, setPageRaw] = useState("hp_index");
  const [reload, setReload] = useState(0);
  // 지나온 페이지. 뒤로는 이전 페이지로, 처음 페이지에서는 홈페이지를 나간다
  const [history, setHistory] = useState<string[]>([]);
  const setPage = useCallback(
    (next: string) => {
      if (next === page) return setReload((n) => n + 1);
      setHistory((h) => [...h, page]);
      setPageRaw(next);
    },
    [page],
  );
  const back = () => {
    const prev = history[history.length - 1];
    if (prev === undefined) return void move("main_menu");
    setHistory((h) => h.slice(0, -1));
    setPageRaw(prev);
  };
  // 글이 길면 PgUp·PgDn으로 넘긴다. 쪽을 옮기면 맨 위부터
  const body = useRef<HTMLDivElement>(null);
  usePageKeys(body);
  const [view, setView] = useState<View>({ kind: "loading" });
  const [bad, setBad] = useState(false);
  // 방명록에 쓰는 중인가와 남긴 결과
  const [signing, setSigning] = useState(false);
  const [signed, setSigned] = useState<boolean | null>(null);
  // 지금 보는 쪽. 비밀번호 답이 늦게 와도 그사이 옮긴 쪽을 덮지 않는다
  const shown = useRef(page);
  shown.current = page;
  const canSign = page === GUEST_PAGE && view.kind === "page";
  const startSign = () => {
    setBad(false);
    setSigned(null);
    setSigning(true);
  };
  const sign = (text: string) => {
    setSigning(false);
    void act({ type: "sign_guestbook", text }).then((res) => {
      if (!res || shown.current !== GUEST_PAGE) return;
      setSigned(res.accepted);
      if (res.accepted) setReload((n) => n + 1);
    });
  };

  useEffect(() => {
    setSigning(false);
    setSigned(null);
  }, [page]);

  useEffect(() => {
    let live = true;
    setView({ kind: "loading" });
    setBad(false);
    if (body.current) body.current.scrollTop = 0;
    getHomepage(page)
      .then((p) => live && setView({ kind: "page", html: p.html }))
      .catch((err: unknown) => {
        if (!live) return;
        if (err instanceof ApiError && err.status === 403) return setView({ kind: "locked", page });
        const text =
          err instanceof ApiError && err.status === 404 ? T.NOT_FOUND : LINE_NOISY;
        setView({ kind: "error", text });
      });
    return () => {
      live = false;
    };
  }, [page, reload, getHomepage]);

  const go = useCallback((target: string) => setPage(target), [setPage]);
  const rendered = useMemo(() => (view.kind === "page" ? renderHomepage(view.html, go) : null), [view, go]);

  return (
    <div className="hp-frame">
      <div className="hp-title">
        <span>
          <span className="hp-spark">✦</span> {T.WINDOW_TITLE}
        </span>
        <span aria-hidden="true">_ □ ×</span>
      </div>
      {/* 1999년 탐색기 창. 뒤로 단추는 되고, 나머지는 그 시절처럼 눌러 봐야 별일 없다 */}
      <div className="hp-tools">
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={back}>
          {T.TOOL.back}
        </button>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setReload((n) => n + 1)}>
          {T.TOOL.reload}
        </button>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setPage("hp_index")}>
          {T.TOOL.home}
        </button>
        <span className="hp-addr">{T.address(page.replace(/^hp_/, ""))}</span>
      </div>
      <div className="hp-body" ref={body}>
        {view.kind === "loading" && <div className="dim">{LOADING}</div>}
        {view.kind === "locked" && (
          <div className="sys">
            {T.LOCKED}
            <br />
            {view.note ?? T.ASK_PASSWORD}
          </div>
        )}
        {view.kind === "error" && <div className="sys">{view.text}</div>}
        {rendered?.nodes}
      </div>
      <div className="hp-status" aria-hidden="true">
        <span>{view.kind === "loading" ? T.STATUS.loading : view.kind === "error" ? T.STATUS.error : T.STATUS.done}</span>
        <span>{T.nthPage(history.length + 1)}</span>
        <span>28.8K</span>
      </div>
      <div className="dim">
        {T.LINK_HINT}
        <Pick input="0" onPick={() => void move("main_menu")}>
          {T.LEAVE}
        </Pick>
        {canSign && !signing && (
          <>
            {" / "}
            <Pick input={T.SIGN} onPick={startSign}>
              {T.SIGN_HINT}
            </Pick>
          </>
        )}
      </div>
      {bad && <div className="sys">{NO_SUCH_NUMBER}</div>}
      {signed !== null && <div className="sys">{signed ? T.SIGNED : T.NOT_SIGNED}</div>}
      <Prompt
        key={signing ? "sign" : "go"}
        label={signing ? T.SIGN_LABEL : undefined}
        maxLength={signing ? GUEST_MAX : undefined}
        onBack={signing ? () => setSigning(false) : back}
        onSubmit={(t) => {
          if (signing) return isExit(t) ? setSigning(false) : sign(t);
          if (canSign && t === T.SIGN) return startSign();
          setSigned(null);
          if (isExit(t)) return void move("main_menu");
          setBad(false);
          if (view.kind === "locked") {
            if (t === T.TO_INDEX) return setPage("hp_index");
            // 판정은 서버가 한다. 맞으면 같은 페이지를 다시 읽는다.
            const locked = view.page;
            void act({ type: "password", target: locked.replace(/^hp_/, "homepage_"), value: t }).then((res) => {
              if (!res || shown.current !== locked) return;
              if (res.accepted) setReload((n) => n + 1);
              else setView({ kind: "locked", page: locked, note: WRONG_PASSWORD });
            });
            return;
          }
          const n = Number(t);
          const target = rendered?.links[n - 1];
          if (Number.isInteger(n) && target) setPage(target);
          else if (view.kind === "error") setPage("hp_index");
          else setBad(view.kind === "page");
        }}
      />
    </div>
  );
}
