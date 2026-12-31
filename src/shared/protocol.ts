import * as B from "./blackjack.ts";
import type { Card } from "./cards.ts";
import type { Media } from "./media.ts";
import { canShow, FOLD_WIN_PAUSE, legal, RUNOUT_PAUSE, SHOWDOWN_PAUSE, STREET_PAUSE, type Action, type Config, type Legal, type Person, type Result, type Table } from "./engine.ts";
import type { HouseConfig } from "./house.ts";
import { effectiveHost, type GameEvent, type Member, type Past } from "./people.ts";
import * as R from "./roulette.ts";

/** Every room has a table for each of these. */
export const GAMES = { poker: "Poker", blackjack: "Blackjack", roulette: "Roulette" } as const;
export type Game = keyof typeof GAMES;
export const GAME_IDS = Object.keys(GAMES) as Game[];
export type AnyTable = Table | B.Table | R.Table;
export type AnyConfig = AnyTable["config"];
export type AnyMove = Action | B.Move | R.Move;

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
  | { t: "act"; game: Game; seq: number; action: AnyMove }
  | { t: "sit" | "stand" | "start" | "pause"; game: Game }
  | { t: "rebuy" | "show" | "muck" | "addBot" | "removeBots" }
  | { t: "away"; game: Game; away: boolean }
  | { t: "settings"; game: Game; config: AnyConfig }
  | { t: "kick"; id: string }
  | { t: "chat"; text: string }
  | { t: "react"; emoji: string }
  /** A built-in sticker or sound, `mediaRef` of a player's own, or `textRef` of typed words. */
  | { t: "sound"; sound: string }
  | { t: "unshare"; id: string }
  | { t: "uploads"; on: boolean }
  | ({ t: "sticker"; game: Game; sticker: string; x: number; y: number } & Anchored)
  | ({ t: "draw"; game: Game } & InkChunk);

/**
 * Everyone sees themselves at the bottom, so anything placed by a seat is stored
 * as an offset from that seat. Without an anchor, positions are percent of the table.
 * On the roulette layout they are percent of the layout: x along the numbers, y across them from 3 to 1.
 */
export interface Anchored { anchor: string | null }
/** Used as an anchor in place of a person's id. */
export const ON_LAYOUT = "layout";
/** What a player may anchor to: the roulette layout, or somebody's seat. Anything else counts as no anchor. */
export const anchorOf = (game: Game, people: { id: string; seat: number | null }[], anchor: unknown): string | null =>
  (game === "roulette" && anchor === ON_LAYOUT) || people.some((p) => p.id === anchor && p.seat !== null) ? anchor as string : null;
/** The next few points of a line. Chunks with the same stroke number join up. */
export interface InkChunk extends Anchored { stroke: number; color: string; points: number[] }

export type SocialEvent =
  | { t: "chat"; message: ChatMessage }
  | { t: "react"; from: string; emoji: string }
  | { t: "sound"; from: string; name: string; sound: string }
  | ({ t: "sticker"; game: Game; from: string; sticker: string; x: number; y: number } & Anchored)
  | ({ t: "draw"; game: Game; from: string } & InkChunk);

/** What just happened, at each table where something did. */
export type RoomEvents = Partial<Record<Game, GameEvent[]>>;

export type ServerMessage =
  | { t: "state"; view: RoomView; events: RoomEvents }
  | { t: "history"; messages: ChatMessage[] }
  | ({ t: "media" } & Media)
  | { t: "error"; message: string }
  | { t: "closed"; reason: "gone" | "removed" | "full" }
  | SocialEvent;

/** What every game shows about a person. */
export interface MemberView {
  id: string;
  name: string;
  bot: boolean;
  seat: number | null;
  chips: number;
  /** Chips held or in play at this table, minus chips bought. A room's own list counts every table. */
  net: number;
  /** Times they bought back in. */
  rebuys: number;
  connected: boolean;
  away: boolean;
  standing: boolean;
  lastAction: string | null;
}

