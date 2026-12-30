import { describe, expect, it } from "vitest";
import { evaluate, freshDeck, randomInt, shuffledDeck, type Card } from "./cards.ts";
import * as E from "./engine.ts";
import { viewFor } from "./protocol.ts";

const cards = (s: string) => s.split(" ");
const score = (s: string) => evaluate(cards(s)).score;

describe("hand evaluation", () => {
  it("orders every category", () => {
    const ladder = [
      "Ah Kd 9c 7s 5h 3d 2c", "Ah Ad 9c 7s 5h 3d 2c", "Ah Ad 9c 9s 5h 3d 2c", "Ah Ad Ac 9s 5h 3d 2c",
      "Ah 2d 3c 4s 5h 9d Kc", "Ah Kh 9h 7h 5h 3d 2c", "2h 2d 2c 3s 3h 9d Kc", "2h 2d 2c 2s 3h 9d Kc",
      "Ah 2h 3h 4h 5h 9d Kc", "Ah Kh Qh Jh Th 9d Kc",
    ].map(score);
    expect(ladder).toEqual([...ladder].sort((a, b) => a - b));
    expect(new Set(ladder).size).toBe(ladder.length);
  });
  it("handles kickers, wheels and ties", () => {
    expect(score("Ah Ad Kc 7s 5h")).toBeGreaterThan(score("As Ac Qc Js Th"));
    expect(score("6h 2d 3c 4s 5h")).toBeGreaterThan(score("Ah 2d 3c 4s 5h"));
    expect(score("Ah Kd Qc Js Th 2c 3d")).toBe(score("As Kc Qd Jh Ts 2c 3d"));
    // Third pair must not count over a better kicker.
    expect(score("Ah Ad Kc Ks 5h 5d Qc")).toBe(score("As Ac Kh Kd Qh 2c 3d"));
    expect(evaluate(cards("Ah 2d 3c 4s 5h")).label).toBe("Straight, Five high");
    expect(evaluate(cards("6h 6d Kc Js 2h")).label).toBe("Pair of Sixes");
    // Two sets make a full house, not trips.
    expect(evaluate(cards("6h 6d 6c Js Jh Jd 2h")).label).toBe("Full house, Jacks over Sixes");
  });
  it("shuffles a complete deck", () => {
    expect(shuffledDeck().sort()).toEqual(freshDeck().sort());
  });
});

/** holes are listed from the first seat left of the dealer; the rest of the deck is filler. */
function stacked(holes: string[], board: string): Card[] {
  const h = holes.map(cards);
  const b = cards(board);
  const used = new Set([...h.flat(), ...b]);
  const filler = freshDeck().filter((c) => !used.has(c));
  const burn = () => filler.pop()!;
  const order = [...h.map((x) => x[0]!), ...h.map((x) => x[1]!), burn(), ...b.slice(0, 3), burn(), b[3]!, burn(), b[4]!];
  return [...filler, ...order.reverse()];
}

function game(stacks: number[], deck?: Card[]) {
  const t = E.newTable("TEST");
  const ctx: E.Ctx = { now: 0, shuffle: () => [...(deck ?? shuffledDeck())], events: [] };
  const p = stacks.map((chips, i) => {
    const x = E.addPerson(t, `p${i}`, `tok${i}`, `P${i}`);
    E.sit(t, x, ctx);
    x.chips = x.bought = chips;
    return x;
  });
  const advance = () => { ctx.now = t.timer!.at; E.tick(t, ctx); };
  E.setRunning(t, true, ctx);
  advance();
  const act = (i: number, kind: "fold" | "check" | "call" | number) => {
    expect(t.hand!.turn).toBe(`p${i}`);
    E.act(t, p[i]!, typeof kind === "number" ? { kind: "raise", to: kind } : { kind }, ctx);
  };
  const toEnd = () => { while (!t.hand!.result) advance(); };
  return { t, p, ctx, advance, act, toEnd };
}
const FILL = "2s 7h 9d Jc 3d";

