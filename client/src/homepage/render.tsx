// 서버가 준 1999년식 HTML 조각을 허용 목록으로 걸러 React 요소로 만든다.
// dangerouslySetInnerHTML은 쓰지 않는다. 목록에 없는 태그·속성·주소는 버린다.
import { createElement, type ReactNode } from "react";

const TAGS = new Set(["font", "center", "b", "i", "u", "br", "hr", "p", "div", "span", "blink", "marquee", "table", "tr", "td", "th", "img", "a"]);
// script, style, iframe 등은 안의 글자까지 통째로 버린다
const DROP = new Set(["script", "style", "iframe", "object", "embed", "link", "meta", "form", "input", "textarea", "button", "svg", "math", "template"]);
const ATTRS = new Set(["color", "size", "align", "width", "height", "border", "alt", "colspan", "rowspan", "valign"]);
const VOID = new Set(["br", "hr", "img"]);
const SAFE_VALUE = /^[#\w.%\- ]{1,24}$/;
const SAFE_IMG = /^\/assets\/[\w\-./]+$/;
const SAFE_LINK = /^hp:[\w-]{1,40}$/;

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
    const kids = Array.from(el.childNodes).map(walk);
    if (!TAGS.has(tag)) return kids; // 모르는 태그는 벗기고 글자만 남긴다

    const props: Record<string, unknown> = { key: key++ };
    for (const { name, value } of Array.from(el.attributes)) {
      if (ATTRS.has(name) && SAFE_VALUE.test(value)) props[name === "colspan" ? "colSpan" : name === "rowspan" ? "rowSpan" : name === "valign" ? "vAlign" : name] = value;
    }
    if (tag === "img") {
      const src = el.getAttribute("src") ?? "";
      if (!SAFE_IMG.test(src)) return null; // 바깥 주소 이미지는 그리지 않는다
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
