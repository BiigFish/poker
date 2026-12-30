/** What every game at a table has in common: the people around it, and how the server talks to the rules. */
import type { Card } from "./cards.ts";

export interface Member {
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
  /** Times they bought back in. Missing on tables saved before this was counted. */
  rebuys?: number;
  connected: boolean;
  away: false | "manual" | "timeout";
  timeouts: number;
  /** Leaves the seat / the table once the current hand is over. */
  standing: boolean;
  removed: boolean;
}

export type GameEvent =
  | { k: "deal" | "board" | "collect" | "bets" | "flip" | "spin" }
  | { k: "fold" | "check" | "call" | "raise" | "allin" | "join" | "turn" | "show" | "muck"; id: string }
  | { k: "bet" | "insure" | "hit" | "stand" | "double" | "split" | "bust" | "ready"; id: string }
  | { k: "win"; id: string; amount: number };

/** What the server hands the rules with every call. */
export interface Ctx {
  now: number;
  events: GameEvent[];
}
export interface CardCtx extends Ctx {
  shuffle: (decks?: number) => Card[];
}
export interface WheelCtx extends Ctx {
  /** A fair random whole number from 0 up to, but not including, `below`. */
  random: (below: number) => number;
}

/** A finished hand or round. Each game adds what happened. Never put a card here that wasn't turned up for everyone. */
export interface Past {
  no: number;
  /** Chips up or down for everyone who played, by id. Players are only sent their own. */
  won: Record<string, number>;
}
export const MAX_HISTORY = 30;

/** What every table keeps, whatever is played on it. */
export interface BaseTable {
  code: string;
  config: { startingChips: number };
  hostId: string | null;
  people: Member[];
  running: boolean;
  handNo: number;
  /** The latest results, oldest first. */
  history: Past[];
  timer: { kind: string; at: number } | null;
  /** Bumped at every new decision, so a late click can't act on a later one. */
  seq: number;
}

export class RuleError extends Error {}

export const newMember = (id: string, token: string, name: string): Member => ({
  id, token, name, seat: null, chips: 0, bought: 0, connected: true, away: false, timeouts: 0, standing: false, removed: false,
});

export const find = <P extends Member>(t: { people: P[] }, id: string | null): P | undefined => t.people.find((p) => p.id === id);

/** The creator, or whoever has been here longest while the creator is offline. */
export function effectiveHost(t: { hostId: string | null; people: Member[] }): string | null {
  if (find(t, t.hostId)?.connected) return t.hostId;
  const here = t.people.filter((p) => p.connected && !p.removed && !p.bot);
  return (here.find((p) => p.seat !== null) ?? here[0])?.id ?? t.hostId;
}

/** The lowest empty seat, if any. */
export function freeSeat(people: Member[], seats: number): number | undefined {
  const taken = new Set(people.map((p) => p.seat));
  return Array.from({ length: seats }, (_, i) => i).find((i) => !taken.has(i));
}

/** Adds someone to the table. The first one in is the host. */
export function enter(t: BaseTable, p: Member) {
  t.people.push(p);
  t.hostId ??= p.id;
}

/** Puts someone in the lowest empty seat, or cancels their leaving. Returns false if every seat is taken. */
export function takeSeat(t: BaseTable, p: Member, seats: number, ctx: Ctx): boolean {
  if (p.seat !== null) {
    p.standing = false;
    return true;
  }
  const seat = freeSeat(t.people, seats);
  if (seat === undefined) return false;
  p.seat = seat;
  p.away = false;
  p.timeouts = 0;
  if (p.bought === 0) p.chips = p.bought = t.config.startingChips;
  ctx.events.push({ k: "join", id: p.id });
  return true;
}

export function record<E extends Past>(t: { history: E[] }, entry: E) {
  t.history = [...t.history, entry].slice(-MAX_HISTORY);
}

/** Someone was removed: if they were the host, somebody else takes over. */
export function passHost(t: BaseTable, gone: Member) {
  if (t.hostId === gone.id) t.hostId = effectiveHost({ people: t.people.filter((x) => x !== gone), hostId: null });
}

export function buyBackIn(t: BaseTable, p: Member) {
  p.chips += t.config.startingChips;
  p.bought += t.config.startingChips;
  p.rebuys = (p.rebuys ?? 0) + 1;
}

/** One miss while disconnected, or two in a row while here, and we stop waiting for them. */
export function missed(p: Member, strikes: number) {
  p.timeouts = strikes;
  if (!p.connected || strikes >= 2) p.away = "timeout";
}

/** Copies only the settings this game has, so nothing else a client sends is kept. */
export function applyConfig<C extends BaseTable["config"]>(t: BaseTable & { config: C }, c: C) {
  t.config = Object.fromEntries(Object.keys(t.config).map((k) => [k, c[k as keyof C]])) as unknown as C;
  // Nobody has played yet, so stacks can simply follow the setting.
  if (t.handNo === 0) for (const p of t.people) if (p.bought) p.chips = p.bought = c.startingChips;
}

/** Stops the timer and says what it was waiting for, or null if nothing is due yet. */
export function takeDue<K extends string>(t: { timer: { kind: K; at: number } | null }, now: number): K | null {
  if (!t.timer || t.timer.at > now) return null;
  const { kind } = t.timer;
  t.timer = null;
  return kind;
}

export const whole = (n: unknown, lo: number, hi: number): n is number => Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi;
export const validTimer = (seconds: unknown) => whole(seconds, 5, 300);
