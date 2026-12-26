import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { MAX_INK, type InkChunk, type PersonView, type View } from "../shared/protocol.ts";
import { Ink, MAX_LINE, type Line } from "./Ink.tsx";
import { PlayingCard } from "./PlayingCard.tsx";
import { play } from "./sound.ts";

export const chips = (n: number) => n.toLocaleString("en-US");

export interface Spot { x: number; y: number }
/** Something thrown onto the table that disappears by itself. */
export interface Floater { key: number; kind: "sticker" | "react" | "bubble" | "chips"; from?: string; text: string; at: Spot; to?: Spot; tilt?: number; anchor?: string | null; image?: string; typed?: boolean }

/** Seats sit on a rounded rectangle, in play order, with you at the bottom. */
export function seatSpots(view: View): Map<string, Spot> {
  const seated = view.people.filter((p) => p.seat !== null).sort((a, b) => a.seat! - b.seat!);
  const mine = Math.max(0, seated.findIndex((p) => p.id === view.you));
  const bend = (v: number) => Math.sign(v) * Math.abs(v) ** 0.72;
  return new Map(
    seated.map((p, i) => {
      const angle = Math.PI / 2 + ((i - mine + seated.length) % seated.length) * ((2 * Math.PI) / seated.length);
      return [p.id, { x: 50 + 41 * bend(Math.cos(angle)), y: 50 + 36 * bend(Math.sin(angle)) }];
    }),
  );
}

/** Where a seat's bet lies: part of the way toward the middle. */
export const betSpot = (s: Spot): Spot => ({ x: s.x + (50 - s.x) * 0.36, y: s.y + (50 - s.y) * 0.44 });
export const POT: Spot = { x: 50, y: 35 };

/** The seat something was placed by, if any: see `Anchored`. */
function seatNear(spots: Map<string, Spot>, at: Spot): string | null {
  const reach = (s: Spot) => Math.hypot((s.x - at.x) / 9, (s.y - at.y) / 14);
  const [id, spot] = [...spots].sort((a, b) => reach(a[1]) - reach(b[1]))[0] ?? [];
  return id && spot && reach(spot) <= 1 ? id : null;
}
const round = (n: number) => Math.round(n * 10) / 10;

const place = (s: Spot) => ({ left: `${s.x}%`, top: `${s.y}%` });

export function Stage({ view, deadline, floaters, armed, onPlace, lines, pen, onInk, children }: {
  view: View;
  deadline: number | null;
  floaters: Floater[];
  armed: string | null;
  onPlace: (x: number, y: number, anchor: string | null) => void;
  lines: Line[];
  pen: string | null;
  onInk: (chunk: InkChunk) => void;
  children?: ReactNode;
}) {
  const spots = seatSpots(view);
  const { hand } = view;
  const best = new Set(hand?.result?.winners.flatMap((w) => hand.result!.hands[w.id]?.best ?? []));
  const showdown = !!hand?.result?.showdown;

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
      {hand && (
        <div className="center">
          <div className="pot">Pot <b>{chips(hand.pot)}</b></div>
          <div className="board">
            {Array.from({ length: 5 }, (_, i) => {
              const c = hand.board[i];
              return c ? (
                <PlayingCard
                  key={`${view.handNo}-${i}`} card={c} best={showdown && best.has(c)} dim={showdown && !best.has(c)}
                  style={{ animationDelay: i < 3 ? `${i * 120}ms` : "0ms" }}
                />
              ) : <span key={i} className="card slot" />;
            })}
          </div>
        </div>
      )}
      {children && <div className="center lobby">{children}</div>}

      {[...spots].map(([id, spot], i) => {
        const p = view.people.find((x) => x.id === id)!;
        return (
          <Seat
            key={id} p={p} view={view} spot={spot} order={i} best={best}
            deadline={hand?.turn === id ? deadline : null}
          />
        );
      })}
      {view.people.filter((p) => p.bet > 0 && spots.has(p.id)).map((p) => (
        <div key={p.id} className="bet" style={place(betSpot(spots.get(p.id)!))}><i className="disc" />{chips(p.bet)}</div>
      ))}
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

function Seat({ p, view, spot, order, best, deadline }: {
  p: PersonView; view: View; spot: Spot; order: number; best: Set<string>; deadline: number | null;
}) {
  const you = p.id === view.you;
  const result = view.hand?.result;
  const won = result?.winners.find((w) => w.id === p.id);
  const label = result?.hands[p.id]?.label;
  const broke = p.chips === 0 && !p.inHand;
  const status = won ? `+${chips(won.amount)}`
    : !p.connected ? "Offline"
    : p.standing ? "Leaving"
    : p.away ? "Away"
    : broke ? "Out of chips"
    : p.lastAction;

  // Cards fly out from the middle of the table.
  const from = { "--dx": `${50 - spot.x}cqw`, "--dy": `${50 - spot.y}cqh` } as CSSProperties;
  return (
    <div
      className={["seat", you && "you", p.folded && "folded", p.shown && "shown", p.mucked && "mucked", deadline && "turn", won && "won", !p.inHand && "idle", spot.y < 30 && "top"].filter(Boolean).join(" ")}
      style={{ ...place(spot), left: `clamp(var(--half), ${spot.x}%, 100% - var(--half))` }}
    >
      <div className="hole" style={from}>
        {p.cards.map((c, i) => (
          <PlayingCard
            key={`${view.handNo}-${i}-${c ? "up" : "down"}`} card={c}
            best={!!won && !!c && best.has(c)}
            style={{ animationDelay: `${(i * view.people.length + order) * 45}ms` }}
          />
        ))}
      </div>
      <div className="plate">
        {deadline !== null && <Clock key={view.seq} deadline={deadline} total={view.config.turnSeconds * 1000} mine={you} />}
        <span className="who">
          {view.dealer === p.id && <abbr className="dealer" title="Dealer">D</abbr>}
          {p.bot && <span title="Bot" role="img" aria-label="Bot">🤖</span>}
          <span className="name">{p.name}</span>
        </span>
        <span className="stack">{chips(p.chips)}</span>
      </div>
      <div className="notes">
      {status && <span className={`status${won ? " good" : p.lastAction === "All in" ? " hot" : ""}`}>{status}</span>}
      {label && !p.folded && <span className="handname">{label}</span>}
      </div>
    </div>
  );
}

function Clock({ deadline, total, mine }: { deadline: number; total: number; mine: boolean }) {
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
