// 동호회 게시판. 목록·검색은 GET bbs/search, 본문은 read_post 행동으로 연다 (읽은 글 추적은 서버 몫).
// 명령: 번호 = 글 읽기, 찾기 단어 = 검색, 다음/이전 = 쪽 넘기기, 0 = 목록으로 또는 나가기.
import * as T from "../text/lists";
import { LINE_NOISY } from "../text/line";
import { isExit } from "../text/commands";
import { useEffect, useRef, useState } from "react";
import type { BbsSearchResponse, PostView } from "../api/types";
import { useGame } from "../game/GameProvider";
import { useGoHome } from "../game/goHome";
import { padCells } from "../text/cells";
import { Pick } from "./Pick";
import { Prompt } from "./Prompt";

export const PAGE_SIZE = 10; // 서버 BBS_PAGE_SIZE와 같다

export type BbsCmd =
  | { kind: "read"; index: number }
  | { kind: "search"; q: string }
  | { kind: "page"; delta: 1 | -1 }
  | { kind: "back" }
  | null;

/** 입력 한 줄을 명령으로 바꾼다. */
export function parseBbsInput(t: string): BbsCmd {
  const s = t.trim();
  if (isExit(s)) return { kind: "back" };
  if (/^\d+$/.test(s)) return { kind: "read", index: Number(s) };
  const q = T.searchWord(s);
  if (q !== null) return { kind: "search", q: q.slice(0, 40) };
  const delta = T.pageWord(s);
  return delta ? { kind: "page", delta } : null;
}

/** 목록 번호는 전체에서 위에서부터 센다 (쪽이 넘어가도 이어진다). */
export const listNo = (page: number, i: number) => (page - 1) * PAGE_SIZE + i + 1;

// 한글은 두 칸이라 글자 수가 아니라 칸 수로 맞춘다 (대화명·날짜 열이 줄마다 어긋나지 않게)
const pad = padCells;
// 한 줄 78칸 안에서: 번호 4 + 제목 40 + 대화명 12 + 날짜 5
const TITLE_W = 40;
const HANDLE_W = 12;

export function Bbs() {
  const { move, act, searchBbs } = useGame();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  // 받은 목록과 그 찾은 말·쪽 번호. 다음 쪽이나 찾은 결과가 오기 전에는 보이던 제목·글·번호를 그대로 둔다 (번호와 글이 어긋나 엉뚱한 글이 열리지 않게)
  const [got, setGot] = useState<{ list: BbsSearchResponse; q: string; page: number } | null>(null);
  const list = got?.list ?? null;
  const shownQ = got?.q ?? q;
  const shownPage = got?.page ?? page;
  const [post, setPost] = useState<PostView | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const go = useGoHome(setNote);
  const [reload, setReload] = useState(0);
  // 글을 부른 뒤에 다른 목록을 찾았으면, 늦게 온 글로 그 목록을 덮지 않는다
  const asked = useRef(0);

  useEffect(() => {
    let live = true;
    searchBbs(q, page)
      .then((r) => live && setGot({ list: r, q, page }))
      .catch(() => live && setNote(LINE_NOISY));
    return () => {
      live = false;
    };
  }, [q, page, reload, searchBbs]);

  const pages = list ? Math.max(1, Math.ceil(list.total / PAGE_SIZE)) : 1;

  const pick = (t: string) => void onSubmit(t);
  const onSubmit = async (t: string) => {
    const c = parseBbsInput(t);
    setNote(null);
    if (!c) return setNote(T.BAD_COMMAND);
    if (c.kind === "back") {
      if (post) {
        setPost(null);
        setReload((n) => n + 1); // 읽음 표시를 다시 받는다
        return;
      }
      return void move("club");
    }
    if (!list && c.kind !== "search") return setReload((n) => n + 1); // 목록을 아직 못 받았으면 다시 부른다
    if (c.kind === "search") {
      if (c.q === q) setReload((n) => n + 1); // 못 받은 검색을 다시 치면 다시 찾는다
      asked.current++;
      setPost(null);
      setQ(c.q);
      setPage(1);
      return;
    }
    if (c.kind === "page") {
      const next = shownPage + c.delta;
      if (next < 1 || next > pages) return setNote(T.NO_MORE_POSTS);
      asked.current++;
      setPost(null);
      setQ(shownQ); // 못 받은 찾기가 아니라 보이는 목록의 다음 쪽이다
      setPage(next);
      if (next === page && shownQ === q) setReload((n) => n + 1); // 앞서 받지 못한 쪽이면 다시 받는다
      return;
    }
    const i = c.index - (shownPage - 1) * PAGE_SIZE - 1;
    const target = list?.posts[i];
    if (!target) return setNote(T.NO_SUCH_NUMBER);
    const n = asked.current;
    const r = await act({ type: "read_post", post_id: target.id });
    if (n !== asked.current) return;
    if (r?.accepted && r.post) setPost(r.post);
    else if (r) setNote(T.POST_FAILED);
  };

  return (
    <div>
      <div className="hi">{T.bbsTitle(shownQ)}</div>
      {post ? (
        <div>
          <div>{T.postTitle(post.title)}</div>
          <div className="dim">{`${post.handle}  ${post.date}  [${post.board}]`}</div>
          <div>────────────────────────────────────────</div>
          <div style={{ whiteSpace: "pre-wrap" }}>{post.body}</div>
          <div>────────────────────────────────────────</div>
          <div className="dim">
            <Pick input="0" onPick={pick}>
              {T.TO_LIST}
            </Pick>
          </div>
        </div>
      ) : (
        <div>
          <div className="dim">{T.bbsHead(pad(T.BBS_COLUMNS.title, TITLE_W), pad(T.BBS_COLUMNS.handle, HANDLE_W))}</div>
          {list?.posts.length === 0 && <div className="dim">{T.NO_POSTS}</div>}
          {list?.posts.map((p, i) => (
            <div key={p.id} className={p.read ? "dim" : undefined}>
              <Pick block input={String(listNo(shownPage, i))} onPick={pick}>
                {`${String(listNo(shownPage, i)).padStart(4)} ${pad(p.title, TITLE_W)} ${pad(p.handle, HANDLE_W)} ${p.date.slice(5, 10)}`}
              </Pick>
            </div>
          ))}
          <div className="dim">
            {T.bbsHint(shownPage, pages)}
            <Pick input={T.NEXT} onPick={pick}>
              {T.NEXT}
            </Pick>
            {" / "}
            <Pick input={T.PREV} onPick={pick}>
              {T.PREV}
            </Pick>
            {" / "}
            <Pick input="0" onPick={pick}>
              {T.TO_CLUB}
            </Pick>
          </div>
        </div>
      )}
      {note && <div className="sys">{note}</div>}
      <Prompt label={go.label} onSubmit={(t) => void (go.take(t) || pick(t))} onBack={go.asking ? go.cancel : () => pick("0")} />
    </div>
  );
}
