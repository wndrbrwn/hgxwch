// 서버가 준 1999년식 HTML 조각을 허용 목록으로 걸러 React 요소로 만든다.
// dangerouslySetInnerHTML은 쓰지 않는다. 목록에 없는 태그·속성·주소는 버린다.
import * as T from "../text/homepage";
import { createElement, useEffect, useRef, useState, type ReactNode } from "react";
import { bgmClock } from "../fx/bgm";
import { playBgm } from "../fx/sound";

const TAGS = new Set(["font", "center", "b", "i", "u", "br", "hr", "p", "div", "span", "blink", "marquee", "table", "tbody", "tr", "td", "th", "img", "a"]);
// script, style, iframe 등은 안의 글자까지 통째로 버린다
const DROP = new Set(["script", "style", "iframe", "object", "embed", "link", "meta", "form", "input", "textarea", "button", "svg", "math", "template"]);
const ATTRS = new Set(["color", "size", "align", "width", "height", "border", "alt", "colspan", "rowspan", "valign"]);
/** 이 안의 공백 글자는 그리지 않는다 (칸 밖의 글자는 표에 놓일 수 없다) */
const ROWS = new Set(["TABLE", "TBODY", "TR"]);
const VOID = new Set(["br", "hr", "img"]);
const SAFE_VALUE = /^[#\w.%\-* ]{1,24}$/;
const SAFE_IMG = /^\/assets\/[\w\-./]+$/;
const SAFE_LINK = /^hp:[\w-]{1,40}$/;
const SAFE_SOUND = /^[\w\-.]{1,40}\.(mid|midi|wav)$/i;

export interface RenderedPage {
  nodes: ReactNode;
  /** 페이지 안의 링크 대상 (표시 번호 = 인덱스 + 1) */
  links: string[];
}

export function renderHomepage(html: string, onLink: (page: string) => void): RenderedPage {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const links: string[] = [];
  let key = 0;

  const walk = (node: Node): ReactNode => {
    if (node.nodeType === Node.TEXT_NODE) return ROWS.has(node.parentNode?.nodeName ?? "") ? null : node.textContent;
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (DROP.has(tag)) return null;
    if (tag === "bgsound") {
      // 배경음은 저절로 울리지 않는다. ▶를 눌러야 작게 튼다. 파일 이름만 보여 준다
      const name = (el.getAttribute("src") ?? "").split("/").pop() ?? "";
      return <BgmPlayer key={key++} file={SAFE_SOUND.test(name) ? name : "bgm.mid"} />;
    }
    const kids = Array.from(el.childNodes).map(walk);
    if (!TAGS.has(tag)) return kids; // 모르는 태그는 벗기고 글자만 남긴다

    const props: Record<string, unknown> = { key: key++ };
    for (const { name, value } of Array.from(el.attributes)) {
      if (ATTRS.has(name) && SAFE_VALUE.test(value)) props[name === "colspan" ? "colSpan" : name === "rowspan" ? "rowSpan" : name === "valign" ? "vAlign" : name] = value;
    }
    if (tag === "img") {
      const src = el.getAttribute("src") ?? "";
      if (!SAFE_IMG.test(src) || src.includes("..")) return null; // 바깥 주소 이미지는 그리지 않는다
      props.src = src;
    }
    if (tag === "a") {
      const href = el.getAttribute("href") ?? "";
      if (!SAFE_LINK.test(href)) return kids;
      const target = href.slice(3);
      links.push(target);
      const n = links.length;
      return (
        <a
          key={props.key as number}
          href="#"
          className="hp-link"
          onClick={(e) => {
            e.preventDefault();
            onLink(target);
          }}
        >
          {kids}
          <sup>[{n}]</sup>
        </a>
      );
    }
    if (tag === "font") {
      // font 속성은 인라인 스타일로 옮기지 않고 색·크기만 쓴다
      const { color, size, key: k } = props as { color?: string; size?: string; key: number };
      return (
        <span key={k} style={color ? { color } : undefined} className={size ? `hp-size-${size.replace(/\W/g, "")}` : undefined}>
          {kids}
        </span>
      );
    }
    if (tag === "marquee") {
      // 흐르는 글씨는 부드럽게 미끄러지지 않고 한 칸씩 건너뛴다
      return (
        <div key={props.key as number} className="hp-marquee">
          <span className="hp-marquee-text">{kids}</span>
        </div>
      );
    }
    if (tag === "blink" || tag === "center") {
      return (
        <div key={props.key as number} className={`hp-${tag}`}>
          {kids}
        </div>
      );
    }
    delete props.color;
    return VOID.has(tag) ? createElement(tag, props) : createElement(tag, props, ...kids);
  };

  const nodes = Array.from(doc.body.childNodes).map(walk);
  return { nodes, links };
}

/**
 * 1999년식 배경음 플레이어. bgsound 자동재생은 되지 않는다 (방명록 "bgm 안 나와요").
 * ▶를 눌러야 작게 울린다. 페이지를 떠나면 천천히 꺼진다. 소리가 꺼진 환경이면 파일을 못 찾은 척한다.
 */
function BgmPlayer({ file }: { file: string }) {
  const stop = useRef<((fadeSec?: number) => void) | null>(null);
  const [state, setState] = useState<"idle" | "playing" | "missing">("idle");
  const [sec, setSec] = useState(0);

  useEffect(() => {
    if (state !== "playing") return;
    const started = Date.now();
    const id = setInterval(() => setSec((Date.now() - started) / 1000), 1000);
    return () => clearInterval(id);
  }, [state]);
  useEffect(() => () => stop.current?.(), []);

  const play = () => {
    if (stop.current) return;
    const s = playBgm();
    if (!s) return setState("missing");
    stop.current = s;
    setSec(0);
    setState("playing");
  };
  const halt = () => {
    stop.current?.();
    stop.current = null;
    setSec(0);
    setState((v) => (v === "missing" ? v : "idle"));
  };
  return (
    <div className="hp-bgm">
      <span className="hp-bgm-name">♪ {file}</span>
      <button type="button" className="hp-bgm-btn" aria-label={T.PLAY} onClick={play}>
        ▶
      </button>
      <button type="button" className="hp-bgm-btn" aria-label={T.STOP} onClick={halt}>
        ■
      </button>
      <span className="hp-bgm-state">{state === "missing" ? T.fileMissing(file) : bgmClock(sec)}</span>
    </div>
  );
}
