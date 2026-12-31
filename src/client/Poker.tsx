import { useState, type CSSProperties, type ReactNode } from "react";
import { evaluate } from "../shared/cards.ts";
import type { Action } from "../shared/engine.ts";
import type { PersonView, View } from "../shared/protocol.ts";
import { Amount, inRange, Presets, useKeys, useOnce } from "./controls.tsx";
import { Stack } from "./Chips.tsx";
import { pokerHeadline } from "./cues.ts";
import type { GameUi } from "./games.tsx";
import { everyone } from "./History.tsx";
import { PlayingCard } from "./PlayingCard.tsx";
import { Announce, betSpot, Burst, chips, Clock, isSide, Plate, POT, Progress, seatPlace, seatSpots, Wager, type Spot } from "./Stage.tsx";

/** Your best hand so far, in words. */
function strengthOf({ hand, people, you }: View): string | null {
  const me = people.find((p) => p.id === you);
  if (!hand || !me?.cards[0] || me.folded) return null;
  if (hand.result) return hand.result.hands[you]?.label ?? null;
  return hand.board.length >= 3 ? evaluate([...(me.cards as string[]), ...hand.board]).label : null;
}

export function pokerUi(view: View): GameUi {
  const { hand } = view;
  const me = view.people.find((p) => p.id === view.you);
  const playing = me?.inHand && !me.folded && !me.allIn && !hand?.result;
  const turn = view.people.find((p) => p.id === hand?.turn);
  return {
    word: "hand",
    limits: `Blinds ${chips(view.config.smallBlind)}/${chips(view.config.bigBlind)}`,
    onTable: !!hand,
    underway: !!hand && !hand.result,
    deciding: !!view.legal,
    awaited: !!view.legal,
    broke: !!me && me.chips === 0 && (!me.inHand || !!hand?.result),
    idle: turn ? `Waiting for ${turn.name}` : null,
    canShow: view.canShow,
    leaveWarning: playing ? "Leave the table? This folds your hand." : null,
    standWarning: playing ? "Leave your seat? This folds your hand." : null,
    leastChips: 1,
    leastPlayers: 2,
    says: {
      tooFew: (host) => host ? "Invite a friend or add a bot to play." : "Invite at least one friend to play.",
      noChips: "Waiting for another player with chips.",
      nobodyHere: "The bots will wait until someone is back in the game.",
      next: "Dealing…",
    },
    history: everyone(view.history, view.you),
    middle: POT,
    paysIn: (before) => before.game === "poker" ? before.people.filter((p) => p.bet > 0).map((p) => p.id) : [],
    table: (props) => <PokerTable view={view} {...props} />,
    controls: ({ act }) => <Actions view={view} act={act} />,
  };
}

function PokerTable({ view, deadline, lobby }: { view: View; deadline: number | null; lobby: ReactNode }) {
  const spots = seatSpots(view);
  const { hand } = view;
  const best = new Set(hand?.result?.winners.flatMap((w) => hand.result!.hands[w.id]?.best ?? []));
  const showdown = !!hand?.result?.showdown;
  // Someone sits level with the board, so it has to fit between the seats.
  const tight = [...spots.values()].some((s) => Math.abs(s.y - 45) < 18);
  return (
    <>
      {hand && (
        <div className="center">
          <div className="pot"><Stack amount={hand.pot} most={5} /><span>Pot <b>{chips(hand.pot)}</b></span></div>
          <Announce headline={pokerHeadline(view)} />
          <div className={`board${tight ? " tight" : ""}`}>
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
          {/* Always there, so the board doesn't move when the bar comes and goes. */}
          <div className="waiting">{view.pause && <Progress key={`${view.handNo}-${hand.board.length}-${!!hand.result}`} {...view.pause} />}</div>
        </div>
      )}
      {lobby && <div className="center lobby">{lobby}</div>}

      {[...spots.keys()].map((id, i) => {
        const p = view.people.find((x) => x.id === id)!;
        return (
          <Seat
            key={id} p={p} view={view} spots={spots} order={i} best={best}
            deadline={hand?.turn === id ? deadline : null}
          />
        );
      })}
      {view.people.filter((p) => p.bet > 0 && p.id !== view.you && spots.has(p.id) && !isSide(spots.get(p.id)!)).map((p) => (
        <Wager key={p.id} at={betSpot(spots.get(p.id)!, view.game)} bets={[p.bet]} />
      ))}
    </>
  );
}

