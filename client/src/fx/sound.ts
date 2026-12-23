// 소리 연결부. 브라우저 자동재생 제한 때문에 첫 클릭·키 입력 전에는 AudioContext를 만들지 않는다.
// 효과음과 222.MOD는 모두 AudioEngine의 층을 거쳐 나간다 (층 음량 상한, audio_duck이 그대로 걸린다).
import { AudioEngine, type Layer } from "./audio";
import { BGM_BEAT_SEC, BGM_LOOP_SEC, BGM_VOICE_GAIN, bgmNotes, midiHz } from "./bgm";

export const ASSET_BASE = "/assets";

/** 소리 이름 → 파일과 층. 서버 sfx step 이름도 여기서 찾는다. 모르는 이름은 소리 없이 넘어간다. */
export const SFX: Readonly<Record<string, { file: string; layer: Layer; gain: number }>> = {
  modem_connect: { file: "sfx/modem_connect.wav", layer: "modem_hiss", gain: 0.8 },
  phone_ring: { file: "sfx/phone_ring.wav", layer: "room", gain: 0.6 },
  keyboard_typing: { file: "sfx/keyboard_typing.wav", layer: "keyboard", gain: 0.5 },
  // 다른 사람들의 타자 소리. 같은 녹음을 더 작게, 다른 층으로
  keyboard_others: { file: "sfx/keyboard_typing.wav", layer: "keyboard_others", gain: 0.25 },
  // 런던.wav: 삐삐 음성사서함 메시지 (자료실 wav_london). scripts/gen_london.mjs로 만든다
  london: { file: "sfx/london.wav", layer: "room", gain: 0.8 },
  // 런던.wav를 거꾸로 틀 때 서버 play_audio(act2 ev_london_reversed)로 얹는 작은 목소리.
  // 파일은 사람이 나중에 녹음한다 (AI_TELLS.md). 없으면 소리 없이 넘어가고 거꾸로 튼 잡음만 남는다
  london_reversed: { file: "sfx/london_reversed.wav", layer: "voice", gain: 0.5 },
  // 1막 엄마 노크 (act1 ev_mom_voice). scripts/gen_knock.mjs로 만든다
  door_knock_soft: { file: "sfx/door_knock_soft.wav", layer: "room", gain: 0.6 },
};
/**
 * 늘 깔려 있는 방 소리. 무서운 순간엔 audio_duck이 층째로 하나씩 끈다 (형광등 → 모뎀 잡음 → ...).
 * connectedOnly는 접속 중일 때만 (전화선 잡음).
 */
export const AMBIENCE: readonly { file: string; layer: Layer; gain: number; connectedOnly?: boolean; pcbangOnly?: boolean }[] = [
  { file: "sfx/fluorescent_hum.wav", layer: "fluorescent", gain: 0.35 },
  { file: "sfx/room_tone.wav", layer: "room", gain: 0.4 },
  // PC방(4막 sc_pcbang)의 키보드들. pcbangOnly
  { file: "sfx/keyboard_typing.wav", layer: "keyboard_others", gain: 0.2, pcbangOnly: true },
  // PC방 게임 효과음·웅성거림. scripts/gen_pcbang.mjs로 만든 대체물 (사람이 녹음해 바꾼다, AI_TELLS.md)
  { file: "sfx/pcbang_game.wav", layer: "game_sfx", gain: 0.3, pcbangOnly: true },
  { file: "sfx/pcbang_crowd.wav", layer: "crowd", gain: 0.25, pcbangOnly: true },
  // scripts/gen_modem_hiss.mjs로 만든다
  { file: "sfx/modem_hiss.wav", layer: "modem_hiss", gain: 0.3, connectedOnly: true },
];