describe("betting", () => {
  it("heads-up: dealer posts small blind, acts first preflop and last after", () => {
    const { t, p, act, advance } = game([1000, 1000]);
    expect([p[0]!.bet, p[1]!.bet]).toEqual([5, 10]);
    act(0, "call");
    act(1, "check"); // big blind gets the option
    advance();
    expect(t.hand!.board).toHaveLength(3);
    expect(t.hand!.turn).toBe("p1");
  });
  it("three-handed: blinds, order and button rotation", () => {
    const { t, p, act, advance } = game([1000, 1000, 1000]);
    expect(p.map((x) => x.bet)).toEqual([0, 5, 10]);
    act(0, "fold");
    act(1, "fold");
    expect(t.hand!.result!.winners).toEqual([{ id: "p2", amount: 10 }]);
    expect(p.map((x) => x.chips)).toEqual([1000, 995, 1005]);
    advance();
    expect(t.button).toBe(1);
  });
  it("enforces minimum raises and rejects illegal actions", () => {
    const { t, p, ctx, act } = game([1000, 1000, 1000]);
    const tryRaise = (i: number, to: number) => () => E.act(t, p[i]!, { kind: "raise", to }, ctx);
    expect(tryRaise(0, 19)).toThrow();
    expect(tryRaise(0, 1001)).toThrow();
    expect(tryRaise(0, 20.5)).toThrow();
    expect(tryRaise(0, NaN)).toThrow();
    expect(tryRaise(1, 50)).toThrow("turn");
    expect(() => E.act(t, p[0]!, { kind: "check" }, ctx)).toThrow();
    act(0, 50);
    expect(E.legal(t, p[1]!)!.minTo).toBe(90);
  });
  it("a short all-in does not reopen raising for someone who already acted", () => {
    const { t, p, act } = game([1000, 1000, 130]);
    act(0, 100);
    act(1, "call");
    act(2, 130); // raise of 30, less than the 90 minimum
    expect(E.legal(t, p[0]!)).toMatchObject({ toCall: 30, canRaise: false });
    act(0, "call");
    expect(E.legal(t, p[1]!)!.canRaise).toBe(false);
  });
  it("a short big blind does not trap the small blind into betting alone", () => {
    const { t, toEnd, p } = game([1000, 3]);
    expect(t.hand!.turn).toBeNull();
    toEnd();
    expect(p[0]!.chips + p[1]!.chips).toBe(1003);
  });
});

describe("showdown", () => {
  it("pays main and side pots to different winners and returns uncalled chips", () => {
    // Deal order is p1, p2, p0.
    const { p, act, toEnd } = game([1000, 100, 300], stacked(["As Ah", "Ks Kh", "4c 5h"], FILL));
    act(0, 1000);
    act(1, "call");
    act(2, "call");
    toEnd();
    expect(p.map((x) => x.chips)).toEqual([700, 300, 400]);
  });
  it("plays a full multi-street hand to one winner", () => {
    const { t, p, act, toEnd, advance } = game([1000, 1000, 1000], stacked(["As 4h", "Ks Qh", "Ad 4c"], "2s 7h 9d Jc Tc"));
    act(0, 25);
    act(1, "call");
    act(2, "call");
    for (let s = 0; s < 3; s++) {
      advance();
      act(1, "check");
      if (s === 0) { act(2, 10); act(0, "call"); act(1, "call"); }
      else { act(2, "check"); act(0, "check"); }
    }
    toEnd();
    expect(t.hand!.result!.showdown).toBe(true);
    expect(p.reduce((s, x) => s + x.chips, 0)).toBe(3000);
    // K-Q with J-T-9 on board is a straight, so p2 scoops here.
    expect(p[2]!.chips).toBe(3000 - 965 * 2);
  });
  it("splits ties and gives the odd chip to the first winner left of the dealer", () => {
    const { p, act, advance, toEnd } = game([1000, 1000, 1000], stacked(["Ks Qh", "As 4h", "Ad 4c"], "2s 7h 9d 9c 8s"));
    act(0, "call");
    act(1, "fold"); // leaves 5 behind, so the pot is 25
    act(2, "check");
    for (let s = 0; s < 3; s++) {
      advance();
      act(2, "check");
      act(0, "check");
    }
    toEnd();
    expect(p.map((x) => x.chips)).toEqual([1002, 995, 1003]);
  });
});