/** What every game shows about the table. */
export interface TableView {
  code: string;
  you: string;
  hostId: string | null;
  running: boolean;
  people: MemberView[];
  handNo: number;
  seq: number;
  /** Milliseconds left to decide when this was sent. */
  turnLeft: number | null;
  /** Nobody has to do anything: the table is showing cards and will carry on by itself. In milliseconds. */
  pause: { left: number; total: number } | null;
}

export type AnyView = View | BlackjackView | RouletteView;

/** Someone in the room, whatever they play. */
export interface RoomPerson extends Pick<MemberView, "id" | "name" | "bot" | "chips" | "net" | "rebuys" | "connected"> {
  /** The games they have a seat in. */
  playing: Game[];
}

export interface RoomView {
  code: string;
  you: string;
  hostId: string | null;
  startingChips: number;
  people: RoomPerson[];
  /** You may buy back in: too few chips to play, and none still in play anywhere. */
  canRebuy: boolean;
  /** Games you may start or resume. */
  canStart: Game[];
  games: { poker: View; blackjack: BlackjackView; roulette: RouletteView };
}

export interface PersonView extends MemberView {
  /** null entries are face-down cards. */
  cards: (Card | null)[];
  inHand: boolean;
  folded: boolean;
  shown: boolean;
  mucked: boolean;
  allIn: boolean;
  bet: number;
}

export interface View extends TableView {
  game: "poker";
  config: Config;
  people: PersonView[];
  dealer: string | null;
  /** Only whoever came out ahead, and you. If everyone split the pot evenly, that is all of them. */
  history: Past[];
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
}

/** What the games against the house have in common. */
export interface HouseView extends TableView {
  config: HouseConfig;
  round: { phase: string } | null;
  canRebuy: boolean;
}

export interface PlayerView extends MemberView {
  bet: number;
  hands: Pick<B.PlayHand, "cards" | "bet" | "outcome">[];
  insurance: number;
  won: number | null;
}

export interface BlackjackView extends HouseView {
  game: "blackjack";
  config: B.Config;
  history: Past[];
  people: PlayerView[];
  round: {
    phase: B.Round["phase"];
    /** null is the dealer's face-down card. */
    dealer: (Card | null)[];
    turn: string | null;
    hand: number;
  } | null;
  options: B.Options;
}

export interface RoulettePlayerView extends MemberView {
  /** Everything on the layout, together and spot by spot. */
  bet: number;
  bets: R.Bets;
  ready: boolean;
  won: number | null;
}

export interface RouletteView extends HouseView {
  game: "roulette";
  /** With your own win or loss, or null if you weren't playing. */
  history: { no: number; pocket: R.Pocket; won: number | null }[];
  people: RoulettePlayerView[];
  round: R.Round | null;
  /** Where the ball is. During a spin, where it is about to land: betting has closed by then. */
  pocket: R.Pocket | null;
  /** null while you can't bet. */
  options: R.Options | null;
}

/** What one person is allowed to know. Hidden cards, the deck and tokens never leave the server. */
export function viewFor(t: Table, viewerId: string, now: number): View;
export function viewFor(t: B.Table, viewerId: string, now: number): BlackjackView;
export function viewFor(t: R.Table, viewerId: string, now: number): RouletteView;
export function viewFor(t: AnyTable, viewerId: string, now: number): AnyView;
export function viewFor(t: AnyTable, viewerId: string, now: number): AnyView {
  switch (t.game) {
    case "poker": return pokerView(t, viewerId, now);
    case "blackjack": return blackjackView(t, viewerId, now);
    case "roulette": return rouletteView(t, viewerId, now);
  }
}

const memberView = (p: Member, inPlay: number): Omit<MemberView, "lastAction"> => ({
  id: p.id, name: p.name, bot: !!p.bot, seat: p.seat, chips: p.chips, net: p.chips + inPlay - p.bought, rebuys: p.rebuys ?? 0,
  connected: p.connected, away: !!p.away, standing: p.standing,
});

const tableView = (t: AnyTable, viewerId: string) => ({
  code: t.code, you: viewerId, hostId: effectiveHost(t), running: t.running, handNo: t.handNo, seq: t.seq,
});

const timeLeft = (t: AnyTable, now: number) => Math.max(0, t.timer!.at - now);
const pauseOf = (at: number, now: number, total: number) => ({ left: Math.min(total, Math.max(0, at - now)), total });

