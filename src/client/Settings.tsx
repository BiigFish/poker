import { useEffect, useRef, useState } from "react";
import type * as B from "../shared/blackjack.ts";
import type { Config } from "../shared/engine.ts";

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

const BLACKJACK: Form<B.Config> = {
  fields: [
    ["minBet", "Minimum bet"], ["maxBet", "Maximum bet"], ["startingChips", "Starting chips"],
    ["betSeconds", "Seconds to bet"], ["turnSeconds", "Seconds per turn"],
  ],
  problem: (n) => n.minBet < 1 || n.maxBet < n.minBet ? "The maximum bet must be at least the minimum bet."
    : n.maxBet > 1_000_000 ? "The maximum bet can be up to 1,000,000."
    : n.startingChips < n.minBet ? "Starting chips must cover the minimum bet."
    : badTimer(n.turnSeconds) || badTimer(n.betSeconds) ? "Use 5 to 300 seconds for each timer."
    : null,
  locked: "A round is in progress. Pause, then change these when it ends.",
};

export function Settings({ config, locked, onSave, onClose }: {
  config: Config | B.Config; locked: boolean; onSave: (c: Config | B.Config) => void; onClose: () => void;
}) {
  const form = ("minBet" in config ? BLACKJACK : POKER) as unknown as Form<Record<string, number>>;
  const now = config as unknown as Record<string, number>;
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(form.fields.map(([k]) => [k, String(now[k])])));
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const n = Object.fromEntries(form.fields.map(([k]) => [k, Number(draft[k])]));
  const problem = locked ? form.locked : form.problem(n);

  return (
    <dialog ref={dialog} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(n as unknown as Config | B.Config);
          dialog.current?.close();
        }}
      >
        <h2>Table settings</h2>
        {form.fields.map(([key, label]) => (
          <label key={key}>
            {label}
            <input inputMode="numeric" value={draft[key]} maxLength={9} onChange={(e) => setDraft({ ...draft, [key]: e.target.value.replace(/\D/g, "") })} />
          </label>
        ))}
        <p className="hint">{problem ?? "Starting chips apply to new players and buying back in."}</p>
        <div className="row">
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="primary" disabled={!!problem}>Save</button>
        </div>
      </form>
    </dialog>
  );
}
