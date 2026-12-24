// 방에서 나는 작은 소리. 녹음 대신 짧게 합성하고(AI_TELLS.md), 반드시 AudioEngine의 room 층을 거친다.
// 층을 거치므로 무서운 순간에 소리를 끄는 연출(audio_duck)이 그대로 걸린다. 큰 소리는 만들지 않는다.
import { audioEngine } from "../fx/sound";
import type { Sound } from "./chores";

const PEAK = 0.35;

function out(): { c: BaseAudioContext; node: AudioNode } | null {
  const node = audioEngine()?.node("room") as AudioNode | undefined;
  return node?.context ? { c: node.context, node } : null;
}

/** 걸러 낸 잡음 한 번. 앞은 짧게, 뒤는 길게 */
function noise(freq: number, sec: number, gain: number, at = 0, q = 0.8, pan = 0) {
  const o = out();
  if (!o) return;
  const { c, node } = o;
  const n = Math.max(1, Math.floor(c.sampleRate * sec));
  const buf = c.createBuffer(1, n, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  const t = c.currentTime + at;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(Math.min(PEAK, gain), t + Math.min(0.01, sec / 4));
  g.gain.linearRampToValueAtTime(0, t + sec);
  src.connect(f);
  f.connect(g);
  if (c.createStereoPanner) {
    const p = c.createStereoPanner();
    p.pan.value = pan;
    g.connect(p);
    p.connect(node);
  } else g.connect(node);
  src.start(t);
}
function tone(freq: number, sec: number, gain: number, type: OscillatorType = "sine") {
  const o = out();
  if (!o) return;
  const { c, node } = o;
  const osc = c.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  const g = c.createGain();
  const t = c.currentTime;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(Math.min(PEAK, gain), t + 0.02);
  g.gain.setValueAtTime(Math.min(PEAK, gain), t + Math.max(0.02, sec - 0.05));
  g.gain.linearRampToValueAtTime(0, t + sec);
  osc.connect(g);
  g.connect(node);
  osc.start(t);
  osc.stop(t + sec);
}

/** 창밖 골목 발소리 하나. pan은 -1(왼쪽)~1 */
export const footstep = (pan: number, dress: boolean, level = 1) => noise(dress ? 520 : 240, dress ? 0.07 : 0.1, 0.12 * level, 0, 1.2, Math.max(-1, Math.min(1, pan)));
/** 장판 위 내 발소리 */
export const mySteps = () => noise(140, 0.09, 0.1, 0, 0.7);
/** 화면에 새 글이 올라왔을 때 본체 스피커 */
export const beep = () => tone(880, 0.05, 0.025, "square");

/** 라디오 진행자의 말소리. 낱말은 들리지 않고 웅얼거림만 난다. 글자마다 높이가 조금씩 다르다 */
export function murmur(text: string) {
  const o = out();
  if (!o) return;
  const { c, node } = o;
  const osc = c.createOscillator();
  osc.type = "sawtooth";
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = 900;
  f.Q.value = 1.4;
  const g = c.createGain();
  const t0 = c.currentTime + 0.05;
  g.gain.setValueAtTime(0, t0);
  let t = t0;
  for (const ch of text) {
    if (/[\s.,'?]/.test(ch)) {
      t += 0.14;
      continue;
    }
    const n = ch.charCodeAt(0);
    osc.frequency.setValueAtTime(176 + (n % 7) * 6 - ((t - t0) / 6) * 12, t);
    f.frequency.setValueAtTime(650 + (n % 5) * 170, t);
    g.gain.linearRampToValueAtTime(0.05, t + 0.03);
    g.gain.linearRampToValueAtTime(0.012, t + 0.13);
    t += 0.14;
  }
  g.gain.linearRampToValueAtTime(0, t + 0.05);
  osc.connect(f);
  f.connect(g);
  g.connect(node);
  osc.start(t0);
  osc.stop(t + 0.1);
}

export interface HissNode {
  /** 잡음 크기를 sec초에 걸쳐 바꾼다 */
  to(level: number, sec: number): void;
  stop(): void;
}
/** 라디오 잡음. 소리가 아직 켜지지 않았으면 null */
export function radioHiss(): HissNode | null {
  const o = out();
  if (!o) return null;
  const { c, node } = o;
  const buf = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = 2600;
  f.Q.value = 0.5;
  const g = c.createGain();
  g.gain.value = 0;
  src.connect(f);
  f.connect(g);
  g.connect(node);
  src.start();
  const to = (level: number, sec: number) => {
    const t = c.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(Math.min(PEAK, level), t + sec);
  };
  return {
    to,
    stop: () => {
      to(0, 0.2);
      src.stop(c.currentTime + 0.25);
    },
  };
}

export function roomSound(s: Sound): void {
  switch (s) {
    case "click": return noise(1800, 0.03, 0.2);
    case "door":
      noise(320, 0.5, 0.06, 0, 6);
      return noise(120, 0.12, 0.25, 0.45);
    case "dial": return tone(420, 1.6, 0.05);
    case "line": return noise(1500, 2.2, 0.08, 0, 0.6);
    case "pour": return noise(900, 2.4, 0.08, 0, 1.5);
    case "slurp":
      noise(1100, 0.35, 0.06, 0, 2);
      return noise(1300, 0.3, 0.05, 0.7, 2);
  }
}
