import { describe, expect, it } from "vitest";
import { MAX_HISTORY, type GameEvent } from "./people.ts";
import { viewFor } from "./protocol.ts";
import * as R from "./roulette.ts";

/** A running table with betting open. The ball lands in each of `pockets` in turn. */
function table(players: number, ...pockets: R.Pocket[]) {
  const t = R.newTable("BCDFGH");
  const ctx = { now: 0, events: [] as GameEvent[], random: () => R.WHEEL.indexOf(pockets.shift() ?? "0") };
  const people = Array.from({ length: players }, (_, i) => R.addPerson(t, `p${i}`, `secret-token-${i}`, `P${i}`));
  for (const p of people) R.sit(t, p, ctx);
  R.setRunning(t, true, ctx);
  const next = () => {
    ctx.now = t.timer!.at;
    R.tick(t, ctx);
  };
  next();
  const place = (i: number, spot: string, amount: number) => R.act(t, people[i]!, { kind: "place", spot, amount }, ctx);
  const press = (i: number, kind: "undo" | "clear" | "repeat" | "done") => R.act(t, people[i]!, { kind }, ctx);
  return { t, ctx, people, next, place, press };
}

describe("the wheel and layout", () => {
  it("has 38 different pockets, 18 of each color, alternating around the wheel", () => {
    expect(new Set(R.WHEEL).size).toBe(38);
    expect(R.WHEEL.filter((p) => R.colorOf(p) === "red").length).toBe(18);
    expect(R.WHEEL.filter((p) => R.colorOf(p) === "black").length).toBe(18);
    const colors = R.WHEEL.map(R.colorOf).filter(Boolean);
    colors.slice(1, 18).forEach((c, i) => expect(c).not.toBe(colors[i]));
    // Opposite pockets are always consecutive numbers, the zeros included.
    for (let i = 1; i < 19; i++) expect(Math.abs(Number(R.WHEEL[i]) - Number(R.WHEEL[i + 19]))).toBe(1);
  });
  it("offers every standard bet at the standard odds", () => {
    const count: Record<string, number> = {};
    for (const s of Object.values(R.SPOTS)) count[s.kind] = (count[s.kind] ?? 0) + 1;
    expect(count).toEqual({ straight: 38, split: 62, trio: 3, street: 12, corner: 22, "top line": 1, "six line": 11, outside: 12 });
    // Each bet covering n numbers pays 36/n - 1 to 1. The top line is the exception: it pays a little less.
    for (const s of Object.values(R.SPOTS)) expect(s.pays).toBe(s.kind === "top line" ? 6 : 36 / s.covers.length - 1);
  });
  it("covers the right numbers", () => {
    const covers = (id: string) => R.SPOTS[id]!.covers.join(" ");
    expect(covers("column1")).toBe("1 4 7 10 13 16 19 22 25 28 31 34");
    expect(covers("column3")).toBe("3 6 9 12 15 18 21 24 27 30 33 36");
    expect(covers("dozen2")).toBe("13 14 15 16 17 18 19 20 21 22 23 24");
    expect(covers("32-33-35-36")).toBe("32 33 35 36");
    // 3 and 4 are next to each other in counting, but not on the layout.
    expect(R.SPOTS["3-4"]).toBeUndefined();
  });
});

