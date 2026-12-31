import { useState } from "react";
import { GAMES, type Game } from "../shared/protocol.ts";

const ABOUT: Record<Game, string> = {
  poker: "Casual Texas Hold'em.",
  blackjack: "Everyone against the house.",
  roulette: "Double zero, one wheel for all.",
};

export function Home() {
  const [game, setGame] = useState<Game>("poker");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");

  const create = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/tables", { method: "POST", body: JSON.stringify({ game }) });
      if (!res.ok) throw new Error();
      location.href = `/t/${((await res.json()) as { code: string }).code}`;
    } catch {
      setError("Couldn't open a table. Check your connection and try again.");
      setBusy(false);
    }
  };

  return (
    <main className="home">
      <div className="fan" aria-hidden="true">
        <span>♠</span><span className="red">♥</span><span>♣</span><span className="red">♦</span>
      </div>
      <h1>Cards with friends</h1>
      <p>Pick a game, open a table and send the link. Play chips only, and nobody needs an account.</p>
      <div className="games" role="group" aria-label="Game">
        {(Object.keys(GAMES) as Game[]).map((g) => (
          <button
            key={g} aria-pressed={game === g} onClick={() => setGame(g)}
          ><b>{GAMES[g]}</b><small>{ABOUT[g]}</small></button>
        ))}
      </div>
      <button className="primary big" onClick={create} disabled={busy}>{busy ? "Opening…" : "Open a table"}</button>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          location.href = `/t/${code}`;
        }}
      >
        <input
          aria-label="Table code" placeholder="Table code" value={code} maxLength={6} autoComplete="off" spellCheck={false}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))}
        />
        <button disabled={code.length !== 6}>Join</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
    </main>
  );
}
