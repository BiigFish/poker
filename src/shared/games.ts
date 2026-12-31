/** The parts of the rules that every game has, so the server needn't care which one it is. */
import * as B from "./blackjack.ts";
import * as E from "./engine.ts";
import type { CardCtx, Member, WheelCtx } from "./people.ts";
import type { AnyConfig, AnyMove, AnyTable, Game } from "./protocol.ts";
import * as R from "./roulette.ts";

/** Everything any game may ask the server for. */
export type AnyCtx = CardCtx & WheelCtx;

export interface Rules {
  /** The kinds of move there are. Anything else a client sends is ignored. */
  readonly MOVES: readonly string[];
  newTable(code: string): AnyTable;
  addPerson(t: AnyTable, id: string, token: string, name: string): Member;
  sit(t: AnyTable, p: Member, ctx: AnyCtx): boolean;
  stand(t: AnyTable, p: Member, ctx: AnyCtx): void;
  dropped(t: AnyTable, p: Member, ctx: AnyCtx): void;
  remove(t: AnyTable, p: Member, ctx: AnyCtx): void;
  atStake(t: AnyTable, p: Member): number;
  canRebuy(t: AnyTable, p: Member): boolean;
  rebuy(t: AnyTable, p: Member, ctx: AnyCtx): void;
  setAway(t: AnyTable, p: Member, away: boolean, ctx: AnyCtx): void;
  setRunning(t: AnyTable, running: boolean, ctx: AnyCtx): void;
  configure(t: AnyTable, c: AnyConfig, ctx: AnyCtx): void;
  scheduleNext(t: AnyTable, ctx: AnyCtx): void;
  act(t: AnyTable, p: Member, m: AnyMove, ctx: AnyCtx): void;
  tick(t: AnyTable, ctx: AnyCtx): boolean;
}

// The three modules take their own kind of table, and the room always pairs them up.
const RULES = { poker: E, blackjack: B, roulette: R } satisfies Record<Game, Record<keyof Rules, unknown>> as unknown as Record<Game, Rules>;
export const rulesFor = (game: Game) => RULES[game];