/** 파일 하나를 계속 반복한다. 돌려준 함수로 천천히 끈다. 소리가 꺼져 있으면 null */
export function playLoop(file: string, layer: Layer, gain: number): Stop | null {
  const c = ctx;
  const e = engine;
  if (!c || !e) return null;
  let stopped = false;
  let src: AudioBufferSourceNode | null = null;
  const g = c.createGain();
  g.gain.value = 0;
  g.connect(e.node(layer) as AudioNode);
  void load(file).then((buf) => {
    if (!buf || stopped) return;
    src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(g);
    src.start();
    // 들어올 때도 천천히 (튀지 않게)
    g.gain.setValueAtTime(0, c.currentTime);
    g.gain.linearRampToValueAtTime(gain, c.currentTime + 2);
  });
  return (fadeSec = 1) => {
    stopped = true;
    const t = c.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(0, t + fadeSec);
    src?.stop(t + fadeSec);
  };
}

/** play_audio 자산 중 222.MOD 재생기로 트는 것 */
export const MOD_ASSETS: ReadonlySet<string> = new Set(["mod222_preview", "mod222_full"]);
/** play_audio quiet일 때 곱하는 음량 */
export const QUIET_GAIN = 0.4;
export const MOD_FILE = "music/222.MOD";
export const MOD_GAIN = 0.7;
/** 키 한 번에 키보드 녹음에서 잘라 쓰는 길이(초) */
export const KEY_CLICK_SEC = 0.07;

type Stop = (fadeSec?: number) => void;

let ctx: AudioContext | null = null;
let engine: AudioEngine | null = null;
const buffers = new Map<string, Promise<AudioBuffer | null>>();
const decoded = new Map<string, AudioBuffer>();
const waiting = new Set<(e: AudioEngine) => void>();

export const audioEngine = () => engine;

/** 소리가 켜지면 fn을 부른다. 이미 켜져 있으면 바로 부른다. 돌려준 함수로 기다림을 취소한다. */
export function onAudioReady(fn: (e: AudioEngine) => void): () => void {
  if (engine) {
    fn(engine);
    return () => {};
  }
  waiting.add(fn);
  return () => void waiting.delete(fn);
}

/** 사용자 입력 처리 안에서만 부른다. 두 번째부터는 있는 엔진을 돌려준다. */
export function unlockAudio(base: number): AudioEngine | null {
  if (engine) return engine;
  if (typeof AudioContext === "undefined") return null;
  ctx = new AudioContext();
  engine = new AudioEngine(ctx, base);
  void ctx.resume();
  // 전화가 오거나 다른 앱이 소리를 가져가면 휴대폰은 소리를 멈춰 둔다. 다음에 누를 때 다시 켠다
  const wake = () => {
    if (ctx && ctx.state !== "running" && ctx.state !== "closed") void ctx.resume().catch(() => undefined);
  };
  window.addEventListener("keydown", wake);
  window.addEventListener("pointerdown", wake);
  for (const fn of waiting) fn(engine);
  waiting.clear();
  return engine;
}

/** 첫 클릭·키 입력에 소리를 켠다. 돌려준 함수로 감시를 뗀다. */
export function armAudioUnlock(getBase: () => number): () => void {
  const start = () => {
    unlockAudio(getBase());
    off();
  };
  const off = () => {
    window.removeEventListener("keydown", start);
    window.removeEventListener("pointerdown", start);
  };
  window.addEventListener("keydown", start);
  window.addEventListener("pointerdown", start);
  return off;
}

function load(file: string): Promise<AudioBuffer | null> {
  const c = ctx;
  if (!c) return Promise.resolve(null);
  let p = buffers.get(file);
  if (!p) {
    p = fetch(`${ASSET_BASE}/${file}`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(file))))
      .then((ab) => c.decodeAudioData(ab))
      .then((b) => {
        decoded.set(file, b);
        return b;
      })
      .catch((err: unknown) => {
        // 잠깐 끊겨 못 받은 것(fetch의 TypeError)만 다음에 다시 받는다. 없는 파일을 키를 칠 때마다 묻지 않는다
        if (err instanceof TypeError) buffers.delete(file);
        return null; // 파일이 없거나 깨져도 게임은 소리 없이 계속한다
      });
    buffers.set(file, p);
  }
  return p;
}

