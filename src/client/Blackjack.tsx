import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { total, type Move, type Outcome } from "../shared/blackjack.ts";
import type { BlackjackView, PlayerView } from "../shared/protocol.ts";
import { blackjackHeadline } from "./cues.ts";
import { PlayingCard } from "./PlayingCard.tsx";
import { quipFor } from "./quips.ts";
import { Announce, betSpot, Burst, chips, Clock, isSide, Plate, Progress, seatPlace, seatSpots, Wager, type Spot } from "./Stage.tsx";

const OUTCOME: Record<Outcome, string> = { blackjack: "Win", win: "Win", push: "Push", lose: "Lose", bust: "Bust" };

export function BlackjackTable({ view, deadline, lobby }: { view: BlackjackView; deadline: number | null; lobby: ReactNode }) {
  const spots = seatSpots(view);
  const { round } = view;
  const phase = round?.phase;
  const { bet, insure } = view.options;
  const mine = (bet !== null && !view.people.find((p) => p.id === view.you)?.bet) || insure !== null;
  const quip = quipFor(view);
  const shown = round?.dealer.filter((c) => c !== null) ?? [];
  return (
    <>
      {round && (
        <>
          {round.dealer.length > 0 && (
            <div className="house">
              <div className="hand dealer-hand">
                <span className="total">Dealer {phase !== "deal" && total(shown).value}{total(shown).value > 21 && " Bust"}</span>
                <div className="spread" style={{ "--dx": "0px", "--dy": "12cqh" } as CSSProperties}>
                  {round.dealer.map((c, i) => (
                    <PlayingCard key={`${view.handNo}-${i}-${c ? "up" : "down"}`} card={c} style={{ animationDelay: c && i ? "0ms" : `${i * 400 + 200}ms` }} />
                  ))}
                </div>
              </div>
              {quip && <p key={quip} className="quip" role="status">{quip}</p>}
            </div>
          )}
          <div className="center prompt">
            {phase === "bets" || phase === "insurance" ? (
              <>
                <b>{phase === "bets" ? "Place your bets" : "Dealer has an ace. Insurance?"}</b>
                {deadline !== null && (
                  <Clock key={view.seq} deadline={deadline} total={(phase === "bets" ? view.config.betSeconds : view.config.turnSeconds) * 1000} mine={mine} />
                )}
              </>
            ) : (
              <>
                {phase === "done" ? <Announce headline={blackjackHeadline(view)} /> : <span className="hint">Blackjack pays 3 to 2</span>}
                {view.pause && <Progress key={`${view.handNo}-${phase}-${round.dealer.length}`} {...view.pause} />}
              </>
            )}
          </div>
        </>
      )}
      {lobby && <div className="center lobby">{lobby}</div>}

      {[...spots.keys()].map((id, i) => (
        <Seat
          key={id} p={view.people.find((x) => x.id === id)!} view={view} spots={spots} order={i}
          deadline={round?.turn === id ? deadline : null}
        />
      ))}
      {phase !== "done" && view.people.map((p) => {
        const spot = spots.get(p.id);
        const bets = betsOf(p);
        return spot && !isSide(spot) && bets && <Wager key={p.id} at={betSpot(spot, view.game)}>{bets}</Wager>;
      })}
    </>
  );
}

/** What someone has on the table, one amount for each hand. */
const betsOf = (p: PlayerView) => (p.hands.length ? p.hands.map((h) => h.bet) : [p.bet]).filter((n) => n > 0).map(chips).join(" + ");

