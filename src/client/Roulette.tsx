import { useContext, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { colorOf, SPIN_PAUSE, SPOTS, WHEEL, type BetSpot, type Move, type Pocket } from "../shared/roulette.ts";
import type { RoulettePlayerView, RouletteView } from "../shared/protocol.ts";
import { ChipsInput, inRange, useKeys } from "./controls.tsx";
import { Stack, Token } from "./Chips.tsx";
import { houseHeadline } from "./cues.ts";
import type { GameUi } from "./games.tsx";
import { houseStatus, houseUi } from "./house.ts";
import { Announce, Burst, chips, Clock, Plate, Progress, seatPlace, seatSpots, TableShape, Wager } from "./Stage.tsx";

export function rouletteUi(view: RouletteView): GameUi {
  const me = view.people.find((p) => p.id === view.you);
  return {
    ...houseUi(view),
    deciding: !!view.options,
    idle: view.round?.phase === "spin" && me?.bet ? `Your bets are in: ${chips(me.bet)}` : null,
    awaited: !!view.options && !me?.ready,
    leaveWarning: view.round?.phase === "spin" && me?.bet ? "Leave the table? Your bets stay in until the ball lands." : null,
    // Red to the left, black to the right and zeros between, like the boards beside real wheels.
    history: view.history.map(({ no, won, pocket }) => ({
      no, won, what: <b className={`past-pocket ${colorOf(pocket) ?? "zero"}`} aria-label={`${pocket} ${colorOf(pocket) ?? ""}`}>{pocket}</b>,
    })),
    // Bets lie on the layout, not in front of the seats.
    paysIn: () => [],
    table: (props) => <RouletteTable view={view} {...props} />,
    controls: (props) => <RouletteActions view={view} {...props} />,
  };
}

// ---------------------------------------------------------------- the chip in your hand

/** Picked below the table and used on it, and kept from round to round. null until you pick one. */
let held: string | null = null;
const watchers = new Set<() => void>();
function setHeld(value: string) {
  held = value;
  for (const w of watchers) w();
}
const watch = (w: () => void) => {
  watchers.add(w);
  return () => void watchers.delete(w);
};
const useHeld = (view: RouletteView) => useSyncExternalStore(watch, () => held) ?? String(view.config.minBet);

const CHIPS = [1, 5, 25, 100, 500, 1000, 5000, 25_000, 100_000, 500_000];
/** The table's minimum, then a few common chips above it. */
const chipSizes = (min: number, max: number) => [min, ...CHIPS.filter((n) => n > min && n <= max)].slice(0, 5);

// ---------------------------------------------------------------- the table

function RouletteTable({ view, deadline, lobby, act }: {
  view: RouletteView; deadline: number | null; lobby: ReactNode; act: (m: Move) => void;
}) {
  const shape = useContext(TableShape);
  const spots = seatSpots(view, shape);
  const phase = view.round?.phase;
  const { pocket } = view;
  const mine = view.people.find((p) => p.id === view.you)?.bets ?? {};
  // Without room for both, the wheel takes the layout's place while it turns, so it never covers anyone's bets.
  const swap = shape !== "roomy";
  return (
    <>
      {view.round && (
        <div className={`roulette${spots.size < 2 ? " alone" : ""}`}>
          {(!swap || phase === "spin") && (
            <div className="wheel-side">
              <Wheel key={view.handNo} pocket={pocket} left={phase === "spin" ? view.pause?.left ?? null : null} />
              {swap && <MyBets bets={mine} />}
            </div>
          )}
          <div className="wheel-info">
            <div className="prompt" role="status">
              {phase === "bets" ? (
                <>
                  <b>Place your bets</b>
                  {deadline !== null && (
                    <Clock key={view.seq} deadline={deadline} total={view.config.betSeconds * 1000} mine={!!view.options && !view.people.find((p) => p.id === view.you)?.ready} />
                  )}
                </>
              ) : (
                <>
                  {phase === "spin" ? <b>No more bets</b> : <b className="landed"><Name pocket={pocket!} /></b>}
                  <Announce headline={houseHeadline(view)} live={false} />
                  {view.pause && <Progress key={`${view.handNo}-${phase}`} {...view.pause} />}
                </>
              )}
            </div>
            {phase !== "done" && <Past history={view.history} />}
          </div>
          {(!swap || phase !== "spin") && <Layout view={view} act={act} />}
        </div>
      )}
      {lobby && <div className="center lobby">{lobby}</div>}
      {[...spots.keys()].map((id) => {
        const p = view.people.find((x) => x.id === id)!;
        const you = id === view.you;
        const won = (p.won ?? 0) > 0;
        const status = houseStatus(p, view, p.bet > 0) ?? p.lastAction;
        return (
          <div
            key={id} data-seat={id} style={{ ...seatPlace(id, spots), "--others": spots.size - 1 } as CSSProperties}
            className={["seat", you ? "you mid" : "listed", !you && spots.size > 4 && "pair", won && "won", !p.bet && "idle"].filter(Boolean).join(" ")}
          >
            {won && <Burst />}
            <Plate p={p} clock={null} />
            <div className="notes">
              {p.bet > 0 && p.won === null && <Wager bets={[p.bet]} />}
              {status === "Ready" && !you ? <span className="status" role="img" aria-label="Ready" title="Ready">✓</span>
                : status && <span className={`status${won ? " good" : ""}`}>{status}</span>}
            </div>
          </div>
        );
      })}
    </>
  );
}

const Name = ({ pocket }: { pocket: Pocket }) => {
  const color = colorOf(pocket);
  return <span className={color === "red" ? "red" : ""}>{pocket}{color && ` ${color}`}</span>;
};

/** The last few numbers, newest first. */
function Past({ history }: { history: RouletteView["history"] }) {
  if (!history.length) return null;
  return (
    <ol className="past" aria-label="Last numbers, newest first">
      {history.slice(-5).reverse().map(({ no, pocket }) => <li key={no} className={`past-pocket ${colorOf(pocket) ?? "zero"}`}>{pocket}</li>)}
    </ol>
  );
}

const LISTED = 4;

/** Your bets in words, for while the layout is out of sight. */
function MyBets({ bets }: { bets: Record<string, number> }) {
  const all = Object.entries(bets).sort((a, b) => b[1] - a[1]);
  if (!all.length) return null;
  return (
    <ul className="my-bets" aria-label="Your bets">
      {all.slice(0, LISTED).map(([id, amount]) => (
        <li key={id}><span><b>{SPOTS[id]!.label}</b> <span className="hint">pays {SPOTS[id]!.pays} to 1</span></span><Stack amount={amount} most={1} /><b>{chips(amount)}</b></li>
      ))}
      {all.length > LISTED && <li className="hint">and {all.length - LISTED} more</li>}
    </ul>
  );
}

// ---------------------------------------------------------------- the wheel

const STEP = 360 / WHEEL.length;
const SECTOR = (() => {
  const at = (r: number, deg: number) => `${(r * Math.sin((deg * Math.PI) / 180)).toFixed(3)} ${(-r * Math.cos((deg * Math.PI) / 180)).toFixed(3)}`;
  return `M${at(27, -STEP / 2)}L${at(44, -STEP / 2)}A44 44 0 0 1 ${at(44, STEP / 2)}L${at(27, STEP / 2)}A27 27 0 0 0 ${at(27, -STEP / 2)}Z`;
})();

/** Turns until the winning pocket is at the top, where the ball comes to rest. `left` is how much of the spin remains. */
function Wheel({ pocket, left }: { pocket: Pocket | null; left: number | null }) {
  // Later messages during the same spin must not restart it, and someone who joins halfway sees the rest of it.
  const [timing] = useState(() => left === null ? null : ({ "--spin": `${SPIN_PAUSE - 500}ms`, "--since": `${left - SPIN_PAUSE}ms` } as CSSProperties));
  const rest = { "--rest": `${pocket === null ? 0 : -WHEEL.indexOf(pocket) * STEP}deg` } as CSSProperties;
  return (
    <svg className={`wheel${timing ? " turning" : ""}`} viewBox="-50 -50 100 100" style={{ ...timing, ...rest }} aria-hidden="true">
      <circle className="rim" r="49" />
      <g className="rotor">
        {WHEEL.map((p, i) => (
          <g key={p} transform={`rotate(${i * STEP})`}>
            <path className={colorOf(p) ?? "zero"} d={SECTOR} />
            <text className={colorOf(p) ? "" : "zero"} y="-37.5">{p}</text>
          </g>
        ))}
        <circle className="hub" r="27" />
        <path className="spokes" d="M-12 0H12M0 -12V12" />
      </g>
      {pocket !== null && <g className="orbit"><circle className="ball" cy="-31" r="2.4" /></g>}
    </svg>
  );
}

// ---------------------------------------------------------------- the layout

/**
 * Where a spot's middle is and how big it is, in cells: `a` along the numbers, `b` across them from 3 to 1
 * and on to the outside bets. The styles turn this into a wide or a tall layout.
 */
interface Place { a: number; b: number; w: number; h: number }
/** How thick the lines between numbers are to click on. */
const LINE = 0.36;

/** Around the zeros, spots don't sit evenly between their numbers. */
const ZEROS: Record<string, Place> = {
  "00": { a: 0.5, b: 0.75, w: 1, h: 1.5 },
  0: { a: 0.5, b: 2.25, w: 1, h: 1.5 },
  "0-00": { a: 0.4, b: 1.5, w: 0.6, h: LINE },
  "00-3": { a: 1, b: 0.5, w: LINE, h: 0.7 },
  "00-2-3": { a: 1, b: 1, w: LINE, h: 0.25 },
  "00-2": { a: 1, b: 1.25, w: LINE, h: 0.25 },
  "0-00-2": { a: 1, b: 1.5, w: LINE, h: 0.25 },
  "0-2": { a: 1, b: 1.75, w: LINE, h: 0.25 },
  "0-1-2": { a: 1, b: 2, w: LINE, h: 0.25 },
  "0-1": { a: 1, b: 2.5, w: LINE, h: 0.7 },
  "0-00-1-2-3": { a: 1, b: 3, w: LINE, h: LINE },
};
const HALVES = ["low", "even", "red", "black", "odd", "high"];

function placeOf(id: string, { kind, covers }: BetSpot): Place {
  if (ZEROS[id]) return ZEROS[id];
  if (id.startsWith("dozen")) return { a: Number(id.at(-1)) * 4 - 1, b: 3.5, w: 4, h: 1 };
  if (id.startsWith("column")) return { a: 13.5, b: 3.5 - Number(id.at(-1)), w: 1, h: 1 };
  if (kind === "outside") return { a: 2 + HALVES.indexOf(id) * 2, b: 4.5, w: 2, h: 1 };
  const cells = covers.map((p) => ({ a: Math.ceil(Number(p) / 3) + 0.5, b: 2.5 - ((Number(p) - 1) % 3) }));
  const mean = (k: "a" | "b") => cells.reduce((sum, c) => sum + c[k], 0) / cells.length;
  const a = mean("a");
  const across = new Set(cells.map((c) => c.a)).size > 1;
  if (kind === "straight") return { a, b: mean("b"), w: 1, h: 1 };
  // Streets and six lines are played on the outer edge.
  if (kind === "street" || kind === "six line") return { a, b: 3, w: across ? LINE : 1 - LINE, h: LINE };
  if (kind === "corner") return { a, b: mean("b"), w: LINE, h: LINE };
  return { a, b: mean("b"), w: across ? LINE : 1 - LINE, h: across ? 1 - LINE : LINE };
}

const isCell = (s: BetSpot) => s.kind === "straight" || s.kind === "outside";
/** In reading order, with the lines after the cells so that they lie on top. */
const PLACED = Object.entries(SPOTS)
  .map(([id, spot]) => ({ id, spot, place: placeOf(id, spot) }))
  .sort((x, y) => Number(isCell(y.spot)) - Number(isCell(x.spot)));
const text = (id: string, spot: BetSpot) => id.startsWith("column") ? "2:1" : spot.label;

function Layout({ view, act }: { view: RouletteView; act: (m: Move) => void }) {
  const chip = Number(useHeld(view));
  const [over, setOver] = useState<string | null>(null);
  const open = !!view.options;
  const landed = view.round?.phase === "done" ? view.pocket : null;
  const pointed = open && over ? SPOTS[over]!.covers : [];
  return (
    <div className="layout" role="group" aria-label="Bets" onPointerLeave={() => setOver(null)}>
      {PLACED.map(({ id, spot, place }) => {
        const mine = betOn(view.people.filter((p) => p.id === view.you), id);
        const others = view.people.filter((p) => p.id !== view.you && p.bets[id]);
        const wins = landed !== null && spot.covers.includes(landed);
        const color = spot.kind === "straight" ? colorOf(id) ?? "zero" : id === "red" || id === "black" ? id : "";
        const about = `${spot.label}, pays ${spot.pays} to 1`;
        const down = [mine && `You: ${chips(mine)}`, ...others.map((p) => `${p.name}: ${chips(p.bets[id]!)}`)].filter(Boolean);
        return (
          <button
            key={id} type="button" disabled={!open} title={[about, ...down].join("\n")} aria-label={[about, ...down].join(", ")}
            className={["spot", isCell(spot) ? "cell" : "line", spot.kind === "outside" && "outside", place.w > 1 && "long", color, mine + others.length > 0 && "taken", wins && isCell(spot) && "hit", wins && "paid", id === landed && "pocket", spot.kind === "straight" && pointed.includes(id) && "lit", landed !== null && !wins && "lost"].filter(Boolean).join(" ")}
            style={{ "--a": place.a, "--b": place.b, "--w": place.w, "--h": place.h } as CSSProperties}
            onPointerEnter={(e) => e.pointerType === "mouse" && setOver(id)} onFocus={() => setOver(id)} onBlur={() => setOver(null)}
            onClick={() => act({ kind: "place", spot: id, amount: chip })}
          >
            {isCell(spot) && <span className="label">{text(id, spot)}</span>}
            {others.length > 0 && <span className={`chip${mine ? " behind" : ""}`}><Token amount={betOn(others, id)} theirs /></span>}
            {mine > 0 && <span className="chip"><Token amount={mine} /></span>}
          </button>
        );
      })}
    </div>
  );
}

const betOn = (people: RoulettePlayerView[], id: string) => people.reduce((sum, p) => sum + (p.bets[id] ?? 0), 0);

// ---------------------------------------------------------------- the controls

const BUTTONS = [["undo", "Undo", "u"], ["clear", "Clear", "c"], ["repeat", "Repeat", "r"], ["done", "Done", "d"]] as const;

function RouletteActions({ view, act }: { view: RouletteView; act: (m: Move) => void }) {
  const value = useHeld(view);
  const can = view.options!;
  const { minBet, maxBet } = view.config;
  useKeys((key) => {
    const button = BUTTONS.find(([, , k]) => k === key);
    if (button && can[button[0]]) act({ kind: button[0] });
  });
  return (
    <div className="actions">
      <div className="sizing chip-size">
        <div className="tray" role="group" aria-label="Chip">
          {chipSizes(minBet, maxBet).map((n) => (
            <button key={n} type="button" aria-label={chips(n)} aria-pressed={value === String(n)} onClick={() => setHeld(String(n))}><Token amount={n} /></button>
          ))}
        </div>
        <ChipsInput label="Chip size, exact" value={value} setValue={setHeld} valid={inRange(value, 1, maxBet)} />
      </div>
      <div className="moves">
        {BUTTONS.map(([kind, label, key]) => (
          <button key={kind} type="button" className={kind === "done" ? "primary" : ""} disabled={!can[kind]} onClick={() => act({ kind })}>
            {label}<kbd>{key.toUpperCase()}</kbd>
          </button>
        ))}
      </div>
    </div>
  );
}
