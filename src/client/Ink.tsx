import { useCallback, useRef, useState } from "react";
import { INKS, type Game, type InkChunk } from "../shared/protocol.ts";
import type { Spot } from "./Stage.tsx";

const LASTS = 7000;
const FADE = 800;
/** A longer line carries on as a new one, so no line can grow forever. */
export const MAX_LINE = 1200;

export interface Line extends Omit<InkChunk, "stroke"> { key: string; game: Game; fading: boolean }

/** Lines on the table. Each fades a few seconds after its last point. */
export function useInk() {
  const [lines, setLines] = useState<Line[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const add = useCallback((from: string, game: Game, { stroke, color, anchor, points }: InkChunk) => {
    const key = `${from}:${stroke}`;
    setLines((all) => {
      const old = all.find((l) => l.key === key);
      if (!old) return [...all, { key, game, color, anchor, points, fading: false }];
      if (old.points.length >= MAX_LINE * 2) return all;
      return all.map((l) => (l === old ? { ...l, points: [...l.points, ...points], fading: false } : l));
    });
    clearTimeout(timers.current.get(key));
    timers.current.set(key, setTimeout(() => {
      setLines((all) => all.map((l) => (l.key === key ? { ...l, fading: true } : l)));
      timers.current.set(key, setTimeout(() => {
        setLines((all) => all.filter((l) => l.key !== key));
        timers.current.delete(key);
      }, FADE));
    }, LASTS));
  }, []);
  return { lines, add };
}

/** `at` says where a point of a line goes, in percent, or null if what it belongs to isn't here. */
export function Ink({ lines, at: spotOf }: { lines: Line[]; at: (anchor: string | null, point: Spot) => Spot | null }) {
  return (
    <svg className="ink" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {lines.map((l) => {
        if (!spotOf(l.anchor, { x: 0, y: 0 })) return null;
        const at = (i: number) => {
          const { x, y } = spotOf(l.anchor, { x: l.points[i]!, y: l.points[i + 1]! })!;
          return `${x.toFixed(2)} ${y.toFixed(2)}`;
        };
        let d = `M${at(0)}L${at(0)}`; // The zero-length start makes a single tap a dot.
        for (let i = 2; i < l.points.length; i += 2) d += `L${at(i)}`;
        return <path key={l.key} className={l.fading ? "fading" : ""} d={d} stroke={l.color} />;
      })}
    </svg>
  );
}

const NAMES = ["Red", "Blue", "Green", "Yellow"];

export function Pens({ pen, setPen }: { pen: string | null; setPen: (color: string | null) => void }) {
  return (
    <div className="pens" role="group" aria-label="Pen color">
      {INKS.map((c, i) => (
        <button key={c} className="swatch" aria-label={`${NAMES[i]} pen`} aria-pressed={pen === c} style={{ background: c }} onClick={() => setPen(pen === c ? null : c)} />
      ))}
      {pen && <button onClick={() => setPen(null)}>Stop</button>}
    </div>
  );
}
