/** Cards and chips are real recordings, in sounds/. Everything else is synthesized with Web Audio. */
import { leveling, SOUND_RATE, SOUND_SECONDS } from "../shared/media.ts";
import type { SoundId } from "../shared/protocol.ts";
import { load, save } from "./storage.ts";

let ac: AudioContext | null = null;
let master: GainNode;
/** Each player sets these two volumes for themselves: the game, and what people play from the Sounds tab. */
export type Channel = "game" | "board";
let channels: Record<Channel, GainNode>;
/** Where the sound being started goes. */
let out: GainNode;
/** Seconds to hold back the sound being started. */
let wait = 0;
let noiseBuffer: AudioBuffer;
let muted = load("poker.muted") === "1";

const DEFAULT_VOLUME: Record<Channel, number> = { game: 50, board: 100 };
function savedVolume(channel: Channel): number {
  const saved = load(`poker.volume.${channel}`);
  const n = saved === null ? NaN : Number(saved);
  return n >= 0 && n <= 100 ? n : DEFAULT_VOLUME[channel];
}
const volumes: Record<Channel, number> = { game: savedVolume("game"), board: savedVolume("board") };
/** Squared, because ears hear a straight line as almost no change until the very end. */
const gainOf = (volume: number) => (volume / 100) ** 2;

