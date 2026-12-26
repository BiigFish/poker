import { hashOf, inspect, MAX_IMAGE_BYTES, MAX_IMAGE_SIDE, MEDIA_NAME, type MediaKind } from "../shared/media.ts";

/** Your own stickers and sounds. They live in this browser and come along to every table. */
export interface OwnItem { id: string; kind: MediaKind; name: string; bytes: ArrayBuffer; type: string; added: number }

export const MAX_OWN = 20;
const MAX_INPUT = 25 * 1024 * 1024;
const STICKER_SIDE = 256;

let opening: Promise<IDBDatabase> | null = null;
function database(): Promise<IDBDatabase> {
  return (opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("poker", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("own", { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      opening = null;
      reject(req.error);
    };
  }));
}
async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = (await database()).transaction("own", mode);
  const req = work(tx.objectStore("own"));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
export const listOwn = async () => ((await run("readonly", (s) => s.getAll())) as OwnItem[]).sort((a, b) => a.added - b.added);
export const saveOwn = (item: OwnItem) => run("readwrite", (s) => s.put(item));
export const deleteOwn = (id: string) => run("readwrite", (s) => s.delete(id));

export async function makeItem(kind: MediaKind, name: string, bytes: ArrayBuffer): Promise<OwnItem> {
  const what = inspect(bytes);
  if (what?.kind !== kind) throw new Error("That file can't be used.");
  return { id: await hashOf(bytes), kind, type: what.type, name: name.trim().slice(0, MEDIA_NAME) || "Custom", bytes, added: Date.now() };
}

export const plainName = (file: File) => file.name.replace(/\.[^.]*$/, "").replace(/[_-]+/g, " ").trim().slice(0, MEDIA_NAME);

export function checkInput(file: File) {
  if (file.size > MAX_INPUT) throw new Error("That file is over 25 MB. Pick a smaller one.");
}

/** GIFs are kept as they are so they still move. Everything else is shrunk to sticker size. */
export async function makeSticker(file: File): Promise<OwnItem> {
  checkInput(file);
  const original = await file.arrayBuffer();
  if (String.fromCharCode(...new Uint8Array(original, 0, Math.min(4, original.byteLength))) === "GIF8") {
    if (original.byteLength > MAX_IMAGE_BYTES) throw new Error(`That GIF is ${(original.byteLength / 1048576).toFixed(1)} MB. The limit is ${MAX_IMAGE_BYTES / 1048576} MB.`);
    if (!inspect(original)) throw new Error(`That GIF is too large. The limit is ${MAX_IMAGE_SIDE} by ${MAX_IMAGE_SIDE} pixels.`);
    return makeItem("sticker", plainName(file), original);
  }
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new Error("This browser can't open that image. Try a PNG, JPG, WebP or GIF.");
  }
  const scale = Math.min(1, STICKER_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const g = canvas.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  // Browsers that can't write WebP fall back to PNG by themselves.
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/webp", 0.88));
  if (!blob) throw new Error("That image couldn't be converted.");
  return makeItem("sticker", plainName(file), await blob.arrayBuffer());
}
