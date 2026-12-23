import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import type { LetterView } from "../api/types";
import { App } from "../App";
import { GameProvider } from "../game/GameProvider";
import { EXIT_FAILED, EXIT_HINT } from "../text/letter";
import { corrupt, Letter, LetterBody, parseLetterEdit, toSegments, visibleParts } from "./Letter";

afterEach(cleanup);

const sample: LetterView = {
  version: "v2",
  from_handle: "별사탕",
  received_at: "1999-12-28T23:20",
  corruption: 0,
  header: "머리말",
  lines: [
    { no: 7, text: "일곱째", struck: false },
    { no: 8, text: null, struck: false },
    { no: 13, text: "지워질 줄", struck: true },
  ],
  footer: "맺음말",
};

describe("편지 지우기 입력", () => {
  it("/삭제는 편지, /지우기 N은 줄, 나머지는 아니다", () => {
    expect(parseLetterEdit("/삭제")).toEqual({ kind: "delete_letter" });
    expect(parseLetterEdit("지우기 3")).toEqual({ kind: "delete_line", line: 3 });
    expect(parseLetterEdit("/지우기 12")).toEqual({ kind: "delete_line", line: 12 });
    expect(parseLetterEdit("/지우기")).toBeNull();
    expect(parseLetterEdit("1")).toBeNull();
  });
});

describe("편지 뷰어", () => {
  it("corrupt: 0단계는 그대로, 같은 입력은 같은 결과, 단계가 높을수록 많이 깨진다", () => {
    const t = "이 편지는 96시간 안에 당신을 떠나야 합니다.";
    expect(corrupt(t, 0)).toBe(t);
    expect(corrupt(t, 2)).toBe(corrupt(t, 2));
    const broken = (s: string) => [...s].filter((c) => "▒░▓□".includes(c)).length;
    expect(broken(corrupt(t, 1))).toBeGreaterThan(0);
    expect(broken(corrupt(t, 4))).toBeGreaterThan(broken(corrupt(t, 1)));
    expect(corrupt(t, 3)).toHaveLength(t.length);
  });

  it("빈 줄(text null)은 번호만 남는다", () => {
    const segs = toSegments(sample);
    expect(segs.map((s) => s.text)).toContain("8.");
    expect(segs.find((s) => s.text.startsWith("13."))?.struck).toBe(true);
  });

  it("visibleParts: 앞 줄부터 써지고 줄이 다 써져야 done", () => {
    const segs = toSegments(sample);
    const none = visibleParts(segs, 0);
    expect(none[0]?.shown).toBe("");
    const all = visibleParts(segs, 10_000);
    expect(all.every((p) => p.done)).toBe(true);
  });

  it("지워진 줄은 다 쓰인 뒤에 줄이 그어진다", () => {
    const { container } = render(<LetterBody letter={sample} cps={0} />);
    const struck = container.querySelectorAll(".struck");
    expect(struck).toHaveLength(1);
    expect(struck[0]?.textContent).toBe("13. 지워질 줄");
  });

  it("대화방 /편지 → 받은 v1 표시 → 0으로 돌아간다", async () => {
    const api = new MockApiClient({ delayMs: 0, random: () => 0 });
    const utils = render(<App api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }} />);
    const current = () => utils.container.querySelector("[data-screen]")?.getAttribute("data-screen");
    const type = async (text: string) => {
      const input = screen.getByLabelText("입력");
      await act(async () => {
        fireEvent.change(input, { target: { value: text } });
        fireEvent.submit(input.closest("form")!);
      });
    };
    await waitFor(() => expect(current()).toBe("member_check"));
    await type("홍길동");
    await type("나그네");
    await waitFor(() => expect(current()).toBe("main_menu"));
    await type("1");
    await waitFor(() => expect(current()).toBe("club"));
    await type("3");
    await waitFor(() => expect(current()).toBe("chat_room"));
    await type("/편지");
    await waitFor(() => expect(current()).toBe("letter"));
    await waitFor(() => expect(screen.getByText(/2\. 이 편지를 버리거나/)).toBeTruthy());
    expect(screen.getByText(/보낸이 HGXWCH/)).toBeTruthy();
    // 편지가 길어도 나가는 법은 제목 바로 아래에 보인다
    expect(screen.getByText(EXIT_HINT)).toBeTruthy();
    // /정보: 보낸 사람. 서버가 답하면 그 문구 (4막 v4: 탈퇴한 사용자), 아니면 대화명만
    const info = vi.spyOn(api, "action").mockResolvedValueOnce({
      accepted: true,
      events: [{ type: "event", event_id: "ev_v4_sender", step: "system_msg", text: "탈퇴한 사용자입니다. (탈퇴일 1997.12.21)" }],
    });
    fireEvent.click(screen.getByText("/정보 : 보낸 사람"));
    await waitFor(() => expect(screen.getByText("탈퇴한 사용자입니다. (탈퇴일 1997.12.21)")).toBeTruthy());
    expect(info).toHaveBeenCalledWith({ type: "command", command: "/정보", target: "v1_sender" });
    info.mockRestore();
    await type("/정보");
    await waitFor(() => expect(screen.getByText("대화명 : HGXWCH")).toBeTruthy());
    // 지우기 (규칙 2): 확인을 받고 서버에 보낸다. N이면 보내지 않는다
    const sent = vi.spyOn(api, "action");
    await type("/삭제");
    expect(screen.getByText("이 편지를 지우시겠습니까? (Y/N)")).toBeTruthy();
    await type("n");
    expect(screen.getByText("취소했습니다.")).toBeTruthy();
    expect(sent).not.toHaveBeenCalled();
    await type("/지우기 99");
    expect(screen.getByText("그런 줄이 없습니다.")).toBeTruthy();
    await type("/지우기 2");
    expect(screen.getByText("2번 줄을 지우시겠습니까? (Y/N)")).toBeTruthy();
    await type("y");
    await waitFor(() => expect(screen.getByText("삭제되었습니다.")).toBeTruthy());
    expect(sent).toHaveBeenCalledWith({ type: "letter_edit", version: "v1", kind: "delete_line", line_no: 2 });
    await type("/삭제");
    await type("Y");
    await waitFor(() => expect(sent).toHaveBeenCalledWith({ type: "letter_edit", version: "v1", kind: "delete_letter", line_no: null }));
    sent.mockRestore();
    // 서버가 이동을 거절하면 화면에 알린다 (조용히 멈추지 않는다)
    const move = vi.spyOn(api, "action").mockRejectedValueOnce(new Error("409"));
    await type("/q");
    await waitFor(() => expect(screen.getByText(EXIT_FAILED)).toBeTruthy());
    expect(current()).toBe("letter");
    move.mockRestore();
    await type("/q");
    await waitFor(() => expect(current()).toBe("chat_room"));
  });
});