function audio(): AudioContext {
  if (!ac) {
    ac = new AudioContext();
    master = ac.createGain();
    master.gain.value = muted ? 0 : 0.6;
    const limiter = ac.createDynamicsCompressor();
    master.connect(limiter).connect(ac.destination);
    channels = { game: ac.createGain(), board: ac.createGain() };
    for (const channel of ["game", "board"] as const) {
      channels[channel].gain.value = gainOf(volumes[channel]);
      channels[channel].connect(master);
    }
    out = channels.game;
    noiseBuffer = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    void loadClips(ac);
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

/** 0 to 100. */
export const volumeOf = (channel: Channel) => volumes[channel];
export function setVolume(channel: Channel, volume: number) {
  volumes[channel] = volume;
  save(`poker.volume.${channel}`, String(volume));
  audio();
  channels[channel].gain.value = gainOf(volume);
}

function envelope(at: number, length: number, volume: number, attack = 0.004): GainNode {
  const g = audio().createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(volume, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + length);
  g.connect(out);
  return g;
}

interface Tone { f: number; to?: number; at?: number; len: number; vol?: number; type?: OscillatorType; attack?: number; vibrato?: number }

function tone({ f, to, at = 0, len, vol = 0.2, type = "sine", attack, vibrato }: Tone) {
  const c = audio();
  const start = c.currentTime + wait + at;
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
  const start = c.currentTime + wait + at;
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

/** A struck bell. Nothing else at the table rings, so it can't be mistaken for cards or chips. */
const bell = (f: number, at: number, len: number, vol: number) => {
  tone({ f, at, len, vol });
  tone({ f: f * 2, at, len: len * 0.6, vol: vol * 0.35 });
  tone({ f: f * 3.01, at, len: len * 0.3, vol: vol * 0.18 });
};

const drum = (at: number, f = 170) => {
  tone({ f, to: f * 0.5, at, len: 0.16, vol: 0.5 });
  noise(at, 0.08, 0.2, 1200);
};

// ---------------------------------------------------------------- recordings

interface Clip { buffer: AudioBuffer; loudest: number; start: number }
const clips = new Map<string, Clip>();

// Fetched straight away, and decoded once the browser allows audio.
const files = Object.entries(import.meta.glob<string>("./sounds/*.m4a", { eager: true, query: "?url&no-inline", import: "default" }))
  .map(([path, url]) => ({
    name: path.slice("./sounds/".length, -".m4a".length),
    bytes: fetch(url).then((res) => (res.ok ? res.arrayBuffer() : null)).catch(() => null),
  }));

function loadClips(c: AudioContext) {
  return Promise.all(files.map(async ({ name, bytes }) => {
    try {
      const data = await bytes;
      if (!data) return;
      const buffer = await c.decodeAudioData(data);
      const samples = buffer.getChannelData(0);
      const loudest = samples.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
      // Skip the silence before the sound, so it lands on time.
      const first = samples.findIndex((x) => Math.abs(x) > loudest * 0.03);
      clips.set(name, { buffer, loudest, start: Math.max(0, first / buffer.sampleRate - 0.004) });
    } catch {
      // A sound that fails to load is just silent.
    }
  }));
}

const between = (a: number, b: number) => a + Math.random() * (b - a);
const takes = (name: string, count: number) => Array.from({ length: count }, (_, i) => `${name}-${i + 1}`);

const LAY = takes("chip-lay", 3);
const STACK = takes("chips-stack", 6);
const LOOSE = [...STACK, ...takes("chips-collide", 4), ...LAY];
const SLIDE = takes("card-slide", 8);
const PLACE = takes("card-place", 4);
const SHOVE = takes("card-shove", 4);

/** Plays a recording with its loudest point at `vol`. Given several takes, it picks one at random. */
function clip(from: string | string[], at = 0, vol = 0.6, speed = 1) {
  const found = clips.get(typeof from === "string" ? from : from[Math.floor(Math.random() * from.length)]!);
  if (!found) return;
  const c = audio();
  const src = c.createBufferSource();
  const level = c.createGain();
  src.buffer = found.buffer;
  src.playbackRate.value = speed;
  level.gain.value = vol / found.loudest;
  src.connect(level).connect(out);
  src.start(c.currentTime + wait + at, found.start);
}

/** Cards varying slightly, as if dealt by hand. */
const cards = (from: string[], times: number[], vol = 0.5) =>
  times.forEach((at) => clip(from, at, vol * between(0.85, 1), between(0.96, 1.05)));

const GAME = {
  deal: () => cards(SLIDE, [0, 0.09, 0.18, 0.27, 0.36, 0.45], 0.45),
  flop: () => cards(PLACE, [0, 0.14, 0.28]),
  board: () => cards(PLACE, [0]),
  fold: () => clip(SHOVE, 0, 0.45),
  show: () => cards(PLACE, [0, 0.1]),
  muck: () => clip(SHOVE, 0, 0.45),
  check: () => [0, 0.11].forEach((at) => tone({ f: 190, to: 90, at, len: 0.07, vol: 0.45 })),
  call: () => clip(LAY),
  raise: () => {
    clip(STACK);
    clip(STACK, 0.17, 0.55);
  },
  /** An avalanche of chips, then the last one drops and settles. */
  allin: () => {
    for (let i = 0; i < 26; i++) clip(LOOSE, (1.1 * (i + between(0, 0.8))) / 26, between(0.3, 0.7), between(0.94, 1.06));
    clip("chips-handle-5", 0.1, 0.45);
    clip("chips-handle-6", 0.6, 0.5);
    clip("chip-lay-3", 1.43);
    clip("chips-collide-2", 1.57, 0.35);
    clip("chip-lay-1", 1.66, 0.2);
  },
  collect: () => clip("chips-handle-6", 0, 0.5),
  /** Your move: a rising doorbell. */
  turn: () => {
    bell(659, 0, 0.5, 0.45);
    bell(988, 0.16, 0.9, 0.5);
  },
  hurry: () => bell(988, 0, 0.14, 0.35),
  /** Cards turned over at the end: a short swell, then the flip. */
  reveal: () => {
    noise(0, 0.3, 0.12, 2400);
    cards(PLACE, [0.12, 0.24], 0.65);
    [196, 294].forEach((f) => tone({ f, at: 0.12, len: 0.7, vol: 0.2, type: "triangle", attack: 0.03 }));
  },
  /** The ball runs around the rim, then rattles across the pockets as it slows down. */
  spin: () => {
    noise(0, 4.4, 0.05, 900, "bandpass", 3);
    for (let at = 3.2, gap = 0.07; at < 5.4; at += gap, gap *= 1.17) tone({ f: 1500, to: 1100, at, len: 0.03, vol: 0.12, type: "triangle" });
  },
  /** The ball drops into its pocket. */
  land: () => {
    [0, 0.09, 0.15].forEach((at, i) => tone({ f: 1500, to: 900, at, len: 0.05, vol: 0.4 - i * 0.1, type: "triangle" }));
    [196, 294].forEach((f) => tone({ f, at: 0.15, len: 0.7, vol: 0.2, type: "triangle", attack: 0.03 }));
  },
  win: () => {
    [523, 659, 784].forEach((f, i) => tone({ f, at: i * 0.1, len: 0.3, vol: 0.3, type: "triangle" }));
    [523, 784, 1047, 1319].forEach((f) => tone({ f, at: 0.32, len: 1.2, vol: 0.2, type: "triangle", attack: 0.01 }));
    [1568, 2093, 2637].forEach((f, i) => bell(f, 0.5 + i * 0.09, 0.5, 0.08));
    clip("chips-handle-5", 0.3, 0.5);
  },
  /** You were beaten. */
  lose: () => [392, 311].forEach((f, i) => tone({ f, at: i * 0.2, len: i ? 0.7 : 0.3, vol: 0.28, type: "triangle", attack: 0.02 })),
  /** It's settled, without you winning or losing. */
  over: () => [392, 523].forEach((f, i) => tone({ f, at: i * 0.12, len: 0.5, vol: 0.2, type: "triangle", attack: 0.01 })),
  join: () => clip("chip-lay-3", 0, 0.45),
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

function run(channel: Channel, fn: () => void, after = 0) {
  // Sounds queued while audio is locked would all fire at once on the first click.
  if (muted || audio().state !== "running") return;
  out = channels[channel];
  wait = after;
  fn();
}
/** `after` is in seconds. */
export const play = (sound: GameSound, after = 0) => run("game", GAME[sound], after);
export const playBoard = (sound: SoundId) => run("board", BOARD[sound]);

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

function playBuffer(buffer: AudioBuffer, to: GainNode) {
  const c = audio();
  const node = c.createBufferSource();
  const gain = c.createGain();
  // Leveled here rather than by the sender, so nobody can upload something painfully loud.
  gain.gain.value = leveling(buffer.getChannelData(0));
  node.buffer = buffer;
  node.connect(gain).connect(to);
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
  // Not the Sounds volume, or trimming a sound with that turned down would be silent.
  const node = playBuffer(buffer, master);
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
    if (res.ok) playBuffer(await decode(await res.arrayBuffer()), channels.board);
  } catch {
    // A sound that fails to load is just silent.
  }
}