describe("people coming and going", () => {
  it("times out to a fold and stops dealing in disconnected players", () => {
    const { t, p, advance } = game([1000, 1000, 1000]);
    p[0]!.connected = false;
    advance();
    expect(p[0]!.folded).toBe(true);
    expect(p[0]!.away).toBe("timeout");
    expect(t.hand!.turn).toBe("p1");
  });
  it("standing up mid-hand forfeits the bet, then frees the seat", () => {
    const { t, p, ctx, act, advance } = game([1000, 1000, 1000]);
    act(0, 100);
    E.stand(t, p[0]!, ctx);
    expect(t.hand!.turn).toBe("p1");
    act(1, "fold");
    expect(t.hand!.result!.winners).toEqual([{ id: "p2", amount: 115 }]);
    advance();
    expect(p[0]!.seat).toBeNull();
    E.sit(t, p[0]!, ctx);
    expect(p[0]!.chips).toBe(900); // no fresh stack
  });
  it("only allows a rebuy when broke and out of the hand", () => {
    const { t, p, ctx, act, toEnd } = game([1000, 1000], stacked(["As Ah", "4c 5h"], FILL));
    act(0, 1000);
    expect(() => E.rebuy(t, p[0]!, ctx)).toThrow();
    act(1, "call");
    toEnd();
    expect(p[0]!.chips).toBe(0);
    E.rebuy(t, p[0]!, ctx);
    expect([p[0]!.chips, p[0]!.bought]).toEqual([1000, 2000]);
  });
  it("shows everyone how many times a player bought back in, even after they leave their seat", () => {
    const { t, p, ctx } = game([1000, 1000]);
    t.hand = null;
    p[0]!.inHand = false;
    const seen = () => viewFor(t, "p1", 0).people.map((x) => x.rebuys);
    expect(seen()).toEqual([0, 0]);
    for (const times of [1, 2]) {
      p[0]!.chips = 0;
      E.rebuy(t, p[0]!, ctx);
      expect(() => E.rebuy(t, p[0]!, ctx)).toThrow();
      expect(seen()).toEqual([times, 0]);
    }
    E.stand(t, p[0]!, ctx);
    E.sit(t, p[0]!, ctx);
    expect(seen()).toEqual([2, 0]);
  });
});

