/**
 * A room: the same people around all of the games at once, with one pile of chips each.
 * Every game keeps its own table and rules. The room carries each player's chips from one
 * table to the others after every change, so the rules never need to know about each other.
 * Pure state + functions, like the games themselves.
 */
import * as bots from "./bots.ts";
import { showOrMuck, type Person } from "./engine.ts";
import { rulesFor, type AnyCtx, type Rules } from "./games.ts";
import { effectiveHost, enter, find, newMember, passHost, RuleError, type Member } from "./people.ts";
import { GAME_IDS, GAMES, viewFor, type AnyConfig, type AnyMove, type AnyTable, type Game, type RoomEvents, type RoomView } from "./protocol.ts";

export const DEFAULT_CHIPS = 1000;

type Tables = { [G in Game]: Extract<AnyTable, { game: G }> };
export interface Room {
  code: string;
  config: { startingChips: number };
  hostId: string | null;
  /** The only place tokens are kept. Seats belong to the tables, so `seat` is always null here. */
  people: Member[];
  tables: Tables;
  /** Games the host has stopped. Only the host may resume those. */
  paused: Game[];
}

export type RoomCtx = Omit<AnyCtx, "events"> & { events: RoomEvents };

export function newRoom(code: string): Room {
  const tables = Object.fromEntries(GAME_IDS.map((g) => [g, rulesFor(g).newTable(code)])) as unknown as Tables;
  return { code, config: { startingChips: DEFAULT_CHIPS }, hostId: null, people: [], tables, paused: [] };
}

/** A table saved before there were rooms becomes a room with that game going on in it. */
export function roomFrom(t: AnyTable): Room {
  const room = newRoom(t.code);
  room.config.startingChips = t.config.startingChips;
  room.hostId = t.hostId;
  Object.assign(room.tables, { [t.game]: t });
  for (const g of GAME_IDS) room.tables[g].config.startingChips = t.config.startingChips;
  for (const m of t.people) {
    const { token } = m;
    m.token = "";
    if (m.removed) continue;
    const p: Member = { ...newMember(m.id, token, m.name), chips: m.chips, bought: m.bought, rebuys: m.rebuys, connected: m.connected, bot: m.bot };
    if (!p.bought) p.chips = p.bought = room.config.startingChips;
    room.people.push(p);
    if (!p.bot) for (const g of GAME_IDS) if (g !== t.game) rulesFor(g).addPerson(room.tables[g], p.id, "", p.name);
    share(room, p);
  }
  return room;
}

const membersOf = (room: Room, id: string) => GAME_IDS.flatMap((g) => {
  const m = find<Member>(room.tables[g], id);
  return m ? [{ game: g, m }] : [];
});

/** Tells every table what someone is called, whether they're here and how many chips they have. */
function share(room: Room, p: Member) {
  const { name, chips, bought, rebuys, connected } = p;
  for (const { m } of membersOf(room, p.id)) Object.assign(m, { name, chips, bought, rebuys, connected });
}

/** Everything that happens at one table goes through here, so that chips won or bet there count at the others. */
function on<T>(room: Room, game: Game, ctx: RoomCtx, run: (t: AnyTable, rules: Rules, ctx: AnyCtx) => T): T {
  const t = room.tables[game];
  const result = run(t, rulesFor(game), { ...ctx, events: (ctx.events[game] ??= []) });
  for (const { id, chips, bought, rebuys } of t.people) {
    const p = find(room, id);
    if (!p || (p.chips === chips && p.bought === bought)) continue;
    Object.assign(p, { chips, bought, rebuys });
    share(room, p);
  }
  return result;
}

/** Chips won in one game can make another possible again. */
export function scheduleAll(room: Room, ctx: RoomCtx) {
  for (const g of GAME_IDS) on(room, g, ctx, (t, rules, c) => rules.scheduleNext(t, c));
}

const memberAt = (t: AnyTable, p: Member) => find<Member>(t, p.id)!;

// ---------------------------------------------------------------- people

export const hostOf = (room: Room) => effectiveHost(room);
function hostOnly(room: Room, p: Member) {
  if (hostOf(room) !== p.id) throw new RuleError("Only the host can do that.");
}

