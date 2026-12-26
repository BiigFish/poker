import { describe, expect, it } from "vitest";
import { encodeWav, hashOf, inspect, leveling, mediaId, mediaRef, SOUND_RATE, SOUND_SECONDS } from "./media.ts";

const bytes = (...parts: (string | number[])[]) => {
  const all = parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p));
  return new Uint8Array([...all, ...Array(Math.max(0, 40 - all.length)).fill(0)]).buffer;
};
const gif = (w: number, h: number) => bytes("GIF89a", [w & 255, w >> 8, h & 255, h >> 8]);
const png = (w: number, h: number) => bytes([0x89], "PNG", [13, 10, 26, 10, 0, 0, 0, 13], "IHDR", [0, 0, w >> 8, w & 255, 0, 0, h >> 8, h & 255]);

describe("uploaded files", () => {
  it("accepts real images of a sensible size", () => {
    expect(inspect(gif(200, 100))).toEqual({ kind: "sticker", type: "image/gif" });
    expect(inspect(png(256, 256))).toEqual({ kind: "sticker", type: "image/png" });
    expect(inspect(bytes("RIFF", [0, 0, 0, 0], "WEBPVP8X", [10, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 99, 0, 0]))).toEqual({ kind: "sticker", type: "image/webp" });
    // VP8L packs width-1 and height-1 into 14 bits each.
    const packed = 255 | (127 << 14);
    expect(inspect(bytes("RIFF", [0, 0, 0, 0], "WEBPVP8L", [9, 0, 0, 0, 0x2f, packed & 255, (packed >> 8) & 255, (packed >> 16) & 255, packed >>> 24]))).not.toBeNull();
  });
  it("rejects huge, empty and disguised files", () => {
    expect(inspect(gif(5000, 100))).toBeNull();
    expect(inspect(png(0, 10))).toBeNull();
    expect(inspect(new ArrayBuffer(0))).toBeNull();
    expect(inspect(bytes("<svg onload=alert(1)>", "                         "))).toBeNull();
    expect(inspect(bytes("<!doctype html><script>alert(1)</script>"))).toBeNull();
    const big = new Uint8Array(3 * 1024 * 1024 + 1);
    big.set(new Uint8Array(gif(10, 10)));
    expect(inspect(big.buffer)).toBeNull();
  });
  it("accepts only sounds up to the length limit, whatever the header says", () => {
    expect(inspect(encodeWav(new Float32Array(SOUND_RATE * SOUND_SECONDS)))).toEqual({ kind: "sound", type: "audio/wav" });
    expect(inspect(encodeWav(new Float32Array(SOUND_RATE * (SOUND_SECONDS + 1))))).toBeNull();
    const slow = encodeWav(new Float32Array(1000));
    new DataView(slow).setUint32(24, 100, true); // would play for ten seconds
    expect(inspect(slow)).toBeNull();
  });
  it("levels loud and quiet clips to the same loudness without clipping", () => {
    const wave = (v: number) => Float32Array.from({ length: 4000 }, (_, i) => v * Math.sin(i / 5));
    expect(leveling(wave(0.9)) * 0.9).toBeCloseTo(leveling(wave(0.05)) * 0.05, 3);
    const click = new Float32Array(4000);
    click[0] = 1;
    expect(leveling(click)).toBeLessThanOrEqual(0.9);
    expect(leveling(new Float32Array(10))).toBe(0);
  });
  it("names items by content", async () => {
    expect(await hashOf(gif(1, 1))).toBe(await hashOf(gif(1, 1)));
    expect(await hashOf(gif(1, 1))).not.toBe(await hashOf(gif(1, 2)));
    expect(mediaId(mediaRef("abc"))).toBe("abc");
    expect(mediaId("TILT")).toBeNull();
  });
});
