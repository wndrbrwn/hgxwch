import { render } from "@testing-library/react";
import { renderHomepage } from "./render";

const show = (html: string, onLink: (p: string) => void = () => {}) => {
  const r = renderHomepage(html, onLink);
  const { container } = render(<div>{r.nodes}</div>);
  return { container, links: r.links };
};

describe("홈페이지 렌더러", () => {
  it("script, 이벤트 속성, 바깥 이미지와 주소를 버린다", () => {
    const { container, links } = show(
      `<script>alert(1)</script><p onclick="x()">안녕</p><img src="http://evil/a.gif"><img src="/assets/star.gif"><a href="javascript:x()">나쁜</a><a href="hp:hp_profile">프로필</a>`,
    );
    expect(container.innerHTML).not.toMatch(/script|onclick|evil|javascript/);
    expect(container.querySelectorAll("img")).toHaveLength(1);
    expect(links).toEqual(["hp_profile"]);
    expect(container.textContent).toContain("나쁜"); // 주소만 버리고 글자는 남긴다
  });

  it("링크에 번호를 붙이고 누르면 대상 페이지를 알린다", () => {
    const seen: string[] = [];
    const { container } = show(`<a href="hp:hp_index">처음</a> <a href="hp:hp_video">영상</a>`, (p) => seen.push(p));
    expect(container.textContent).toContain("영상[2]");
    (container.querySelectorAll("a")[1] as HTMLElement).click();
    expect(seen).toEqual(["hp_video"]);
  });
});
