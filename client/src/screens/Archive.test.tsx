import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MockApiClient } from "../api/mock/server";
import { GameProvider } from "../game/GameProvider";
import { Archive, FILES, toMedia, visibleFiles } from "./Archive";

afterEach(cleanup);

it("파일 번호와 명령을 MediaAction으로 바꾼다", () => {
  const files = visibleFiles(2);
  expect(toMedia(files, "1", "3")).toEqual({ type: "media", action: "reverse_play", target: "wav_london" });
  expect(toMedia(files, "2", "2")).toEqual({ type: "media", action: "zoom", target: "photo_a3" });
  expect(toMedia(files, "3", "2")).toEqual({ type: "media", action: "play_video", target: "vhs_room" });
  expect(toMedia(files, "3", "3")).toBeNull();
  expect(toMedia(files, "9", "1")).toBeNull();
});

it("사진 뒤쪽 확대는 region background를 보낸다 (act3 ev_photo_my_room)", () => {
  expect(toMedia(visibleFiles(3), "2", "3")).toEqual({ type: "media", action: "zoom", target: "photo_a3", region: "background" });
});

it("222.MOD는 3막부터 보이고 미리듣기만 된다 (act3 ev_mod_preview)", () => {
  expect(visibleFiles(2).map((f) => f.id)).not.toContain("mod222");
  const files = visibleFiles(3);
  expect(files.map((f) => f.id)).toContain("mod222");
  const no = String(files.findIndex((f) => f.id === "mod222") + 1);
  expect(toMedia(files, no, "1")).toEqual({ type: "media", action: "preview", target: "mod222" });
  expect(toMedia(files, no, "2")).toBeNull();
});

it("파일 대상 id는 content/acts의 player_action target과 같다", () => {
  expect(FILES.map((f) => f.id).sort()).toEqual(["mod222", "photo_a3", "vhs_room", "wav_london"]);
});

it("파일을 고르면 명령 목록이 나온다", async () => {
  const api = new MockApiClient({ delayMs: 0, random: () => 0 });
  render(<GameProvider api={api}><Archive /></GameProvider>);
  await act(async () => {
    const input = screen.getByLabelText("입력");
    fireEvent.change(input, { target: { value: "1" } });
    fireEvent.submit(input.closest("form")!);
  });
  expect(document.body.textContent).toContain("3번 : 거꾸로");
});
