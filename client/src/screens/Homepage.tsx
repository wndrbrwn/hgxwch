// 은하수 홈페이지 렌더러. 서버가 준 HTML 조각을 허용 목록으로 걸러 은빛 프레임 안에 그린다.
// 링크는 번호로도 고를 수 있다. 0 또는 /나가기로 메인 메뉴로 돌아간다.
import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError } from "../api/client";
import { useGame } from "../game/GameProvider";
import { renderHomepage } from "../homepage/render";
import { Prompt } from "./Prompt";

type View = { kind: "loading" } | { kind: "page"; html: string } | { kind: "error"; text: string };

export function Homepage() {
  const { move, getHomepage } = useGame();
  const [page, setPage] = useState("hp_index");
  const [view, setView] = useState<View>({ kind: "loading" });

  useEffect(() => {
    let live = true;
    setView({ kind: "loading" });
    getHomepage(page)
      .then((p) => live && setView({ kind: "page", html: p.html }))
      .catch((err: unknown) => {
        if (!live) return;
        const text =
          err instanceof ApiError && err.status === 403
            ? "잠긴 페이지입니다."
            : err instanceof ApiError && err.status === 404
              ? "페이지를 찾을 수 없습니다."
              : "*** 통신 상태가 고르지 않습니다 ***";
        setView({ kind: "error", text });
      });
    return () => {
      live = false;
    };
  }, [page, getHomepage]);

  const go = useCallback((target: string) => setPage(target), []);
  const rendered = useMemo(() => (view.kind === "page" ? renderHomepage(view.html, go) : null), [view, go]);

  return (
    <div className="hp-frame">
      <div className="hp-title">
        <span className="hp-spark">✦</span> ~galaxy 홈페이지 <span className="hp-spark">✦</span>
      </div>
      <div className="hp-body">
        {view.kind === "loading" && <div className="dim">불러오는 중...</div>}
        {view.kind === "error" && <div className="sys">{view.text}</div>}
        {rendered?.nodes}
      </div>
      <div className="dim">번호 : 링크 이동 / 0 또는 /나가기 : 나가기</div>
      <Prompt
        onSubmit={(t) => {
          if (t === "0" || t === "/나가기") return void move("main_menu");
          const n = Number(t);
          const target = rendered?.links[n - 1];
          if (Number.isInteger(n) && target) setPage(target);
          else if (view.kind === "error") setPage("hp_index");
        }}
      />
    </div>
  );
}
