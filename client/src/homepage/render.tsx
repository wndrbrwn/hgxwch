// 서버가 준 1999년식 HTML 조각을 허용 목록으로 걸러 React 요소로 만든다.
// dangerouslySetInnerHTML은 쓰지 않는다. 목록에 없는 태그·속성·주소는 버린다.
import { createElement, useState, type ReactNode } from "react";

const TAGS = new Set(["font", "center", "b", "i", "u", "br", "hr", "p", "div", "span", "blink", "marquee", "table", "tr", "td", "th", "img", "a"]);
// script, style, iframe 등은 안의 글자까지 통째로 버린다
const DROP = new Set(["script", "style", "iframe", "object", "embed", "link", "meta", "form", "input", "textarea", "button", "svg", "math", "template"]);
const ATTRS = new Set(["color", "size", "align", "width", "height", "border", "alt", "colspan", "rowspan", "valign"]);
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
    if (node.nodeType === Node.TEXT_NODE) return node.textContent;
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (DROP.has(tag)) return null;
    if (tag === "bgsound") {
      // 배경음은 울리지 않는다. 파일 이름만 보여 주는 깨진 플레이어를 그린다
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
    if (tag === "blink" || tag === "marquee" || tag === "center") {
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

/** 1999년식 배경음 플레이어. 파일을 찾지 못해 아무 소리도 나지 않는다. */
function BgmPlayer({ file }: { file: string }) {
  const [tried, setTried] = useState(false);
  return (
    <div className="hp-bgm">
      <span className="hp-bgm-name">♪ {file}</span>
      <button type="button" className="hp-bgm-btn" aria-label="재생" onClick={() => setTried(true)}>
        ▶
      </button>
      <button type="button" className="hp-bgm-btn" aria-label="정지" onClick={() => setTried(true)}>
        ■
      </button>
      <span className="hp-bgm-state">{tried ? `${file} 파일을 찾을 수 없습니다.` : "00:00"}</span>
    </div>
  );
}
