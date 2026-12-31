import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { MAX_INK, type Game, type InkChunk, type MemberView, type TableView } from "../shared/protocol.ts";
import type { Headline } from "./cues.ts";
import { Ink, MAX_LINE, type Line } from "./Ink.tsx";
import { play } from "./sound.ts";

export const chips = (n: number) => n.toLocaleString("en-US");

export interface Spot { x: number; y: number }
/** Something thrown onto the table that disappears by itself. */
export interface Floater { key: number; /** The table it is on. Without one, it is wherever that person sits. */ game?: Game; kind: "sticker" | "react" | "bubble" | "chips"; from?: string; text: string; at: Spot; to?: Spot; tilt?: number; anchor?: string | null; image?: string; typed?: boolean }

/** Seats on a rounded rectangle. `turn` is how far around it, clockwise from the bottom, from 0 to 1. */
function ring(turn: number): Spot {
  const bend = (v: number) => Math.sign(v) * Math.abs(v) ** 0.72;
  const angle = Math.PI / 2 + turn * 2 * Math.PI;
  return { x: 50 + 41 * bend(Math.cos(angle)), y: 50 + 36 * bend(Math.sin(angle)) };
}
/** Where seat `i` of `n` goes, counting clockwise from you at the bottom. */
const SEATING: Record<Game, (i: number, n: number) => Spot> = {
  poker: (i, n) => ring(i / n),
  // The dealer has the top to itself.
  blackjack: (i, n) => ring(i / n <= 0.5 ? (i / n) * 0.75 : 0.25 + (i / n) * 0.75),
  // The layout fills the middle, so everyone else sits up the left side and down the right.
  roulette: (i, n) => {
    if (i === 0) return ring(0);
    const left = Math.ceil((n - 1) / 2);
    const [nth, of] = i <= left ? [i - 1, left] : [n - 1 - i, n - 1 - left];
    return { x: i <= left ? 9 : 91, y: 72 - ((nth + 0.5) / of) * 60 };
  },
};

/** Seats in play order, with you at the bottom. */
export function seatSpots(view: TableView & { game: Game }): Map<string, Spot> {
  const seated = view.people.filter((p) => p.seat !== null).sort((a, b) => a.seat! - b.seat!);
  const mine = Math.max(0, seated.findIndex((p) => p.id === view.you));
  return new Map(seated.map((p, i) => [p.id, SEATING[view.game]((i - mine + seated.length) % seated.length, seated.length)]));
}

/** Straight to the side there is no room between the seat and the middle, so these bets hang below the name instead. */
export const isSide = (s: Spot) => Math.abs(s.y - 50) < 8;

/** Where a seat's bet lies: part of the way toward the middle. */
export const betSpot = (s: Spot, game: Game): Spot => isSide(s) ? { x: s.x, y: s.y + 8 } : ({
  x: s.x + (50 - s.x) * 0.36,
  // Blackjack hands are taller, so bets in front of the lower seats lie further in.
  y: s.y + (50 - s.y) * (game === "blackjack" && s.y > 60 ? 0.72 : 0.44),
});
export const POT: Spot = { x: 50, y: 35 };
/** The house: the blackjack dealer or the roulette wheel, where the pot would be in poker. */
export const HOUSE: Spot = { x: 50, y: 18 };

/** The seat something was placed by, if any: see `Anchored`. */
function seatNear(spots: Map<string, Spot>, at: Spot): string | null {
  const reach = (s: Spot) => Math.hypot((s.x - at.x) / 9, (s.y - at.y) / 14);
  const [id, spot] = [...spots].sort((a, b) => reach(a[1]) - reach(b[1]))[0] ?? [];
  return id && spot && reach(spot) <= 1 ? id : null;
}
const round = (n: number) => Math.round(n * 10) / 10;

