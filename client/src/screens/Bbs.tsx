// 동호회 게시판. 목록·검색은 GET bbs/search, 본문은 read_post 행동으로 연다 (읽은 글 추적은 서버 몫).
// 명령: 번호 = 글 읽기, 찾기 단어 = 검색, 다음/이전 = 쪽 넘기기, 0 = 목록으로 또는 나가기.
import { LINE_NOISY } from "../text/line";
import { isExit } from "../text/commands";
import { useEffect, useState } from "react";
import type { BbsSearchResponse, PostView } from "../api/types";
import { useGame } from "../game/GameProvider";
import { padCells } from "./Menu";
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
  const m = /^(?:찾기|\/찾기)\s+(.+)$/.exec(s);
  if (m?.[1]) return { kind: "search", q: m[1].slice(0, 40) };
  if (s === "찾기" || s === "/찾기") return { kind: "search", q: "" };
  if (s === "다음" || s === "n" || s === "N" || s === "ㅜ") return { kind: "page", delta: 1 };
  if (s === "이전" || s === "p" || s === "P" || s === "ㅔ") return { kind: "page", delta: -1 };
  return null;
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
  // 받은 목록과 그 쪽 번호. 다음 쪽이 오기 전에는 앞쪽 글과 번호를 그대로 둔다 (번호와 글이 어긋나 엉뚱한 글이 열리지 않게)
  const [got, setGot] = useState<{ list: BbsSearchResponse; page: number } | null>(null);
  const list = got?.list ?? null;
  const shownPage = got?.page ?? page;
  const [post, setPost] = useState<PostView | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    searchBbs(q, page)
      .then((r) => live && setGot({ list: r, page }))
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
    if (!c) return setNote("명령을 확인하십시오.");
    if (c.kind === "back") {
      if (post) {
        setPost(null);
        setReload((n) => n + 1); // 읽음 표시를 다시 받는다
        return;
      }
      return void move("club");
    }
    if (c.kind === "search") {
      setPost(null);
      setQ(c.q);
      setPage(1);
      return;
    }
    if (c.kind === "page") {
      const next = shownPage + c.delta;
      if (next < 1 || next > pages) return setNote("더 이상 글이 없습니다.");
      setPost(null);
      setPage(next);
      if (next === page) setReload((n) => n + 1); // 앞서 받지 못한 쪽이면 다시 받는다
      return;
    }
    const i = c.index - (shownPage - 1) * PAGE_SIZE - 1;
    const target = list?.posts[i];
    if (!target) return setNote("없는 번호입니다.");
    const r = await act({ type: "read_post", post_id: target.id });
    if (r?.accepted && r.post) setPost(r.post);
    else setNote("글을 열 수 없습니다.");
  };

  return (
    <div>
      <div className="hi">{q ? `게시판 - "${q}" 찾기` : "게시판"}</div>
      {post ? (
        <div>
          <div>{`제목 : ${post.title}`}</div>
          <div className="dim">{`${post.handle}  ${post.date}  [${post.board}]`}</div>
          <div>────────────────────────────────────────</div>
          <div style={{ whiteSpace: "pre-wrap" }}>{post.body}</div>
          <div>────────────────────────────────────────</div>
          <div className="dim">
            <Pick input="0" onPick={pick}>
              0 : 목록
            </Pick>
          </div>
        </div>
      ) : (
        <div>
          <div className="dim">{`번호 ${pad("제목", TITLE_W)} ${pad("대화명", HANDLE_W)} 날짜`}</div>
          {list?.posts.length === 0 && <div className="dim">글이 없습니다.</div>}
          {list?.posts.map((p, i) => (
            <div key={p.id} className={p.read ? "dim" : undefined}>
              <Pick block input={String(listNo(shownPage, i))} onPick={pick}>
                {`${String(listNo(shownPage, i)).padStart(4)} ${pad(p.title, TITLE_W)} ${pad(p.handle, HANDLE_W)} ${p.date.slice(5, 10)}`}
              </Pick>
            </div>
          ))}
          <div className="dim">
            {`[${shownPage}/${pages}쪽]  번호 : 읽기 / 찾기 단어 / `}
            <Pick input="다음" onPick={pick}>
              다음
            </Pick>
            {" / "}
            <Pick input="이전" onPick={pick}>
              이전
            </Pick>
            {" / "}
            <Pick input="0" onPick={pick}>
              0 : 나가기
            </Pick>
          </div>
        </div>
      )}
      {note && <div className="sys">{note}</div>}
      <Prompt onSubmit={pick} onBack={() => pick("0")} />
    </div>
  );
}
