/**
 * No-Limit Hold'em cash table. Pure state + functions: no network, storage or
 * wall clock, so every rule here can be tested directly. All waiting is
 * expressed as `table.timer`; the host environment calls `tick` when it is due.
 */
import { evaluate, type Card } from "./cards.ts";

export const MAX_SEATS = 10;
export const STREET_PAUSE = 800;
export const RUNOUT_PAUSE = 1600;
export const FOLD_WIN_PAUSE = 5000;
export const SHOWDOWN_PAUSE = 7500;

export interface Config {
  smallBlind: number;
  bigBlind: number;
  startingChips: number;
  turnSeconds: number;
}

export const DEFAULT_CONFIG: Config = { smallBlind: 5, bigBlind: 10, startingChips: 1000, turnSeconds: 30 };

export interface Person {
  id: string;
  /** Secret that proves a returning browser owns this seat. Never sent to anyone. */
  token: string;
  name: string;
  /** Played by the server. See bots.ts. */
  bot?: boolean;
  /** null = spectating. Chips survive standing up, so sitting back down can't reset a stack. */
  seat: number | null;
  chips: number;
  bought: number;
  connected: boolean;
  away: false | "manual" | "timeout";
  timeouts: number;
  /** Leaves the seat / the table once the current hand is over. */
  standing: boolean;
  removed: boolean;
  // Current hand
  cards: Card[];
  inHand: boolean;
  folded: boolean;
  allIn: boolean;
  bet: number;
  committed: number;
  acted: boolean;
  lastAction: string | null;
  /** Turned face up, by choice or to claim a pot at showdown. */
  shown: boolean;
  /** Chose to keep the hand secret. */
  mucked: boolean;
}

export interface Result {
  showdown: boolean;
  winners: { id: string; amount: number }[];
  hands: Record<string, { label: string; best: Card[] }>;
}

export interface Hand {
  deck: Card[];
  board: Card[];
  turn: string | null;
  currentBet: number;
  minRaise: number;
  /** Everyone is all-in: cards go face up while the board runs out. */
  reveal: boolean;
  result: Result | null;
}

export interface Table {
  code: string;
  config: Config;
  hostId: string | null;
  people: Person[];
  running: boolean;
  handNo: number;
  button: number;
  hand: Hand | null;
  timer: { kind: "turn" | "street" | "next"; at: number } | null;
  /** Bumped whenever the turn changes, so a late click can't act on a later turn. */
  seq: number;
}

export type GameEvent =
  | { k: "deal" | "board" | "collect" }
  | { k: "fold" | "check" | "call" | "raise" | "allin" | "join" | "turn" | "show" | "muck"; id: string }
  | { k: "win"; id: string; amount: number };

export interface Ctx {
  now: number;
  shuffle: () => Card[];
  events: GameEvent[];
}

export type Action = { kind: "fold" | "check" | "call" } | { kind: "raise"; to: number };

export class RuleError extends Error {}

// ---------------------------------------------------------------- people

export function newTable(code: string): Table {
  return {
    code, config: { ...DEFAULT_CONFIG }, hostId: null, people: [], running: false,
    handNo: 0, button: -1, hand: null, timer: null, seq: 0,
  };
}

export function addPerson(t: Table, id: string, token: string, name: string): Person {
  const p: Person = {
    id, token, name, seat: null, chips: 0, bought: 0, connected: true, away: false, timeouts: 0,
    standing: false, removed: false, cards: [], inHand: false, folded: false, allIn: false,
    bet: 0, committed: 0, acted: false, lastAction: null, shown: false, mucked: false,
  };
  t.people.push(p);
  t.hostId ??= id;
  return p;
}

export const find = (t: Table, id: string | null) => t.people.find((p) => p.id === id);

/** The creator, or whoever has been here longest while the creator is offline. */
export function effectiveHost(t: Table): string | null {
  if (find(t, t.hostId)?.connected) return t.hostId;
  const here = t.people.filter((p) => p.connected && !p.removed && !p.bot);
  return (here.find((p) => p.seat !== null) ?? here[0])?.id ?? t.hostId;
}

