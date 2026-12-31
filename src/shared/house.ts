/**
 * What every game against the house shares: a time to bet, then a round that plays out,
 * then the next one. Blackjack and roulette supply only what happens in between.
 * Pure state + functions, like the games themselves.
 */
import {
  applyConfig, buyBackIn, missed, passHost, record, RuleError, takeSeat, validTimer, whole, type BaseTable, type Ctx, type Member,
} from "./people.ts";

export const NEXT_PAUSE = 1500;
export const RESULT_PAUSE = 6000;

export interface HouseConfig {
  /** Both limits are for everything a player bets on one round. */
  minBet: number;
  maxBet: number;
  startingChips: number;
  betSeconds: number;
}

export interface HousePlayer extends Member {
  /** Chips put up while betting is open. */
  bet: number;
  /** Chips up or down on the finished round. */
  won: number | null;
  lastAction: string | null;
}

export interface HouseTable<P extends HousePlayer = HousePlayer> extends BaseTable {
  config: HouseConfig;
  people: P[];
  /** Every round opens with "bets" and ends with "done". */
  round: { phase: string } | null;
}

/** The parts that differ from game to game. */
interface HouseRules<P extends HousePlayer, C extends Ctx> {
  seats: number;
  newRound(): object & { phase: "bets" };
  /** A player's own fields before they have bet. */
  noBet(): Partial<P>;
  /** Betting is over and at least one player has a bet. */
  play(t: HouseTable<P>, ctx: C): void;
  /** Finished betting. Once everyone is, there's no need to wait for the timer. */
  finished(p: P): boolean;
  /** Has bet enough to play when time runs out. */
  covered(t: HouseTable<P>, p: P): boolean;
  /** Part of the round now on the table, so they can't just get up. */
  inRound(t: HouseTable<P>, p: P): boolean;
  /** Chips out of the player's stack that haven't been settled yet. */
  atStake(t: HouseTable<P>, p: P): number;
  /** Anything the history should say about the finished round besides who won what. */
  outcome?(t: HouseTable<P>): object;
  /** They have gone for good: decide whatever the round still needs from them. */
  giveUp?(t: HouseTable<P>, p: P, ctx: C): void;
}

