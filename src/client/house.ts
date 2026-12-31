/** What the games against the house say and do alike. */
import type { HousePlayer } from "../shared/house.ts";
import type { HouseView, MemberView } from "../shared/protocol.ts";
import type { GameUi } from "./games.tsx";
import { chips, HOUSE } from "./Stage.tsx";

export function houseUi(view: HouseView) {
  const { minBet, maxBet } = view.config;
  return {
    word: "round",
    limits: `Bets ${chips(minBet)}–${chips(maxBet)}`,
    onTable: !!view.round,
    underway: !!view.round && view.round.phase !== "done",
    broke: view.canRebuy,
    // Your bet stays in, and you leave once the round is over.
    standWarning: null,
    canShow: false,
    leastChips: minBet,
    leastPlayers: 1,
    says: {
      tooFew: () => "Nobody at the table can play yet.",
      noChips: "Waiting for a player with chips.",
      nobodyHere: "Waiting for someone to come back.",
      next: "Next round coming up…",
    },
    middle: HOUSE,
  } satisfies Partial<GameUi>;
}

/** The line under a seat, or null if there's nothing more important to say than what they last did. */
export function houseStatus(p: MemberView & Pick<HousePlayer, "won">, view: HouseView, playing: boolean): string | null {
  if (p.won !== null) return p.won > 0 ? `+${chips(p.won)}` : p.won < 0 ? `−${chips(-p.won)}` : "Even";
  if (!p.connected) return "Offline";
  if (p.standing) return "Leaving";
  if (p.away) return "Away";
  if (!playing && p.chips < view.config.minBet) return p.chips ? "Low on chips" : "Out of chips";
  return null;
}