describe("show or muck", () => {
  const seen = (t: E.Table, viewer: string, id: string) => viewFor(t, viewer, 0).people.find((p) => p.id === id)!.cards;
  /** Checked down to showdown: p1 has aces, p0 has nothing. */
  const checkedDown = () => {
    const g = game([1000, 1000], stacked(["As Ah", "4c 5h"], FILL));
    g.act(0, "call");
    g.act(1, "check");
    for (let s = 0; s < 3; s++) { g.advance(); g.act(1, "check"); g.act(0, "check"); }
    g.toEnd();
    return g;
  };
  it("keeps a folded hand secret unless its owner shows it", () => {
    const { t, p, ctx, act } = game([1000, 1000, 1000]);
    E.showOrMuck(t, p[0]!, true, ctx); // still playing: ignored
    expect(p[0]!.shown).toBe(false);
    act(0, "fold");
    expect(viewFor(t, "p0", 0).canShow).toBe(true);
    expect(seen(t, "p1", "p0")).toEqual([]);
    E.showOrMuck(t, p[0]!, true, ctx);
    expect(seen(t, "p1", "p0")).toEqual(p[0]!.cards);
    expect(viewFor(t, "p0", 0).canShow).toBe(false);
  });
  it("makes the winner show and leaks nothing about an undecided or mucked loser", () => {
    const { t, p, ctx } = checkedDown();
    expect(seen(t, "p0", "p1")).toEqual(["As", "Ah"]);
    expect(viewFor(t, "p1", 0).canShow).toBe(false);
    const secret = () => {
      const view = viewFor(t, "p1", 0);
      expect(view.hand!.result!.hands["p0"]).toBeUndefined();
      for (const c of p[0]!.cards) expect(JSON.stringify(view)).not.toContain(`"${c}"`);
    };
    secret();
    E.showOrMuck(t, p[0]!, false, ctx);
    secret();
    E.showOrMuck(t, p[0]!, true, ctx); // a muck is final
    secret();
    expect(viewFor(t, "p0", 0).hand!.result!.hands["p0"]).toBeDefined();
  });
  it("lets a loser show at showdown", () => {
    const { t, p, ctx } = checkedDown();
    E.showOrMuck(t, p[0]!, true, ctx);
    expect(seen(t, "p1", "p0")).toEqual(["4c", "5h"]);
    expect(viewFor(t, "p1", 0).hand!.result!.hands["p0"]).toBeDefined();
  });
  it("lets an uncontested winner choose, and clears the choice for the next hand", () => {
    const { t, p, ctx, act, advance } = game([1000, 1000]);
    act(0, "fold");
    expect(seen(t, "p0", "p1")).toEqual([null, null]);
    E.showOrMuck(t, p[1]!, true, ctx);
    expect(seen(t, "p0", "p1")).toEqual(p[1]!.cards);
    advance();
    expect(seen(t, "p0", "p1")).toEqual([null, null]);
  });
  it("turns everyone up in an all-in run-out, with nothing to decide", () => {
    const { t, p, act, toEnd } = game([1000, 1000], stacked(["As Ah", "4c 5h"], FILL));
    act(0, 1000);
    act(1, "call");
    toEnd();
    expect(seen(t, "p1", "p0")).toEqual(p[0]!.cards);
    expect(viewFor(t, "p0", 0).canShow).toBe(false);
  });
});

it("never reveals hidden cards, the deck or tokens", () => {
  const { t, p } = game([1000, 1000, 1000]);
  const json = JSON.stringify(viewFor(t, "p0", 0));
  for (const c of [...p[1]!.cards, ...p[2]!.cards, ...t.hand!.deck]) expect(json).not.toContain(`"${c}"`);
  expect(json).not.toContain("tok");
  for (const c of p[0]!.cards) expect(json).toContain(`"${c}"`);
  const spectator = JSON.stringify(viewFor(t, "nobody", 0));
  for (const c of freshDeck()) expect(spectator).not.toContain(`"${c}"`);
});

it("random play conserves chips and always finishes", () => {
  for (let g = 0; g < 150; g++) {
    const n = 2 + randomInt(9);
    const { t, p, ctx, advance } = game(Array.from({ length: n }, () => 1 + randomInt(400)));
    const total = () => t.people.reduce((s, x) => s + x.chips + x.committed, 0);
    const expected = () => t.people.reduce((s, x) => s + x.bought, 0);
    for (let step = 0; step < 400 && t.timer; step++) {
      const actor = E.find(t, t.hand?.turn ?? null);
      const r = randomInt(100);
      if (r < 2) { const x = p[randomInt(n)]!; x.seat === null ? E.sit(t, x, ctx) : E.stand(t, x, ctx); }
      else if (r < 4) { const x = p[randomInt(n)]!; if (x.seat !== null && x.chips === 0 && !x.inHand) E.rebuy(t, x, ctx); }
      else if (!actor || r < 7) advance();
      else {
        const l = E.legal(t, actor)!;
        if (l.canRaise && r < 35) E.act(t, actor, { kind: "raise", to: l.minTo + randomInt(l.maxTo - l.minTo + 1) }, ctx);
        else if (l.canCheck) E.act(t, actor, { kind: "check" }, ctx);
        else E.act(t, actor, { kind: r < 80 ? "call" : "fold" }, ctx);
      }
      expect(total()).toBe(expected());
      for (const x of t.people) expect(x.chips).toBeGreaterThanOrEqual(0);
      if (t.hand && !t.hand.result) expect(t.timer).not.toBeNull();
    }
  }
});

