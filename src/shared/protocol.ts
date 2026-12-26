import type { Card } from "./cards.ts";
import type { Media } from "./media.ts";
import { canShow, effectiveHost, legal, type Action, type Config, type GameEvent, type Legal, type Person, type Result, type Table } from "./engine.ts";

export const REACTIONS = ["😂", "😮", "😭", "😡", "👏", "🔥", "🤡", "💀", "❤️", "🙏"];
export const STICKERS = ["BLUFF", "NICE HAND", "SHIP IT", "TILT", "LUCKY", "OUCH", "🐟", "🦈", "💰", "👑", "🍀", "🚽"];
/** A sticker with a player's own words, sent as "text:…". */
export const MAX_STICKER_TEXT = 24;
export const textRef = (text: string) => `text:${text}`;
export const textOf = (ref: string) => (ref.startsWith("text:") ? ref.slice(5) : null);
/** Bright enough that text stays readable through a line drawn over it. */
export const INKS = ["#ff5a4f", "#4a9bff", "#35c46b", "#ffb300"];
/** Numbers (x, y, x, y…) in one drawing message. */
export const MAX_INK = 80;
export const SOUNDS = {
  airhorn: "Airhorn",
  rimshot: "Ba-dum-tss",
  trombone: "Sad trombone",
  drumroll: "Drumroll",
  crickets: "Crickets",
  buzzer: "Wrong",
  tada: "Ta-da",
  boing: "Boing",
} as const;
export type SoundId = keyof typeof SOUNDS;

export interface ChatMessage {
  id: string;
  from: string;
  name: string;
  text: string;
}

export type ClientMessage =
  | { t: "join"; token: string; name: string }
  | { t: "act"; seq: number; action: Action }
  | { t: "sit" | "stand" | "start" | "pause" | "rebuy" | "show" | "muck" | "addBot" | "removeBots" }
  | { t: "away"; away: boolean }
  | { t: "settings"; config: Config }
  | { t: "kick"; id: string }
  | { t: "chat"; text: string }
  | { t: "react"; emoji: string }
  /** A built-in sticker or sound, `mediaRef` of a player's own, or `textRef` of typed words. */
  | { t: "sound"; sound: string }
  | { t: "unshare"; id: string }
  | { t: "uploads"; on: boolean }
  | ({ t: "sticker"; sticker: string; x: number; y: number } & Anchored)
  | ({ t: "draw" } & InkChunk);

/**
 * Everyone sees themselves at the bottom, so anything placed by a seat is stored
 * as an offset from that seat. Without an anchor, positions are percent of the table.
 */
export interface Anchored { anchor: string | null }
/** The next few points of a line. Chunks with the same stroke number join up. */
export interface InkChunk extends Anchored { stroke: number; color: string; points: number[] }

export type SocialEvent =
  | { t: "chat"; message: ChatMessage }
  | { t: "react"; from: string; emoji: string }
  | { t: "sound"; from: string; name: string; sound: string }
  | ({ t: "sticker"; from: string; sticker: string; x: number; y: number } & Anchored)
  | ({ t: "draw"; from: string } & InkChunk);

export type ServerMessage =
  | { t: "state"; view: View; events: GameEvent[] }
  | { t: "history"; messages: ChatMessage[] }
  | ({ t: "media" } & Media)
  | { t: "error"; message: string }
  | { t: "closed"; reason: "gone" | "removed" | "full" }
  | SocialEvent;

export interface PersonView {
  id: string;
  name: string;
  bot: boolean;
  seat: number | null;
  chips: number;
  /** Lifetime result at this table: chips held or in play, minus chips bought. */
  net: number;
  connected: boolean;
  away: boolean;
  standing: boolean;
  /** null entries are face-down cards. */
  cards: (Card | null)[];
  inHand: boolean;
  folded: boolean;
  shown: boolean;
  mucked: boolean;
  allIn: boolean;
  bet: number;
  lastAction: string | null;
}

export interface View {
  code: string;
  config: Config;
  you: string;
  hostId: string | null;
  running: boolean;
  people: PersonView[];
  handNo: number;
  dealer: string | null;
  hand: {
    board: Card[];
    turn: string | null;
    currentBet: number;
    /** All chips committed this hand, including bets not yet collected. */
    pot: number;
    result: Result | null;
  } | null;
  legal: Legal | null;
  /** You may show or muck your hand now. */
  canShow: boolean;
  seq: number;
  /** Milliseconds left on the turn clock when this was sent. */
  turnLeft: number | null;
}

/** What one person is allowed to know. Hidden cards, the deck and tokens never leave the server. */
export function viewFor(t: Table, viewerId: string, now: number): View {
  const h = t.hand;
  const viewer = t.people.find((p) => p.id === viewerId);
  const visible = (p: Person) => p.id === viewerId || p.shown || (!!h?.reveal && !p.folded);
  // A result names each hand's cards, so secret hands are left out of it.
  const result = h?.result && {
    ...h.result,
    hands: Object.fromEntries(Object.entries(h.result.hands).filter(([id]) => t.people.some((p) => p.id === id && visible(p)))),
  };
  return {
    code: t.code,
    config: t.config,
    you: viewerId,
    hostId: effectiveHost(t),
    running: t.running,
    handNo: t.handNo,
    seq: t.seq,
    dealer: h ? (t.people.find((p) => p.inHand && p.seat === t.button)?.id ?? null) : null,
    people: t.people.filter((p) => !p.removed || p.inHand).map((p) => {
      return {
        id: p.id, name: p.name, bot: !!p.bot, seat: p.seat, chips: p.chips, net: p.chips + p.committed - p.bought,
        connected: p.connected, away: !!p.away, standing: p.standing,
        cards: visible(p) ? p.cards : p.folded || p.mucked ? [] : p.cards.map(() => null),
        inHand: p.inHand, folded: p.folded, shown: p.shown, mucked: !!p.mucked, allIn: p.allIn, bet: p.bet, lastAction: p.lastAction,
      };
    }),
    hand: h && {
      board: h.board, turn: h.turn, currentBet: h.currentBet, result: result ?? null,
      pot: h.result ? h.result.winners.reduce((s, w) => s + w.amount, 0) : t.people.reduce((s, p) => s + p.committed, 0),
    },
    legal: viewer ? legal(t, viewer) : null,
    canShow: !!viewer && canShow(t, viewer),
    turnLeft: t.timer?.kind === "turn" ? Math.max(0, t.timer.at - now) : null,
  };
}
