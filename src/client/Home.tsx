import { useState } from "react";

export function Home() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");

  const create = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/tables", { method: "POST" });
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
      <h1>Poker with friends</h1>
      <p>Casual Texas Hold'em with play chips. Open a table and send the link. Nobody needs an account.</p>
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