describe("편지를 통째로 지운 뒤", () => {
  const letter = (version: string) => ({ version, from_handle: "HGXWCH", received_at: "1999-12-28T00:00", header: `머리 ${version}`, lines: [], footer: "", corruption: 0 });
  const mount = async (letters: string[]) => {
    const api = new MockApiClient({ delayMs: 0, random: () => 0 });
    const create = api.createSession.bind(api);
    let now = letters;
    const get = api.getState.bind(api);
    vi.spyOn(api, "createSession").mockImplementation(async (req) => {
      const res = await create(req);
      return { ...res, state: { ...res.state, letters: now } };
    });
    vi.spyOn(api, "getState").mockImplementation(async () => ({ ...(await get()), letters: now }));
    vi.spyOn(api, "getLetter").mockImplementation(async (v) => letter(v));
    vi.spyOn(api, "action").mockImplementation(async () => {
      now = now.slice(0, -1);
      return { accepted: true, events: [] };
    });
    render(
      <GameProvider api={api} timing={{ modemMs: 0, typeCps: 0, fx: 0 }}>
        <Letter />
      </GameProvider>,
    );
    await screen.findByText("머리 v1");
    for (const t of [String(letters.length), "/삭제", "y"]) {
      const input = screen.getByLabelText("입력");
      await act(async () => {
        fireEvent.change(input, { target: { value: t } });
        fireEvent.submit(input.closest("form")!);
      });
    }
  };

  it("하나뿐이던 편지는 화면에서도 사라진다", async () => {
    await mount(["v1"]);
    await screen.findByText("받은 편지가 없습니다.");
    expect(screen.queryByText("머리 v1")).toBeNull();
  });

  it("남은 편지가 있으면 그것을 보여 준다", async () => {
    await mount(["v1", "v2"]);
    await screen.findByText("머리 v1");
    expect(screen.queryByText("머리 v2")).toBeNull();
  });
});
