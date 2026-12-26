/** Rank + suit, e.g. "As", "Td", "7c". */
export type Card = string;

export const RANKS = "23456789TJQKA";
export const SUITS = "shdc";

export function freshDeck(): Card[] {
  return [...RANKS].flatMap((r) => [...SUITS].map((s) => r + s));
}

/** Fisher–Yates with unbiased, cryptographically secure randomness. */
export function shuffledDeck(decks = 1): Card[] {
  const deck = Array.from({ length: decks }, freshDeck).flat();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  return deck;
}

export function randomInt(max: number): number {
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0]! >= limit);
  return buf[0]! % max;
}

export interface HandValue {
  /** Higher is better; equal scores tie exactly. */
  score: number;
  label: string;
  best: Card[];
}

const NAMES = ["Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Jack", "Queen", "King", "Ace"];
const name = (r: number) => NAMES[r]!;
const plural = (r: number) => (name(r) === "Six" ? "Sixes" : name(r) + "s");

function evaluateFive(cards: Card[]): HandValue {
  const ranks = cards.map((c) => RANKS.indexOf(c[0]!));
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  // Most-repeated ranks first, then by height, which is also kicker order.
  const groups = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  let order = groups.map(([r]) => r);
  const shape = groups.map(([, n]) => n).join("");
  const flush = cards.every((c) => c[1] === cards[0]![1]);
  const wheel = shape === "11111" && order.join() === "12,3,2,1,0";
  const straight = shape === "11111" && (wheel || order[0]! - order[4]! === 4);
  if (wheel) order = [3, 2, 1, 0, -1];
  const [a, b] = order as [number, number];

  let category: number;
  let label: string;
  if (straight && flush) [category, label] = [8, a === 12 ? "Royal flush" : `Straight flush, ${name(a)} high`];
  else if (shape === "41") [category, label] = [7, `Four ${plural(a)}`];
  else if (shape === "32") [category, label] = [6, `Full house, ${plural(a)} over ${plural(b)}`];
  else if (flush) [category, label] = [5, `Flush, ${name(a)} high`];
  else if (straight) [category, label] = [4, `Straight, ${name(a)} high`];
  else if (shape === "311") [category, label] = [3, `Three ${plural(a)}`];
  else if (shape === "221") [category, label] = [2, `Two pair, ${plural(a)} and ${plural(b)}`];
  else if (shape === "2111") [category, label] = [1, `Pair of ${plural(a)}`];
  else [category, label] = [0, `${name(a)} high`];

  let score = category;
  for (let i = 0; i < 5; i++) score = score * 15 + ((order[i] ?? -1) + 1);
  return { score, label, best: cards };
}

/** Best five-card hand out of 5 to 7 cards. */
export function evaluate(cards: Card[]): HandValue {
  let best: HandValue | null = null;
  const pick = (start: number, chosen: Card[]) => {
    if (chosen.length === 5) {
      const v = evaluateFive(chosen);
      if (!best || v.score > best.score) best = v;
      return;
    }
    for (let i = start; i <= cards.length - (5 - chosen.length); i++) pick(i + 1, [...chosen, cards[i]!]);
  };
  pick(0, []);
  if (!best) throw new Error("evaluate needs at least five cards");
  return best;
}
