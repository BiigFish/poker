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
  | { k: "deal" | "board" | "collect" | "bets" | "flip" }
  | { k: "fold" | "check" | "call" | "raise" | "allin" | "join" | "turn" | "show" | "muck"; id: string }
  | { k: "bet" | "insure" | "hit" | "stand" | "double" | "split" | "bust"; id: string }
  | { k: "win"; id: string; amount: number };

export interface Ctx {
  now: number;
  shuffle: () => Card[];
  events: GameEvent[];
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

export const whole = (n: unknown, lo: number, hi: number): n is number => Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi;
