/** Every sound is synthesized with Web Audio, so there are no files to load or license. */
import { leveling, SOUND_RATE, SOUND_SECONDS } from "../shared/media.ts";
import type { SoundId } from "../shared/protocol.ts";
import { load, save } from "./storage.ts";

let ac: AudioContext | null = null;
let master: GainNode;
let noiseBuffer: AudioBuffer;
let muted = load("poker.muted") === "1";

function audio(): AudioContext {
  if (!ac) {
    ac = new AudioContext();
    master = ac.createGain();
    master.gain.value = muted ? 0 : 0.6;
    const limiter = ac.createDynamicsCompressor();
    master.connect(limiter).connect(ac.destination);
    noiseBuffer = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  return ac;
}

// Browsers only allow audio after the visitor has interacted with the page.
for (const type of ["pointerdown", "keydown"]) addEventListener(type, () => void audio().resume(), { passive: true });

export const isMuted = () => muted;
export function setMuted(next: boolean) {
  muted = next;
  save("poker.muted", next ? "1" : "0");
  audio();
  master.gain.value = next ? 0 : 0.6;
}

function envelope(at: number, length: number, volume: number, attack = 0.004): GainNode {
  const g = audio().createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(volume, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + length);
  g.connect(master);
  return g;
}

interface Tone { f: number; to?: number; at?: number; len: number; vol?: number; type?: OscillatorType; attack?: number; vibrato?: number }

function tone({ f, to, at = 0, len, vol = 0.2, type = "sine", attack, vibrato }: Tone) {
  const c = audio();
  const start = c.currentTime + at;
  const osc = c.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f, start);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, start + len);
  if (vibrato) {
    const lfo = c.createOscillator();
    const depth = c.createGain();
    lfo.frequency.value = 6;
    depth.gain.value = vibrato;
    lfo.connect(depth).connect(osc.frequency);
    lfo.start(start);
    lfo.stop(start + len);
  }
  osc.connect(envelope(start, len, vol, attack));
  osc.start(start);
  osc.stop(start + len);
}

function noise(at: number, len: number, vol: number, freq: number, type: BiquadFilterType = "bandpass", q = 1) {
  const c = audio();
  const start = c.currentTime + at;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = c.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  filter.Q.value = q;
  src.connect(filter).connect(envelope(start, len, vol));
  src.start(start, Math.random());
  src.stop(start + len);
}

const card = (at = 0) => noise(at, 0.07, 0.35, 2600, "bandpass", 0.8);
const chip = (at = 0, pitch = 1) => {
  tone({ f: 3100 * pitch, at, len: 0.05, vol: 0.09, type: "triangle" });
  tone({ f: 4700 * pitch, at: at + 0.012, len: 0.06, vol: 0.06 });
};
const drum = (at: number, f = 170) => {
  tone({ f, to: f * 0.5, at, len: 0.16, vol: 0.5 });
  noise(at, 0.08, 0.2, 1200);
};

const GAME = {
  deal: () => [0, 0.09, 0.18, 0.27, 0.36, 0.45].forEach(card),
  flop: () => [0, 0.12, 0.24].forEach(card),
  board: () => card(),
  fold: () => noise(0, 0.16, 0.16, 900, "lowpass"),
  show: () => [0, 0.1].forEach(card),
  muck: () => noise(0, 0.16, 0.16, 900, "lowpass"),
  check: () => [0, 0.11].forEach((at) => tone({ f: 190, to: 90, at, len: 0.07, vol: 0.45 })),
  call: () => [0, 0.06].forEach((at) => chip(at)),
  raise: () => [0, 0.05, 0.1, 0.16].forEach((at, i) => chip(at, 1 + i * 0.06)),
  allin: () => {
    for (let i = 0; i < 12; i++) chip(i * 0.04, 0.9 + (i % 5) * 0.06);
    tone({ f: 110, to: 220, len: 0.7, vol: 0.18, type: "sawtooth", attack: 0.2 });
  },
  collect: () => [0, 0.04, 0.09].forEach((at) => chip(at, 0.85)),
  turn: () => [[660, 0], [880, 0.12]].forEach(([f, at]) => tone({ f: f!, at, len: 0.25, vol: 0.2 })),
  hurry: () => tone({ f: 1000, len: 0.05, vol: 0.12, type: "square" }),
  win: () => {
    [523, 659, 784, 1047].forEach((f, i) => tone({ f, at: i * 0.09, len: 0.35, vol: 0.16, type: "triangle" }));
    for (let i = 0; i < 6; i++) chip(0.25 + i * 0.05);
  },
  join: () => [440, 587].forEach((f, i) => tone({ f, at: i * 0.08, len: 0.14, vol: 0.1 })),
};