export function sit(t: Table, p: Person, ctx: Ctx): boolean {
  if (p.seat !== null) {
    p.standing = false;
    return true;
  }
  const taken = new Set(t.people.map((x) => x.seat));
  const seat = Array.from({ length: MAX_SEATS }, (_, i) => i).find((i) => !taken.has(i));
  if (seat === undefined) return false;
  p.seat = seat;
  p.away = false;
  p.timeouts = 0;
  if (p.bought === 0) p.chips = p.bought = t.config.startingChips;
  ctx.events.push({ k: "join", id: p.id });
  scheduleNext(t, ctx);
  return true;
}

export function stand(t: Table, p: Person, ctx: Ctx) {
  if (p.seat === null) return;
  if (p.inHand) {
    p.standing = true;
    // An all-in player still has a claim on the pot; everyone else gives up the hand.
    if (!p.allIn) foldOutOfTurn(t, p, ctx);
  } else p.seat = null;
}

export function remove(t: Table, p: Person, ctx: Ctx) {
  p.connected = false;
  if (p.inHand) {
    p.removed = true;
    stand(t, p, ctx);
  } else t.people = t.people.filter((x) => x !== p);
  if (t.hostId === p.id) t.hostId = effectiveHost({ ...t, people: t.people.filter((x) => x !== p), hostId: null });
}

export function rebuy(t: Table, p: Person, ctx: Ctx) {
  if (p.seat === null) throw new RuleError("Take a seat first.");
  if (p.chips > 0 || (p.inHand && !t.hand?.result)) throw new RuleError("You can rebuy once you're out of chips.");
  p.chips = t.config.startingChips;
  p.bought += t.config.startingChips;
  scheduleNext(t, ctx);
}

export function setAway(t: Table, p: Person, away: boolean, ctx: Ctx) {
  p.away = away ? "manual" : false;
  p.timeouts = 0;
  if (!away) scheduleNext(t, ctx);
}

export function setRunning(t: Table, running: boolean, ctx: Ctx) {
  if (running && eligible(t).length < 2) throw new RuleError("You need at least two players with chips.");
  t.running = running;
  scheduleNext(t, ctx);
}

export function configure(t: Table, c: Config) {
  const whole = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;
  if (!whole(c.smallBlind, 1, 1_000_000) || !whole(c.bigBlind, c.smallBlind, 1_000_000))
    throw new RuleError("The big blind must be at least the small blind.");
  if (!whole(c.startingChips, c.bigBlind * 2, 100_000_000)) throw new RuleError("Starting chips must cover at least two big blinds.");
  if (!whole(c.turnSeconds, 5, 300)) throw new RuleError("The turn timer must be 5 to 300 seconds.");
  if (t.hand && !t.hand.result) throw new RuleError("Settings can change between hands. Pause the game first.");
  t.config = { smallBlind: c.smallBlind, bigBlind: c.bigBlind, startingChips: c.startingChips, turnSeconds: c.turnSeconds };
  // Nobody has played yet, so stacks can simply follow the setting.
  if (t.handNo === 0) for (const p of t.people) if (p.bought) p.chips = p.bought = c.startingChips;
}

// ---------------------------------------------------------------- hand flow

const eligible = (t: Table) =>
  t.people.filter((p) => p.seat !== null && p.chips > 0 && !p.away && !p.standing && !p.removed);
const live = (t: Table) => t.people.filter((p) => p.inHand && !p.folded);

/** Players in seat order, starting with the seat after `seat`. */
function after(people: Person[], seat: number): Person[] {
  const distance = (p: Person) => (p.seat! - seat - 1 + MAX_SEATS * 2) % MAX_SEATS;
  return [...people].sort((a, b) => distance(a) - distance(b));
}

