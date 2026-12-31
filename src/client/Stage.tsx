import { createContext, useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { MAX_INK, ON_LAYOUT, type Game, type InkChunk, type MemberView, type TableView } from "../shared/protocol.ts";
import { Stack } from "./Chips.tsx";
import type { Headline } from "./cues.ts";
import { Ink, MAX_LINE, type Line } from "./Ink.tsx";
import { fromScreen, toScreen } from "./layout.ts";
import { play } from "./sound.ts";

export const chips = (n: number) => n.toLocaleString("en-US");

export interface Spot { x: number; y: number }
/** Something thrown onto the table that disappears by itself. */
export interface Floater { key: number; /** Drawn as chips. */ amount?: number; /** The table it is on. Without one, it is wherever that person sits. */ game?: Game; kind: "sticker" | "react" | "bubble" | "chips"; from?: string; text: string; at: Spot; to?: Spot; /** Flies to this person's seat instead of `to`. */ toSeat?: string; tilt?: number; anchor?: string | null; image?: string; typed?: boolean }

/** How much room a table has. Without space for the roulette wheel and layout together, they take turns. */
export type Shape = "roomy" | "tall" | "low";
export const TableShape = createContext<Shape>("roomy");
const shapeOf = (width: number, height: number): Shape => width < 440 && height > width * 0.9 ? "tall" : height < 470 ? "low" : "roomy";

/** Seats on a rounded rectangle. `turn` is how far around it, clockwise from the bottom, from 0 to 1. */
function ring(turn: number): Spot {
  const bend = (v: number) => Math.sign(v) * Math.abs(v) ** 0.72;
  const angle = Math.PI / 2 + turn * 2 * Math.PI;
  const down = bend(Math.sin(angle));
  // Lower at the bottom, because your cards are larger than anyone else's.
  return { x: 50 + 41 * bend(Math.cos(angle)), y: 50 + (down > 0 ? 41 : 36) * down };
}
/** Where seat `i` of `n` goes, counting clockwise from you at the bottom. */
const SEATING: Record<Game, (i: number, n: number, shape: Shape) => Spot> = {
  poker: (i, n) => ring(i / n),
  // The dealer has the top to itself.
  blackjack: (i, n) => ring(i / n <= 0.5 ? (i / n) * 0.75 : 0.25 + (i / n) * 0.75),
  // There is no round table: everyone else is listed beside the wheel, or in a row above the layout.
  roulette: (i, n, shape) => {
    const nth = i - 1;
    const others = n - 1;
    if (shape === "tall") return i === 0 ? { x: 50, y: 96.5 } : { x: 2 + ((nth + 0.5) / others) * 96, y: 12.5 };
    if (shape === "low") return i === 0 ? { x: 50, y: 93.5 } : { x: 36 + ((nth + 0.5) / others) * 62, y: 8 };
    if (i === 0) return { x: 50, y: 93.5 };
    return others <= 3 ? { x: 75.5, y: 25.5 + nth * 8.8 } : { x: nth % 2 ? 87 : 64, y: 25.5 + Math.floor(nth / 2) * 8.8 };
  },
};

/** Seats in play order, with you at the bottom. */
export function seatSpots(view: TableView & { game: Game }, shape: Shape = "roomy"): Map<string, Spot> {
  const seated = view.people.filter((p) => p.seat !== null).sort((a, b) => a.seat! - b.seat!);
  const mine = Math.max(0, seated.findIndex((p) => p.id === view.you));
  return new Map(seated.map((p, i) => [p.id, SEATING[view.game]((i - mine + seated.length) % seated.length, seated.length, shape)]));
}

/** Straight to the side there is no room between the seat and the middle, so these bets hang below the name instead. */
export const isSide = (s: Spot) => Math.abs(s.y - 50) < 8;

/** At the bottom, your own cards are in the way of the middle, so at poker your bet lies just above them. */
const isMine = (s: Spot) => s.y > 85 && Math.abs(s.x - 50) < 1;

/** Where a seat's bet lies: part of the way toward the middle. */
export const betSpot = (s: Spot, game: Game): Spot => isSide(s) ? { x: s.x, y: s.y + 9 } : game === "poker" && isMine(s) ? { x: 58, y: 62 } : ({
  // Straight across from you it would lie on the pot.
  x: Math.abs(s.x - 50) < 1 && s.y < 30 ? 60 : s.x + (50 - s.x) * 0.36,
  // Bets of the lower seats lie further in: blackjack hands are taller, and at a full poker table your cards are beside them.
  y: s.y + (50 - s.y) * (isMine(s) ? 0.82 : game === "blackjack" && s.y > 60 ? 0.6 : game === "poker" && s.y > 75 ? 0.62 : 0.44),
});
export const POT: Spot = { x: 50, y: 31 };
/** The house: the blackjack dealer or the roulette wheel, where the pot would be in poker. */
export const HOUSE: Spot = { x: 50, y: 18 };

/** The seat something was placed by, if any: see `Anchored`. */
function seatNear(spots: Map<string, Spot>, at: Spot): string | null {
  const reach = (s: Spot) => Math.hypot((s.x - at.x) / 9, (s.y - at.y) / 14);
  const [id, spot] = [...spots].sort((a, b) => reach(a[1]) - reach(b[1]))[0] ?? [];
  return id && spot && reach(spot) <= 1 ? id : null;
}
/** Roulette seats are too close to the layout for that, so there it has to be on the seat itself. */
function seatUnder(stage: HTMLElement, e: PointerEvent): string | null {
  for (const el of stage.querySelectorAll<HTMLElement>("[data-seat]")) if (covers(el.getBoundingClientRect(), e)) return el.dataset.seat!;
  return null;
}
const covers = (r: DOMRect, e: PointerEvent) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
const within = (r: DOMRect, e: PointerEvent): Spot => ({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 });
const round = (n: number) => Math.round(n * 10) / 10;
/** The server takes nothing further out than this. */
const FURTHEST = 200;
const limit = (n: number) => round(Math.min(FURTHEST, Math.max(-FURTHEST, n)));

/** Keeps a seat on the table, and tells the styles how far away its neighbors are, in percent of the width. */
export function seatPlace(id: string, spots: Map<string, Spot>): CSSProperties {
  const { x, y } = spots.get(id)!;
  const gap = Math.min(50, ...[...spots].filter(([other, s]) => other !== id && Math.abs(s.y - y) < 30).map(([, s]) => Math.abs(s.x - x)));
  return { left: `clamp(var(--half), ${x}%, 100% - var(--half))`, "--x": `${x}%`, "--y": `${y}%`, "--gap": gap } as CSSProperties;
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
  const [shape, setShape] = useState<Shape>("roomy");
  const measure = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const see = () => setShape(shapeOf(el.clientWidth, el.clientHeight));
    const watch = new ResizeObserver(see);
    watch.observe(el);
    see();
    return () => watch.disconnect();
  }, []);
  const spots = seatSpots(view, shape);

  const line = useRef<{ pointer: number; chunk: InkChunk; last: Spot; end: Spot; count: number; sent: number } | null>(null);
  const spotOf = (e: PointerEvent<HTMLDivElement>): Spot => within(e.currentTarget.getBoundingClientRect(), e);
  /** Where the pointer is as others need to know it: see `Anchored`. */
  const from = (e: PointerEvent<HTMLDivElement>, anchor: string | null): Spot | null => {
    if (anchor === ON_LAYOUT) {
      const layout = e.currentTarget.querySelector(".layout");
      return layout && fromScreen(within(layout.getBoundingClientRect(), e), shape === "tall");
    }
    const at = spotOf(e);
    const origin = anchor === null ? { x: 0, y: 0 } : spots.get(anchor);
    return origin ? { x: at.x - origin.x, y: at.y - origin.y } : null;
  };
  const anchorAt = (e: PointerEvent<HTMLDivElement>): string | null => {
    if (view.game !== "roulette") return seatNear(spots, spotOf(e));
    const layout = e.currentTarget.querySelector(".layout");
    return layout && covers(layout.getBoundingClientRect(), e) ? ON_LAYOUT : seatUnder(e.currentTarget, e);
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
    if (!armed && !pen) return;
    const anchor = anchorAt(e);
    const at = from(e, anchor);
    if (!at) return;
    if (armed) return onPlace(at.x, at.y, anchor);
    if (!pen || line.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    line.current = {
      pointer: e.pointerId, last: spotOf(e), end: at, count: 1, sent: 0,
      chunk: { stroke: newStroke(), color: pen, anchor, points: [limit(at.x), limit(at.y)] },
    };
    flush();
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const l = line.current;
    if (!l || l.pointer !== e.pointerId) return;
    const at = spotOf(e);
    if (Math.hypot(at.x - l.last.x, at.y - l.last.y) < 0.3) return;
    const next = from(e, l.chunk.anchor);
    // The layout can make way for the wheel, or the seat become empty, in the middle of a line.
    if (!next) return;
    if (l.count >= MAX_LINE) {
      flush();
      l.chunk = { ...l.chunk, stroke: newStroke(), points: [limit(l.end.x), limit(l.end.y)] };
      l.count = 1;
    }
    l.chunk.points.push(limit(next.x), limit(next.y));
    l.last = at;
    l.end = next;
    l.count++;
    // Often enough to look live, seldom enough for the server's limit.
    if (Date.now() - l.sent > 120 || l.chunk.points.length >= MAX_INK) flush();
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (line.current?.pointer !== e.pointerId) return;
    flush();
    line.current = null;
  };

  const stuck = (f: Floater, at: Spot) => (
    <div
      key={f.key} className={`sticker${f.typed ? " stamp typed" : !f.image && /^[A-Z ]+$/.test(f.text) ? " stamp" : ""}`}
      style={{ ...place(at), "--tilt": `${f.tilt ?? 0}deg` } as CSSProperties}
    >{f.image ? <img src={f.image} alt={f.text} /> : f.text}</div>
  );
  const stickers = floaters.filter((f) => f.kind === "sticker");
  /** Lies exactly where the roulette layout does. */
  const over = `over-layout${spots.size < 2 ? " alone" : ""}`;

  return (
    <div ref={measure} className={["stage", shape, `at-${view.game}`, spots.size > 6 && "full", (armed || pen) && "armed"].filter(Boolean).join(" ")} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {view.game !== "roulette" && <div className="felt" />}
      {/* Before everything else, so stickers always lie beneath cards, chips and names. */}
      {stickers.map((f) => {
        const origin = f.anchor ? spots.get(f.anchor) : { x: 0, y: 0 };
        return origin && stuck(f, { x: origin.x + f.at.x, y: origin.y + f.at.y });
      })}
      {view.game === "roulette" && <div className={over}>{stickers.filter((f) => f.anchor === ON_LAYOUT).map((f) => stuck(f, toScreen(f.at, shape === "tall")))}</div>}
      <TableShape value={shape}>{children}</TableShape>
      <Ink
        lines={lines.filter((l) => l.anchor !== ON_LAYOUT)}
        at={(anchor, p) => {
          const origin = anchor === null ? { x: 0, y: 0 } : spots.get(anchor);
          return origin ? { x: origin.x + p.x, y: origin.y + p.y } : null;
        }}
      />
      {view.game === "roulette" && <div className={`${over} drawn`}><Ink lines={lines.filter((l) => l.anchor === ON_LAYOUT)} at={(_, p) => toScreen(p, shape === "tall")} /></div>}
      {floaters.filter((f) => f.kind !== "sticker").map((f) => {
        const at = f.from && f.kind !== "chips" ? spots.get(f.from) ?? { x: 50, y: 92 } : f.at;
        const to = f.toSeat ? spots.get(f.toSeat) : f.to;
        const vars = { ...place(at), "--tx": `${to?.x ?? 0}%`, "--ty": `${to?.y ?? 0}%` } as CSSProperties;
        return (
          <div key={f.key} className={`floater ${f.kind}${f.from === view.you ? " own" : ""}`} style={vars}>
            {f.amount && <Stack amount={f.amount} />}{f.text}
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

/** Chips someone has bet. More than one amount when a blackjack hand is split. */
export function Wager({ at, bets }: { at?: Spot; bets: number[] }) {
  return <div className="bet" style={at && place(at)}><Stack amount={bets.reduce((sum, n) => sum + n, 0)} />{bets.map(chips).join(" + ")}</div>;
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
        <span className="name">{p.name}</span>
        {p.bot && <abbr className="bot" title="Bot">BOT</abbr>}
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
