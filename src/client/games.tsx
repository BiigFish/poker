/** What the room needs to know about the game being played. Each game answers for itself, in its own file. */
import type { ReactNode } from "react";
import type { AnyMove, AnyView } from "../shared/protocol.ts";
import { blackjackUi } from "./Blackjack.tsx";
import { pokerUi } from "./Poker.tsx";
import { rouletteUi } from "./Roulette.tsx";
import type { Spot } from "./Stage.tsx";

/** One entry of the History tab. `won` is your own result, for games that don't list everyone's. */
export interface PastRow { no: number; what: ReactNode; won?: number | null }

export interface GameUi {
  /** What one deal or spin is called. */
  word: "hand" | "round";
  /** Blinds or bet limits, for the header. */
  limits: string;
  /** A hand or round is on the table, its result included. */
  onTable: boolean;
  /** It is still being played, so settings can't change. */
  underway: boolean;
  /** You have something to decide, so the controls are up. */
  deciding: boolean;
  /** The table is waiting for that decision. */
  awaited: boolean;
  /** You may buy back in. */
  broke: boolean;
  /** What the table is doing while you have nothing to decide. */
  idle: string | null;
  /** You may show or muck your cards. */
  canShow: boolean;
  /** Asked before leaving, if that costs you something. */
  leaveWarning: string | null;
  /** The same for giving up only your seat. */
  standWarning: string | null;
  /** How many chips you need to play, and how many people. */
  leastChips: number;
  leastPlayers: number;
  says: { tooFew: (host: boolean) => string; noChips: string; nobodyHere: string; next: string };
  /** Past results, oldest first. */
  history: PastRow[];
  /** Where collected bets go and winnings come from. */
  middle: Spot;
  /** Whose bets slide to the middle when they are collected. */
  paysIn: (before: AnyView) => string[];
  // Plain functions rather than components: they are made anew for every view, and would remount each time.
  table: (props: { deadline: number | null; lobby: ReactNode; act: (m: AnyMove) => void }) => ReactNode;
  controls: (props: { act: (m: AnyMove) => void }) => ReactNode;
}

export function uiFor(view: AnyView): GameUi {
  switch (view.game) {
    case "poker": return pokerUi(view);
    case "blackjack": return blackjackUi(view);
    case "roulette": return rouletteUi(view);
  }
}
