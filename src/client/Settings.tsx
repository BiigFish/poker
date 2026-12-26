import { useEffect, useRef, useState } from "react";
import type { Config } from "../shared/engine.ts";

const FIELDS: [keyof Config, string][] = [
  ["smallBlind", "Small blind"], ["bigBlind", "Big blind"], ["startingChips", "Starting chips"], ["turnSeconds", "Seconds per turn"],
];

export function Settings({ config, locked, onSave, onClose }: {
  config: Config; locked: boolean; onSave: (c: Config) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(() => Object.fromEntries(FIELDS.map(([k]) => [k, String(config[k])])) as Record<keyof Config, string>);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const n = Object.fromEntries(FIELDS.map(([k]) => [k, Number(draft[k])])) as unknown as Config;
  const problem = locked ? "A hand is in progress. Pause, then change these when it ends."
    : n.smallBlind < 1 || n.bigBlind < n.smallBlind ? "The big blind must be at least the small blind."
    : n.startingChips < n.bigBlind * 2 ? "Starting chips must cover at least two big blinds."
    : n.turnSeconds < 5 || n.turnSeconds > 300 ? "Use 5 to 300 seconds per turn."
    : null;

  return (
    <dialog ref={dialog} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(n);
          dialog.current?.close();
        }}
      >
        <h2>Table settings</h2>
        {FIELDS.map(([key, label]) => (
          <label key={key}>
            {label}
            <input inputMode="numeric" value={draft[key]} maxLength={9} onChange={(e) => setDraft({ ...draft, [key]: e.target.value.replace(/\D/g, "") })} />
          </label>
        ))}
        <p className="hint">{problem ?? "Starting chips apply to new players and rebuys."}</p>
        <div className="row">
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="primary" disabled={!!problem}>Save</button>
        </div>
      </form>
    </dialog>
  );
}
