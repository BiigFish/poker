/** Players' own stickers and sounds. Checked by the server from the bytes, never from what the sender claims. */
export type MediaKind = "sticker" | "sound";

export interface MediaItem {
  /** Hash of the file, so the same file is only ever stored once per table. */
  id: string;
  kind: MediaKind;
  name: string;
  type: string;
  size: number;
  by: string;
  byName: string;
}

export interface Media { on: boolean; items: MediaItem[] }

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
export const MAX_IMAGE_SIDE = 1024;
export const SOUND_SECONDS = 5;
export const SOUND_RATE = 22_050;
const MAX_SOUND_BYTES = 44 + SOUND_RATE * 2 * SOUND_SECONDS + 200;
/** Room for a full library: see MAX_OWN in library.ts. */
export const MAX_PER_PERSON = 40;
export const MAX_TABLE_BYTES = 60 * 1024 * 1024;
export const MEDIA_NAME = 20;

const PREFIX = "media:";
/** How a custom item is named wherever a built-in sticker or sound could be. */
export const mediaRef = (id: string) => PREFIX + id;
export const mediaId = (ref: string) => (ref.startsWith(PREFIX) ? ref.slice(PREFIX.length) : null);

export async function hashOf(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

function imageSize(b: Uint8Array, v: DataView, text: (at: number, n: number) => string): [string, number, number] | null {
  if (b.length < 30) return null;
  if (text(0, 6) === "GIF89a" || text(0, 6) === "GIF87a") return ["image/gif", v.getUint16(6, true), v.getUint16(8, true)];
  if (text(1, 3) === "PNG" && b[0] === 0x89 && v.getUint32(4) === 0x0d0a1a0a && text(12, 4) === "IHDR") return ["image/png", v.getUint32(16), v.getUint32(20)];
  if (text(0, 4) !== "RIFF" || text(8, 4) !== "WEBP") return null;
  const u24 = (at: number) => b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16);
  const chunk = text(12, 4);
  if (chunk === "VP8X") return ["image/webp", u24(24) + 1, u24(27) + 1];
  if (chunk === "VP8L" && b[20] === 0x2f) {
    const bits = v.getUint32(21, true);
    return ["image/webp", (bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  if (chunk === "VP8 ") return ["image/webp", v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff];
  return null;
}

/** What a file really is, or null for anything we don't accept. */
export function inspect(buffer: ArrayBuffer): { kind: MediaKind; type: string } | null {
  const b = new Uint8Array(buffer);
  const v = new DataView(buffer);
  const text = (at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
  const image = imageSize(b, v, text);
  if (image) {
    const [type, w, h] = image;
    const ok = b.length <= MAX_IMAGE_BYTES && w > 0 && h > 0 && w <= MAX_IMAGE_SIDE && h <= MAX_IMAGE_SIDE;
    return ok ? { kind: "sticker", type } : null;
  }
  // Only the exact format `encodeWav` writes, so a header can't disguise a much longer sound.
  const wav = b.length > 44 && b.length <= MAX_SOUND_BYTES
    && text(0, 4) === "RIFF" && text(8, 8) === "WAVEfmt " && v.getUint32(16, true) === 16
    && v.getUint16(20, true) === 1 && v.getUint16(22, true) === 1 && v.getUint32(24, true) === SOUND_RATE
    && v.getUint16(34, true) === 16 && text(36, 4) === "data" && v.getUint32(40, true) === b.length - 44;
  return wav ? { kind: "sound", type: "audio/wav" } : null;
}

/** 16-bit mono WAV: every browser can play it, and there is nothing to license. */
export function encodeWav(samples: Float32Array): ArrayBuffer {
  const out = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(out);
  const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  v.setUint32(4, out.byteLength - 8, true);
  text(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, SOUND_RATE, true);
  v.setUint32(28, SOUND_RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, "data");
  v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return out;
}

/** Volume that brings a clip to about the same loudness as the built-in sounds. */
export function leveling(samples: Float32Array): number {
  let sum = 0;
  let peak = 0;
  for (const s of samples) {
    sum += s * s;
    peak = Math.max(peak, Math.abs(s));
  }
  const rms = Math.sqrt(sum / samples.length);
  return peak < 0.001 ? 0 : Math.min(0.14 / rms, 0.9 / peak, 8);
}
