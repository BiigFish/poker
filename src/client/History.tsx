import { MAX_HISTORY, type Past } from "../shared/people.ts";
import type { PastRow } from "./games.tsx";
import { chips } from "./Stage.tsx";

const Won = ({ won }: { won: number }) => (
  <span className={`net${won > 0 ? " good" : ""}`}>{won > 0 ? "+" : won < 0 ? "−" : ""}{chips(Math.abs(won))}</span>
);

/** What each listed player won or lost, best first. */
export const everyone = (history: Past[], you: string): PastRow[] => history.map(({ no, players }) => ({
  no,
  what: [...players].sort((a, b) => b.won - a.won).map((p) => (
    <div key={p.id} className={`result${p.id === you ? " me" : ""}`}><span>{p.name}</span><Won won={p.won} /></div>
  )),
}));

/** The latest results, newest first. */
export function History({ rows, word }: { rows: PastRow[]; word: string }) {
  return (
    <div className="panel">
      <p className="hint">{rows.length ? `The last ${MAX_HISTORY} ${word}s${rows[0]!.won === undefined ? "" : ", and how you did"}.` : `Nothing yet. Each ${word} is listed here when it ends.`}</p>
      <ol className="history">
        {[...rows].reverse().map(({ no, won, what }) => (
          <li key={no}>
            <small>#{no}</small>
            <div className="what">{what}</div>
            {won !== undefined && <div className="own">{won === null ? <span className="hint" title="You weren't playing">–</span> : <Won won={won} />}</div>}
          </li>
        ))}
      </ol>
    </div>
  );
}
