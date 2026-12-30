/**
 * Double-zero roulette against the house. Like engine.ts: pure state + functions, and all
 * waiting is `table.timer`. Betting and everything around the table is in house.ts.
 */
import { houseGame, type HouseConfig, type HousePlayer, type HouseTable } from "./house.ts";
import { enter, newMember, RuleError, takeDue, whole, type Past, type WheelCtx as Ctx } from "./people.ts";

export { RESULT_PAUSE } from "./house.ts";

/** The seat between the ends of the layout is yours; the rest fit down the two sides. */
export const MAX_SEATS = 7;
export const SPIN_PAUSE = 6500;
/** How many placed chips can be undone, one at a time. */
const MAX_UNDO = 50;

export type Config = HouseConfig;
export const DEFAULT_CONFIG: Config = { minBet: 10, maxBet: 500, startingChips: 1000, betSeconds: 30 };

/** "0", "00", or "1" to "36". Text, because 0 and 00 are different. */
export type Pocket = string;
/** Clockwise around an American wheel. */
export const WHEEL: readonly Pocket[] = [
  "0", "28", "9", "26", "30", "11", "7", "20", "32", "17", "5", "22", "34", "15", "3", "24", "36", "13", "1",
  "00", "27", "10", "25", "29", "12", "8", "19", "31", "18", "6", "21", "33", "16", "4", "23", "35", "14", "2",
];
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const colorOf = (p: Pocket): "red" | "black" | null => (Number(p) === 0 ? null : RED.has(Number(p)) ? "red" : "black");

export type SpotKind = "straight" | "split" | "trio" | "street" | "corner" | "top line" | "six line" | "outside";
export interface BetSpot {
  kind: SpotKind;
  label: string;
  covers: readonly Pocket[];
  /** Chips won for each chip bet, on top of getting the bet back. */
  pays: number;
}

/** Every place a chip can go, by id. Inside bets are named after their numbers: "17", "17-18", "0-00". */
export const SPOTS: Readonly<Record<string, BetSpot>> = (() => {
  const spots: Record<string, BetSpot> = {};
  const inside = (kind: SpotKind, pays: number, ...covers: (Pocket | number)[]) => {
    const numbers = covers.map(String);
    const name = kind[0]!.toUpperCase() + kind.slice(1);
    spots[numbers.join("-")] = { kind, pays, covers: numbers, label: kind === "straight" ? numbers[0]! : `${name} ${numbers.join(", ")}` };
  };
  const outside = (id: string, label: string, pays: number, has: (n: number) => boolean) => {
    spots[id] = { kind: "outside", label, pays, covers: Array.from({ length: 36 }, (_, i) => i + 1).filter(has).map(String) };
  };

  for (const p of WHEEL) inside("straight", 35, p);
  inside("split", 17, "0", "00");
  inside("split", 17, "0", 1);
  inside("split", 17, "0", 2);
  inside("split", 17, "00", 2);
  inside("split", 17, "00", 3);
  inside("trio", 11, "0", 1, 2);
  inside("trio", 11, "0", "00", 2);
  inside("trio", 11, "00", 2, 3);
  inside("top line", 6, "0", "00", 1, 2, 3);
  // Numbers run in streets of three: 1 2 3, then 4 5 6, and so on.
  for (let n = 1; n <= 36; n += 3) {
    inside("street", 11, n, n + 1, n + 2);
    for (const a of [n, n + 1]) inside("split", 17, a, a + 1);
    if (n > 33) continue;
    inside("six line", 5, n, n + 1, n + 2, n + 3, n + 4, n + 5);
    for (const a of [n, n + 1, n + 2]) inside("split", 17, a, a + 3);
    for (const a of [n, n + 1]) inside("corner", 8, a, a + 1, a + 3, a + 4);
  }
  ["1st", "2nd", "3rd"].forEach((nth, i) => {
    outside(`dozen${i + 1}`, `${nth} 12`, 2, (n) => Math.ceil(n / 12) === i + 1);
    outside(`column${i + 1}`, `${nth} column`, 2, (n) => n % 3 === (i + 1) % 3);
  });
  outside("low", "1–18", 1, (n) => n <= 18);
  outside("even", "Even", 1, (n) => n % 2 === 0);
  outside("red", "Red", 1, (n) => RED.has(n));
  outside("black", "Black", 1, (n) => !RED.has(n));
  outside("odd", "Odd", 1, (n) => n % 2 === 1);
  outside("high", "19–36", 1, (n) => n >= 19);
  return spots;
})();

/** Chips on each spot, by its id. */
export type Bets = Record<string, number>;
const totalOf = (bets: Bets) => Object.values(bets).reduce((sum, n) => sum + n, 0);
/** What comes back when the ball lands: each winning bet and its winnings. */
export const returned = (bets: Bets, pocket: Pocket) =>
  Object.entries(bets).reduce((sum, [id, n]) => sum + (SPOTS[id]!.covers.includes(pocket) ? n * (SPOTS[id]!.pays + 1) : 0), 0);

/** `bet` is always the total of `bets`. */
export interface Player extends HousePlayer {
  bets: Bets;
  /** The latest chips, oldest first, so they can be undone. */
  placed: { spot: string; amount: number }[];
  /** Done betting. Changing a bet takes this back. */
  ready: boolean;
  /** Can be put down again next round. */
  lastBets: Bets;
}

export interface Round {
  phase: "bets" | "spin" | "done";
}

export interface PastSpin extends Past {
  pocket: Pocket;
}

export interface Table extends HouseTable<Player> {
  game: "roulette";
  config: Config;
  round: Round | null;
  history: PastSpin[];
  /** Where the ball is, or is about to land. Stays there until the next spin. */
  pocket: Pocket | null;
  timer: { kind: "next" | "bets" | "spin"; at: number } | null;
}

