/**
 * Blackjack against the house. Like engine.ts: pure state + functions, and all
 * waiting is `table.timer`. Every round uses freshly shuffled decks.
 */
import type { Card } from "./cards.ts";
import { effectiveHost, find, freeSeat, newMember, RuleError, whole, type Ctx, type Member } from "./people.ts";

export const MAX_SEATS = 7;
export const DECKS = 6;
export const NEXT_PAUSE = 1500;
export const DEAL_PAUSE = 1600;
export const DEALER_PAUSE = 1000;
export const RESULT_PAUSE = 6000;

export interface Config {
  minBet: number;
  maxBet: number;
  startingChips: number;
  turnSeconds: number;
  betSeconds: number;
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

export interface Player extends Member {
  /** This round's bet while betting is open. Once dealt, bets belong to the hands. */
  bet: number;
  /** Offered again as the starting amount next round. */
  lastBet: number;
  /** Empty unless dealt into this round. */
  hands: PlayHand[];
  /** null = not decided yet. */
  insurance: number | null;
  /** Chips up or down on the finished round, insurance included. */
  won: number | null;
  lastAction: string | null;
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

export interface Table {
  game: "blackjack";
  code: string;
  config: Config;
  hostId: string | null;
  people: Player[];
  running: boolean;
  handNo: number;
  round: Round | null;
  timer: { kind: "next" | "bets" | "deal" | "insurance" | "turn" | "dealer"; at: number } | null;
  /** Bumped at every new decision, so a late click can't act on a later one. */
  seq: number;
}

export type Move =
  | { kind: "bet" | "insure"; amount: number }
  | { kind: "hit" | "stand" | "double" | "split" };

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
    handNo: 0, round: null, timer: null, seq: 0,
  };
}

export function addPerson(t: Table, id: string, token: string, name: string): Player {
  const p: Player = { ...newMember(id, token, name), bet: 0, lastBet: 0, hands: [], insurance: null, won: null, lastAction: null };
  t.people.push(p);
  t.hostId ??= id;
  return p;
}

export function sit(t: Table, p: Player, ctx: Ctx): boolean {
  if (p.seat !== null) {
    p.standing = false;
    return true;
  }
  const seat = freeSeat(t.people, MAX_SEATS);
  if (seat === undefined) return false;
  p.seat = seat;
  p.away = false;
  p.timeouts = 0;
  if (p.bought === 0) p.chips = p.bought = t.config.startingChips;
  ctx.events.push({ k: "join", id: p.id });
  scheduleNext(t, ctx);
  return true;
}

/** Bets stay on the table once cards are out, so a player who leaves mid-round still finishes it. */
export function stand(t: Table, p: Player, ctx: Ctx) {
  if (p.seat === null) return;
  if (p.hands.length) p.standing = true;
  else {
    takeBack(p);
    p.seat = null;
    checkBets(t, ctx);
  }
}

/** Stand on everything and decline insurance, so nobody waits for someone who has gone. */
function standAll(t: Table, p: Player, ctx: Ctx) {
  for (const h of p.hands) h.done = true;
  p.insurance ??= 0;
  if (t.round?.phase === "insurance") checkInsurance(t, ctx);
  else if (t.round?.turn === p.id) nextTurn(t, ctx);
}

/** Their connection closed. Someone who was already leaving isn't coming back to finish; anyone else might be. */
export function dropped(t: Table, p: Player, ctx: Ctx) {
  p.connected = false;
  if (p.standing) standAll(t, p, ctx);
}

export function remove(t: Table, p: Player, ctx: Ctx) {
  p.connected = false;
  if (p.hands.length) {
    p.removed = true;
    standAll(t, p, ctx);
  } else {
    t.people = t.people.filter((x) => x !== p);
    checkBets(t, ctx);
  }
  if (t.hostId === p.id) t.hostId = effectiveHost({ people: t.people.filter((x) => x !== p), hostId: null });
}

export function canRebuy(t: Table, p: Player): boolean {
  const playing = p.bet > 0 || (p.hands.length > 0 && t.round?.phase !== "done");
  return p.seat !== null && !playing && p.chips < t.config.minBet;
}

export function rebuy(t: Table, p: Player, ctx: Ctx) {
  if (p.seat === null) throw new RuleError("Take a seat first.");
  if (!canRebuy(t, p)) throw new RuleError("You can buy back in once you can't afford the minimum bet.");
  p.chips += t.config.startingChips;
  p.bought += t.config.startingChips;
  p.rebuys = (p.rebuys ?? 0) + 1;
  scheduleNext(t, ctx);
}

export function setAway(t: Table, p: Player, away: boolean, ctx: Ctx) {
  p.away = away ? "manual" : false;
  p.timeouts = 0;
  if (away) {
    takeBack(p);
    checkBets(t, ctx);
  } else scheduleNext(t, ctx);
}

export function setRunning(t: Table, running: boolean, ctx: Ctx) {
  if (running && !canDeal({ ...t, running })) throw new RuleError("You need at least one player who can afford the minimum bet.");
  t.running = running;
  if (!running && t.round?.phase === "bets") closeBets(t);
  scheduleNext(t, ctx);
}

