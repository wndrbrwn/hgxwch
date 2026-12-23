// 라디오에서 지금 무엇이 나오나. 밤과 게임 시각, 이미 들은 줄로만 정해지는 순수 함수다.
import { NO_HANDLE, RADIO, type Segment } from "../text/radio";
import { nightMinutes } from "./strange";

/** 다음 말까지 (ms). 자막 한 줄보다 길다 */
export const RADIO_GAP_MS = 6500;

export interface Aired {
  /** 들은 줄 수를 적는 이름 (토막마다) */
  key: string;
  text: string;
}
/** 토막마다 몇 줄까지 들었나 */
export type Heard = Readonly<Record<string, number>>;

const minutes = (hhmm: string) => nightMinutes(`T${hhmm}`);

function segmentAt(night: string, clock: string | null): { seg: Segment; key: string } | null {
  const now = nightMinutes(clock);
  const list = RADIO[night] ?? [];
  const i = list.findIndex((s) => now >= minutes(s.from) && (!s.until || now < minutes(s.until)));
  return i < 0 ? null : { seg: list[i]!, key: `${night}/${i}` };
}

/** 켜 두면 다음에 들릴 줄. 다 들었거나 방송이 없으면 null (노래나 잡음) */
export function nextOnAir(night: string, clock: string | null, heard: Heard, handle: string | null): Aired | null {
  const at = segmentAt(night, clock);
  const line = at?.seg.lines[heard[at.key] ?? 0];
  if (!at || line === undefined) return null;
  return { key: at.key, text: typeof line === "string" ? line : line(handle || NO_HANDLE) };
}

/** 지금 켜면 들리는 것: 말, 노래, 잡음, 아무것도 */
export type Air = "talk" | "song" | "static" | "none";
export function airNow(night: string, clock: string | null, heard: Heard): Air {
  if (nextOnAir(night, clock, heard, null)) return "talk";
  const hiss = hissAt(night, clock);
  return hiss === "thin" ? "song" : hiss;
}

/** 방송이 끝나면 잡음이 커지고, 방송 중에는 뒤에 얇게 깔린다. none은 아무 소리도 없다 */
export type Hiss = "static" | "thin" | "none";
export function hissAt(night: string, clock: string | null): Hiss {
  const at = segmentAt(night, clock);
  return !at ? "static" : at.seg.hush ? "none" : "thin";
}