/** Keeps a seat on the table, and tells the styles how far away its neighbors are, in percent of the width. */
export function seatPlace(id: string, spots: Map<string, Spot>): CSSProperties {
  const { x, y } = spots.get(id)!;
  const gap = Math.min(50, ...[...spots].filter(([other, s]) => other !== id && Math.abs(s.y - y) < 30).map(([, s]) => Math.abs(s.x - x)));
  return { left: `clamp(var(--half), ${x}%, 100% - var(--half))`, top: `${y}%`, "--gap": gap } as CSSProperties;
}

export const place = (s: Spot) => ({ left: `${s.x}%`, top: `${s.y}%` });

export function Stage({ view, floaters, armed, onPlace, lines, pen, onInk, children }: {
  view: TableView & { game: Game };
  floaters: Floater[];
  armed: string | null;
  onPlace: (x: number, y: number, anchor: string | null) => void;
  lines: Line[];
  pen: string | null;
  onInk: (chunk: InkChunk) => void;
  /** The game itself: cards, seats and bets. */
  children: ReactNode;
}) {
  const spots = seatSpots(view);

  const line = useRef<{ pointer: number; chunk: InkChunk; origin: Spot; last: Spot; count: number; sent: number } | null>(null);
  const spotOf = (e: PointerEvent<HTMLDivElement>): Spot => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 };
  };
  const newStroke = () => Math.floor(Math.random() * 1e9);
  const flush = () => {
    const l = line.current;
    if (!l?.chunk.points.length) return;
    onInk(l.chunk);
    l.chunk = { ...l.chunk, points: [] };
    l.sent = Date.now();
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const at = spotOf(e);
    const anchor = seatNear(spots, at);
    const origin = (anchor && spots.get(anchor)) || { x: 0, y: 0 };
    if (armed) return onPlace(at.x - origin.x, at.y - origin.y, anchor);
    if (!pen || line.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    line.current = {
      pointer: e.pointerId, origin, last: at, count: 1, sent: 0,
      chunk: { stroke: newStroke(), color: pen, anchor, points: [round(at.x - origin.x), round(at.y - origin.y)] },
    };
    flush();
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const l = line.current;
    if (!l || l.pointer !== e.pointerId) return;
    const at = spotOf(e);
    if (Math.hypot(at.x - l.last.x, at.y - l.last.y) < 0.3) return;
    if (l.count >= MAX_LINE) {
      flush();
      l.chunk = { ...l.chunk, stroke: newStroke(), points: [round(l.last.x - l.origin.x), round(l.last.y - l.origin.y)] };
      l.count = 1;
    }
    l.chunk.points.push(round(at.x - l.origin.x), round(at.y - l.origin.y));
    l.last = at;
    l.count++;
    // Often enough to look live, seldom enough for the server's limit.
    if (Date.now() - l.sent > 120 || l.chunk.points.length >= MAX_INK) flush();
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (line.current?.pointer !== e.pointerId) return;
    flush();
    line.current = null;
  };

  return (
    <div className={`stage${armed || pen ? " armed" : ""}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div className="felt" />
      {/* Before everything else, so stickers always lie beneath cards, chips and names. */}
      {floaters.filter((f) => f.kind === "sticker").map((f) => {
        const origin = f.anchor ? spots.get(f.anchor) : { x: 0, y: 0 };
        if (!origin) return null;
        return (
          <div
            key={f.key} className={`sticker${f.typed ? " stamp typed" : !f.image && /^[A-Z ]+$/.test(f.text) ? " stamp" : ""}`}
            style={{ ...place({ x: origin.x + f.at.x, y: origin.y + f.at.y }), "--tilt": `${f.tilt ?? 0}deg` } as CSSProperties}
          >{f.image ? <img src={f.image} alt={f.text} /> : f.text}</div>
        );
      })}
      {children}
      <Ink lines={lines} spots={spots} />
      {floaters.filter((f) => f.kind !== "sticker").map((f) => {
        const at = f.from && f.kind !== "chips" ? spots.get(f.from) ?? { x: 50, y: 92 } : f.at;
        const vars = { ...place(at), "--tx": `${f.to?.x ?? 0}%`, "--ty": `${f.to?.y ?? 0}%` } as CSSProperties;
        return (
          <div key={f.key} className={`floater ${f.kind}${f.from === view.you ? " own" : ""}`} style={vars}>
            {f.kind === "chips" && <i className="disc" />}{f.text}
          </div>
        );
      })}
    </div>
  );
}

/** Who won, in the middle of the table. `live` is off where the text around it is already read out to screen readers. */
export function Announce({ headline, live = true }: { headline: Headline | null; live?: boolean }) {
  if (!headline) return null;
  return (
    <div className={`announce${headline.mine ? " mine" : ""}`} role={live ? "status" : undefined}>
      <b>{headline.title}</b>
      {headline.detail && <span>{headline.detail}</span>}
    </div>
  );
}

const PIECES = Array.from({ length: 16 }, (_, i) => {
  const angle = (i / 16) * 2 * Math.PI;
  const reach = 0.75 + ((i * 7) % 5) / 10;
  return { suit: "♠♥♣♦"[i % 4]!, style: { "--bx": `${Math.cos(angle) * reach * 120}px`, "--by": `${Math.sin(angle) * reach * 80}px`, "--spin": `${(i % 2 ? 1 : -1) * (90 + i * 12)}deg` } as CSSProperties };
});

/** Suits thrown from behind a winner's plate. */
export function Burst() {
  return (
    <div className="burst" aria-hidden="true">
      {PIECES.map((p, i) => <i key={i} className={i % 2 ? "red" : ""} style={p.style}>{p.suit + "\uFE0E"}</i>)}
    </div>
  );
}

export function Wager({ at, children }: { at?: Spot; children: ReactNode }) {
  return <div className="bet" style={at && place(at)}><i className="disc" />{children}</div>;
}

/** A minus and how many times this person has bought back in. */
export function Rebuys({ count }: { count: number }) {
  if (!count) return null;
  const label = `Bought back in ${count === 1 ? "once" : `${count} times`}`;
  return <span className="rebuys" role="img" title={label} aria-label={label}>−{count}</span>;
}

/** Name and chips. */
export function Plate({ p, dealer, clock }: { p: MemberView; dealer?: boolean; clock: ReactNode }) {
  return (
    <div className="plate">
      {clock}
      <span className="who">
        {dealer && <abbr className="dealer" title="Dealer">D</abbr>}
        {p.bot && <span title="Bot" role="img" aria-label="Bot">🤖</span>}
        <span className="name">{p.name}</span>
        <Rebuys count={p.rebuys} />
      </span>
      <span className="stack">{chips(p.chips)}</span>
    </div>
  );
}

/** Fills up while the table pauses on revealed cards, so it never looks frozen. Give it a new key for every pause. */
export function Progress({ left, total }: { left: number; total: number }) {
  // Later messages during the same pause must not restart it.
  const [style] = useState({ "--total": `${total}ms`, animationDelay: `${left - total}ms` } as CSSProperties);
  return <span className="progress" style={style} aria-hidden="true" />;
}

export function Clock({ deadline, total, mine }: { deadline: number; total: number; mine: boolean }) {
  const [left, setLeft] = useState(() => deadline - Date.now());
  const beeped = useRef(6);
  useEffect(() => {
    const id = setInterval(() => {
      const ms = deadline - Date.now();
      setLeft(ms);
      const s = Math.ceil(ms / 1000);
      if (mine && s <= 5 && s > 0 && s < beeped.current) {
        beeped.current = s;
        play("hurry");
      }
    }, 200);
    return () => clearInterval(id);
  }, [deadline, mine]);
  const share = Math.max(0, Math.min(1, left / total));
  return <span className={`clock${left < 5500 ? " low" : ""}`} style={{ transform: `scaleX(${share})` }} />;
}
