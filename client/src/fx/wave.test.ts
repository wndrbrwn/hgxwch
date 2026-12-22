import { readFileSync } from "node:fs";
import { join } from "node:path";
import { scrubStep, wavPeaks } from "./wave";

it("런던.wav의 파형을 0~1 봉우리로 읽는다", () => {
  const b = readFileSync(join(__dirname, "../../public/assets/sfx/london.wav"));
  const p = wavPeaks(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, 120)!;
  expect(p).toHaveLength(120);
  expect(Math.max(...p)).toBeCloseTo(1);
  expect(new Set(Array.from(p, (x) => x.toFixed(2))).size).toBeGreaterThan(20);
});
it("WAV가 아니면 null", () => {
  expect(wavPeaks(new ArrayBuffer(8), 10)).toBeNull();
  expect(wavPeaks(new ArrayBuffer(100), 10)).toBeNull();
});
it("뒤로 밀면 뒤집은 소리에서 그 자리부터 튼다", () => {
  expect(scrubStep(0.5, 0.5, 9)).toBeNull();
  expect(scrubStep(0.2, 0.3, 10)).toEqual({ reverse: false, offset: 2 });
  expect(scrubStep(0.8, 0.7, 10)?.reverse).toBe(true);
  expect(scrubStep(0.8, 0.7, 10)?.offset).toBeCloseTo(2);
});
