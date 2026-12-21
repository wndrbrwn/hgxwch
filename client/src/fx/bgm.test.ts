import { BGM_BEATS, BGM_LOOP_SEC, BGM_VOICE_GAIN, bgmClock, bgmNotes, midiHz } from "./bgm";
import { MAX_GAIN } from "./audio";

describe("홈페이지 배경음 곡", () => {
  const notes = bgmNotes();

  it("모든 음이 한 바퀴(32박) 안에 들어가고 겹침 없이 선율이 이어진다", () => {
    for (const n of notes) expect(n.beat + n.len).toBeLessThanOrEqual(BGM_BEATS);
    const lead = notes.filter((n) => n.voice === "lead");
    for (let i = 1; i < lead.length; i++) expect(lead[i]!.beat).toBeGreaterThanOrEqual(lead[i - 1]!.beat + lead[i - 1]!.len);
    expect(notes.filter((n) => n.voice === "bass")).toHaveLength(16);
  });

  it("작은 소리로 울린다 (큰 소리 금지)", () => {
    expect(BGM_VOICE_GAIN.lead + BGM_VOICE_GAIN.bass).toBeLessThan(MAX_GAIN);
    expect(Math.max(...notes.map((n) => midiHz(n.midi)))).toBeLessThan(1000); // 귀를 찌르는 높은 음 없음
    expect(BGM_LOOP_SEC).toBeGreaterThan(20);
  });

  it("A4는 440Hz, 시간은 mm:ss로", () => {
    expect(midiHz(69)).toBe(440);
    expect(bgmClock(0)).toBe("00:00");
    expect(bgmClock(75.9)).toBe("01:15");
  });
});