/** In blackjack only the dealer's second card and the undealt cards are secret. */
function blackjackView(t: B.Table, viewerId: string, now: number): BlackjackView {
  const r = t.round;
  const viewer = t.people.find((p) => p.id === viewerId);
  const waiting = t.timer && ["bets", "insurance", "turn"].includes(t.timer.kind);
  return {
    ...tableView(t, viewerId), game: "blackjack", config: t.config, history: t.history,
    people: t.people.filter((p) => !p.removed || p.hands.length).map((p) => ({
      ...memberView(p, B.atStake(t, p)),
      bet: p.bet, insurance: p.insurance ?? 0, won: p.won, lastAction: p.lastAction,
      hands: p.hands.map(({ cards, bet, outcome }) => ({ cards, bet, outcome })),
    })),
    round: r && { phase: r.phase, dealer: r.dealer.map((c, i) => (i === 1 && !r.holeUp ? null : c)), turn: r.turn, hand: r.hand },
    options: viewer ? B.options(t, viewer) : { bet: null, insure: null, moves: [] },
    canRebuy: !!viewer && B.canRebuy(t, viewer),
    turnLeft: waiting ? timeLeft(t, now) : null,
    pause: r && t.timer && !waiting
      ? pauseOf(t.timer.at, now, r.phase === "deal" ? B.DEAL_PAUSE : r.phase === "dealer" ? B.DEALER_PAUSE : B.RESULT_PAUSE) : null,
  };
}

/** Nothing on a roulette table is secret: the pocket isn't chosen until betting has closed. */
function rouletteView(t: R.Table, viewerId: string, now: number): RouletteView {
  const r = t.round;
  const viewer = t.people.find((p) => p.id === viewerId);
  const betting = t.timer?.kind === "bets";
  return {
    ...tableView(t, viewerId), game: "roulette", config: t.config,
    history: t.history.map(({ no, pocket, players }) => ({ no, pocket, won: players.find((p) => p.id === viewerId)?.won ?? null })),
    people: t.people.filter((p) => !p.removed || R.inRound(t, p)).map((p) => ({
      ...memberView(p, R.atStake(t, p)), bet: p.bet, bets: p.bets, ready: p.ready, won: p.won, lastAction: p.lastAction,
    })),
    round: r && { phase: r.phase },
    pocket: t.pocket,
    options: viewer ? R.options(t, viewer) : null,
    canRebuy: !!viewer && R.canRebuy(t, viewer),
    turnLeft: betting ? timeLeft(t, now) : null,
    pause: r && t.timer && !betting ? pauseOf(t.timer.at, now, r.phase === "spin" ? R.SPIN_PAUSE : R.RESULT_PAUSE) : null,
  };
}

function pokerView(t: Table, viewerId: string, now: number): View {
  const h = t.hand;
  const viewer = t.people.find((p) => p.id === viewerId);
  const visible = (p: Person) => p.id === viewerId || p.shown || (!!h?.reveal && !p.folded);
  // A result names each hand's cards, so secret hands are left out of it.
  const result = h?.result && {
    ...h.result,
    hands: Object.fromEntries(Object.entries(h.result.hands).filter(([id]) => t.people.some((p) => p.id === id && visible(p)))),
  };
  return {
    ...tableView(t, viewerId), game: "poker", config: t.config,
    history: t.history.map(({ no, players }) => ({ no, players: players.filter((p) => p.won > 0 || p.id === viewerId || players.every((x) => x.won === 0)) })),
    dealer: h ? (t.people.find((p) => p.inHand && p.seat === t.button)?.id ?? null) : null,
    people: t.people.filter((p) => !p.removed || p.inHand).map((p) => {
      return {
        ...memberView(p, p.committed),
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
    turnLeft: t.timer?.kind === "turn" ? timeLeft(t, now) : null,
    pause: h && t.timer && t.timer.kind !== "turn"
      ? pauseOf(t.timer.at, now, h.result ? (h.result.showdown ? SHOWDOWN_PAUSE : FOLD_WIN_PAUSE) : h.reveal ? RUNOUT_PAUSE : STREET_PAUSE) : null,
  };
}
