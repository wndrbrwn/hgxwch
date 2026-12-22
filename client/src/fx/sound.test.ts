import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AMBIENCE, audioEngine, clickOffset, KEY_CLICK_SEC, MOD_FILE, playMod, playSfx, SFX } from "./sound";
import { LAYERS } from "./audio";
import { isTypingKey } from "../screens/Prompt";

const PUBLIC = join(__dirname, "..", "..", "public", "assets");

describe("소리 에셋 연결", () => {
  it("연결한 효과음·음악·그림 파일이 public/assets에 있다", () => {
    for (const s of Object.values(SFX)) expect([s.file, existsSync(join(PUBLIC, s.file))]).toEqual([s.file, true]);
    expect(existsSync(join(PUBLIC, MOD_FILE))).toBe(true);
    for (const a of AMBIENCE) expect([a.file, existsSync(join(PUBLIC, a.file))]).toEqual([a.file, true]);
    for (const f of ["vhs/crt_blank.png", "vhs/tracking_error.png", "vhs/vhs_overlay.css", "logo/title_logo.png"])
      expect([f, existsSync(join(PUBLIC, f))]).toEqual([f, true]);
  });

  it("모뎀·전화벨·키보드는 정해진 층을 거치고, 음량 배율은 1을 넘지 않는다", () => {
    expect(SFX.modem_connect!.layer).toBe("modem_hiss");
    expect(SFX.phone_ring!.layer).toBe("room");
    expect(SFX.keyboard_typing!.layer).toBe("keyboard");
    for (const s of Object.values(SFX)) {
      expect(LAYERS).toContain(s.layer);
      expect(s.gain).toBeLessThanOrEqual(1);
    }
    expect(LAYERS).toContain("music");
    // 무서운 순간에 하나씩 끌 수 있도록 형광등·방·전화선 잡음 층에 늘 소리가 깔린다
    expect(AMBIENCE.map((a) => a.layer).sort()).toEqual(["crowd", "fluorescent", "game_sfx", "keyboard_others", "modem_hiss", "room"]);
    // PC방 소리는 PC방에서만
    expect(AMBIENCE.filter((a) => a.pcbangOnly).map((a) => a.layer).sort()).toEqual(["crowd", "game_sfx", "keyboard_others"]);
    for (const a of AMBIENCE) expect(a.gain).toBeLessThanOrEqual(0.5);
  });

  it("index.html이 vhs_overlay.css를 불러온다", () => {
    expect(readFileSync(join(__dirname, "..", "..", "index.html"), "utf8")).toContain("/assets/vhs/vhs_overlay.css");
  });
});

describe("자동재생 제한", () => {
  it("첫 입력 전에는 소리 엔진이 없고, 효과음·음악은 아무것도 틀지 않는다", () => {
    expect(audioEngine()).toBeNull();
    expect(playSfx("modem_connect")).toBeNull();
    expect(playSfx("phone_ring")).toBeNull();
    expect(playMod()).toBeNull();
  });
});

describe("키 소리", () => {
  it("녹음 안에서 한 토막 위치를 고른다", () => {
    expect(clickOffset(6, 0)).toBe(0);
    expect(clickOffset(6, 1)).toBeCloseTo(6 - KEY_CLICK_SEC);
    expect(clickOffset(6, 2)).toBeCloseTo(6 - KEY_CLICK_SEC);
    expect(clickOffset(0.01, 0.5)).toBe(0);
  });

  it("글자·지우기·엔터·한글 입력만 소리를 내고, 누르고 있는 반복과 기능키는 뺀다", () => {
    expect(isTypingKey("a", false)).toBe(true);
    expect(isTypingKey("Process", false)).toBe(true);
    expect(isTypingKey("Backspace", false)).toBe(true);
    expect(isTypingKey("Enter", false)).toBe(true);
    expect(isTypingKey("a", true)).toBe(false);
    expect(isTypingKey("Shift", false)).toBe(false);
    expect(isTypingKey("ArrowUp", false)).toBe(false);
  });
});