export type Move = { kind: "place"; spot: string; amount: number } | { kind: "undo" | "clear" | "repeat" | "done" };
export const MOVES: readonly Move["kind"][] = ["place", "undo", "clear", "repeat", "done"];

// ---------------------------------------------------------------- table

export function newTable(code: string): Table {
  return {
    game: "roulette", code, config: { ...DEFAULT_CONFIG }, hostId: null, people: [], running: false,
    handNo: 0, history: [], round: null, pocket: null, timer: null, seq: 0,
  };
}

const noBet = () => ({ bets: {}, placed: [], ready: false });

export function addPerson(t: Table, id: string, token: string, name: string): Player {
  const p: Player = { ...newMember(id, token, name), bet: 0, won: null, lastAction: null, lastBets: {}, ...noBet() };
  enter(t, p);
  return p;
}

/** Bets stay on the layout while the result is shown, but by then they are settled. */
export const atStake = (t: Table, p: Player) => (t.round?.phase === "done" ? 0 : p.bet);
/** Someone with chips down once betting has closed. */
export const inRound = (t: Table, p: Player) => !!t.round && t.round.phase !== "bets" && p.bet > 0;

const house = houseGame<Player, Ctx>({
  seats: MAX_SEATS,
  newRound: (): { phase: "bets" } => ({ phase: "bets" }),
  noBet,
  play: spin,
  finished: (p) => p.ready,
  covered: (t, p) => p.bet >= t.config.minBet,
  inRound,
  atStake,
  outcome: (t) => ({ pocket: (t as Table).pocket }),
});
export const { sit, stand, dropped, remove, canRebuy, rebuy, setAway, setRunning, configure, scheduleNext } = house;

// ---------------------------------------------------------------- a round

/** The pocket is chosen only now that no bet can change, so nobody can learn it in time to use it. */
function spin(t: Table, ctx: Ctx) {
  t.round!.phase = "spin";
  t.seq++;
  t.handNo++;
  t.pocket = WHEEL[ctx.random(WHEEL.length)]!;
  for (const p of t.people) if (p.bet > 0) p.lastBets = p.bets;
  t.timer = { kind: "spin", at: ctx.now + SPIN_PAUSE };
  ctx.events.push({ k: "spin" });
}

export interface Options {
  /** The most you can still add. */
  room: number;
  undo: boolean;
  clear: boolean;
  repeat: boolean;
  /** You have bet enough to be done, and haven't said so yet. */
  done: boolean;
}

/** What this player can do now, or null when betting isn't open to them. */
export function options(t: Table, p: Player): Options | null {
  if (t.round?.phase !== "bets" || !house.eligible(t).includes(p)) return null;
  const { minBet, maxBet } = t.config;
  const room = Math.max(0, Math.min(maxBet - p.bet, p.chips));
  const last = totalOf(p.lastBets);
  return {
    room, undo: p.placed.length > 0, clear: p.bet > 0, repeat: p.bet === 0 && last > 0 && last <= room, done: !p.ready && p.bet >= minBet,
  };
}

function put(p: Player, spot: string, amount: number) {
  p.chips -= amount;
  p.bet += amount;
  p.bets = { ...p.bets, [spot]: (p.bets[spot] ?? 0) + amount };
  p.placed = [...p.placed, { spot, amount }].slice(-MAX_UNDO);
}

export function act(t: Table, p: Player, m: Move, ctx: Ctx) {
  const can = options(t, p);
  if (!can) throw new RuleError("Betting isn't open.");
  if (m.kind === "done") {
    if (p.ready) return;
    if (!can.done) throw new RuleError(`Bet at least ${t.config.minBet} in total.`);
    p.ready = true;
    p.lastAction = "Ready";
    p.timeouts = 0;
    ctx.events.push({ k: "ready", id: p.id });
    return house.checkBets(t, ctx);
  }
  if (m.kind === "place") {
    if (typeof m.spot !== "string" || !Object.hasOwn(SPOTS, m.spot)) throw new RuleError("You can't bet there.");
    if (!whole(m.amount, 1, Number.MAX_SAFE_INTEGER)) throw new RuleError("Bet at least 1 chip.");
    if (m.amount > p.chips) throw new RuleError("You don't have enough chips.");
    if (m.amount > can.room) throw new RuleError(`You can bet up to ${t.config.maxBet} in total.`);
    put(p, m.spot, m.amount);
    ctx.events.push({ k: "bet", id: p.id });
  } else if (m.kind === "repeat") {
    if (!can.repeat) throw new RuleError("You can't repeat your last bets now.");
    for (const [spot, amount] of Object.entries(p.lastBets)) put(p, spot, amount);
    ctx.events.push({ k: "bet", id: p.id });
  } else if (m.kind === "clear") house.takeBack(p);
  else {
    const last = p.placed.at(-1);
    if (!last) return;
    p.placed = p.placed.slice(0, -1);
    p.chips += last.amount;
    p.bet -= last.amount;
    const { [last.spot]: before, ...others } = p.bets;
    p.bets = before! > last.amount ? { ...p.bets, [last.spot]: before! - last.amount } : others;
  }
  p.ready = false;
  p.lastAction = null;
  p.timeouts = 0;
}

/** Run whatever the timer was waiting for. Returns false if nothing is due yet. */
export function tick(t: Table, ctx: Ctx): boolean {
  const kind = takeDue(t, ctx.now);
  if (!kind) return false;
  if (kind === "spin") house.settle(t, t.people.filter((p) => p.bet > 0), (p) => returned(p.bets, t.pocket!), ctx);
  else house.step(t, kind, ctx);
  return true;
}
