import { describe, expect, it } from "vitest";
import { randomInt, shuffledDeck } from "./cards.ts";
import * as E from "./engine.ts";
import type { Member } from "./people.ts";
import { GAME_IDS, type Game } from "./protocol.ts";
import * as Rm from "./room.ts";
import { WHEEL } from "./roulette.ts";

function setup(people: number, pocket?: string) {
  const room = Rm.newRoom("BCDFGH");
  const ctx: Rm.RoomCtx = { now: 0, shuffle: shuffledDeck, random: (n) => (pocket ? WHEEL.indexOf(pocket) : randomInt(n)), events: {} };
  const p = Array.from({ length: people }, (_, i) => Rm.join(room, `p${i}`, `secret-token-${i}`, `P${i}`));
  const next = (g: Game) => {
    ctx.now = room.tables[g].timer!.at;
    Rm.tick(room, ctx);
    Rm.scheduleAll(room, ctx);
  };
  /** Everyone sits down and the first hand or round opens. */
  const open = (g: Game) => {
    for (const x of p) Rm.sit(room, g, x, ctx);
    Rm.start(room, g, p[0]!, ctx);
    next(g);
  };
  const place = (x: Member, amount: number, spot = "red") => Rm.act(room, "roulette", x, { kind: "place", spot, amount }, ctx);
  const view = (x: Member) => Rm.roomView(room, x.id, ctx.now);
  return { room, ctx, p, next, open, place, view };
}
const chipsAt = (room: Rm.Room, id: string) => GAME_IDS.map((g) => (room.tables[g].people as Member[]).find((m) => m.id === id)!.chips);

describe("one pile of chips", () => {
  it("is the same at every table, and counts bets on all of them", () => {
    const { room, p, open, place, view, ctx } = setup(2, "1");
    open("roulette");
    open("blackjack");
    place(p[0]!, 100);
    expect(chipsAt(room, "p0")).toEqual([900, 900, 900]);
    Rm.act(room, "blackjack", p[0]!, { kind: "bet", amount: 300 }, ctx);
    expect(p[0]!.chips).toBe(600);
    expect(() => place(p[0]!, 401)).toThrow();
    expect(view(p[1]!).people[0]).toMatchObject({ chips: 600, net: 0, playing: ["blackjack", "roulette"] });
    expect(chipsAt(room, "p1")).toEqual([1000, 1000, 1000]);
  });

  it("carries winnings to the other games", () => {
    const { room, ctx, p, next, open, place } = setup(1, "1");
    open("roulette");
    place(p[0]!, 100);
    Rm.act(room, "roulette", p[0]!, { kind: "done" }, ctx);
    next("roulette");
    expect(chipsAt(room, "p0")).toEqual([1100, 1100, 1100]);
  });

  it("returns a bet that fell under the minimum because the rest was spent elsewhere", () => {
    const { room, p, next, open, place, ctx } = setup(1);
    room.tables.blackjack.config.maxBet = 1000;
    open("roulette");
    open("blackjack");
    place(p[0]!, 5);
    Rm.act(room, "blackjack", p[0]!, { kind: "bet", amount: 995 }, ctx);
    expect(p[0]!.chips).toBe(0);
    // Keep blackjack from finishing first.
    room.tables.blackjack.timer = null;
    next("roulette");
    expect(p[0]!.chips).toBe(5);
    expect(room.tables.roulette.round).toBeNull();
  });

  it("allows buying back in only when nothing is left in play anywhere", () => {
    const { room, ctx, p, next, open, place, view } = setup(1, "2");
    room.tables.roulette.config.maxBet = 1000;
    open("roulette");
    Rm.sit(room, "poker", p[0]!, ctx);
    place(p[0]!, 1000);
    expect(view(p[0]!).canRebuy).toBe(false);
    expect(() => Rm.rebuy(room, p[0]!, ctx)).toThrow();
    Rm.act(room, "roulette", p[0]!, { kind: "done" }, ctx);
    next("roulette");
    expect(view(p[0]!).canRebuy).toBe(true);
    Rm.rebuy(room, p[0]!, ctx);
    expect(p[0]).toMatchObject({ chips: 1000, bought: 2000, rebuys: 1 });
    expect(chipsAt(room, "p0")).toEqual([1000, 1000, 1000]);
    expect(() => Rm.rebuy(room, p[0]!, ctx)).toThrow();
  });

  it("stops you going all in at poker with chips you could still take back", () => {
    const { room, ctx, p, open, place, next } = setup(2);
    open("poker");
    open("roulette");
    const t = room.tables.poker;
    const [first, second] = t.hand!.turn === "p0" ? [p[0]!, p[1]!] : [p[1]!, p[0]!];
    Rm.act(room, "poker", first, { kind: "raise", to: 800 }, ctx);
    place(second, 500);
    expect(() => Rm.act(room, "poker", second, { kind: "call" }, ctx)).toThrow("open bets");
    expect(t.hand!.turn).toBe(second.id);
    // Once those bets can't come back, they are simply gone, and a call is for what is left.
    t.timer!.at = 1e9;
    next("roulette");
    expect(room.tables.roulette.round?.phase).toBe("spin");
    Rm.act(room, "poker", second, { kind: "call" }, ctx);
    expect(E.find(t, second.id)).toMatchObject({ allIn: true, committed: 500, chips: 0 });
  });
});

