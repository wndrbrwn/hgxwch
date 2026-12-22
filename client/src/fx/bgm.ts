// 은하수 홈페이지 배경음. 1999년 사운드카드 기본 음색으로 울리는 MIDI 같은 짧은 단조 곡.
// 실제 곡을 쓰지 않는다. 여기서 직접 쓴 8마디 곡이다 (AI_TELLS.md에 표시).

export interface BgmNote {
  /** 곡 처음부터 몇 박째 */
  beat: number;
  /** 길이(박) */
  len: number;
  /** MIDI 음 번호 (69 = A4 = 440Hz) */
  midi: number;
  voice: "lead" | "bass";
}

export const BGM_BPM = 84;
export const BGM_BEATS = 32; // 8마디 × 4박
export const BGM_BEAT_SEC = 60 / BGM_BPM;
export const BGM_LOOP_SEC = BGM_BEATS * BGM_BEAT_SEC;
/** 음 하나의 세기. 층 음량을 거치므로 실제 소리는 더 작다 */
export const BGM_VOICE_GAIN = { lead: 0.12, bass: 0.1 } as const;

// [음, 박] 순서. 0은 쉼표
const LEAD: readonly (readonly [number, number])[] = [
  [69, 1], [72, 1], [76, 1.5], [74, 0.5],
  [72, 1], [71, 1], [69, 2],
  [65, 1], [69, 1], [72, 1.5], [71, 0.5],
  [69, 1], [68, 1], [64, 2],
  [69, 1], [72, 1], [76, 1], [81, 1],
  [79, 1.5], [77, 0.5], [76, 2],
  [74, 1], [72, 1], [71, 1], [74, 1],
  [72, 1], [71, 1], [69, 1], [0, 1],
];
// 마디마다 근음·5도 2분음표
const BASS: readonly (readonly [number, number])[] = [
  [45, 52], [45, 52], [41, 48], [40, 47], [45, 52], [48, 55], [38, 45], [45, 40],
];

export function bgmNotes(): BgmNote[] {
  const notes: BgmNote[] = [];
  let beat = 0;
  for (const [midi, len] of LEAD) {
    if (midi > 0) notes.push({ beat, len, midi, voice: "lead" });
    beat += len;
  }
  BASS.forEach(([a, b], bar) => {
    notes.push({ beat: bar * 4, len: 2, midi: a, voice: "bass" });
    notes.push({ beat: bar * 4 + 2, len: 2, midi: b, voice: "bass" });
  });
  return notes.sort((x, y) => x.beat - y.beat);
}

export const midiHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** 재생 시간(초)을 플레이어 표시용 mm:ss로 */
export function bgmClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
