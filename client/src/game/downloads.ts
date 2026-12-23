// 자료실 다운로드 걸어두기 (style-guide 1.3 "진행 막대가 실제로 오래 걸린다").
// 게임 상태를 바꾸지 않는 연출이다: 서버에 알리지 않고, 받은 파일로 열리는 것도 없다.
// 시작 시각만 적어 두고 진행은 그때그때 계산한다. 그래서 자료실을 나갔다 와도 계속 받고 있다.
// 222.MOD는 98%에서 끊긴다 (act3.yaml ev_mod_preview note: "다운로드는 98%에서 NO CARRIER").
import * as T from "../text/archive";

/** 28.8k 모뎀 실제 속도 (초당 바이트). 브릿팝 글 "28800 나옴" */
export const BYTES_PER_SEC = 3200;

/** 파일 크기(바이트). 1999년 그 파일들이 가졌을 법한 크기 */
export const FILE_BYTES: Readonly<Record<string, number>> = {
  wav_london: 182_400,
  photo_a3: 41_800,
  vhs_room: 2_160_000,
  mod222: 222_222,
};

/** 이 비율에서 끊기는 파일 */
export const FAIL_AT: Readonly<Record<string, number>> = { mod222: 0.98 };

export type DownloadState = { pct: number; done: boolean; failed: boolean; leftSec: number };

const started = new Map<string, number>();

export function startDownload(id: string, now: number = Date.now()): void {
  if (FILE_BYTES[id] !== undefined) started.set(id, now);
}

export function resetDownloads(): void {
  started.clear();
  owner = null;
}

// 받는 중인 목록은 세션 하나의 것이다. 새 게임(다른 세션)이면 비운다
let owner: string | null = null;
export function syncDownloadSession(sessionId: string | null | undefined): void {
  const sid = sessionId ?? null;
  if (sid === owner) return;
  if (owner !== null) started.clear();
  owner = sid;
}

/** 받는 중이 아니면 null */
export function downloadState(id: string, now: number = Date.now()): DownloadState | null {
  const t0 = started.get(id);
  const size = FILE_BYTES[id];
  if (t0 === undefined || size === undefined) return null;
  const got = Math.max(0, ((now - t0) / 1000) * BYTES_PER_SEC);
  const stop = FAIL_AT[id];
  const ratio = Math.min(1, got / size);
  if (stop !== undefined && ratio >= stop) return { pct: Math.round(stop * 100), done: false, failed: true, leftSec: 0 };
  return { pct: Math.floor(ratio * 100), done: ratio >= 1, failed: false, leftSec: Math.ceil((size - Math.min(size, got)) / BYTES_PER_SEC) };
}

/** 진행 막대 한 줄. "[████████........] 52%  3.1KB/s  남은 시간 01:05" */
export function progressLine(s: DownloadState, width = 20): string {
  const full = Math.round((s.pct / 100) * width);
  const bar = "█".repeat(full) + ".".repeat(width - full); // 빈 칸은 점 (░는 CRT 색 번짐 효과에서 무지개처럼 번진다)
  const mm = String(Math.floor(s.leftSec / 60)).padStart(2, "0");
  const ss = String(s.leftSec % 60).padStart(2, "0");
  const tail = s.failed ? "" : s.done ? T.DOWNLOAD_DONE : T.downloadRate((BYTES_PER_SEC / 1024).toFixed(1), `${mm}:${ss}`);
  return `[${bar}] ${String(s.pct).padStart(3)}%${tail}`;
}

/** 파일 목록 옆 표시 */
export function listMark(s: DownloadState | null): string {
  if (!s) return "";
  if (s.failed) return T.MARK.failed;
  if (s.done) return T.MARK.done;
  return T.markReceiving(s.pct);
}