describe("the room", () => {
  it("lets any seated player start a game, but only the host resume one they paused", () => {
    const { room, ctx, p, view } = setup(2);
    expect(() => Rm.start(room, "roulette", p[1]!, ctx)).toThrow("host");
    Rm.sit(room, "roulette", p[1]!, ctx);
    expect(view(p[1]!).canStart).toEqual(["roulette"]);
    Rm.start(room, "roulette", p[1]!, ctx);
    expect([room.tables.roulette.running, room.tables.poker.running]).toEqual([true, false]);
    expect(() => Rm.pause(room, "roulette", p[1]!, ctx)).toThrow("host");
    Rm.pause(room, "roulette", p[0]!, ctx);
    expect(() => Rm.start(room, "roulette", p[1]!, ctx)).toThrow("host");
    Rm.start(room, "roulette", p[0]!, ctx);
    expect(room.paused).toEqual([]);
  });

  it("shares starting chips between games, and leaves piles alone once anyone has played", () => {
    const { room, ctx, p, open } = setup(2);
    const poker = () => room.tables.poker.config;
    expect(() => Rm.configure(room, "poker", p[1]!, { ...poker(), startingChips: 500 }, ctx)).toThrow("host");
    expect(() => Rm.configure(room, "blackjack", p[0]!, { ...room.tables.blackjack.config, startingChips: 15 }, ctx)).toThrow("poker");
    Rm.configure(room, "poker", p[0]!, { ...poker(), startingChips: 500 }, ctx);
    expect(chipsAt(room, "p1")).toEqual([500, 500, 500]);
    expect(GAME_IDS.map((g) => room.tables[g].config.startingChips)).toEqual([500, 500, 500]);
    open("roulette");
    Rm.configure(room, "poker", p[0]!, { ...poker(), startingChips: 800 }, ctx);
    expect(p.map((x) => x.chips)).toEqual([500, 500]);
    expect(Rm.join(room, "late", "secret-token-x", "Late").chips).toBe(800);
  });

  it("removes someone from every game, and passes the host on", () => {
    const { room, ctx, p, open } = setup(3);
    open("poker");
    open("roulette");
    Rm.remove(room, p[0]!, ctx);
    expect(Rm.hostOf(room)).toBe("p1");
    expect(room.people.map((x) => x.id)).toEqual(["p1", "p2"]);
    expect(room.tables.roulette.people.map((x) => x.id)).toEqual(["p1", "p2"]);
    expect(E.find(room.tables.poker, "p0")).toMatchObject({ removed: true, folded: true });
  });

  it("forgets visitors who never played, but not players or the host", () => {
    const { room, ctx, p } = setup(3);
    Rm.sit(room, "blackjack", p[1]!, ctx);
    for (const x of p) Rm.dropped(room, x, ctx);
    expect(room.people.map((x) => x.id)).toEqual(["p0", "p1"]);
  });

  it("gives poker bots their own chips and takes them away again", () => {
    const { room, ctx, p, view } = setup(1);
    expect(() => Rm.addBot(room, { ...p[0]!, id: "x" }, "b", ctx)).toThrow("host");
    Rm.addBot(room, p[0]!, "bot1", ctx);
    expect(view(p[0]!).people[1]).toMatchObject({ bot: true, chips: 1000, net: 0, playing: ["poker"] });
    Rm.removeBots(room, p[0]!, ctx);
    expect([room.people.length, room.tables.poker.people.length]).toEqual([1, 1]);
  });

  it("never sends tokens, the deck or another player's cards", () => {
    const { room, p, open, view } = setup(2);
    open("poker");
    open("blackjack");
    const sent = JSON.stringify(view(p[1]!));
    expect(sent).not.toContain("secret-token");
    expect(sent).not.toMatch(/"(token|deck|shoe)"/);
    expect(view(p[1]!).games.poker.people[0]!.cards).toEqual([null, null]);
    for (const c of E.find(room.tables.poker, "p0")!.cards) expect(sent).not.toContain(c);
  });

  it("takes over a table saved before there were rooms", () => {
    const t = E.newTable("BCDFGH");
    const ctx = { now: 0, shuffle: shuffledDeck, events: [] };
    const [a, b] = ["a", "b"].map((id) => E.addPerson(t, id, `secret-token-${id}`, id));
    for (const x of [a!, b!]) E.sit(t, x, ctx);
    E.setRunning(t, true, ctx);
    ctx.now = t.timer!.at;
    E.tick(t, ctx);
    const room = Rm.roomFrom(structuredClone(t));
    expect(room.people.map((x) => x.token)).toEqual(["secret-token-a", "secret-token-b"]);
    expect(room.tables.poker.hand).toEqual(t.hand);
    expect(chipsAt(room, "a")).toEqual([a!.chips, a!.chips, a!.chips]);
    expect(room.tables.poker.people.every((x) => !x.token)).toBe(true);
  });
});