describe("betting", () => {
  it("rejects bad spots and amounts, and keeps the total within the maximum", () => {
    const { t, ctx, people, place } = table(1);
    for (const spot of ["37", "3-4", "", "toString", "__proto__", null, ["17"]] as string[]) expect(() => place(0, spot, 10)).toThrow();
    for (const amount of [0, -5, 1.5, NaN, Infinity, "10", undefined, 501] as number[]) expect(() => place(0, "17", amount)).toThrow();
    expect(people[0]!.chips).toBe(1000);
    place(0, "17", 300);
    expect(() => place(0, "red", 201)).toThrow();
    place(0, "red", 200);
    expect(people[0]).toMatchObject({ chips: 500, bet: 500, bets: { 17: 300, red: 200 } });
    people[0]!.chips = 5;
    R.act(t, people[0]!, { kind: "clear" }, ctx);
    people[0]!.chips = 12;
    expect(() => place(0, "17", 13)).toThrow();
  });
  it("undoes one chip at a time, clears, and repeats the last round", () => {
    const { t, people, next, place, press } = table(1, "2");
    place(0, "17", 10);
    place(0, "17", 25);
    place(0, "red", 5);
    press(0, "undo");
    press(0, "undo");
    expect(people[0]).toMatchObject({ chips: 990, bet: 10, bets: { 17: 10 } });
    press(0, "undo");
    press(0, "undo");
    expect(people[0]).toMatchObject({ chips: 1000, bet: 0, bets: {} });
    place(0, "17", 10);
    press(0, "clear");
    expect(people[0]).toMatchObject({ chips: 1000, bet: 0, bets: {} });
    expect(() => press(0, "repeat")).toThrow();
    place(0, "17", 10);
    place(0, "0-00", 20);
    press(0, "done");
    next();
    next();
    expect(t.round!.phase).toBe("bets");
    press(0, "repeat");
    expect(people[0]).toMatchObject({ chips: 940, bet: 30, bets: { 17: 10, "0-00": 20 } });
    expect(() => press(0, "repeat")).toThrow();
  });
  it("spins once everyone is done, and changing a bet takes that back", () => {
    const { t, people, place, press } = table(2);
    place(0, "17", 5);
    expect(() => press(0, "done")).toThrow();
    place(0, "18", 5);
    press(0, "done");
    place(0, "19", 5);
    expect(people[0]!.ready).toBe(false);
    place(1, "red", 10);
    press(1, "done");
    expect(t.round!.phase).toBe("bets");
    press(0, "done");
    expect(t.round!.phase).toBe("spin");
    for (const kind of ["undo", "clear", "repeat", "done"] as const) expect(() => press(0, kind)).toThrow();
    expect(() => place(0, "17", 10)).toThrow();
  });
  it("plays bets that were never confirmed when time runs out, and returns those under the minimum", () => {
    const { t, people, next, place } = table(3, "1");
    place(0, "17", 10);
    place(1, "17", 9);
    next();
    expect(t.round!.phase).toBe("spin");
    expect(people.map((p) => [p.chips, p.bet])).toEqual([[990, 10], [1000, 0], [1000, 0]]);
  });
  it("stops waiting for someone who misses two rounds in a row", () => {
    const { t, people, next } = table(1);
    next();
    expect(people[0]!.away).toBe(false);
    next();
    next();
    expect(people[0]!.away).toBe("timeout");
    // An empty table left open goes quiet.
    expect([t.round, t.timer]).toEqual([null, null]);
  });
  it("gives bets back when someone sits out, leaves, or the host pauses", () => {
    for (const undo of [
      (x: ReturnType<typeof table>) => R.setAway(x.t, x.people[0]!, true, x.ctx),
      (x: ReturnType<typeof table>) => R.stand(x.t, x.people[0]!, x.ctx),
      (x: ReturnType<typeof table>) => R.setRunning(x.t, false, x.ctx),
    ]) {
      const x = table(2);
      x.place(0, "17", 100);
      x.press(0, "done");
      expect(x.people[0]!.lastAction).toBe("Ready");
      undo(x);
      expect(x.people[0]).toMatchObject({ chips: 1000, bet: 0, bets: {}, ready: false, lastAction: null });
    }
  });
});

