import { useEffect, useRef, useState } from "react";
import type * as B from "../shared/blackjack.ts";
import type { Config } from "../shared/engine.ts";
import type { HouseConfig } from "../shared/house.ts";
import { GAME_IDS, GAMES, type AnyConfig, type Game } from "../shared/protocol.ts";
import { isMuted, play, playBoard, setVolume, volumeOf, type Channel } from "./sound.ts";

interface Form<C> {
  fields: [keyof C & string, string][];
  /** What is wrong with these numbers, if anything. The server checks again. */
  problem: (n: C) => string | null;
  locked: string;
}
const badTimer = (n: number) => n < 5 || n > 300;

const POKER: Form<Config> = {
  fields: [["smallBlind", "Small blind"], ["bigBlind", "Big blind"], ["startingChips", "Starting chips"], ["turnSeconds", "Seconds per turn"]],
  problem: (n) => n.smallBlind < 1 || n.bigBlind < n.smallBlind ? "The big blind must be at least the small blind."
    : n.startingChips < n.bigBlind * 2 ? "Starting chips must cover at least two big blinds."
    : badTimer(n.turnSeconds) ? "Use 5 to 300 seconds per turn."
    : null,
  locked: "A hand is in progress. Pause, then change these when it ends.",
};

const HOUSE: Form<HouseConfig> = {
  fields: [["minBet", "Minimum bet"], ["maxBet", "Maximum bet"], ["startingChips", "Starting chips"], ["betSeconds", "Seconds to bet"]],
  problem: (n) => n.minBet < 1 || n.maxBet < n.minBet ? "The maximum bet must be at least the minimum bet."
    : n.maxBet > 1_000_000 ? "The maximum bet can be up to 1,000,000."
    : n.startingChips < n.minBet ? "Starting chips must cover the minimum bet."
    : badTimer(n.betSeconds) ? "Use 5 to 300 seconds for each timer."
    : null,
  locked: "A round is in progress. Pause, then change these when it ends.",
};

const BLACKJACK: Form<B.Config> = {
  fields: [...HOUSE.fields, ["turnSeconds", "Seconds per turn"]],
  problem: (n) => HOUSE.problem(n) ?? (badTimer(n.turnSeconds) ? "Use 5 to 300 seconds for each timer." : null),
  locked: HOUSE.locked,
};

const FORMS = { poker: POKER, blackjack: BLACKJACK, roulette: HOUSE } satisfies Record<Game, unknown> as unknown as Record<Game, Form<Record<string, number>>>;

/** `tables` holds the settings of each game, which only the host gets. */
export function Settings({ tables, first, onClose }: { tables: Record<Game, TableProps> | null; first: Game; onClose: () => void }) {
  const [game, setGame] = useState(first);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const close = () => dialog.current?.close();

  return (
    <dialog ref={dialog} onClose={onClose}>
      <section>
        <h2>Volume</h2>
        <Volume channel="game" label="Cards and game" sample={() => play("raise")} />
        <Volume channel="board" label="Sounds" sample={() => playBoard("boing")} />
        <p className="hint">{isMuted() ? "Sound is muted. Press Unmute to hear anything." : "Only changes what you hear. Saved as you go."}</p>
      </section>
      {tables ? (
        <>
          <section>
            <h2>Game settings</h2>
            <div className="which" role="group" aria-label="Game">
              {GAME_IDS.map((g) => <button key={g} type="button" className="small" aria-pressed={game === g} onClick={() => setGame(g)}>{GAMES[g]}</button>)}
            </div>
          </section>
          <Table key={game} game={game} {...tables[game]} close={close} />
        </>
      ) : (
        <div className="row"><button className="primary" onClick={close}>Done</button></div>
      )}
    </dialog>
  );
}

function Volume({ channel, label, sample }: { channel: Channel; label: string; sample: () => void }) {
  const [volume, setLocal] = useState(() => volumeOf(channel));
  return (
    <label>
      {label}
      <input
        type="range" min={0} max={100} step={5} value={volume} aria-valuetext={`${volume}%`}
        onChange={(e) => {
          const next = Number(e.target.value);
          setVolume(channel, next);
          setLocal(next);
        }}
        onPointerUp={sample} onKeyUp={(e) => {
          if (e.key.startsWith("Arrow")) sample();
        }}
      />
      <span className="percent">{volume}%</span>
    </label>
  );
}

export interface TableProps { config: AnyConfig; locked: boolean; onSave: (c: AnyConfig) => void }

function Table({ game, config, locked, onSave, close }: TableProps & { game: Game; close: () => void }) {
  const form = FORMS[game];
  const now = config as unknown as Record<string, number>;
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(form.fields.map(([k]) => [k, String(now[k])])));

  const n = Object.fromEntries(form.fields.map(([k]) => [k, Number(draft[k])]));
  const problem = locked ? form.locked : form.problem(n);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(n as unknown as AnyConfig);
        close();
      }}
    >
      {form.fields.map(([key, label]) => (
        <label key={key}>
          {label}
          <input inputMode="numeric" value={draft[key]} maxLength={9} onChange={(e) => setDraft({ ...draft, [key]: e.target.value.replace(/\D/g, "") })} />
        </label>
      ))}
      <p className="hint">{problem ?? "Starting chips are for the whole room: new players, and buying back in."}</p>
      <div className="row">
        <button type="button" onClick={close}>Cancel</button>
        <button className="primary" disabled={!!problem}>Save</button>
      </div>
    </form>
  );
}