/** Everyone gets their chips at the door, and picks what to play from there. */
export function join(room: Room, id: string, token: string, name: string): Member {
  const p = newMember(id, token, name);
  p.chips = p.bought = room.config.startingChips;
  enter(room, p);
  for (const g of GAME_IDS) rulesFor(g).addPerson(room.tables[g], id, "", name);
  share(room, p);
  return p;
}

export function rejoin(room: Room, p: Member, name: string, ctx: RoomCtx) {
  p.connected = true;
  p.name = name;
  share(room, p);
  for (const { game, m } of membersOf(room, p.id)) {
    if (m.away === "timeout") on(room, game, ctx, (t, rules, c) => rules.setAway(t, m, false, c));
  }
}

/** Their connection closed. */
export function dropped(room: Room, p: Member, ctx: RoomCtx) {
  p.connected = false;
  for (const { game, m } of membersOf(room, p.id)) on(room, game, ctx, (t, rules, c) => rules.dropped(t, m, c));
  // Someone who only looked around has nothing to come back to.
  const idle = membersOf(room, p.id).every(({ m }) => m.seat === null) && p.chips === p.bought && !p.rebuys;
  if (idle && room.hostId !== p.id) remove(room, p, ctx);
}

export function remove(room: Room, p: Member, ctx: RoomCtx) {
  for (const { game, m } of membersOf(room, p.id)) on(room, game, ctx, (t, rules, c) => rules.remove(t, m, c));
  room.people = room.people.filter((x) => x !== p);
  passHost(room, p);
}

export function addBot(room: Room, p: Member, id: string, ctx: RoomCtx) {
  hostOnly(room, p);
  on(room, "poker", ctx, (_, __, c) => {
    const { name, chips, bought } = bots.addBot(room.tables.poker, id, "", c);
    room.people.push({ ...newMember(id, "", name), bot: true, chips, bought });
  });
}

export function removeBots(room: Room, p: Member, ctx: RoomCtx) {
  hostOnly(room, p);
  for (const x of room.people.filter((x) => x.bot)) remove(room, x, ctx);
}

export const nextBot = (room: Room) => bots.nextBot(room.tables.poker);
export const playBot = (room: Room, bot: Person, ctx: RoomCtx) => on(room, "poker", ctx, (_, __, c) => bots.playBot(room.tables.poker, bot, c));

// ---------------------------------------------------------------- chips

/** Chips out of someone's pile that haven't been settled yet, in every game together. */
const atStake = (room: Room, id: string) =>
  membersOf(room, id).reduce((sum, { game, m }) => sum + rulesFor(game).atStake(room.tables[game], m), 0);

/** The game that would let them buy back in, once nothing they've bet anywhere can still come back. */
const rebuyAt = (room: Room, p: Member) =>
  atStake(room, p.id) > 0 ? undefined : membersOf(room, p.id).find(({ game, m }) => rulesFor(game).canRebuy(room.tables[game], m));

export function rebuy(room: Room, p: Member, ctx: RoomCtx) {
  const at = rebuyAt(room, p);
  if (!at) throw new RuleError("You can buy back in once you're too low on chips to play, with no bets left on any table.");
  on(room, at.game, ctx, (t, rules, c) => rules.rebuy(t, at.m, c));
}

/** Bets that could still be taken back, in the games against the house. */
const openBets = (room: Room, id: string) => ([room.tables.blackjack, room.tables.roulette]).reduce((sum, t) =>
  sum + (t.round?.phase === "bets" ? t.people.find((p) => p.id === id)?.bet ?? 0 : 0), 0);

// ---------------------------------------------------------------- playing

export function act(room: Room, game: Game, p: Member, move: AnyMove, ctx: RoomCtx) {
  on(room, game, ctx, (t, rules, c) => {
    const m = memberAt(t, p);
    // Otherwise you could call for less than the bet, then take the rest of your chips back from another table.
    const cost = move.kind === "raise" ? move.to - (m as Person).bet : move.kind === "call" && t.game === "poker" ? (t.hand?.currentBet ?? 0) - (m as Person).bet : 0;
    if (t.game === "poker" && t.hand?.turn === p.id && cost > 0 && cost >= m.chips && openBets(room, p.id) > 0)
      throw new RuleError("To go all in, first take back your open bets in other games, or wait until betting there closes.");
    rules.act(t, m, move, c);
  });
}