it("keeps every pile right through random play in all three games at once", () => {
  for (let run = 0; run < 25; run++) {
    const { room, ctx, p, view } = setup(4);
    for (let i = 0; i < 3; i++) Rm.addBot(room, p[0]!, `b${i}`, ctx);
    for (const g of GAME_IDS) {
      for (const x of p) Rm.sit(room, g, x, ctx);
      Rm.start(room, g, p[0]!, ctx);
    }
    const attempt = (f: () => void) => {
      try { f(); } catch (e) { if (!(e instanceof E.RuleError)) throw e; }
    };
    const counted = { blackjack: 0, roulette: 0 };
    let fromHouse = 0;
    for (let step = 0; step < 1500; step++) {
      const x = p[randomInt(4)]!;
      const { poker, blackjack, roulette } = view(x).games;
      const r = randomInt(12);
      const bot = Rm.nextBot(room);
      if (bot) Rm.playBot(room, bot, ctx);
      else if (r < 3 && poker.legal) attempt(() => Rm.act(room, "poker", x, r === 0 ? { kind: "raise", to: poker.legal!.maxTo } : { kind: poker.legal!.canCheck ? "check" : "call" }, ctx));
      else if (r < 5 && blackjack.options.bet) attempt(() => Rm.act(room, "blackjack", x, { kind: "bet", amount: blackjack.options.bet!.max }, ctx));
      else if (r < 6 && blackjack.options.moves.length) attempt(() => Rm.act(room, "blackjack", x, { kind: blackjack.options.moves[randomInt(blackjack.options.moves.length)]! }, ctx));
      else if (r < 8 && roulette.options) attempt(() => Rm.act(room, "roulette", x, r === 6 ? { kind: "done" } : { kind: "place", spot: "red", amount: 1 + randomInt(400) }, ctx));
      else if (r === 8) attempt(() => Rm.rebuy(room, x, ctx));
      else if (r === 9) for (const g of GAME_IDS) attempt(() => (randomInt(3) ? Rm.setAway(room, g, x, false, ctx) : Rm.stand(room, g, x, ctx)));
      else if (r === 10) for (const g of GAME_IDS) attempt(() => Rm.sit(room, g, x, ctx));
      else {
        const due = GAME_IDS.flatMap((g) => room.tables[g].timer?.at ?? []);
        if (due.length) ctx.now = Math.max(ctx.now, Math.min(...due));
        Rm.tick(room, ctx);
      }
      Rm.scheduleAll(room, ctx);
      // Plain comparisons: an `expect` for every player at every step takes seconds.
      const wrong = room.people.filter((m) => m.chips < 0 || (!m.bot && chipsAt(room, m.id).some((n) => n !== m.chips)));
      if (wrong.length) expect(wrong).toEqual([]);
      // Poker only moves chips between players, so together they are up by what the house has paid out.
      for (const g of ["blackjack", "roulette"] as const) {
        const last = room.tables[g].history.at(-1);
        if (!last || last.no === counted[g]) continue;
        counted[g] = last.no;
        fromHouse += last.players.reduce((sum, m) => sum + m.won, 0);
      }
      const net = view(p[0]!).people.reduce((sum, m) => sum + m.net, 0);
      if (net !== fromHouse) expect(net).toBe(fromHouse);
      ctx.events = {};
    }
    for (const past of room.tables.poker.history) expect(past.players.reduce((s, x) => s + x.won, 0)).toBe(0);
    expect(room.tables.poker.handNo + room.tables.blackjack.handNo + room.tables.roulette.handNo).toBeGreaterThan(20);
  }
});
