import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderHomepage } from "./render";

const sound = vi.hoisted(() => ({ playBgm: vi.fn<() => ((fadeSec?: number) => void) | null>(() => null) }));
vi.mock("../fx/sound", () => sound);

afterEach(() => {
  cleanup();
  sound.playBgm.mockReset();
});

const show = (html: string, onLink: (p: string) => void = () => {}) => {
  const r = renderHomepage(html, onLink);
  const { container, unmount } = render(<div>{r.nodes}</div>);
  return { container, unmount, links: r.links };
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

  it("배경음은 저절로 울리지 않고, 바깥 주소는 이름을 버린다", () => {
    const { container } = show(`<bgsound src="http://evil/x.mp3" loop="-1"><bgsound src="love.mid">`);
    expect(container.querySelector("audio, embed, object")).toBeNull();
    expect(container.textContent).toContain("bgm.mid");
    expect(container.textContent).toContain("love.mid");
    expect(sound.playBgm).not.toHaveBeenCalled();
  });

  it("▶를 누르면 작게 틀고 시간이 가며, ■와 페이지 떠남에 끈다", () => {
    vi.useFakeTimers();
    const stop = vi.fn();
    sound.playBgm.mockReturnValue(stop);
    const { container, unmount } = show(`<bgsound src="bgm.mid">`);
    fireEvent.click(screen.getByLabelText("재생"));
    fireEvent.click(screen.getByLabelText("재생")); // 두 번 눌러도 한 번만 튼다
    expect(sound.playBgm).toHaveBeenCalledTimes(1);
    act(() => void vi.advanceTimersByTime(3000));
    expect(container.textContent).toContain("00:03");
    fireEvent.click(screen.getByLabelText("정지"));
    expect(stop).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("00:00");
    fireEvent.click(screen.getByLabelText("재생"));
    unmount();
    expect(stop).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("소리가 꺼져 있으면 파일을 못 찾은 척한다", () => {
    sound.playBgm.mockReturnValue(null);
    const { container } = show(`<bgsound src="love.mid">`);
    fireEvent.click(screen.getByLabelText("재생"));
    expect(container.textContent).toContain("love.mid 파일을 찾을 수 없습니다.");
  });

  it("marquee는 한 칸씩 흐르는 글씨로 그린다", () => {
    const { container } = show(`<marquee>어서 오세요</marquee>`);
    expect(container.querySelector(".hp-marquee .hp-marquee-text")?.textContent).toBe("어서 오세요");
  });

  it("반짝이 별 GIF는 허용된 자산 경로로만 그린다", () => {
    const { container } = show(`<img src="/assets/homepage/star.gif" alt="*"><img src="/assets/../x.gif">`);
    const imgs = container.querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0]?.getAttribute("src")).toBe("/assets/homepage/star.gif");
    expect(imgs[0]?.getAttribute("alt")).toBe("*");
  });
});

it("표를 그릴 때 브라우저가 받지 않는 구조를 만들지 않는다", () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const { container } = render(<>{renderHomepage("<table border=\"1\">\n<tr><th>이름</th></tr>\n<tr><td>별사탕</td></tr>\n</table>", () => {}).nodes}</>);
  expect(container.querySelectorAll("table > tbody > tr")).toHaveLength(2);
  expect(error).not.toHaveBeenCalled();
  error.mockRestore();
});
