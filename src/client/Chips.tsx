/** Chips that look like what they are worth: a color for each value, stacks for larger amounts, and plaques for the largest. */
import type { CSSProperties } from "react";


/** Largest first. From 5,000 up they are plaques: the rectangular chips casinos use for large bets. */
const VALUES = [100_000, 25_000, 5000, 1000, 500, 100, 25, 5, 1] as const;
type Value = (typeof VALUES)[number];
const isPlaque = (v: Value) => v >= 5000;
/** How many lie on top of each other before the pile stops growing. The number beside it is always exact. */
const TALLEST = 7;
/** Few enough chips to share one pile, whatever their colors. */
const MIXED = 6;

export const short = (n: number) => n < 1000 ? String(n) : n < 1_000_000 ? `${Math.floor(n / 100) / 10}k` : `${Math.floor(n / 100_000) / 10}m`;

/** Piles of chips worth `amount`, the most valuable first. In each pile the first chip is at the bottom. */
export function pilesOf(amount: number): Value[][] {
  const plaques: Value[] = [];
  const round: [Value, number][] = [];
  let left = Math.max(0, Math.floor(amount));
  for (const v of VALUES) {
    const n = Math.floor(left / v);
    left -= n * v;
    if (!n) continue;
    if (isPlaque(v)) for (let i = 0; i < n && plaques.length < TALLEST; i++) plaques.push(v);
    else round.push([v, n]);
  }
  const row = ([v, n]: [Value, number]) => Array.from({ length: Math.min(n, TALLEST) }, () => v);
  const few = round.reduce((sum, [, n]) => sum + n, 0) <= MIXED;
  return [plaques, ...(few ? [round.flatMap(row)] : round.map(row))].filter((pile) => pile.length);
}

const W = 30, RY = 7, THICK = 6;

function Pile({ pile }: { pile: Value[] }) {
  if (isPlaque(pile[0]!)) {
    const height = 29 + (pile.length - 1) * 6;
    return (
      <svg className="pile" viewBox={`0 0 48 ${height}`} style={{ "--w": 48, "--h": height } as CSSProperties}>
        {pile.map((v, i) => {
          const y = height - 28.5 - i * 6;
          return (
            <g key={i} className={`v${v}`}>
              <rect className="edge" x="1" y={y} width="46" height="28" rx="4" />
              <rect className="frame" x="4.5" y={y + 3.5} width="39" height="21" rx="2" />
              {i === pile.length - 1 && <text x="24" y={y + 18.8} fontSize="13">{short(v)}</text>}
            </g>
          );
        })}
      </svg>
    );
  }
  const height = 2 * RY + THICK * pile.length + 2;
  return (
    <svg className="pile" viewBox={`0 0 ${W + 2} ${height}`} style={{ "--w": W + 2, "--h": height } as CSSProperties}>
      {pile.map((v, i) => {
        const y = height - 1 - RY - i * THICK;
        const top = y - THICK;
        return (
          <g key={i} className={`v${v}`}>
            <path className="edge" d={`M1 ${top}V${y}A${W / 2} ${RY} 0 0 0 ${W + 1} ${y}V${top}Z`} />
            <path className="marks" d={`M6 ${top + 5}v${THICK - 1}M16 ${top + 7}v${THICK - 1}M26 ${top + 5}v${THICK - 1}`} />
            <ellipse className="edge" cx={W / 2 + 1} cy={top} rx={W / 2} ry={RY} />
            {i === pile.length - 1 && <ellipse className="ring" cx={W / 2 + 1} cy={top} rx={W / 2 - 3} ry={RY - 1.8} />}
          </g>
        );
      })}
    </svg>
  );
}

/** `most` is how many piles there is room for. The least valuable are left out. */
export function Stack({ amount, most = 2 }: { amount: number; most?: number }) {
  return <span className="piles" aria-hidden="true">{pilesOf(amount).slice(0, most).map((pile, i) => <Pile key={i} pile={pile} />)}</span>;
}

/** One chip seen from above, with its amount on it. Other players' have a white middle. */
export function Token({ amount, theirs = false }: { amount: number; theirs?: boolean }) {
  const v = VALUES.find((x) => amount >= x) ?? 1;
  const text = short(amount);
  return isPlaque(v) ? (
    <svg className={`token plaque v${v}${theirs ? " theirs" : ""}`} viewBox="0 0 58 38" aria-hidden="true">
      <rect className="edge" x="1" y="1" width="56" height="36" rx="5" />
      <rect className="frame" x="5" y="5" width="48" height="28" rx="2.5" />
      <text x="29" y="24.8" fontSize={text.length > 4 ? 13 : 16}>{text}</text>
    </svg>
  ) : (
    <svg className={`token v${v}${theirs ? " theirs" : ""}`} viewBox="0 0 40 40" aria-hidden="true">
      <circle className="edge" cx="20" cy="20" r="19" />
      <circle className="marks" cx="20" cy="20" r="16.2" />
      <circle className="face" cx="20" cy="20" r="13" />
      <text x="20" y={text.length > 2 ? 24.4 : 25.2} fontSize={text.length > 3 ? 11 : text.length > 2 ? 13 : 15}>{text}</text>
    </svg>
  );
}