function Seat({ p, view, spots, order, deadline }: { p: PlayerView; view: BlackjackView; spots: Map<string, Spot>; order: number; deadline: number | null }) {
  const you = p.id === view.you;
  const spot = spots.get(p.id)!;
  const { round } = view;
  const status = p.won !== null ? (p.won > 0 ? `+${chips(p.won)}` : p.won < 0 ? `−${chips(-p.won)}` : "Even")
    : !p.connected ? "Offline"
    : p.standing ? "Leaving"
    : p.away ? "Away"
    : p.chips + p.bet < view.config.minBet && !p.hands.length ? (p.chips ? "Low on chips" : "Out of chips")
    : p.insurance > 0 && p.lastAction === "Insured" ? `Insured ${chips(p.insurance)}`
    : p.lastAction;
  const bets = isSide(spot) && round?.phase !== "done" && betsOf(p);
  const from = { "--dx": `${50 - spot.x}cqw`, "--dy": `${20 - spot.y}cqh` } as CSSProperties;
  return (
    <div
      className={["seat", you && "you", deadline && "turn", p.won !== null && p.won > 0 && "won", !p.hands.length && !p.bet && "idle", you && "mid", spots.size > 6 && "crowded"].filter(Boolean).join(" ")}
      style={seatPlace(p.id, spots)}
    >
      {p.won !== null && p.won > 0 && <Burst />}
      {/* Split hands grow toward the middle, so they can't run off the side of a phone. */}
      <div className={`hands${p.hands.length > 1 && !you ? (spot.x < 40 ? " from-left" : spot.x > 60 ? " from-right" : "") : ""}`} style={from}>
        {p.hands.map((h, n) => {
          const { value, soft } = total(h.cards);
          const natural = value === 21 && h.cards.length === 2 && p.hands.length === 1;
          const playing = round?.turn === p.id && round.hand === n;
          return (
            <div key={n} className={`hand${h.outcome === "win" || h.outcome === "blackjack" ? " winner" : ""}${playing && p.hands.length > 1 ? " playing" : ""}${h.cards.length > 3 ? " long" : ""}`}>
              {/* Not before the cards have landed. */}
              <span className="total" style={{ visibility: round?.phase === "deal" ? "hidden" : undefined }}>
                {natural ? "Blackjack" : soft && value < 21 && !h.outcome ? `${value - 10}/${value}` : value}
                {h.outcome ? ` ${OUTCOME[h.outcome]}` : value > 21 ? " Bust" : ""}
              </span>
              <div className="spread">
                {h.cards.map((c, i) => (
                  <PlayingCard
                    key={`${view.handNo}-${i}-${c}`} card={c} best={h.outcome === "win" || h.outcome === "blackjack"}
                    style={{ animationDelay: i < 2 ? `${i * 400 + order * 45}ms` : "0ms" }}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <Plate p={p} clock={deadline !== null && <Clock key={view.seq} deadline={deadline} total={view.config.turnSeconds * 1000} mine={you} />} />
      <div className="notes">
        {bets && <Wager>{bets}</Wager>}
        {status && <span className={`status${p.won !== null && p.won > 0 ? " good" : ""}`}>{status}</span>}
      </div>
    </div>
  );
}

/** Betting, insurance or playing, whichever the server says is open to you. Mounted fresh for every decision. */
export function BlackjackActions({ view, act, sitOut }: { view: BlackjackView; act: (m: Move) => void; sitOut: () => void }) {
  const { bet, insure, moves } = view.options;
  if (bet) return <Bet view={view} bet={bet} act={act} sitOut={sitOut} />;
  if (insure !== null) return <Insure most={insure} act={act} />;
  return <Moves view={view} moves={moves} act={act} />;
}

function Amount({ label, min, max, step, value, setValue, children }: {
  label: string; min: number; max: number; step: number; value: string; setValue: (v: string) => void; children?: ReactNode;
}) {
  const n = Number(value);
  const clamp = (x: number) => Math.min(max, Math.max(min, x));
  return (
    <div className="sizing">
      {children}
      <input
        type="range" aria-label={label} min={min} max={max} step={1} value={clamp(n || 0)}
        onChange={(e) => {
          const x = Number(e.target.value);
          setValue(String(x === max ? x : clamp(Math.round(x / step) * step)));
        }}
      />
      <input
        className="amount" aria-label={`${label}, exact`} inputMode="numeric" value={value} aria-invalid={!inRange(value, min, max)}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))}
      />
    </div>
  );
}
const inRange = (value: string, min: number, max: number) => value !== "" && Number(value) >= min && Number(value) <= max;

function Bet({ view, bet: { min, max, suggested }, act, sitOut }: {
  view: BlackjackView; bet: NonNullable<BlackjackView["options"]["bet"]>; act: (m: Move) => void; sitOut: () => void;
}) {
  const [value, setValue] = useState(String(suggested));
  const placed = view.people.find((p) => p.id === view.you)!.bet;
  const amount = Number(value);
  const valid = inRange(value, min, max);
  const set = (n: number) => setValue(String(Math.min(max, Math.max(min, Math.floor(n)))));
  return (
    <form
      className="actions"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && amount !== placed) act({ kind: "bet", amount });
      }}
    >
      <Amount label="Bet amount" min={min} max={max} step={min} value={value} setValue={setValue}>
        <div className="presets">
          <button type="button" onClick={() => set(min)}>Min</button>
          <button type="button" onClick={() => set(amount / 2)}>½</button>
          <button type="button" onClick={() => set(amount * 2)}>×2</button>
          <button type="button" onClick={() => set(max)}>Max</button>
        </div>
      </Amount>
      <div className="moves">
        <button type="button" onClick={sitOut}>Sit out</button>
        <button className="primary" disabled={!valid || amount === placed}>
          {placed && amount === placed ? `Bet placed: ${chips(placed)}` : `${placed ? "Change bet to" : "Bet"} ${valid ? chips(amount) : "–"}`}
        </button>
      </div>
    </form>
  );
}

/** Stops a double click from sending twice, but gives the buttons back if the server never answers. */
function useOnce(act: (m: Move) => void): [boolean, (m: Move) => void] {
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (!sent) return;
    const id = setTimeout(() => setSent(false), 2500);
    return () => clearTimeout(id);
  }, [sent]);
  return [sent, (m) => {
    if (sent) return;
    setSent(true);
    act(m);
  }];
}

