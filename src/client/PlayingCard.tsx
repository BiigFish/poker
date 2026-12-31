import type { CSSProperties } from "react";
import type { Card } from "../shared/cards.ts";

const SUIT: Record<string, [string, string]> = {
  s: ["♠", "spades"], h: ["♥", "hearts"], d: ["♦", "diamonds"], c: ["♣", "clubs"],
};

export function PlayingCard({ card, best, dim, style }: { card: Card | null; best?: boolean; dim?: boolean; style?: CSSProperties }) {
  if (!card) return <span className="card back" style={style} role="img" aria-label="Face-down card" />;
  const [symbol, suit] = SUIT[card[1]!]!;
  const rank = card[0] === "T" ? "10" : card[0]!;
  const red = card[1] === "h" || card[1] === "d";
  return (
    <span
      className={`card face${red ? " red" : ""}${best ? " best" : ""}${dim ? " dim" : ""}`}
      style={style} role="img" aria-label={`${rank} of ${suit}`}
    >
      <b>{rank}</b>
      {/* U+FE0E keeps phones from drawing the suit as an emoji. */}
      <i>{symbol + "\uFE0E"}</i>
    </span>
  );
}
