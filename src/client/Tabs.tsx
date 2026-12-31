/** The room's games. Whichever you can't see still tells you when it needs you, and how you did. */
import { GAME_IDS, GAMES, type AnyView, type Game, type RoomView } from "../shared/protocol.ts";
import { uiFor } from "./games.tsx";
import { chips, Clock } from "./Stage.tsx";

/** How long the player has for the decision they're facing. */
const totalFor = (view: AnyView) => 1000 * (view.game === "poker" ? view.config.turnSeconds
  : view.game === "roulette" || view.round?.phase === "bets" ? view.config.betSeconds : view.config.turnSeconds);

export const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : "±"}${chips(Math.abs(n))}`;

export function Tabs({ room, deadlines, visible, missed, onPick }: {
  room: RoomView;
  deadlines: Partial<Record<Game, number | null>>;
  visible: Game[];
  /** Results you haven't seen, because the game was minimized. */
  missed: Partial<Record<Game, number>>;
  onPick: (game: Game) => void;
}) {
  return (
    <nav className="tabs" aria-label="Games">
      {GAME_IDS.map((game) => {
        const view = room.games[game];
        const seated = view.people.filter((p) => p.seat !== null);
        const me = seated.find((p) => p.id === room.you);
        const shown = visible.includes(game);
        const mine = uiFor(view).awaited;
        const result = missed[game];
        const deadline = deadlines[game] ?? null;
        return (
          <button key={game} aria-pressed={shown} className={mine && !shown ? "calling" : ""} onClick={() => onPick(game)}>
            <b>{GAMES[game]}</b>
            {mine && !shown ? <span className="note">Your turn</span>
              : result !== undefined ? <span className={`note${result > 0 ? " good" : result < 0 ? " bad" : ""}`}>{signed(result)}</span>
              : <small>{me ? me.standing ? "Leaving" : me.away ? "Sitting out" : `${seated.length} in` : seated.length ? `${seated.length} playing` : "Empty"}</small>}
            {mine && !shown && deadline !== null && <Clock key={view.seq} deadline={deadline} total={totalFor(view)} mine />}
          </button>
        );
      })}
    </nav>
  );
}
