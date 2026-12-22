// 방문 노크 소리(작게 세 번). 의존성 없음: node scripts/gen_knock.mjs public/assets/sfx/door_knock_soft.wav
// 나무 문을 손가락 마디로 두드리는 낮은 둔탁음을 감쇠 사인 + 짧은 잡음으로 합성한다 (AI_TELLS.md). 같은 씨앗이면 같은 파일.
// 놀래키기 금지: 피크 -20dBFS 이하, 세 번째가 가장 작다.
import { writeFileSync } from "node:fs";

const SR = 22050;
const LEN = 2.2;
const N = Math.floor(SR * LEN);
const out = new Float64Array(N);
let seed = 19991227;
const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);

const HITS = [
  [0.3, 1.0],
  [0.62, 0.85],
  [0.98, 0.6],
];
for (const [t0, amp] of HITS) {
  const s0 = Math.floor(t0 * SR);
  for (let i = 0; i < 0.25 * SR && s0 + i < N; i++) {
    const t = i / SR;
    const body = Math.sin(2 * Math.PI * 140 * t) * Math.exp(-t * 28) + 0.5 * Math.sin(2 * Math.PI * 310 * t) * Math.exp(-t * 45);
    const click = (rnd() - 0.5) * Math.exp(-t * 400) * 0.6;
    out[s0 + i] += amp * (body + click);
  }
}
// 방 울림: 짧은 지연 두 개
for (let i = N - 1; i >= 0; i--) {
  const a = i - Math.floor(0.031 * SR);
  const b = i - Math.floor(0.067 * SR);
  if (a >= 0) out[i] += out[a] * 0.25;
  if (b >= 0) out[i] += out[b] * 0.12;
}
let peak = 0;
for (const x of out) peak = Math.max(peak, Math.abs(x));
const k = 0.1 / peak;
const buf = Buffer.alloc(44 + N * 2);
buf.write("RIFF", 0); buf.writeUInt32LE(36 + N * 2, 4); buf.write("WAVE", 8);
buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
buf.write("data", 36); buf.writeUInt32LE(N * 2, 40);
for (let i = 0; i < N; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, out[i] * k)) * 32767), 44 + i * 2);
writeFileSync(process.argv[2] ?? "public/assets/sfx/door_knock_soft.wav", buf);