export function configure(t: Table, c: Config, ctx: Ctx) {
  if (!whole(c.minBet, 1, 1_000_000) || !whole(c.maxBet, c.minBet, 1_000_000))
    throw new RuleError("The maximum bet must be at least the minimum bet.");
  if (!whole(c.startingChips, c.minBet, 100_000_000)) throw new RuleError("Starting chips must cover the minimum bet.");
  if (!whole(c.turnSeconds, 5, 300) || !whole(c.betSeconds, 5, 300)) throw new RuleError("Timers must be 5 to 300 seconds.");
  if (t.round && t.round.phase !== "done") throw new RuleError("Settings can change between rounds. Pause the game first.");
  t.config = { minBet: c.minBet, maxBet: c.maxBet, startingChips: c.startingChips, turnSeconds: c.turnSeconds, betSeconds: c.betSeconds };
  // Nobody has played yet, so stacks can simply follow the setting.
  if (t.handNo === 0) for (const p of t.people) if (p.bought) p.chips = p.bought = c.startingChips;
  // A lower minimum can bring players back who were stuck without enough chips.
  scheduleNext(t, ctx);
}

// ---------------------------------------------------------------- betting

const eligible = (t: Table) =>
  t.people.filter((p) => p.seat !== null && p.chips + p.bet >= t.config.minBet && !p.away && !p.standing && !p.removed);
/** Someone has to be here, or an open table would keep the server busy for nothing. */
const canDeal = (t: Table) => t.running && eligible(t).some((p) => p.connected);
/** Everyone dealt in, in playing order. */
const dealtIn = (t: Table) => t.people.filter((p) => p.hands.length).sort((a, b) => a.seat! - b.seat!);

/** Start counting down to the next round, if there can be one. Safe to call at any time. */
export function scheduleNext(t: Table, ctx: Ctx) {
  if (!t.round && !t.timer && canDeal(t)) t.timer = { kind: "next", at: ctx.now + NEXT_PAUSE };
}

function takeBack(p: Player) {
  p.chips += p.bet;
  p.bet = 0;
}

function closeBets(t: Table) {
  for (const p of t.people) takeBack(p);
  t.round = null;
  t.timer = null;
}

function clearRound(t: Table) {
  t.round = null;
  t.people = t.people.filter((p) => !p.removed);
  for (const p of t.people) {
    if (p.standing) p.seat = null;
    Object.assign(p, { standing: false, bet: 0, hands: [], insurance: null, won: null, lastAction: null });
  }
}

function openBets(t: Table, ctx: Ctx) {
  t.round = { phase: "bets", shoe: [], dealer: [], holeUp: false, turn: null, hand: 0 };
  t.seq++;
  t.timer = { kind: "bets", at: ctx.now + t.config.betSeconds * 1000 };
  ctx.events.push({ k: "bets" });
}

/** Deal early once nobody is left to wait for, or call the round off if nobody can play. */
function checkBets(t: Table, ctx: Ctx) {
  if (t.round?.phase !== "bets") return;
  const players = eligible(t);
  if (!players.length) closeBets(t);
  else if (players.every((p) => p.bet > 0)) deal(t, ctx);
}

/** Time is up: whoever hasn't bet sits this one out. */
function betsDue(t: Table, ctx: Ctx) {
  for (const p of eligible(t)) {
    if (p.bet > 0) continue;
    p.timeouts++;
    // One miss while disconnected, or two in a row while here, and we stop waiting for them.
    if (!p.connected || p.timeouts >= 2) p.away = "timeout";
  }
  if (t.people.some((p) => p.bet > 0)) return deal(t, ctx);
  closeBets(t);
  scheduleNext(t, ctx);
}

// ---------------------------------------------------------------- playing a round

const newHand = (cards: Card[], bet: number): PlayHand => ({ cards, bet, done: total(cards).value >= 21, outcome: null });

function deal(t: Table, ctx: Ctx) {
  const r = t.round!;
  r.phase = "deal";
  t.seq++;
  r.shoe = ctx.shuffle();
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
  ctx.events.push({ k: "collect" });
  for (const p of dealtIn(t)) {
    const insurance = p.insurance ?? 0;
    let back = isNatural(r.dealer) ? insurance * 3 : 0;
    let staked = insurance;
    for (const h of p.hands) {
      h.done = true;
      h.outcome = outcomeOf(h, p.hands.length > 1, r.dealer);
      back += payout(h.outcome, h.bet);
      staked += h.bet;
    }
    p.chips += back;
    p.won = back - staked;
    if (p.won > 0) ctx.events.push({ k: "win", id: p.id, amount: p.won });
  }
  r.turn = null;
  r.phase = "done";
  t.seq++;
  t.timer = { kind: "next", at: ctx.now + RESULT_PAUSE };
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
  if (r?.phase === "bets" && eligible(t).includes(p)) {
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
    takeBack(p);
    p.chips -= m.amount;
    p.bet = m.amount;
    p.timeouts = 0;
    ctx.events.push({ k: "bet", id: p.id });
    return checkBets(t, ctx);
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
  if (!t.timer || t.timer.at > ctx.now) return false;
  const { kind } = t.timer;
  t.timer = null;
  if (kind === "next") {
    clearRound(t);
    if (canDeal(t)) openBets(t, ctx);
  } else if (kind === "bets") betsDue(t, ctx);
  else if (kind === "deal") offerInsurance(t, ctx);
  else if (kind === "insurance") {
    for (const p of dealtIn(t)) p.insurance ??= 0;
    checkInsurance(t, ctx);
  } else if (kind === "dealer") dealerStep(t, ctx);
  else {
    const p = find(t, t.round!.turn)!;
    const strikes = p.timeouts + 1;
    act(t, p, { kind: "stand" }, ctx);
    p.timeouts = strikes;
    if (!p.connected || strikes >= 2) p.away = "timeout";
  }
  return true;
}
