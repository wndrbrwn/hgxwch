import { BYTES_PER_SEC, downloadState, FILE_BYTES, listMark, progressLine, resetDownloads, startDownload, syncDownloadSession } from "./downloads";

afterEach(resetDownloads);

it("28.8k 속도로 실제 시간이 걸리고, 시작 시각에서 진행을 센다", () => {
  expect(downloadState("photo_a3", 0)).toBeNull();
  startDownload("photo_a3", 0);
  const half = (FILE_BYTES.photo_a3! / BYTES_PER_SEC / 2) * 1000;
  const s = downloadState("photo_a3", half)!;
  expect(s.pct).toBe(50);
  expect(s.done).toBe(false);
  expect(s.leftSec).toBeGreaterThan(5);
  expect(listMark(s)).toBe(" (받는 중 50%)");
  const end = downloadState("photo_a3", half * 2 + 1)!;
  expect(end.done).toBe(true);
  expect(listMark(end)).toBe(" (받음)");
  expect(progressLine(end)).toContain("100%");
});

it("동생방.avi는 10분 넘게 걸린다", () => {
  startDownload("vhs_room", 0);
  expect(downloadState("vhs_room", 0)!.leftSec).toBeGreaterThan(600);
});

it("222.MOD는 98%에서 끊긴다", () => {
  startDownload("mod222", 0);
  expect(downloadState("mod222", 30_000)!.failed).toBe(false);
  const s = downloadState("mod222", 3_600_000)!;
  expect(s).toMatchObject({ pct: 98, failed: true, done: false });
  expect(listMark(s)).toBe(" (끊김)");
  expect(progressLine(s, 10)).toBe("[██████████]  98%");
});

it("다른 세션(새 게임)이 되면 받는 중이던 것을 비운다", () => {
  syncDownloadSession("s1");
  startDownload("photo_a3", 0);
  syncDownloadSession("s1");
  expect(downloadState("photo_a3", 1000)).not.toBeNull();
  syncDownloadSession("s2");
  expect(downloadState("photo_a3", 1000)).toBeNull();
});