/**
 * Bots only play while a person is in the game. Otherwise a tab left open
 * overnight would keep them, and the server, busy for nothing.
 */
const canDeal = (t: Table) => {
  const players = eligible(t);
  return t.running && players.length >= 2 && players.some((p) => p.connected && !p.bot);
};

/** Start counting down to the next hand, if there can be one. Safe to call at any time. */
export function scheduleNext(t: Table, ctx: Ctx) {
  if (!t.hand && !t.timer && canDeal(t)) t.timer = { kind: "next", at: ctx.now + 1500 };
}

function pay(p: Person, amount: number) {
  const paid = Math.min(amount, p.chips);
  p.chips -= paid;
  p.bet += paid;
  p.committed += paid;
  if (p.chips === 0) p.allIn = true;
}

function clearHand(t: Table) {
  t.hand = null;
  t.people = t.people.filter((p) => !p.removed);
  for (const p of t.people) {
    if (p.standing) p.seat = null;
    Object.assign(p, {
      standing: false, cards: [], inHand: false, folded: false, allIn: false,
      bet: 0, committed: 0, acted: false, lastAction: null, shown: false, mucked: false,
    });
  }
}

function startHand(t: Table, ctx: Ctx) {
  const players = eligible(t);
  const order = after(players, t.button);
  const dealer = order[0]!;
  t.button = dealer.seat!;
  t.handNo++;
  const deck = ctx.shuffle();
  const fromLeft = after(players, t.button);
  for (const p of players) p.inHand = true;
  for (let round = 0; round < 2; round++) for (const p of fromLeft) p.cards.push(deck.pop()!);

  // Heads-up, the dealer posts the small blind and acts first before the flop.
  const [sb, bb] = players.length === 2 ? [dealer, fromLeft[0]!] : [fromLeft[0]!, fromLeft[1]!];
  pay(sb, t.config.smallBlind);
  pay(bb, t.config.bigBlind);
  sb.lastAction = "Small blind";
  bb.lastAction = "Big blind";
  t.hand = {
    deck, board: [], turn: null, currentBet: t.config.bigBlind, minRaise: t.config.bigBlind, reveal: false, result: null,
  };
  ctx.events.push({ k: "deal" });
  proceed(t, bb.seat!, ctx);
}

export interface Legal {
  canCheck: boolean;
  toCall: number;
  canRaise: boolean;
  minTo: number;
  maxTo: number;
}

export function legal(t: Table, p: Person): Legal | null {
  const h = t.hand;
  if (!h || h.turn !== p.id) return null;
  const owed = h.currentBet - p.bet;
  const maxTo = p.bet + p.chips;
  return {
    canCheck: owed <= 0,
    toCall: Math.max(0, Math.min(owed, p.chips)),
    // Having already acted, you may only re-raise if you now face at least a full raise.
    canRaise: p.chips > owed && live(t).some((x) => x !== p && !x.allIn) && (!p.acted || owed >= h.minRaise),
    minTo: Math.min(h.currentBet + h.minRaise, maxTo),
    maxTo,
  };
}

export function act(t: Table, p: Person, a: Action, ctx: Ctx) {
  const h = t.hand;
  const can = legal(t, p);
  if (!h || !can) throw new RuleError("It isn't your turn.");
  let event: "fold" | "check" | "call" | "raise" | "allin";
  if (a.kind === "raise") {
    if (!can.canRaise) throw new RuleError("You can't raise here.");
    if (!Number.isInteger(a.to) || a.to < can.minTo || a.to > can.maxTo)
      throw new RuleError(`Raise to between ${can.minTo} and ${can.maxTo}.`);
    const opening = h.currentBet === 0;
    const by = a.to - h.currentBet;
    if (by >= h.minRaise) {
      h.minRaise = by;
      for (const x of t.people) x.acted = false;
    }
    pay(p, a.to - p.bet);
    h.currentBet = a.to;
    p.lastAction = p.allIn ? "All in" : opening ? "Bet" : "Raise";
    event = p.allIn ? "allin" : "raise";
  } else if (a.kind === "call") {
    if (can.canCheck) throw new RuleError("There's nothing to call.");
    pay(p, can.toCall);
    p.lastAction = p.allIn ? "All in" : "Call";
    event = p.allIn ? "allin" : "call";
  } else if (a.kind === "check") {
    if (!can.canCheck) throw new RuleError("You can't check facing a bet.");
    p.lastAction = "Check";
    event = "check";
  } else {
    p.folded = true;
    p.lastAction = "Fold";
    event = "fold";
  }
  p.acted = true;
  p.timeouts = 0;
  h.turn = null;
  ctx.events.push({ k: event, id: p.id });
  proceed(t, p.seat!, ctx);
}

