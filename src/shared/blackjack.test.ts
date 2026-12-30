import { describe, expect, it } from "vitest";
import * as B from "./blackjack.ts";
import { shuffledDeck, type Card } from "./cards.ts";
import type { GameEvent } from "./people.ts";
import { viewFor } from "./protocol.ts";

const cards = (s: string) => s.split(" ").filter(Boolean);

/**
 * A running table whose cards are dealt in the order written: one to each player,
 * the dealer's open card, a second to each player, the dealer's hidden card, then draws.
 */
function table(players: number, order: string) {
  const t = B.newTable("BCDFGH");
  const ctx = { now: 0, events: [] as GameEvent[], shuffle: (): Card[] => [...Array<Card>(60).fill("2c"), ...cards(order).reverse()] };
  const people = Array.from({ length: players }, (_, i) => B.addPerson(t, `p${i}`, `secret-token-${i}`, `P${i}`));
  for (const p of people) B.sit(t, p, ctx);
  B.setRunning(t, true, ctx);
  const next = () => {
    ctx.now = t.timer!.at;
    B.tick(t, ctx);
  };
  next();
  const bet = (...amounts: number[]) => amounts.forEach((amount, i) => B.act(t, people[i]!, { kind: "bet", amount }, ctx));
  /** Bet, then wait for the cards to land. */
  const start = (...amounts: number[]) => {
    bet(...amounts);
    next();
  };
  const finish = () => {
    while (t.round?.phase === "dealer") next();
    expect(t.round?.phase).toBe("done");
  };
  const play = (i: number, kind: "hit" | "stand" | "double" | "split") => B.act(t, people[i]!, { kind }, ctx);
  return { t, ctx, people, next, bet, start, finish, play };
}

describe("totals", () => {
  it("counts aces as 1 or 11", () => {
    expect(B.total(cards("As 6d"))).toEqual({ value: 17, soft: true });
    expect(B.total(cards("As 6d Tc"))).toEqual({ value: 17, soft: false });
    expect(B.total(cards("As Ad 9c"))).toEqual({ value: 21, soft: true });
    expect(B.total(cards("Kh Qd 2c"))).toEqual({ value: 22, soft: false });
  });
  it("uses six complete decks", () => {
    const deck = shuffledDeck(B.DECKS);
    expect(deck.length).toBe(312);
    expect(deck.filter((c) => c === "As").length).toBe(6);
  });
});

describe("betting", () => {
  it("lets one person play alone and deals once everyone has bet", () => {
    const { t, people, bet } = table(2, "Ts 9s 6h 9d 8d Th");
    expect(t.round?.phase).toBe("bets");
    bet(50);
    expect(t.round?.phase).toBe("bets");
    expect(people[0]!.chips).toBe(950);
    B.act(t, people[0]!, { kind: "bet", amount: 20 }, { now: 0, events: [], shuffle: () => [] });
    expect(people[0]!.chips).toBe(980);
    expect(table(1, "Ts 6h 9d Th").t.round?.phase).toBe("bets");
  });
  it("rejects bad amounts", () => {
    const { t, ctx, people } = table(1, "");
    for (const amount of [0, 9, 501, 10.5, -10, NaN, "50", undefined] as number[])
      expect(() => B.act(t, people[0]!, { kind: "bet", amount }, ctx)).toThrow();
    expect(people[0]!.chips).toBe(1000);
  });
  it("skips whoever doesn't bet, and stops waiting after two misses", () => {
    const { t, people, bet, next } = table(2, "Ts 6h 9d Th 5c");
    bet(50);
    next();
    expect(people[1]!.hands).toEqual([]);
    expect(people[1]!.away).toBe(false);
    people[1]!.timeouts = 1;
    const alone = table(1, "");
    alone.next();
    expect(alone.people[0]!.away).toBe(false);
    alone.next();
    alone.next();
    expect(alone.people[0]!.away).toBe("timeout");
    // An empty table left open goes quiet.
    expect([alone.t.round, alone.t.timer]).toEqual([null, null]);
    expect(t.handNo).toBe(1);
  });
  it("gives bets back when someone sits out, leaves, or the host pauses", () => {
    for (const undo of [
      (x: ReturnType<typeof table>) => B.setAway(x.t, x.people[0]!, true, x.ctx),
      (x: ReturnType<typeof table>) => B.stand(x.t, x.people[0]!, x.ctx),
      (x: ReturnType<typeof table>) => B.setRunning(x.t, false, x.ctx),
    ]) {
      const x = table(2, "");
      x.bet(100);
      undo(x);
      expect(x.people[0]!.chips).toBe(1000);
      expect(x.people[0]!.bet).toBe(0);
    }
  });
  it("allows a rebuy only below the minimum bet, and adds to what is left", () => {
    const { t, ctx, people } = table(1, "");
    expect(() => B.rebuy(t, people[0]!, ctx)).toThrow();
    people[0]!.chips = 7;
    B.rebuy(t, people[0]!, ctx);
    expect(people[0]!.chips).toBe(1007);
    expect(people[0]!.bought).toBe(2000);
    expect(viewFor(t, people[0]!.id, 0).people[0]!.rebuys).toBe(1);
    people[0]!.chips = 0;
    B.rebuy(t, people[0]!, ctx);
    expect(viewFor(t, people[0]!.id, 0).people[0]!.rebuys).toBe(2);
  });
});

