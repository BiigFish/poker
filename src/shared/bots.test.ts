import { expect, it } from "vitest";
import { addBot, nextBot, playBot } from "./bots.ts";
import { shuffledDeck } from "./cards.ts";
import * as E from "./engine.ts";

function table(bots: number) {
  const t = E.newTable("TEST");
  const ctx: E.Ctx = { now: 0, shuffle: shuffledDeck, events: [] };
  const me = E.addPerson(t, "me", "tok", "Me");
  E.sit(t, me, ctx);
  for (let i = 0; i < bots; i++) addBot(t, `b${i}`, `t${i}`, ctx);
  return { t, ctx, me };
}

it("bots play legally through many hands, rebuying as needed", () => {
  for (const count of [1, 4, 9]) {
    const { t, ctx, me } = table(count);
    E.setRunning(t, true, ctx);
    for (let step = 0; step < 4000; step++) {
      const bot = nextBot(t);
      if (bot) playBot(t, bot, ctx);
      else if (t.timer) {
        // I always check or fold.
        if (me.chips === 0 && !me.inHand) E.rebuy(t, me, ctx);
        ctx.now = t.timer.at;
        me.timeouts = 0;
        E.tick(t, ctx);
      } else E.rebuy(t, me, ctx);
      expect(t.people.reduce((s, p) => s + p.chips + p.committed - p.bought, 0)).toBe(0);
    }
    expect(t.handNo).toBeGreaterThan(20);
  }
});

it("fills the table with distinct names, then refuses", () => {
  const { t, ctx } = table(9);
  expect(new Set(t.people.map((p) => p.name)).size).toBe(10);
  expect(() => addBot(t, "x", "x", ctx)).toThrow("seat");
  expect(t.people).toHaveLength(10);
});

it("bots never host, and no new hand starts while no person is connected", () => {
  const { t, ctx, me } = table(3);
  E.setRunning(t, true, ctx);
  me.connected = false;
  expect(E.effectiveHost(t)).toBe("me");
  for (let i = 0; i < 500 && t.timer; i++) {
    const bot = nextBot(t);
    if (bot) playBot(t, bot, ctx);
    else { ctx.now = t.timer.at; E.tick(t, ctx); }
  }
  expect([t.hand, t.timer]).toEqual([null, null]);
  me.connected = true;
  E.setAway(t, me, false, ctx);
  expect(t.timer?.kind).toBe("next");
});

it("bots wait while the only person is sitting out, watching or out of chips", () => {
  for (const leave of ["away", "stand", "broke"] as const) {
    const { t, ctx, me } = table(3);
    if (leave === "away") E.setAway(t, me, true, ctx);
    else if (leave === "stand") E.stand(t, me, ctx);
    else me.chips = 0;
    E.setRunning(t, true, ctx);
    expect(t.timer).toBeNull();
    if (leave === "away") E.setAway(t, me, false, ctx);
    else if (leave === "stand") E.sit(t, me, ctx);
    else E.rebuy(t, me, ctx);
    expect(t.timer?.kind).toBe("next");
  }
});

it("removing every bot mid-hand hands the pot to whoever is left", () => {
  const { t, ctx, me } = table(4);
  E.setRunning(t, true, ctx);
  ctx.now = t.timer!.at;
  E.tick(t, ctx);
  for (const p of [...t.people]) if (p.bot) E.remove(t, p, ctx);
  expect(t.hand!.result!.winners[0]!.id).toBe("me");
  ctx.now = t.timer!.at;
  E.tick(t, ctx);
  expect(t.people).toEqual([me]);
  expect(t.timer).toBeNull();
});
