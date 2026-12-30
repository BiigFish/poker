/**
 * Blackjack against the house. Like engine.ts: pure state + functions, and all
 * waiting is `table.timer`. Every round uses freshly shuffled decks. Betting and
 * everything around the table is in house.ts.
 */
import type { Card } from "./cards.ts";
import { houseGame, type HouseConfig, type HousePlayer, type HouseTable } from "./house.ts";
import { enter, find, missed, newMember, RuleError, takeDue, validTimer, whole, type CardCtx as Ctx, type Past } from "./people.ts";

export { RESULT_PAUSE } from "./house.ts";

export const MAX_SEATS = 7;
export const DECKS = 6;
export const DEAL_PAUSE = 1600;
export const DEALER_PAUSE = 1000;

export interface Config extends HouseConfig {
  turnSeconds: number;
}

export const DEFAULT_CONFIG: Config = { minBet: 10, maxBet: 500, startingChips: 1000, turnSeconds: 30, betSeconds: 15 };

export type Outcome = "blackjack" | "win" | "push" | "lose" | "bust";

export interface PlayHand {
  cards: Card[];
  bet: number;
  /** No more decisions: stood, bust, 21, doubled, or a split ace. */
  done: boolean;
  outcome: Outcome | null;
}

/** `bet` is this round's while betting is open. Once dealt, bets belong to the hands, and `won` includes insurance. */
export interface Player extends HousePlayer {
  /** Offered again as the starting amount next round. */
  lastBet: number;
  /** Empty unless dealt into this round. */
  hands: PlayHand[];
  /** null = not decided yet. */
  insurance: number | null;
}

export interface Round {
  phase: "bets" | "deal" | "insurance" | "play" | "dealer" | "done";
  shoe: Card[];
  /** The second card stays secret until `holeUp`. */
  dealer: Card[];
  holeUp: boolean;
  turn: string | null;
  /** Which of that player's hands is being played. */
  hand: number;
}

export interface PastRound extends Past {
  dealer: Card[];
}

export interface Table extends HouseTable<Player> {
  game: "blackjack";
  config: Config;
  round: Round | null;
  history: PastRound[];
  timer: { kind: "next" | "bets" | "deal" | "insurance" | "turn" | "dealer"; at: number } | null;
}

export type Move =
  | { kind: "bet" | "insure"; amount: number }
  | { kind: "hit" | "stand" | "double" | "split" };
export const MOVES: readonly Move["kind"][] = ["bet", "insure", "hit", "stand", "double", "split"];

// ---------------------------------------------------------------- cards

/** Best total. `soft` means an ace is counting as 11. */
export function total(cards: Card[]): { value: number; soft: boolean } {
  const hard = cards.reduce((sum, c) => sum + (c[0] === "A" ? 1 : "TJQK".includes(c[0]!) ? 10 : Number(c[0])), 0);
  const soft = hard <= 11 && cards.some((c) => c[0] === "A");
  return { value: soft ? hard + 10 : hard, soft };
}

const isNatural = (cards: Card[]) => cards.length === 2 && total(cards).value === 21;
/** The dealer draws to 16, and on a soft 17. */
const dealerDraws = (cards: Card[]) => {
  const { value, soft } = total(cards);
  return value < 17 || (value === 17 && soft);
};
/** The dealer only draws if a hand is still waiting on the result: not bust, and not already a blackjack. */
export const dealerWillDraw = (dealer: Card[], players: { hands: { cards: Card[] }[] }[]) =>
  dealerDraws(dealer) && players.some((p) => p.hands.some((h) => total(h.cards).value <= 21 && !(p.hands.length === 1 && isNatural(h.cards))));

// ---------------------------------------------------------------- people

export function newTable(code: string): Table {
  return {
    game: "blackjack", code, config: { ...DEFAULT_CONFIG }, hostId: null, people: [], running: false,
    handNo: 0, history: [], round: null, timer: null, seq: 0,
  };
}

export function addPerson(t: Table, id: string, token: string, name: string): Player {
  const p: Player = { ...newMember(id, token, name), bet: 0, lastBet: 0, hands: [], insurance: null, won: null, lastAction: null };
  enter(t, p);
  return p;
}

const house = houseGame<Player, Ctx>({
  seats: MAX_SEATS,
  newRound: (): Round & { phase: "bets" } => ({ phase: "bets", shoe: [], dealer: [], holeUp: false, turn: null, hand: 0 }),
  noBet: () => ({ hands: [], insurance: null }),
  play: deal,
  finished: (p) => p.bet > 0,
  covered: (_, p) => p.bet > 0,
  inRound: (_, p) => p.hands.length > 0,
  atStake,
  outcome: (t) => ({ dealer: [...(t as Table).round!.dealer] }),
  giveUp: standAll,
});
export const { sit, stand, dropped, remove, canRebuy, rebuy, setAway, setRunning, scheduleNext } = house;