/** Folded hands, beaten hands and uncontested winners may be shown or kept secret. */
export function canShow(t: Table, p: Person): boolean {
  const h = t.hand;
  if (!h || !p.inHand || p.shown || p.mucked) return false;
  return p.folded || (!!h.result && !h.reveal);
}

export function showOrMuck(t: Table, p: Person, show: boolean, ctx: Ctx) {
  if (!canShow(t, p)) return;
  if (show) p.shown = true;
  else p.mucked = true;
  p.lastAction = show ? "Shows" : "Mucks";
  ctx.events.push({ k: show ? "show" : "muck", id: p.id });
}

function foldOutOfTurn(t: Table, p: Person, ctx: Ctx) {
  const h = t.hand;
  if (!h || h.result || p.folded) return;
  p.folded = true;
  p.lastAction = "Fold";
  ctx.events.push({ k: "fold", id: p.id });
  // Between streets the timer is already counting down to the next card.
  const settled = h.turn === null;
  if (h.turn === p.id) h.turn = null;
  if (settled && live(t).length > 1) return;
  proceed(t, p.seat!, ctx);
}

/** Decide what happens after any change: hand over, betting round over, or next player's turn. */
function proceed(t: Table, fromSeat: number, ctx: Ctx) {
  const h = t.hand!;
  const alive = live(t);
  if (alive.length === 1) return winByFold(t, alive[0]!, ctx);

  const able = alive.filter((p) => !p.allIn);
  const owes = (p: Person) => !p.acted || p.bet < h.currentBet;
  const lone = able.length === 1 ? able[0]! : null;
  const nobodyToBetAgainst = lone && alive.every((p) => p === lone || p.bet <= lone.bet);

  if (nobodyToBetAgainst || !able.some(owes)) {
    h.turn = null;
    returnUncalled(t);
    if (able.length <= 1) h.reveal = true;
    t.timer = { kind: "street", at: ctx.now + (h.reveal ? RUNOUT_PAUSE : STREET_PAUSE) };
    return;
  }
  const current = able.find((p) => p.id === h.turn);
  if (current && owes(current)) return;
  const next = after(able.filter(owes), fromSeat)[0]!;
  h.turn = next.id;
  t.seq++;
  t.timer = { kind: "turn", at: ctx.now + t.config.turnSeconds * 1000 };
  ctx.events.push({ k: "turn", id: next.id });
}

/** The part of a bet nobody matched goes straight back. */
function returnUncalled(t: Table) {
  const [top, second] = t.people.filter((p) => p.inHand).sort((a, b) => b.bet - a.bet);
  if (!top || !second || top.folded || top.bet === second.bet) return;
  const excess = top.bet - second.bet;
  top.bet -= excess;
  top.committed -= excess;
  top.chips += excess;
  top.allIn = false;
}

function nextStreet(t: Table, ctx: Ctx) {
  const h = t.hand!;
  if (t.people.some((p) => p.bet > 0)) ctx.events.push({ k: "collect" });
  for (const p of t.people) {
    p.bet = 0;
    p.acted = false;
    if (p.inHand && !p.folded && !p.allIn) p.lastAction = null;
  }
  h.currentBet = 0;
  h.minRaise = t.config.bigBlind;
  if (h.board.length === 5) return showdown(t, ctx);
  h.deck.pop(); // burn
  for (let n = h.board.length === 0 ? 3 : 1; n > 0; n--) h.board.push(h.deck.pop()!);
  ctx.events.push({ k: "board" });
  proceed(t, t.button, ctx);
}