const reversedCache = new Map<string, AudioBuffer>();
/** 거꾸로 뒤집은 버퍼. 파일마다 한 번만 만든다. */
function reversed(c: AudioContext, file: string, buf: AudioBuffer): AudioBuffer {
  let r = reversedCache.get(file);
  if (!r) {
    r = c.createBuffer(buf.numberOfChannels, buf.length, buf.sampleRate);
    for (let ch = 0; ch < buf.numberOfChannels; ch++) r.getChannelData(ch).set(reverseSamples(buf.getChannelData(ch)));
    reversedCache.set(file, r);
  }
  return r;
}

/** 샘플 순서를 뒤집은 새 배열 (원본은 그대로) */
export const reverseSamples = (data: Float32Array): Float32Array => Float32Array.from(data).reverse();

/** 효과음을 튼다. 소리가 아직 꺼져 있거나 모르는 이름이면 null. 돌려준 함수로 천천히 끈다. */
export function playSfx(name: string, opts: { offset?: number; duration?: number; reverse?: boolean; gain?: number } = {}): Stop | null {
  const spec = SFX[name];
  const c = ctx;
  const e = engine;
  if (!spec || !c || !e) return null;
  let stopped = false;
  let src: AudioBufferSourceNode | null = null;
  let g: GainNode | null = null;
  void load(spec.file).then((buf) => {
    if (!buf || stopped) return;
    g = c.createGain();
    g.gain.value = spec.gain * Math.min(1, Math.max(0, opts.gain ?? 1));
    src = c.createBufferSource();
    src.buffer = opts.reverse ? reversed(c, spec.file, buf) : buf;
    src.connect(g);
    g.connect(e.node(spec.layer) as AudioNode);
    src.start(0, opts.offset ?? 0, opts.duration);
  });
  return (fadeSec = 0.5) => {
    stopped = true;
    if (!src || !g) return;
    const t = c.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(0, t + fadeSec);
    src.stop(t + fadeSec);
  };
}

/** 녹음 길이 안에서 키 소리 한 토막의 시작 위치를 고른다. */
export const clickOffset = (bufferSec: number, r: number) => Math.max(0, (bufferSec - KEY_CLICK_SEC) * Math.min(1, Math.max(0, r)));

/** 키 한 번 = 키보드 녹음에서 짧게 한 토막. 녹음이 아직 안 불러졌으면 이번 키는 조용히 넘긴다. */
export function keyClick(): void {
  const file = SFX.keyboard_typing!.file;
  const buf = decoded.get(file);
  if (!buf) {
    if (ctx) void load(file);
    return;
  }
  playSfx("keyboard_typing", { offset: clickOffset(buf.duration, Math.random()), duration: KEY_CLICK_SEC });
}