function Insure({ most, act }: { most: number; act: (m: Move) => void }) {
  const [value, setValue] = useState(String(most));
  const [sent, go] = useOnce(act);
  const valid = inRange(value, 1, most);
  return (
    <form
      className="actions"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) go({ kind: "insure", amount: Number(value) });
      }}
    >
      <Amount label="Insurance amount" min={1} max={most} step={1} value={value} setValue={setValue} />
      <div className="moves">
        <button type="button" disabled={sent} onClick={() => go({ kind: "insure", amount: 0 })}>No insurance</button>
        <button className="primary" disabled={sent || !valid}>Insure for {valid ? chips(Number(value)) : "–"}</button>
      </div>
    </form>
  );
}

const MOVES = [["hit", "Hit", "h"], ["stand", "Stand", "s"], ["double", "Double", "d"], ["split", "Split", "p"]] as const;

function Moves({ view, moves, act }: { view: BlackjackView; moves: BlackjackView["options"]["moves"]; act: (m: Move) => void }) {
  const [sent, go] = useOnce(act);
  const open = MOVES.filter(([kind]) => moves.includes(kind));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || (e.target as HTMLElement).closest("input, dialog")) return;
      const move = open.find(([, , key]) => key === e.key);
      if (move) go({ kind: move[0] });
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });
  const bet = view.people.find((p) => p.id === view.you)!.hands[view.round!.hand]!.bet;
  return (
    <div className="actions">
      <div className="moves">
        {open.map(([kind, label, key]) => (
          <button key={kind} disabled={sent} className={kind === "hit" ? "primary" : ""} onClick={() => go({ kind })}>
            {label}{(kind === "double" || kind === "split") && ` +${chips(bet)}`}<kbd>{key.toUpperCase()}</kbd>
          </button>
        ))}
      </div>
    </div>
  );
}