export function configure(t: Table, c: Config, ctx: Ctx) {
  if (!validTimer(c.turnSeconds)) throw new RuleError("Timers must be 5 to 300 seconds.");
  house.configure(t, c, ctx);
}

/** Stand on everything and decline insurance, so nobody waits for someone who has gone. */
function standAll(t: Table, p: Player, ctx: Ctx) {
  for (const h of p.hands) h.done = true;
  p.insurance ??= 0;
  if (t.round?.phase === "insurance") checkInsurance(t, ctx);
  else if (t.round?.turn === p.id) nextTurn(t, ctx);
}

// ---------------------------------------------------------------- playing a round

/** Everyone dealt in, in playing order. */
const dealtIn = (t: Table) => t.people.filter((p) => p.hands.length).sort((a, b) => a.seat! - b.seat!);

const newHand = (cards: Card[], bet: number): PlayHand => ({ cards, bet, done: total(cards).value >= 21, outcome: null });

function deal(t: Table, ctx: Ctx) {
  const r = t.round!;
  r.phase = "deal";
  t.seq++;
  r.shoe = ctx.shuffle(DECKS);
  t.handNo++;
  const players = t.people.filter((p) => p.bet > 0).sort((a, b) => a.seat! - b.seat!);
  const first = players.map(() => r.shoe.pop()!);
  r.dealer.push(r.shoe.pop()!);
  players.forEach((p, i) => {
    p.hands = [newHand([first[i]!, r.shoe.pop()!], p.bet)];
    p.lastBet = p.bet;
    p.bet = 0;
    p.lastAction = null;
  });
  r.dealer.push(r.shoe.pop()!);
  t.timer = { kind: "deal", at: ctx.now + DEAL_PAUSE };
  ctx.events.push({ k: "deal" });
}

/** The most this player may insure: half the bet. */
const insurable = (p: Player) => Math.min(Math.floor((p.hands[0]?.bet ?? 0) / 2), p.chips);

function offerInsurance(t: Table, ctx: Ctx) {
  const r = t.round!;
  if (r.dealer[0]![0] !== "A") return peek(t, ctx);
  for (const p of dealtIn(t)) if (p.removed || insurable(p) < 1) p.insurance = 0;
  r.phase = "insurance";
  t.seq++;
  t.timer = { kind: "insurance", at: ctx.now + t.config.turnSeconds * 1000 };
  checkInsurance(t, ctx);
}

function checkInsurance(t: Table, ctx: Ctx) {
  if (dealtIn(t).every((p) => p.insurance !== null)) peek(t, ctx);
}

/** The dealer checks for blackjack before anyone plays, so nobody can lose more than their bet to it. */
function peek(t: Table, ctx: Ctx) {
  const r = t.round!;
  if (isNatural(r.dealer)) {
    r.holeUp = true;
    ctx.events.push({ k: "flip" });
    return settle(t, ctx);
  }
  r.phase = "play";
  nextTurn(t, ctx);
}

function nextTurn(t: Table, ctx: Ctx) {
  const r = t.round!;
  const before = r.turn;
  const next = dealtIn(t).find((p) => p.hands.some((h) => !h.done));
  t.seq++;
  if (next) {
    r.turn = next.id;
    r.hand = next.hands.findIndex((h) => !h.done);
    t.timer = { kind: "turn", at: ctx.now + t.config.turnSeconds * 1000 };
    if (before !== next.id) ctx.events.push({ k: "turn", id: next.id });
    return;
  }
  r.turn = null;
  r.phase = "dealer";
  r.holeUp = true;
  t.timer = { kind: "dealer", at: ctx.now + DEALER_PAUSE };
  ctx.events.push({ k: "flip" });
}

function dealerStep(t: Table, ctx: Ctx) {
  const r = t.round!;
  if (!dealerWillDraw(r.dealer, dealtIn(t))) return settle(t, ctx);
  r.dealer.push(r.shoe.pop()!);
  t.timer = { kind: "dealer", at: ctx.now + DEALER_PAUSE };
  ctx.events.push({ k: "board" });
}

function outcomeOf(h: PlayHand, split: boolean, dealer: Card[]): Outcome {
  const mine = total(h.cards).value;
  const theirs = total(dealer).value;
  if (mine > 21) return "bust";
  // 21 after a split is only 21.
  const natural = !split && isNatural(h.cards);
  if (isNatural(dealer)) return natural ? "push" : "lose";
  if (natural) return "blackjack";
  return theirs > 21 || mine > theirs ? "win" : mine === theirs ? "push" : "lose";
}

/** What comes back to the player, their own bet included. Half chips round up. */
const payout = (outcome: Outcome, bet: number) =>
  outcome === "blackjack" ? bet + Math.ceil((bet * 3) / 2) : outcome === "win" ? bet * 2 : outcome === "push" ? bet : 0;