/** 홈페이지 배경음(bgm.ts)을 반복 재생한다. 사각파·삼각파 음색, music 층을 거친다. 돌려준 함수로 천천히 끈다. */
export function playBgm(): Stop | null {
  const c = ctx;
  const e = engine;
  if (!c || !e) return null;
  const out = c.createGain();
  out.gain.value = 1;
  out.connect(e.node("music") as AudioNode);
  const notes = bgmNotes();
  const oscs = new Set<OscillatorNode>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  const loop = (t0: number) => {
    if (stopped) return;
    for (const n of notes) {
      const start = t0 + n.beat * BGM_BEAT_SEC;
      const end = start + n.len * BGM_BEAT_SEC * 0.9;
      const o = c.createOscillator();
      o.type = n.voice === "lead" ? "square" : "triangle";
      o.frequency.value = midiHz(n.midi);
      const g = c.createGain();
      // 딸깍 소리가 나지 않게 짧게 올리고 내린다
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(BGM_VOICE_GAIN[n.voice], start + 0.01);
      g.gain.setValueAtTime(BGM_VOICE_GAIN[n.voice], end - 0.03);
      g.gain.linearRampToValueAtTime(0, end);
      o.connect(g);
      g.connect(out);
      o.onended = () => oscs.delete(o);
      oscs.add(o);
      o.start(start);
      o.stop(end);
    }
    // 다음 바퀴는 이번 바퀴가 끝나기 조금 전에 미리 깔아 둔다
    timer = setTimeout(() => loop(t0 + BGM_LOOP_SEC), Math.max(0, (t0 + BGM_LOOP_SEC - c.currentTime - 1) * 1000));
  };
  loop(c.currentTime + 0.05);
  return (fadeSec = 0.5) => {
    stopped = true;
    if (timer) clearTimeout(timer);
    const t = c.currentTime;
    out.gain.cancelScheduledValues(t);
    out.gain.setValueAtTime(out.gain.value, t);
    out.gain.linearRampToValueAtTime(0, t + fadeSec);
    for (const o of oscs) o.stop(t + fadeSec);
  };
}

/** 다른 사람 키 한 번 (대화방에서 누가 입력 중일 때). 녹음이 아직 안 불러졌으면 조용히 넘긴다 */
export function othersClick(): void {
  const file = SFX.keyboard_others!.file;
  const buf = decoded.get(file);
  if (!buf) {
    if (ctx) void load(file);
    return;
  }
  playSfx("keyboard_others", { offset: clickOffset(buf.duration, Math.random()), duration: KEY_CLICK_SEC });
}

/** 222.MOD를 반복 재생한다. 재생기(libopenmpt)는 처음 부를 때만 불러온다. 돌려준 함수로 천천히 끈다. */
export function playMod(opts: { gain?: number } = {}): Stop | null {
  const c = ctx;
  const e = engine;
  if (!c || !e) return null;
  let stopped = false;
  let player: { gain: GainNode; stop(): void } | null = null;
  void import("chiptune3/chiptune3.js")
    .then(({ ChiptuneJsPlayer }) => {
      if (stopped) return;
      const p = new ChiptuneJsPlayer({ context: c, repeatCount: -1 });
      p.onInitialized(() => {
        if (stopped) return;
        p.gain.gain.value = MOD_GAIN * Math.min(1, Math.max(0, opts.gain ?? 1));
        p.gain.connect(e.node("music") as AudioNode);
        p.load(`${ASSET_BASE}/${MOD_FILE}`);
        player = p;
      });
    })
    .catch(() => {}); // 재생기를 못 불러와도 타이틀은 조용히 계속한다
  return (fadeSec = 2) => {
    stopped = true;
    const p = player;
    if (!p) return;
    const t = c.currentTime;
    p.gain.gain.cancelScheduledValues(t);
    p.gain.gain.setValueAtTime(p.gain.gain.value, t);
    p.gain.gain.linearRampToValueAtTime(0, t + fadeSec);
    setTimeout(() => p.stop(), fadeSec * 1000);
  };
}

/** 222.MOD 미리듣기 길이(초). act3 ev_mod_preview와 같다 */
export const MOD_PREVIEW_SEC = 30;
let modCue: Stop | null = null;
/** 이야기 안에서 222.MOD를 튼다. 앞서 틀던 것이 있으면 줄이고 새로 튼다 (두 곡이 겹치지 않게). sec 뒤에 천천히 끈다 */
export function playModCue(opts: { gain?: number; sec?: number | null } = {}): void {
  modCue?.(0.5);
  const stop = playMod({ gain: opts.gain });
  modCue = stop;
  if (stop && opts.sec)
    setTimeout(() => {
      if (modCue !== stop) return; // 벌써 다른 것으로 바뀌었다
      modCue = null;
      stop(2);
    }, opts.sec * 1000);
}
