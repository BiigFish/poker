/** Which sounds a change at the table makes for this player, and how the end of a hand is announced. */
import type { GameEvent } from "../shared/people.ts";
import type { AnyView, BlackjackView, RouletteView, View } from "../shared/protocol.ts";
import type { GameSound } from "./sound.ts";

/** A sound, and how many seconds to wait before it. */
export type Cue = [sound: GameSound, after: number];

/** The other games borrow poker's sounds. Everything else is named after its own. */
const BORROWED = { flip: "reveal", hit: "board", stand: "check", bet: "call", insure: "call", double: "raise", split: "raise", bust: "fold", ready: "check" } as const;

export function cuesFor(view: AnyView, before: AnyView | null, events: GameEvent[]): Cue[] {
  const cues: Cue[] = [];
  const has = (...kinds: GameEvent["k"][]) => events.some((e) => kinds.includes(e.k));
  for (const e of events) {
    if (e.k === "turn" || e.k === "bets" || e.k === "win") continue;
    if (e.k === "board") cues.push([view.game === "poker" && view.hand?.board.length === 3 ? "flop" : "board", 0]);
    else cues.push([e.k in BORROWED ? BORROWED[e.k as keyof typeof BORROWED] : (e.k as GameSound), 0]);
  }

  const asked = events.some((e) => e.k === "turn" && e.id === view.you)
    || (view.game === "roulette" && has("bets") && view.options !== null)
    || (view.game === "blackjack" && ((has("bets") && view.options.bet !== null)
      || (view.options.insure !== null && !(before?.game === "blackjack" && before.options.insure !== null))));
  // Clear of the cards that land at the same moment.
  if (asked) cues.push(["turn", has("deal", "board") ? 0.5 : 0.15]);

  if (view.game === "poker") {
    if (has("win")) {
      const { showdown, winners } = view.hand!.result!;
      if (showdown) cues.push(["reveal", 0]);
      const me = view.people.find((p) => p.id === view.you);
      cues.push([winners.some((w) => w.id === view.you) ? "win" : me?.inHand && !me.folded ? "lose" : "over", showdown ? 0.6 : 0.15]);
    } else if (!has("show") && turnedUp(view, before)) cues.push(["show", 0]);
  } else if (has("collect")) {
    if (view.game === "roulette") cues.push(["land", 0]);
    const won = view.people.find((p) => p.id === view.you)?.won ?? 0;
    cues.push([won > 0 ? "win" : won < 0 ? "lose" : "over", has("flip") || view.game === "roulette" ? 0.6 : 0.15]);
  }
  return cues;
}

/** Everyone is all-in, so hands that were face down are now face up. */
const turnedUp = (view: View, before: AnyView | null) =>
  before?.game === "poker" && before.handNo === view.handNo
  && view.people.some((p) => p.id !== view.you && p.cards.some(Boolean) && before.people.find((x) => x.id === p.id)?.cards.includes(null));

export interface Headline { title: string; detail: string | null; mine: boolean }

const chips = (n: number) => n.toLocaleString("en-US");

/** Who won, for everyone at the table. */
export function pokerHeadline(view: View): Headline | null {
  const result = view.hand?.result;
  if (!result) return null;
  const { winners, showdown, hands } = result;
  const name = (id: string) => (id === view.you ? "You" : view.people.find((p) => p.id === id)?.name ?? "Someone");
  const [first] = winners;
  const labels = new Set(winners.map((w) => hands[w.id]?.label));
  return {
    title: winners.length === 1 ? `${name(first!.id)} ${first!.id === view.you ? "win" : "wins"} ${chips(first!.amount)}`
      : winners.map((w) => `${name(w.id)} +${chips(w.amount)}`).join(", "),
    // Side pots can be won with different hands; those are named at each seat.
    detail: !showdown ? "Everyone else folded" : labels.size === 1 ? [...labels][0] ?? null : null,
    mine: winners.some((w) => w.id === view.you),
  };
}

/** Your own result, or for those not in the round, who beat the house. */
export function houseHeadline(view: BlackjackView | RouletteView): Headline | null {
  if (view.round?.phase !== "done") return null;
  const won = view.people.find((p) => p.id === view.you)?.won ?? null;
  if (won !== null) {
    return { title: won > 0 ? `You win ${chips(won)}` : won < 0 ? `You lose ${chips(-won)}` : "You break even", detail: null, mine: won > 0 };
  }
  const people: { name: string; won: number | null }[] = view.people;
  const winners = people.filter((p) => (p.won ?? 0) > 0);
  const title = winners.map((p) => `${p.name} +${chips(p.won!)}`).join(", ")
    || (people.some((p) => (p.won ?? 0) < 0) ? "House wins" : "Nobody wins");
  return { title, detail: null, mine: false };
}