describe("results", () => {
  const solo = (pocket: R.Pocket, bets: R.Bets) => {
    const x = table(1, pocket);
    for (const [spot, amount] of Object.entries(bets)) x.place(0, spot, amount);
    x.press(0, "done");
    x.next();
    expect(x.t.round!.phase).toBe("done");
    return x.people[0]!;
  };
  it("pays each kind of bet", () => {
    for (const [spot, chips] of [
      ["17", 1350], ["17-18", 1170], ["14-17", 1170], ["16-17-18", 1110], ["14-15-17-18", 1080], ["13-14-15-16-17-18", 1050],
      ["dozen2", 1020], ["column2", 1020], ["black", 1010], ["odd", 1010], ["low", 1010], ["red", 990], ["18", 990],
    ] as const) expect(solo("17", { [spot]: 10 }).chips, spot).toBe(chips);
    expect(solo("2", { "0-00-1-2-3": 10 }).chips).toBe(1060);
    expect(solo("00", { "00-2-3": 10 }).chips).toBe(1110);
  });
  it("loses every outside bet on both zeros, and tells them apart", () => {
    const outside = Object.fromEntries(Object.entries(R.SPOTS).filter(([, s]) => s.kind === "outside").map(([id]) => [id, 10]));
    for (const zero of ["0", "00"]) expect(solo(zero, outside).chips).toBe(880);
    expect(solo("00", { 0: 10 }).chips).toBe(990);
    expect(solo("00", { "00": 10 }).chips).toBe(1350);
  });
  it("adds winning and losing bets together", () => {
    const p = solo("17", { 17: 10, red: 100, even: 50 });
    expect([p.won, p.chips]).toEqual([200, 1200]);
  });
});

describe("leaving during a spin", () => {
  it("keeps the bets in, then frees the seat", () => {
    const x = table(2, "17");
    for (const i of [0, 1]) {
      x.place(i, "17", 10);
      x.press(i, "done");
    }
    R.stand(x.t, x.people[0]!, x.ctx);
    R.setAway(x.t, x.people[1]!, true, x.ctx);
    R.dropped(x.t, x.people[0]!, x.ctx);
    expect(x.people.map((p) => [p.seat, p.bet])).toEqual([[0, 10], [1, 10]]);
    x.next();
    expect(x.people.map((p) => p.chips)).toEqual([1350, 1350]);
    x.next();
    expect(x.people.map((p) => p.seat)).toEqual([null, 1]);
  });
  it("forgets someone the host removed once the round ends", () => {
    const x = table(2, "17");
    for (const i of [0, 1]) {
      x.place(i, "17", 10);
      x.press(i, "done");
    }
    R.remove(x.t, x.people[0]!, x.ctx);
    expect(x.t.hostId).toBe("p1");
    x.next();
    x.next();
    expect(x.t.people.map((p) => p.id)).toEqual(["p1"]);
  });
  it("can't be used to buy back in before the ball lands", () => {
    const x = table(1, "2");
    x.t.config.maxBet = 1000;
    x.place(0, "17", 1000);
    x.press(0, "done");
    expect(() => R.rebuy(x.t, x.people[0]!, x.ctx)).toThrow();
    x.next();
    R.rebuy(x.t, x.people[0]!, x.ctx);
    expect(x.people[0]).toMatchObject({ chips: 1000, bought: 2000, rebuys: 1 });
  });
});

describe("what players receive", () => {
  it("shows everyone's bets, but no tokens, and no new pocket until betting has closed", () => {
    const x = table(2, "17", "32");
    const seen = () => viewFor(x.t, "p1", x.ctx.now);
    x.place(0, "17", 10);
    expect(seen().people[0]).toMatchObject({ bets: { 17: 10 }, bet: 10, net: 0 });
    expect(seen().pocket).toBeNull();
    x.next();
    expect(seen()).toMatchObject({ pocket: "17", options: null, turnLeft: null, pause: { left: R.SPIN_PAUSE, total: R.SPIN_PAUSE } });
    // The chips don't move until the ball has landed.
    expect(seen().people[0]).toMatchObject({ chips: 990, won: null, net: 0 });
    x.next();
    expect(seen().people[0]).toMatchObject({ chips: 1350, won: 350, net: 350 });
    x.next();
    expect(seen()).toMatchObject({ pocket: "17", round: { phase: "bets" }, turnLeft: 30_000, pause: null });
    expect(JSON.stringify(seen())).not.toContain("secret-token");
  });
});