it("carries on by itself when the host lowers a minimum bet nobody could afford", () => {
  const { t, ctx, people, next } = table(1, "");
  B.setAway(t, people[0]!, true, ctx);
  people[0]!.chips = 7;
  B.setAway(t, people[0]!, false, ctx);
  expect(t.timer).toBeNull();
  B.configure(t, { ...t.config, minBet: 5 }, ctx);
  next();
  expect(t.round?.phase).toBe("bets");
});

describe("results", () => {
  const solo = (order: string, bet: number, ...moves: Parameters<ReturnType<typeof table>["play"]>[1][]) => {
    const x = table(1, order);
    x.start(bet);
    for (const m of moves) x.play(0, m);
    x.finish();
    return x.people[0]!;
  };
  it("pays wins 1 to 1 and returns pushes", () => {
    expect(solo("Ts Th 9d 8d", 50, "stand").chips).toBe(1050);
    expect(solo("Ts Th 8c 8d", 50, "stand").chips).toBe(1000);
    expect(solo("Ts Th 7c 8d", 50, "stand").chips).toBe(950);
  });
  it("pays blackjack 3 to 2 with half chips rounded up", () => {
    expect(solo("As 9h Kd 8d", 100).chips).toBe(1150);
    expect(solo("As 9h Kd 8d", 15).chips).toBe(1023);
  });
  it("pushes two blackjacks and beats 21 with the dealer's", () => {
    expect(solo("As Kh Kd Ad", 50).chips).toBe(1000);
    expect(solo("Ts Kh 9d Ad", 50).chips).toBe(950);
  });
  it("loses a bust even if the dealer would bust", () => {
    const p = solo("Ts Th 6d 6h Kc Kd", 50, "hit");
    expect(p.hands[0]!.outcome).toBe("bust");
    expect(p.chips).toBe(950);
  });
  it("makes the dealer hit soft 17 and stand on hard 17", () => {
    // Ace-six draws a four for 21.
    expect(solo("Ts 6h 9d Ad 4c", 50, "stand").chips).toBe(950);
    expect(solo("Ts Th 8d 7d 4c", 50, "stand").chips).toBe(1050);
  });
  it("doubles for exactly one card", () => {
    const x = table(1, "6s 6h 5d Td Tc 9c");
    x.start(50);
    x.play(0, "double");
    expect(x.t.round!.phase).toBe("dealer");
    expect(() => x.play(0, "hit")).toThrow();
    x.finish();
    expect(x.people[0]!.chips).toBe(1100);
  });
  it("needs enough chips to double or split", () => {
    const x = table(1, "8s 6h 8d Td");
    x.people[0]!.chips = 90;
    x.start(50);
    expect(B.options(x.t, x.people[0]!).moves).toEqual(["hit", "stand"]);
    expect(() => x.play(0, "split")).toThrow();
  });
});

describe("splitting", () => {
  it("plays each hand in turn, once only, and allows doubling after", () => {
    const x = table(1, "8s 6h 8d Td 8c 3c Tc Ts 9c");
    x.start(50);
    x.play(0, "split");
    const [p] = x.people;
    expect(p!.hands.map((h) => h.cards)).toEqual([["8s", "8c"], ["8d", "3c"]]);
    expect(p!.chips).toBe(900);
    expect(B.options(x.t, p!).moves).toEqual(["hit", "stand", "double"]);
    x.play(0, "stand");
    x.play(0, "double");
    expect(p!.chips).toBe(850);
    x.finish(); // 16 and 21 against a dealer bust (6, 10, 10)
    expect(p!.chips).toBe(1150);
  });
  it("gives split aces one card each, and a 21 there pays 1 to 1", () => {
    const x = table(1, "As 6h Ad Td Kc 5c Tc");
    x.start(50);
    x.play(0, "split");
    expect(x.t.round!.phase).toBe("dealer");
    x.finish();
    expect(x.people[0]!.hands.map((h) => h.outcome)).toEqual(["win", "win"]);
    expect(x.people[0]!.chips).toBe(1100);
  });
  it("only splits equal ranks", () => {
    const x = table(1, "Ks 6h Qd Td");
    x.start(50);
    expect(B.options(x.t, x.people[0]!).moves).not.toContain("split");
  });
});

