// 접속 중 전화선 잡음(아주 작게, 10초 루프). 의존성 없음: node scripts/gen_modem_hiss.mjs public/assets/sfx/modem_hiss.wav
// 대역을 좁힌 잡음 + 낮은 험. 끝과 처음이 이어지도록 앞뒤를 겹쳐 섞는다 (AI_TELLS.md). 피크 -26dBFS 이하.
import { writeFileSync } from "node:fs";

const SR = 22050;
const LEN = 10;
const N = SR * LEN;
const X = Math.floor(SR * 0.5); // 이음새 겹침
const raw = new Float64Array(N + X);
let seed = 19991231;
const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
let lp = 0, lp2 = 0;
for (let i = 0; i < raw.length; i++) {
  const n = rnd() - 0.5;
  lp += 0.08 * (n - lp); // 저역
  lp2 += 0.3 * (n - lp2);
  const band = lp2 - lp; // 대역 통과 비슷하게
  const hum = 0.15 * Math.sin((2 * Math.PI * 60 * i) / SR);
  raw[i] = band + hum * 0.2;
}
const out = new Float64Array(N);
for (let i = 0; i < N; i++) out[i] = raw[i];
for (let i = 0; i < X; i++) {
  const a = i / X;
  out[i] = raw[i] * a + raw[N + i] * (1 - a);
}
let peak = 0;
for (const x of out) peak = Math.max(peak, Math.abs(x));
const k = 0.05 / peak;
const buf = Buffer.alloc(44 + N * 2);
buf.write("RIFF", 0); buf.writeUInt32LE(36 + N * 2, 4); buf.write("WAVE", 8);
buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
buf.write("data", 36); buf.writeUInt32LE(N * 2, 40);
for (let i = 0; i < N; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, out[i] * k)) * 32767), 44 + i * 2);
writeFileSync(process.argv[2] ?? "public/assets/sfx/modem_hiss.wav", buf);