export function houseGame<P extends HousePlayer, C extends Ctx>(rules: HouseRules<P, C>) {
  type T = HouseTable<P>;

  const betting = (t: T) => t.round?.phase === "bets";
  const eligible = (t: T) =>
    t.people.filter((p) => p.seat !== null && p.chips + (betting(t) ? p.bet : 0) >= t.config.minBet && !p.away && !p.standing && !p.removed);
  /** Someone has to be here, or an open table would keep the server busy for nothing. */
  const canDeal = (t: T) => t.running && eligible(t).some((p) => p.connected);

  /** Start counting down to the next round, if there can be one. Safe to call at any time. */
  function scheduleNext(t: T, ctx: C) {
    if (!t.round && !t.timer && canDeal(t)) t.timer = { kind: "next", at: ctx.now + NEXT_PAUSE };
  }

  // -------------------------------------------------------------- people

  function sit(t: T, p: P, ctx: C): boolean {
    const seated = takeSeat(t, p, rules.seats, ctx);
    scheduleNext(t, ctx);
    return seated;
  }

  /** Bets stay on the table once the round is being played, so a player who leaves then still finishes it. */
  function stand(t: T, p: P, ctx: C) {
    if (p.seat === null) return;
    if (rules.inRound(t, p)) p.standing = true;
    else {
      takeBack(p);
      p.seat = null;
      checkBets(t, ctx);
    }
  }

  /** Their connection closed. Someone who was already leaving isn't coming back to finish; anyone else might be. */
  function dropped(t: T, p: P, ctx: C) {
    p.connected = false;
    if (p.standing) rules.giveUp?.(t, p, ctx);
  }

  function remove(t: T, p: P, ctx: C) {
    p.connected = false;
    if (rules.inRound(t, p)) {
      p.removed = true;
      rules.giveUp?.(t, p, ctx);
    } else {
      t.people = t.people.filter((x) => x !== p);
      checkBets(t, ctx);
    }
    passHost(t, p);
  }

  const canRebuy = (t: T, p: P) => p.seat !== null && rules.atStake(t, p) === 0 && p.chips < t.config.minBet;

  function rebuy(t: T, p: P, ctx: C) {
    if (p.seat === null) throw new RuleError("Take a seat first.");
    if (!canRebuy(t, p)) throw new RuleError("You can buy back in once you can't afford the minimum bet.");
    buyBackIn(t, p);
    scheduleNext(t, ctx);
  }

  function setAway(t: T, p: P, away: boolean, ctx: C) {
    p.away = away ? "manual" : false;
    p.timeouts = 0;
    if (!away) return scheduleNext(t, ctx);
    if (betting(t)) takeBack(p);
    checkBets(t, ctx);
  }

  function setRunning(t: T, running: boolean, ctx: C) {
    if (running && !canDeal({ ...t, running })) throw new RuleError("You need at least one player who can afford the minimum bet.");
    t.running = running;
    if (!running && betting(t)) closeBets(t);
    scheduleNext(t, ctx);
  }

  function configure(t: T, c: HouseConfig, ctx: C) {
    if (!whole(c.minBet, 1, 1_000_000) || !whole(c.maxBet, c.minBet, 1_000_000))
      throw new RuleError("The maximum bet must be at least the minimum bet.");
    if (!whole(c.startingChips, c.minBet, 100_000_000)) throw new RuleError("Starting chips must cover the minimum bet.");
    if (!validTimer(c.betSeconds)) throw new RuleError("Timers must be 5 to 300 seconds.");
    if (t.round && t.round.phase !== "done") throw new RuleError("Settings can change between rounds. Pause the game first.");
    applyConfig(t, c);
    // A lower minimum can bring players back who were stuck without enough chips.
    scheduleNext(t, ctx);
  }

  // -------------------------------------------------------------- betting

  function takeBack(p: P) {
    p.chips += p.bet;
    Object.assign(p, { bet: 0, lastAction: null, ...rules.noBet() });
  }

  function closeBets(t: T) {
    for (const p of t.people) takeBack(p);
    t.round = null;
    t.timer = null;
  }

  function clearRound(t: T) {
    t.round = null;
    t.people = t.people.filter((p) => !p.removed);
    for (const p of t.people) {
      if (p.standing) p.seat = null;
      Object.assign(p, { standing: false, bet: 0, won: null, lastAction: null, ...rules.noBet() });
    }
  }

  function openBets(t: T, ctx: C) {
    t.round = rules.newRound();
    t.seq++;
    t.timer = { kind: "bets", at: ctx.now + t.config.betSeconds * 1000 };
    ctx.events.push({ k: "bets" });
  }

  /** Play early once nobody is left to wait for, or call the round off if nobody can play. */
  function checkBets(t: T, ctx: C) {
    if (!betting(t)) return;
    const players = eligible(t);
    if (!players.length) closeBets(t);
    else if (players.every(rules.finished)) rules.play(t, ctx);
  }

  /** Time is up: whoever hasn't bet enough sits this one out. */
  function betsDue(t: T, ctx: C) {
    const players = eligible(t);
    for (const p of t.people) {
      if (rules.covered(t, p)) continue;
      // Their chips may have gone to another game since: too small a bet still comes back.
      if (p.bet > 0) takeBack(p);
      if (players.includes(p)) missed(p, p.timeouts + 1);
    }
    if (t.people.some((p) => p.bet > 0)) return rules.play(t, ctx);
    closeBets(t);
    scheduleNext(t, ctx);
  }

  /** The end of a round: pay everyone what is due and show it for a while. `back` includes their own stake. */
  function settle(t: T, players: P[], back: (p: P) => number, ctx: C) {
    ctx.events.push({ k: "collect" });
    for (const p of players) {
      const paid = back(p);
      p.won = paid - rules.atStake(t, p);
      p.chips += paid;
      if (p.won > 0) ctx.events.push({ k: "win", id: p.id, amount: p.won });
    }
    record(t, { no: t.handNo, players: players.map((p) => ({ id: p.id, name: p.name, won: p.won! })), ...rules.outcome?.(t) });
    t.round!.phase = "done";
    t.seq++;
    t.timer = { kind: "next", at: ctx.now + RESULT_PAUSE };
  }

  /** Does what the timer was waiting for, if it is one of the steps every house game has. */
  function step(t: T, kind: string, ctx: C) {
    if (kind === "bets") betsDue(t, ctx);
    else if (kind === "next") {
      clearRound(t);
      if (canDeal(t)) openBets(t, ctx);
    }
  }

  return { eligible, scheduleNext, sit, stand, dropped, remove, canRebuy, rebuy, setAway, setRunning, configure, takeBack, checkBets, settle, step };
}