describe("insurance", () => {
  it("is offered only on an ace, up to half the bet, and pays 2 to 1", () => {
    const x = table(2, "Ts 9s Ah 9d 9c Kd");
    x.start(50, 50);
    const [a, b] = x.people;
    expect(x.t.round!.phase).toBe("insurance");
    for (const amount of [26, -1, 0.5]) expect(() => B.act(x.t, a!, { kind: "insure", amount }, x.ctx)).toThrow();
    B.act(x.t, a!, { kind: "insure", amount: 25 }, x.ctx);
    expect(x.t.round!.phase).toBe("insurance");
    B.act(x.t, b!, { kind: "insure", amount: 0 }, x.ctx);
    x.finish();
    expect([a!.chips, b!.chips]).toEqual([1000, 950]);
  });
  it("is lost when the dealer has no blackjack, and declined by running out of time", () => {
    const x = table(1, "Ts Ah 9d 8d");
    x.start(50);
    B.act(x.t, x.people[0]!, { kind: "insure", amount: 20 }, x.ctx);
    expect(x.t.round!.phase).toBe("play");
    x.play(0, "stand");
    x.finish();
    expect(x.people[0]!.chips).toBe(980); // 19 pushes ace-eight
    const y = table(1, "Ts Ah 9d 8d");
    y.start(50);
    y.next();
    expect(y.t.round!.phase).toBe("play");
    expect(y.people[0]!.chips).toBe(950);
  });
});

describe("leaving mid-round", () => {
  it("keeps the round moving when the player whose turn it is gets removed", () => {
    const x = table(2, "Ts 9s 6h 5d 9c Td 9h");
    x.start(50, 50);
    expect(x.t.round!.turn).toBe("p0");
    B.remove(x.t, x.people[0]!, x.ctx);
    expect(x.t.round!.turn).toBe("p1");
    x.play(1, "stand");
    x.finish();
    x.next();
    expect(x.t.people.map((p) => p.id)).toEqual(["p1"]);
    expect(x.t.hostId).toBe("p1");
  });
  it("lets someone leaving their seat finish the round first", () => {
    const x = table(1, "Ts 6h 9d Td 9h");
    x.start(50);
    B.stand(x.t, x.people[0]!, x.ctx);
    x.play(0, "stand");
    x.finish();
    x.next();
    expect(x.people[0]!.seat).toBeNull();
    expect(x.people[0]!.chips).toBe(1050);
  });
  it("stands at once for someone who leaves the table, but waits for a lost connection", () => {
    const x = table(2, "Ts 9s 6h 5d 9c Td 9h");
    x.start(50, 50);
    B.dropped(x.t, x.people[0]!, x.ctx);
    expect(x.t.round!.turn).toBe("p0");
    x.people[0]!.connected = true;
    B.stand(x.t, x.people[0]!, x.ctx);
    expect(x.t.round!.turn).toBe("p0");
    B.dropped(x.t, x.people[0]!, x.ctx);
    expect(x.t.round!.turn).toBe("p1");
    x.play(1, "stand");
    x.finish();
    expect(x.people[0]!.hands[0]!.outcome).toBe("win");
    x.next();
    expect([x.people[0]!.seat, x.people[0]!.chips]).toEqual([null, 1050]);
  });
  it("doesn't hold up insurance for someone who has left", () => {
    const x = table(2, "Ts 9s Ah 9d 9c 8d");
    x.start(50, 50);
    B.act(x.t, x.people[1]!, { kind: "insure", amount: 0 }, x.ctx);
    B.stand(x.t, x.people[0]!, x.ctx);
    B.dropped(x.t, x.people[0]!, x.ctx);
    expect([x.t.round!.phase, x.t.round!.turn]).toEqual(["play", "p1"]);
  });
  it("stands for a player who runs out of time", () => {
    const x = table(1, "Ts 6h 5d Td 9h");
    x.start(50);
    x.people[0]!.connected = false;
    x.next();
    expect(x.t.round!.phase).toBe("dealer");
    expect(x.people[0]!.away).toBe("timeout");
  });
});