it("lists past spins only once the ball has landed, and keeps the latest", () => {
  const x = table(2, "17", "00");
  const past = (id: string) => viewFor(x.t, id, x.ctx.now).history;
  x.place(0, "17", 10);
  x.next();
  expect(past("p0")).toEqual([]);
  x.next();
  expect(past("p0")).toEqual([{ no: 1, pocket: "17", won: 350 }]);
  expect(past("p1")).toEqual([{ no: 1, pocket: "17", won: null }]);
  for (let i = 0; i < MAX_HISTORY + 5; i++) {
    while (x.t.round?.phase !== "bets") x.next();
    x.place(0, "red", 10);
    x.press(0, "done");
    x.next();
  }
  expect(past("p0")).toHaveLength(MAX_HISTORY);
  expect(past("p0").at(-1)!.no).toBe(MAX_HISTORY + 6);
});

it("keeps only its own settings, and only between rounds", () => {
  const x = table(1);
  const config = { ...x.t.config, minBet: 20, extra: "x" };
  expect(() => R.configure(x.t, config, x.ctx)).toThrow();
  R.setRunning(x.t, false, x.ctx);
  R.configure(x.t, config, x.ctx);
  expect(x.t.config).toEqual({ minBet: 20, maxBet: 500, startingChips: 1000, betSeconds: 30 });
  for (const bad of [{ minBet: 0 }, { maxBet: 19 }, { betSeconds: 4 }, { startingChips: 19 }, { betSeconds: "30" as unknown as number }])
    expect(() => R.configure(x.t, { ...x.t.config, ...bad }, x.ctx)).toThrow();
});

it("never creates or loses chips across random rounds, whatever the players do", () => {
  let seed = 11;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const t = R.newTable("BCDFGH");
  const ctx = { now: 0, events: [] as GameEvent[], random };
  for (let i = 0; i < R.MAX_SEATS; i++) R.sit(t, R.addPerson(t, `p${i}`, `t${i}`, `P${i}`), ctx);
  R.setRunning(t, true, ctx);
  const spots = Object.keys(R.SPOTS);
  const worth = (p: R.Player) => p.chips + R.atStake(t, p);
  for (let step = 0; step < 20_000; step++) {
    const p = t.people[random(t.people.length)]!;
    const can = R.options(t, p);
    const before = t.people.map(worth);
    if (R.canRebuy(t, p)) R.rebuy(t, p, ctx);
    else if (p.away) R.setAway(t, p, false, ctx);
    else {
      const moves = can ? (["undo", "clear", "repeat", "done"] as const).filter((k) => can[k]) : [];
      if (can?.room && random(3)) R.act(t, p, { kind: "place", spot: spots[random(spots.length)]!, amount: 1 + random(Math.min(60, can.room)) }, ctx);
      else if (moves.length) R.act(t, p, { kind: moves[random(moves.length)]! }, ctx);
      else if (random(10) === 0) R.setAway(t, p, true, ctx);
      else {
        ctx.now = t.timer!.at;
        R.tick(t, ctx);
      }
      const landed = t.round?.phase === "done";
      t.people.forEach((x, i) => expect(landed ? [before[i]!, before[i]! + (x.won ?? 0)] : [before[i]!]).toContain(worth(x)));
    }
    for (const x of t.people) {
      expect(Number.isInteger(x.chips) && x.chips >= 0).toBe(true);
      expect(Object.values(x.bets).reduce((a, b) => a + b, 0)).toBe(x.bet);
      expect(x.bet).toBeLessThanOrEqual(t.config.maxBet);
    }
    if (!t.timer) R.scheduleNext(t, ctx);
    if (!t.timer) for (const x of t.people) R.setAway(t, x, false, ctx);
  }
  expect(t.handNo).toBeGreaterThan(100);
});
