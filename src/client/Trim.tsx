import { useMemo, useRef, type PointerEvent } from "react";
import { SOUND_SECONDS } from "../shared/media.ts";

/** Seconds from the start of the sound. `view` is where the close-up begins. */
export interface Range { view: number; start: number; end: number }

const CLOSE_UP = 10;
const SHORTEST = 0.2;
const BARS = 80;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export const firstRange = (audio: AudioBuffer): Range => ({ view: 0, start: 0, end: Math.min(SOUND_SECONDS, audio.duration) });

/** A waveform with a handle at each end. Long sounds show a close-up that slides along. */
export function Trim({ audio, range, setRange }: { audio: AudioBuffer; range: Range; setRange: (r: Range) => void }) {
  const { view, start, end } = range;
  const span = Math.min(CLOSE_UP, audio.duration);
  const last = view + span;
  const least = Math.min(SHORTEST, audio.duration);
  const share = (t: number) => (t - view) / span;
  const drag = useRef<{ x: number; start: number } | null>(null);

  const loudest = useMemo(() => {
    const data = audio.getChannelData(0);
    const size = (span * audio.sampleRate) / BARS;
    return Array.from({ length: BARS }, (_, i) => {
      const from = Math.floor(view * audio.sampleRate + i * size);
      let peak = 0;
      // A sample of samples is plenty for a picture.
      for (let j = from; j < Math.min(from + size, data.length); j += 8) peak = Math.max(peak, Math.abs(data[j]!));
      return peak;
    });
  }, [audio, view, span]);
  const top = Math.max(0.01, ...loudest);

  // Each handle pushes the other along at the shortest and longest allowed lengths.
  const moveStart = (t: number) => {
    const s = clamp(t, view, last - least);
    setRange({ view, start: s, end: clamp(end, s + least, s + SOUND_SECONDS) });
  };
  const moveEnd = (t: number) => {
    const e = clamp(t, view + least, last);
    setRange({ view, start: clamp(start, e - SOUND_SECONDS, e - least), end: e });
  };
  const slide = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const width = e.currentTarget.parentElement!.clientWidth;
    const s = clamp(drag.current.start + ((e.clientX - drag.current.x) / width) * span, view, last - (end - start));
    setRange({ view, start: s, end: s + end - start });
  };
  const handle = (label: string, value: number, move: (t: number) => void) => (
    <input
      type="range" aria-label={label} aria-valuetext={`${value.toFixed(1)} seconds`} min={0} max={span} step={0.05}
      value={value - view} onChange={(e) => move(view + Number(e.target.value))}
    />
  );

  return (
    <div className="trim">
      <div className="wave">
        <svg viewBox={`0 0 ${BARS} 100`} preserveAspectRatio="none" aria-hidden="true">
          {loudest.map((v, i) => {
            const h = Math.max(3, (v / top) * 90);
            const middle = (i + 0.5) / BARS;
            return <rect key={i} className={middle >= share(start) && middle <= share(end) ? "in" : ""} x={i + 0.2} width={0.6} y={50 - h / 2} height={h} />;
          })}
        </svg>
        <div
          className="chosen" style={{ left: `${share(start) * 100}%`, width: `${share(end - start + view) * 100}%` }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, start };
          }}
          onPointerMove={slide} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)}
        />
        {handle("Start", start, moveStart)}
        {handle("End", end, moveEnd)}
      </div>
      <div className="times"><span>{start.toFixed(1)}s to {end.toFixed(1)}s</span><b>{(end - start).toFixed(1)}s long</b></div>
      {audio.duration > CLOSE_UP && (
        <label>
          Move along the sound ({Math.round(audio.duration)}s)
          <input
            type="range" min={0} max={audio.duration - span} step={0.1} value={view}
            onChange={(e) => {
              const next = Number(e.target.value);
              setRange({ view: next, start: start - view + next, end: end - view + next });
            }}
          />
        </label>
      )}
    </div>
  );
}