const BOARD: Record<SoundId, () => void> = {
  airhorn: () =>
    [[0, 0.14], [0.2, 0.14], [0.4, 0.7]].forEach(([at, len]) =>
      [466, 470, 587].forEach((f) => tone({ f, at, len: len!, vol: 0.16, type: "sawtooth", attack: 0.01 }))),
  rimshot: () => {
    drum(0, 200);
    drum(0.16, 150);
    noise(0.42, 0.9, 0.35, 7000, "highpass");
    drum(0.42, 110);
  },
  trombone: () =>
    [[311, 0, 0.38], [294, 0.42, 0.38], [277, 0.84, 0.38], [262, 1.26, 1.2]].forEach(([f, at, len], i) =>
      tone({ f: f!, at, len: len!, vol: 0.2, type: "sawtooth", attack: 0.04, vibrato: i === 3 ? 12 : 0 })),
  drumroll: () => {
    for (let i = 0; i < 44; i++) noise(i * 0.035, 0.06, 0.05 + i * 0.006, 1800);
    noise(1.56, 1, 0.4, 6500, "highpass");
    drum(1.56, 120);
  },
  crickets: () => {
    for (let chirp = 0; chirp < 4; chirp++)
      for (let i = 0; i < 4; i++) tone({ f: 4300, at: chirp * 0.55 + i * 0.05, len: 0.04, vol: 0.1 });
  },
  buzzer: () => [0, 0.28].forEach((at) => [140, 147].forEach((f) => tone({ f, at, len: at ? 0.6 : 0.2, vol: 0.2, type: "square" }))),
  tada: () => {
    [392, 494, 587].forEach((f) => tone({ f, len: 0.14, vol: 0.12, type: "sawtooth" }));
    [523, 659, 784, 1047].forEach((f) => tone({ f, at: 0.18, len: 1, vol: 0.1, type: "sawtooth", attack: 0.02 }));
  },
  boing: () => tone({ f: 130, to: 520, len: 0.6, vol: 0.35, type: "triangle", vibrato: 60 }),
};

export type GameSound = keyof typeof GAME;

function run(fn: () => void) {
  // Sounds queued while audio is locked would all fire at once on the first click.
  if (muted || audio().state !== "running") return;
  fn();
}
export const play = (sound: GameSound) => run(GAME[sound]);
export const playBoard = (sound: SoundId) => run(BOARD[sound]);

// ---------------------------------------------------------------- players' own sounds

export async function decode(bytes: ArrayBuffer): Promise<AudioBuffer> {
  try {
    return await audio().decodeAudioData(bytes);
  } catch {
    throw new Error("This browser can't open that sound. Try an MP3, M4A or WAV.");
  }
}

/** A few seconds of any sound, as small mono samples. */
export async function clipOf(source: AudioBuffer, start: number, seconds: number): Promise<Float32Array> {
  const length = Math.min(SOUND_SECONDS, seconds, source.duration - start);
  const offline = new OfflineAudioContext(1, Math.max(1, Math.floor(length * SOUND_RATE)), SOUND_RATE);
  const node = offline.createBufferSource();
  node.buffer = source;
  node.connect(offline.destination);
  node.start(0, start, length);
  return (await offline.startRendering()).getChannelData(0);
}

function playBuffer(buffer: AudioBuffer) {
  const c = audio();
  const node = c.createBufferSource();
  const gain = c.createGain();
  // Leveled here rather than by the sender, so nobody can upload something painfully loud.
  gain.gain.value = leveling(buffer.getChannelData(0));
  node.buffer = buffer;
  node.connect(gain).connect(master);
  node.start(0, 0, SOUND_SECONDS);
  return node;
}

let preview: AudioBufferSourceNode | null = null;

export function stopPreview() {
  preview?.stop();
  preview = null;
}

/** Plays one preview at a time. Returns false if sound is off, so nothing will be heard. */
export function playPreview(samples: Float32Array, onEnd: () => void): boolean {
  stopPreview();
  if (muted || audio().state !== "running") return false;
  const buffer = audio().createBuffer(1, samples.length, SOUND_RATE);
  buffer.getChannelData(0).set(samples);
  const node = playBuffer(buffer);
  preview = node;
  node.onended = () => {
    // A stopped preview also ends, by which time a newer one may be playing.
    if (preview !== node) return;
    preview = null;
    onEnd();
  };
  return true;
}

let customMuted = load("poker.muteCustom") === "1";
export const isCustomMuted = () => customMuted;
export function setCustomMuted(next: boolean) {
  customMuted = next;
  save("poker.muteCustom", next ? "1" : "0");
}

export async function playCustom(url: string) {
  if (muted || customMuted || audio().state !== "running") return;
  try {
    const res = await fetch(url);
    if (res.ok) playBuffer(await decode(await res.arrayBuffer()));
  } catch {
    // A sound that fails to load is just silent.
  }
}