export interface Pot {
  amount: number;
  eligible: Person[];
}

/** Main pot first, then side pots, one per distinct all-in level. */
export function buildPots(people: Person[]): Pot[] {
  const alive = people.filter((p) => p.inHand && !p.folded);
  const levels = [...new Set(alive.map((p) => p.committed))].sort((a, b) => a - b);
  const pots: Pot[] = [];
  let below = 0;
  levels.forEach((level, i) => {
    // Chips a folded player put in above the last level belong to the last pot.
    const cap = i === levels.length - 1 ? Infinity : level;
    const amount = people.reduce((sum, p) => sum + Math.max(0, Math.min(p.committed, cap) - below), 0);
    if (amount > 0) pots.push({ amount, eligible: alive.filter((p) => p.committed >= level) });
    below = level;
  });
  return pots;
}

function finish(t: Table, result: Result, pause: number, ctx: Ctx) {
  const h = t.hand!;
  for (const w of result.winners) {
    find(t, w.id)!.chips += w.amount;
    ctx.events.push({ k: "win", ...w });
  }
  for (const p of t.people) p.bet = p.committed = 0;
  h.turn = null;
  h.result = result;
  t.timer = { kind: "next", at: ctx.now + pause };
}

function winByFold(t: Table, winner: Person, ctx: Ctx) {
  returnUncalled(t);
  const amount = t.people.reduce((sum, p) => sum + p.committed, 0);
  if (t.people.some((p) => p.bet > 0)) ctx.events.push({ k: "collect" });
  finish(t, { showdown: false, winners: [{ id: winner.id, amount }], hands: {} }, FOLD_WIN_PAUSE, ctx);
}

function showdown(t: Table, ctx: Ctx) {
  const h = t.hand!;
  const values = new Map(live(t).map((p) => [p, evaluate([...p.cards, ...h.board])]));
  const won = new Map<string, number>();
  for (const pot of buildPots(t.people)) {
    const top = Math.max(...pot.eligible.map((p) => values.get(p)!.score));
    // Odd chips go to the first winners left of the dealer.
    const winners = after(pot.eligible.filter((p) => values.get(p)!.score === top), t.button);
    const share = Math.floor(pot.amount / winners.length);
    winners.forEach((p, i) =>
      won.set(p.id, (won.get(p.id) ?? 0) + share + (i < pot.amount % winners.length ? 1 : 0)));
  }
  // Winners must show to claim a pot. Everyone else decides for themselves.
  for (const p of won.keys()) find(t, p)!.shown = true;
  const hands = Object.fromEntries([...values].map(([p, v]) => [p.id, { label: v.label, best: v.best }]));
  finish(t, { showdown: true, winners: [...won].map(([id, amount]) => ({ id, amount })), hands }, SHOWDOWN_PAUSE, ctx);
}

/** Run whatever the timer was waiting for. Returns false if nothing is due yet. */
export function tick(t: Table, ctx: Ctx): boolean {
  if (!t.timer || t.timer.at > ctx.now) return false;
  const { kind } = t.timer;
  t.timer = null;
  if (kind === "street") nextStreet(t, ctx);
  else if (kind === "next") {
    clearHand(t);
    if (canDeal(t)) startHand(t, ctx);
  } else {
    const p = find(t, t.hand!.turn)!;
    const strikes = p.timeouts + 1;
    act(t, p, { kind: legal(t, p)!.canCheck ? "check" : "fold" }, ctx);
    p.timeouts = strikes;
    // One miss while disconnected, or two in a row while here, and we stop dealing them in.
    if (!p.connected || strikes >= 2) p.away = "timeout";
  }
  return true;
}