export function sit(room: Room, game: Game, p: Member, ctx: RoomCtx) {
  if (!on(room, game, ctx, (t, rules, c) => rules.sit(t, memberAt(t, p), c))) throw new RuleError("Every seat is taken.");
}
export const stand = (room: Room, game: Game, p: Member, ctx: RoomCtx) => on(room, game, ctx, (t, rules, c) => rules.stand(t, memberAt(t, p), c));
export const setAway = (room: Room, game: Game, p: Member, away: boolean, ctx: RoomCtx) =>
  on(room, game, ctx, (t, rules, c) => rules.setAway(t, memberAt(t, p), away, c));
export const show = (room: Room, p: Member, up: boolean, ctx: RoomCtx) =>
  on(room, "poker", ctx, (_, __, c) => showOrMuck(room.tables.poker, find(room.tables.poker, p.id)!, up, c));

/** Whoever sits at a game may start it, so nobody waits for a host who is busy with another. */
const canStart = (room: Room, game: Game, id: string) =>
  !room.tables[game].running && (hostOf(room) === id || (!room.paused.includes(game) && find<Member>(room.tables[game], id)?.seat != null));

export function start(room: Room, game: Game, p: Member, ctx: RoomCtx) {
  if (!canStart(room, game, p.id)) throw new RuleError("Only the host can do that.");
  on(room, game, ctx, (t, rules, c) => rules.setRunning(t, true, c));
  room.paused = room.paused.filter((g) => g !== game);
}

export function pause(room: Room, game: Game, p: Member, ctx: RoomCtx) {
  hostOnly(room, p);
  on(room, game, ctx, (t, rules, c) => rules.setRunning(t, false, c));
  room.paused = [...new Set([...room.paused, game])];
}

/** One game's settings. The starting chips among them are the room's, and so the same for every game. */
export function configure(room: Room, game: Game, p: Member, c: AnyConfig, ctx: RoomCtx) {
  hostOnly(room, p);
  for (const g of GAME_IDS) {
    const t = room.tables[g];
    if (g !== game && c.startingChips < (t.game === "poker" ? t.config.bigBlind * 2 : t.config.minBet))
      throw new RuleError(`Those starting chips are too few for the limits in ${GAMES[g].toLowerCase()}.`);
  }
  // Nobody has played yet, so everyone's chips can simply follow the setting.
  const fresh = GAME_IDS.every((g) => {
    const t = room.tables[g];
    return t.handNo === 0 && !(t.game === "poker" ? t.hand : t.round);
  });
  on(room, game, ctx, (t, rules, x) => rules.configure(t, c, x));
  const { startingChips } = room.tables[game].config;
  room.config.startingChips = startingChips;
  for (const g of GAME_IDS) room.tables[g].config.startingChips = startingChips;
  if (!fresh) return;
  for (const x of room.people) {
    x.chips = x.bought = startingChips;
    share(room, x);
  }
}

/** Run whatever is due at any of the tables. */
export function tick(room: Room, ctx: RoomCtx) {
  for (const g of GAME_IDS) on(room, g, ctx, (t, rules, c) => rules.tick(t, c));
}

// ---------------------------------------------------------------- what people see

/** What one person is allowed to know. Everything about the games themselves comes from `viewFor`. */
export function roomView(room: Room, viewerId: string, now: number): RoomView {
  const hostId = hostOf(room);
  const viewer = find(room, viewerId);
  return {
    code: room.code, you: viewerId, hostId, startingChips: room.config.startingChips,
    people: room.people.map((p) => ({
      id: p.id, name: p.name, bot: !!p.bot, chips: p.chips, net: p.chips + atStake(room, p.id) - p.bought, rebuys: p.rebuys ?? 0,
      connected: p.connected, playing: membersOf(room, p.id).filter(({ m }) => m.seat !== null).map(({ game }) => game),
    })),
    canRebuy: !!viewer && !!rebuyAt(room, viewer),
    canStart: GAME_IDS.filter((g) => canStart(room, g, viewerId)),
    games: Object.fromEntries(GAME_IDS.map((g) => [g, { ...viewFor(room.tables[g], viewerId, now), hostId }])) as unknown as RoomView["games"],
  };
}