it("tells players how long a pause lasts, but not while someone has to act", () => {
  const t = E.newTable("BCDFGH");
  const ctx: E.Ctx = { now: 0, events: [], shuffle: shuffledDeck };
  const [a, b] = ["a", "b"].map((id) => E.addPerson(t, id, id, id));
  for (const p of [a!, b!]) E.sit(t, p, ctx);
  E.setRunning(t, true, ctx);
  const next = () => {
    ctx.now = t.timer!.at;
    E.tick(t, ctx);
  };
  next();
  expect(viewFor(t, "a", ctx.now).pause).toBeNull();
  const act = (a: E.Action) => E.act(t, E.find(t, t.hand!.turn)!, a, ctx);
  act({ kind: "call" });
  act({ kind: "check" });
  expect(viewFor(t, "a", ctx.now).pause).toEqual({ left: E.STREET_PAUSE, total: E.STREET_PAUSE });
  next();
  act({ kind: "raise", to: 990 });
  act({ kind: "call" });
  expect(viewFor(t, "a", ctx.now + 600).pause).toEqual({ left: E.RUNOUT_PAUSE - 600, total: E.RUNOUT_PAUSE });
  while (!t.hand!.result) next();
  expect(viewFor(t, "a", ctx.now).pause).toEqual({ left: E.SHOWDOWN_PAUSE, total: E.SHOWDOWN_PAUSE });
});

describe("history", () => {
  const past = (t: E.Table, viewer = "p1") => viewFor(t, viewer, 0).history;
  /** p0 loses with ace-king to p1's pair of queens. */
  const beaten = () => {
    const g = game([1000, 1000], stacked(["Qh Qc", "Ah Kc"], FILL));
    g.act(0, "call");
    g.act(1, "check");
    while (!g.t.hand!.result) {
      if (g.t.hand!.turn) E.act(g.t, E.find(g.t, g.t.hand!.turn)!, { kind: "check" }, g.ctx);
      else g.advance();
    }
    return g;
  };
  it("gives each player only their own result, and spectators none", () => {
    const { t } = beaten();
    expect(past(t, "p0")).toMatchObject([{ no: 1, won: -10, board: cards(FILL), winners: [{ name: "P1", amount: 20 }] }]);
    expect(past(t, "p1")[0]!.won).toBe(10);
    expect(past(t, "nobody")[0]!.won).toBeNull();
  });
  it("never names a mucked hand, but adds one shown after the hand ended", () => {
    const secret = beaten();
    expect(past(secret.t)[0]!.shown).toEqual([{ name: "P1", cards: cards("Qh Qc"), label: "Pair of Queens" }]);
    E.showOrMuck(secret.t, secret.p[0]!, false, secret.ctx);
    secret.advance();
    for (const id of ["p0", "p1"]) for (const card of ["Ah", "Kc"]) expect(JSON.stringify(past(secret.t, id))).not.toContain(card);
    const open = beaten();
    E.showOrMuck(open.t, open.p[0]!, true, open.ctx);
    expect(past(open.t)[0]!.shown.map((s) => s.cards)).toContainEqual(cards("Ah Kc"));
  });
  it("shows no cards when everyone folds to a player who keeps theirs", () => {
    const { t, act } = game([1000, 1000]);
    act(0, "fold");
    expect(past(t)).toMatchObject([{ won: 5, board: [], shown: [] }]);
  });
});