function Seat({ p, view, spots, order, best, deadline }: {
  p: PersonView; view: View; spots: Map<string, Spot>; order: number; best: Set<string>; deadline: number | null;
}) {
  const you = p.id === view.you;
  const spot = spots.get(p.id)!;
  const result = view.hand?.result;
  const won = result?.winners.find((w) => w.id === p.id);
  const label = result?.hands[p.id]?.label;
  const strength = you && strengthOf(view);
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
      className={["seat", you && "you", p.folded && "folded", p.shown && "shown", p.mucked && "mucked", deadline && "turn", won && "won", !p.inHand && "idle", spot.y < 30 && "top", Math.abs(spot.x - 50) < 1 && "mid"].filter(Boolean).join(" ")}
      style={seatPlace(p.id, spots)}
    >
      {won && <Burst />}
      <div className="hole" style={from}>
        {p.cards.map((c, i) => (
          <PlayingCard
            key={`${view.handNo}-${i}-${c ? "up" : "down"}`} card={c}
            best={!!won && !!c && best.has(c)}
            style={{ animationDelay: `${(i * view.people.length + order) * 45}ms` }}
          />
        ))}
        {you && (
          <div className="above">
            {strength && <span className="strength">{strength}</span>}
            {p.bet > 0 && <Wager bets={[p.bet]} />}
          </div>
        )}
      </div>
      <Plate
        p={p} dealer={view.dealer === p.id}
        clock={deadline !== null && <Clock key={view.seq} deadline={deadline} total={view.config.turnSeconds * 1000} mine={you} />}
      />
      <div className="notes">
      {p.bet > 0 && !you && isSide(spot) && <Wager bets={[p.bet]} />}
      {status && <span className={`status${won ? " good" : p.lastAction === "All in" ? " hot" : ""}`}>{status}</span>}
      {label && !you && !p.folded && <span className="handname">{label}</span>}
      </div>
    </div>
  );
}

/** Mounted fresh for every turn, so the raise amount always starts at the minimum. */
function Actions({ view, act }: { view: View; act: (a: Action) => void }) {
  const legal = view.legal!;
  const hand = view.hand!;
  const [to, setTo] = useState(String(legal.minTo));
  const [sent, go] = useOnce(act);
  const bb = view.config.bigBlind;
  const amount = Number(to);
  const valid = inRange(to, legal.minTo, legal.maxTo);
  const clamp = (n: number) => Math.min(legal.maxTo, Math.max(legal.minTo, Math.round(n)));
  const potSized = (share: number) => clamp(hand.currentBet + share * (hand.pot + legal.toCall));

  const passive: Action = { kind: legal.canCheck ? "check" : "call" };
  useKeys((key) => {
    if (key === "f") go({ kind: "fold" });
    else if (key === "c") go(passive);
    else if (key === "r" && legal.canRaise) document.getElementById("raise-to")?.focus();
  });

  const allIn = legal.toCall > 0 && legal.toCall === legal.maxTo - (view.people.find((p) => p.id === view.you)?.bet ?? 0);
  return (
    <form
      className="actions"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) go({ kind: "raise", to: amount });
      }}
    >
      {legal.canRaise && (
        <Amount id="raise-to" label="Raise to" min={legal.minTo} max={legal.maxTo} step={bb} value={to} setValue={setTo}>
          <Presets
            options={[
              ["Min", () => setTo(String(legal.minTo))], ["½ pot", () => setTo(String(potSized(0.5)))],
              ["Pot", () => setTo(String(potSized(1)))], ["Max", () => setTo(String(legal.maxTo))],
            ]}
          />
        </Amount>
      )}
      <div className="moves">
        <button type="button" disabled={sent} onClick={() => go({ kind: "fold" })}>Fold<kbd>F</kbd></button>
        <button type="button" disabled={sent} className={legal.canRaise ? "" : "primary"} onClick={() => go(passive)}>
          {legal.canCheck ? "Check" : !legal.toCall ? "All in" : `${allIn ? "All in" : "Call"} ${chips(legal.toCall)}`}<kbd>C</kbd>
        </button>
        {legal.canRaise && (
          <button className="primary" disabled={sent || !valid}>
            {amount === legal.maxTo ? "All in" : hand.currentBet ? "Raise to" : "Bet"} {valid ? chips(amount) : "–"}<kbd>R</kbd>
          </button>
        )}
      </div>
    </form>
  );
}
