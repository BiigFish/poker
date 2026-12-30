import { MAX_HISTORY } from "../shared/people.ts";
import type { PastRow } from "./games.tsx";
import { chips } from "./Stage.tsx";

/** The latest results, newest first, with what you won or lost on each. */
export function History({ rows, word }: { rows: PastRow[]; word: string }) {
  return (
    <div className="panel">
      <p className="hint">{rows.length ? `The last ${MAX_HISTORY} ${word}s, and how you did.` : `Nothing yet. Each ${word} is listed here when it ends.`}</p>
      <ol className="history">
        {[...rows].reverse().map(({ no, won, what }) => (
          <li key={no}>
            <small>#{no}</small>
            <div className="what">{what}</div>
            {won === null ? <span className="hint" title="You weren't playing">–</span>
              : <span className={`net${won > 0 ? " good" : ""}`}>{won > 0 ? "+" : won < 0 ? "−" : ""}{chips(Math.abs(won))}</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}