describe("what players receive", () => {
  it("never contains the dealer's hidden card, the undealt cards or tokens", () => {
    // Every named card is unique, so finding one anywhere in the message is a leak.
    const x = table(2, "Ts 9s Ah 5d 9c 7d 3h");
    const seen = (id: string) => JSON.stringify(viewFor(x.t, id, x.ctx.now));
    const check = () => {
      for (const id of ["p0", "p1"]) for (const secret of ["7d", "3h", "2c", "shoe", "secret-token"]) expect(seen(id)).not.toContain(secret);
    };
    x.bet(50, 50);
    check();
    x.next();
    expect(x.t.round!.phase).toBe("insurance");
    check();
    for (const p of x.people) B.act(x.t, p, { kind: "insure", amount: 0 }, x.ctx);
    expect(x.t.round!.phase).toBe("play");
    check();
    x.play(0, "stand");
    check();
    x.play(1, "stand");
    expect(seen("p0")).toContain("7d");
  });
});

it("adds a round to the history when it is settled, with the dealer's whole hand", () => {
  const x = table(2, "Ts 6h 9d Td 9h");
  x.start(50);
  const past = (id: string) => viewFor(x.t, id, x.ctx.now).history;
  expect(past("p0")).toEqual([]);
  x.next(); // p1 never bets, so the cards are dealt when time runs out
  x.play(0, "stand");
  expect(past("p0")).toEqual([]);
  x.finish();
  expect(past("p0")).toEqual([{ no: 1, won: 50, dealer: cards("6h Td 9h") }]);
  expect(past("p1")[0]!.won).toBeNull();
});

it("tells players how long a pause lasts, but not while someone has to decide", () => {
  const x = table(1, "Ts 6h 9d Td 9h");
  const seen = (now = x.ctx.now) => viewFor(x.t, "p0", now);
  expect(seen().pause).toBeNull();
  x.bet(50);
  expect(seen()).toMatchObject({ turnLeft: null, pause: { left: B.DEAL_PAUSE, total: B.DEAL_PAUSE } });
  x.next();
  expect(seen().pause).toBeNull();
  x.play(0, "stand");
  expect(seen().pause).toEqual({ left: B.DEALER_PAUSE, total: B.DEALER_PAUSE });
  x.finish();
  expect(seen(x.ctx.now + 1000).pause).toEqual({ left: B.RESULT_PAUSE - 1000, total: B.RESULT_PAUSE });
});

it("never creates or loses chips across random rounds, whatever the players do", () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const t = B.newTable("BCDFGH");
  const ctx = { now: 0, events: [], shuffle: () => shuffledDeck(B.DECKS) };
  for (let i = 0; i < B.MAX_SEATS; i++) B.sit(t, B.addPerson(t, `p${i}`, `t${i}`, `P${i}`), ctx);
  B.setRunning(t, true, ctx);
  for (let step = 0; step < 20_000; step++) {
    const p = t.people[Math.floor(random() * t.people.length)]!;
    const { bet, insure, moves } = B.options(t, p);
    if (B.canRebuy(t, p)) B.rebuy(t, p, ctx);
    else if (p.away) B.setAway(t, p, false, ctx);
    else if (bet && !p.bet) B.act(t, p, { kind: "bet", amount: bet.min + Math.floor(random() * (Math.min(200, bet.max) - bet.min + 1)) }, ctx);
    else if (insure !== null) B.act(t, p, { kind: "insure", amount: Math.floor(random() * (insure + 1)) }, ctx);
    else if (moves.length) B.act(t, p, { kind: moves[Math.floor(random() * moves.length)]! }, ctx);
    else if (random() < 0.2 && t.timer) {
      ctx.now = t.timer.at;
      const before = t.people.map((x) => x.chips + B.atStake(t, x));
      const phase = t.round?.phase;
      B.tick(t, ctx);
      if (t.round?.phase === "done" && phase !== "done") t.people.forEach((x, i) => expect(x.chips).toBe(before[i]! + (x.won ?? 0)));
    }
    for (const x of t.people) expect(Number.isInteger(x.chips) && x.chips >= 0).toBe(true);
    expect(t.timer).not.toBeNull();
  }
  expect(t.handNo).toBeGreaterThan(100);
});