function settle(t: Table, ctx: Ctx) {
  const r = t.round!;
  r.turn = null;
  house.settle(t, dealtIn(t), (p) => {
    let back = isNatural(r.dealer) ? (p.insurance ?? 0) * 3 : 0;
    for (const h of p.hands) {
      h.done = true;
      h.outcome = outcomeOf(h, p.hands.length > 1, r.dealer);
      back += payout(h.outcome, h.bet);
    }
    return back;
  }, ctx);
}

/** Chips out of the player's stack that haven't been settled yet. */
export function atStake(t: Table, p: Player): number {
  if (t.round?.phase === "done") return 0;
  return p.bet + (p.insurance ?? 0) + p.hands.reduce((sum, h) => sum + h.bet, 0);
}

// ---------------------------------------------------------------- decisions

export interface Options {
  /** You may place or change a bet. */
  bet: { min: number; max: number; suggested: number } | null;
  /** The most you may insure, while that is being offered. */
  insure: number | null;
  /** Moves open to you now. Empty when it isn't your turn. */
  moves: ("hit" | "stand" | "double" | "split")[];
}

export function options(t: Table, p: Player): Options {
  const r = t.round;
  const none: Options = { bet: null, insure: null, moves: [] };
  if (r?.phase === "bets" && house.eligible(t).includes(p)) {
    const { minBet: min, maxBet } = t.config;
    const max = Math.min(maxBet, p.chips + p.bet);
    return { ...none, bet: { min, max, suggested: Math.min(max, Math.max(min, p.bet || p.lastBet)) } };
  }
  if (r?.phase === "insurance" && p.hands.length && p.insurance === null) return { ...none, insure: insurable(p) };
  if (r?.phase !== "play" || r.turn !== p.id) return none;
  const h = p.hands[r.hand]!;
  const [a, b] = h.cards;
  const affordable = h.cards.length === 2 && p.chips >= h.bet;
  const moves: Options["moves"] = ["hit", "stand"];
  if (affordable) moves.push("double");
  if (affordable && p.hands.length === 1 && a![0] === b![0]) moves.push("split");
  return { ...none, moves };
}

export function act(t: Table, p: Player, m: Move, ctx: Ctx) {
  const can = options(t, p);
  const r = t.round;
  if (m.kind === "bet") {
    if (!can.bet) throw new RuleError("Betting isn't open.");
    if (!whole(m.amount, can.bet.min, can.bet.max)) throw new RuleError(`Bet between ${can.bet.min} and ${can.bet.max}.`);
    house.takeBack(p);
    p.chips -= m.amount;
    p.bet = m.amount;
    p.timeouts = 0;
    ctx.events.push({ k: "bet", id: p.id });
    return house.checkBets(t, ctx);
  }
  if (m.kind === "insure") {
    if (can.insure === null) throw new RuleError("Insurance isn't open.");
    if (!whole(m.amount, 0, can.insure)) throw new RuleError(`Insure up to ${can.insure}.`);
    p.chips -= m.amount;
    p.insurance = m.amount;
    p.lastAction = m.amount ? "Insured" : "No insurance";
    if (m.amount) ctx.events.push({ k: "insure", id: p.id });
    return checkInsurance(t, ctx);
  }
  if (!r || !can.moves.length) throw new RuleError("It isn't your turn.");
  if (!can.moves.includes(m.kind)) throw new RuleError(`You can't ${m.kind} here.`);
  const h = p.hands[r.hand]!;
  p.timeouts = 0;
  let event: "hit" | "stand" | "double" | "split" | "bust" = m.kind;
  if (m.kind === "stand") h.done = true;
  else if (m.kind === "split") {
    p.chips -= h.bet;
    p.hands = h.cards.map((c) => newHand([c, r.shoe.pop()!], h.bet));
    // Split aces get one card each.
    if (h.cards[0]![0] === "A") for (const x of p.hands) x.done = true;
  } else {
    if (m.kind === "double") {
      p.chips -= h.bet;
      h.bet *= 2;
    }
    h.cards.push(r.shoe.pop()!);
    const { value } = total(h.cards);
    h.done = m.kind === "double" || value >= 21;
    if (value > 21) event = "bust";
  }
  p.lastAction = { hit: "Hit", stand: "Stand", double: "Double", split: "Split" }[m.kind];
  ctx.events.push({ k: event, id: p.id });
  nextTurn(t, ctx);
}

/** Run whatever the timer was waiting for. Returns false if nothing is due yet. */
export function tick(t: Table, ctx: Ctx): boolean {
  const kind = takeDue(t, ctx.now);
  if (!kind) return false;
  if (kind === "next" || kind === "bets") house.step(t, kind, ctx);
  else if (kind === "deal") offerInsurance(t, ctx);
  else if (kind === "insurance") {
    for (const p of dealtIn(t)) p.insurance ??= 0;
    checkInsurance(t, ctx);
  } else if (kind === "dealer") dealerStep(t, ctx);
  else {
    const p = find(t, t.round!.turn)!;
    const strikes = p.timeouts + 1;
    act(t, p, { kind: "stand" }, ctx);
    missed(p, strikes);
  }
  return true;
}
