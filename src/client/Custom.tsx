import { useEffect, useRef, useState } from "react";
import { encodeWav, mediaRef, MEDIA_NAME, SOUND_SECONDS, type MediaKind } from "../shared/media.ts";
import type { ClientMessage } from "../shared/protocol.ts";
import { checkInput, makeItem, makeSticker, plainName } from "./library.ts";
import { clipOf, decode, playPreview, stopPreview } from "./sound.ts";
import { firstRange, Trim } from "./Trim.tsx";
import type { MediaStore } from "./useMedia.ts";

/** The part of the Stickers and Sounds tabs that players fill themselves. */
export function Custom({ kind, you, media, host, active, use, send, onError }: {
  kind: MediaKind;
  you: string;
  media: MediaStore;
  host: boolean;
  active?: string | null;
  /** Called with a `mediaRef` when one is picked. */
  use: (ref: string) => void;
  send: (m: ClientMessage) => void;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [clip, setClip] = useState<{ audio: AudioBuffer; name: string } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const own = media.own.filter((x) => x.kind === kind);
  const others = media.others(kind);

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      onError(err instanceof Error ? err.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const pick = (file: File) => attempt(async () => {
    if (kind === "sticker") return media.add(await makeSticker(file));
    checkInput(file);
    setClip({ audio: await decode(await file.arrayBuffer()), name: plainName(file) });
  });

  const tile = (id: string, name: string, url: string, title: string, remove: (() => void) | null) => (
    <div key={id} className="tile">
      <button
        aria-pressed={kind === "sticker" ? active === mediaRef(id) : undefined} title={title}
        onClick={() => use(mediaRef(id))}
      >{kind === "sticker" ? <img src={url} alt={name} /> : name}</button>
      {remove && <button className="remove" aria-label={`Remove ${name}`} title="Remove" onClick={remove}>✕</button>}
    </div>
  );
  const plural = kind === "sticker" ? "stickers" : "sounds";

  return (
    <section className="custom">
      {!media.on ? <p className="hint">The host has turned off custom stickers and sounds.</p> : (
        <>
          <h3>Your {plural}</h3>
          <div className={`grid${kind === "sound" ? " two" : ""}`}>
            {own.map((x) => tile(x.id, x.name, media.ownUrl(x.id), x.name, () => {
              if (!confirm(`Remove "${x.name}" from your ${plural}?`)) return;
              void attempt(() => media.forget(x.id));
              // A friend may have shared the same file. That copy is theirs, so it stays.
              if (media.items.some((i) => i.id === x.id && i.by === you)) send({ t: "unshare", id: x.id });
            }))}
            <button className="add" disabled={busy} onClick={() => picker.current!.click()}>{busy ? "Working…" : "+ Add"}</button>
          </div>
          <input
            ref={picker} type="file" hidden accept={kind === "sticker" ? "image/*" : "audio/*"}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void pick(file);
            }}
          />
          {clip && (
            <Trimmer
              key={clip.name + clip.audio.length} {...clip} busy={busy} onCancel={() => setClip(null)}
              onSave={(name, samples) => attempt(async () => {
                await media.add(await makeItem("sound", name, encodeWav(samples)));
                setClip(null);
              })}
            />
          )}
          <p className="hint small-print">
            {kind === "sticker" ? "PNG, JPG, WebP or GIF (up to 3 MB)." : `Up to ${SOUND_SECONDS} seconds from any sound file.`} Saved in this browser for every table.
          </p>
          {others.length > 0 && (
            <>
              <h3>From others here</h3>
              <div className={`grid${kind === "sound" ? " two" : ""}`}>
                {others.map((x) => tile(x.id, x.name, media.tableUrl(x.id), `${x.name}, added by ${x.byName}`, host ? () => {
                  if (confirm(`Remove "${x.name}" from this table? It can't be added here again.`)) send({ t: "unshare", id: x.id });
                } : null))}
              </div>
            </>
          )}
        </>
      )}
      {host && (
        <label className="check">
          <input type="checkbox" checked={media.on} onChange={(e) => send({ t: "uploads", on: e.target.checked })} />
          Let players use their own stickers and sounds
        </label>
      )}
    </section>
  );
}

function Trimmer({ audio, name: suggested, busy, onSave, onCancel }: {
  audio: AudioBuffer; name: string; busy: boolean; onSave: (name: string, samples: Float32Array) => void; onCancel: () => void;
}) {
  const [name, setName] = useState(suggested);
  const [range, setRange] = useState(() => firstRange(audio));
  const clip = () => clipOf(audio, range.start, range.end - range.start);
  /** What is being previewed. Once the handles move, the button offers the new selection instead. */
  const [playing, setPlaying] = useState<{ start: number; end: number } | null>(null);
  const same = playing?.start === range.start && playing.end === range.end;
  const request = useRef(0);
  const stop = () => {
    request.current++; // Also calls off a preview that is still being prepared.
    stopPreview();
    setPlaying(null);
  };
  const preview = async () => {
    if (same) return stop();
    const mine = ++request.current;
    setPlaying({ start: range.start, end: range.end });
    const samples = await clip();
    if (mine === request.current && !playPreview(samples, () => setPlaying(null))) setPlaying(null);
  };
  // Covers Cancel, a finished save, and leaving the tab.
  useEffect(() => () => {
    request.current++;
    stopPreview();
  }, []);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    // In braces on purpose: newer browsers return a promise here, which React would try to run as cleanup.
    form.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <form
      className="trimmer" ref={form}
      onSubmit={async (e) => {
        e.preventDefault();
        stop();
        onSave(name, await clip());
      }}
    >
      <label>Name <input value={name} maxLength={MEDIA_NAME} onChange={(e) => setName(e.target.value)} /></label>
      <Trim audio={audio} range={range} setRange={setRange} />
      <div className="row">
        <button type="button" onClick={preview}>{same ? "Stop" : "Preview"}</button>
        <button type="button" onClick={onCancel}>Cancel</button>
        <button className="primary" disabled={busy || !name.trim()}>Save</button>
      </div>
    </form>
  );
}
