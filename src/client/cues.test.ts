import { describe, expect, it } from "vitest";
import type { GameEvent } from "../shared/people.ts";
import type { AnyView, BlackjackView, RouletteView, View } from "../shared/protocol.ts";
import { houseHeadline, cuesFor, pokerHeadline } from "./cues.ts";

const poker = (you: string, result: object | null, people: object[] = [], board: string[] = []) => ({
  game: "poker", you, handNo: 1, hand: { board, result },
  people: ["ann", "ben", "cat"].map((id, i) => ({ id, name: id, inHand: true, folded: id === "cat", cards: [], ...people[i] })),
}) as unknown as View;
const blackjack = (you: string, won: (number | null)[], phase = "done", options: object = {}) => ({
  game: "blackjack", you, handNo: 1, round: { phase }, options: { bet: null, insure: null, moves: [], ...options },
  people: won.map((w, i) => ({ id: ["ann", "ben", "cat"][i], name: ["ann", "ben", "cat"][i], won: w })),
}) as unknown as BlackjackView;
const roulette = (you: string, won: (number | null)[], phase = "done", options: object | null = null) =>
  ({ ...blackjack(you, won, phase), game: "roulette", options }) as unknown as RouletteView;
const names = (view: AnyView, events: GameEvent[], before: AnyView | null = null) => cuesFor(view, before, events).map(([s]) => s);

const showdown = { showdown: true, winners: [{ id: "ann", amount: 1200 }], hands: { ann: { label: "Pair of Aces", best: [] } } };
const win: GameEvent = { k: "win", id: "ann", amount: 1200 };

describe("sounds", () => {
  it("ring only for the person whose turn it is", () => {
    const events: GameEvent[] = [{ k: "call", id: "ben" }, { k: "turn", id: "ann" }];
    expect(names(poker("ann", null), events)).toEqual(["call", "turn"]);
    expect(names(poker("ben", null), events)).toEqual(["call"]);
  });
  it("tell winners, losers and everyone else apart at showdown", () => {
    expect(names(poker("ann", showdown), [win])).toEqual(["reveal", "win"]);
    expect(names(poker("ben", showdown), [win])).toEqual(["reveal", "lose"]);
    expect(names(poker("cat", showdown), [win])).toEqual(["reveal", "over"]);
    expect(names(poker("nobody", showdown), [win])).toEqual(["reveal", "over"]);
  });
  it("reveal nothing when everyone else folded", () => {
    expect(names(poker("ann", { ...showdown, showdown: false, hands: {} }), [win])).toEqual(["win"]);
  });
  it("turn cards over once when everyone is all-in", () => {
    const down = poker("ann", null, [{}, { cards: [null, null] }]);
    const up = poker("ann", null, [{}, { cards: ["As", "Kd"] }]);
    expect(names(up, [{ k: "call", id: "ann" }], down)).toEqual(["call", "show"]);
    expect(names(up, [], up)).toEqual([]);
  });
  it("ring in blackjack for bets, insurance and turns", () => {
    const bet = { bet: { min: 1, max: 2, suggested: 1 } };
    expect(names(blackjack("ann", [null], "bets", bet), [{ k: "bets" }])).toEqual(["turn"]);
    expect(names(blackjack("cat", [null], "bets"), [{ k: "bets" }])).toEqual([]);
    const offered = blackjack("ann", [null], "insurance", { insure: 5 });
    expect(names(offered, [], blackjack("ann", [null], "deal"))).toEqual(["turn"]);
    expect(names(offered, [], offered)).toEqual([]);
  });
  it("give each blackjack player their own result", () => {
    const events: GameEvent[] = [{ k: "flip" }, { k: "collect" }];
    expect(["ann", "ben", "cat"].map((id) => names(blackjack(id, [10, -10, 0]), events)))
      .toEqual([["reveal", "collect", "win"], ["reveal", "collect", "lose"], ["reveal", "collect", "over"]]);
  });
  it("ring for roulette bets, then drop the ball and give each player their own result", () => {
    expect(names(roulette("ann", [null], "bets", {}), [{ k: "bets" }])).toEqual(["turn"]);
    expect(names(roulette("cat", [null], "bets"), [{ k: "bets" }])).toEqual([]);
    expect(names(roulette("ann", [null], "bets", {}), [{ k: "ready", id: "ben" }])).toEqual(["check"]);
    expect(names(roulette("ann", [null], "spin"), [{ k: "spin" }])).toEqual(["spin"]);
    expect(["ann", "ben", "cat"].map((id) => names(roulette(id, [35, -10, null]), [{ k: "collect" }, { k: "win", id: "ann", amount: 35 }])))
      .toEqual([["collect", "land", "win"], ["collect", "land", "lose"], ["collect", "land", "over"]]);
  });
});

describe("headlines", () => {
  it("name the poker winner and hand", () => {
    expect(pokerHeadline(poker("ben", null))).toBeNull();
    expect(pokerHeadline(poker("ben", showdown))).toEqual({ title: "ann wins 1,200", detail: "Pair of Aces", mine: false });
    expect(pokerHeadline(poker("ann", showdown))).toEqual({ title: "You win 1,200", detail: "Pair of Aces", mine: true });
    expect(pokerHeadline(poker("ben", { ...showdown, showdown: false, hands: {} }))?.detail).toBe("Everyone else folded");
  });
  it("list every winner, and a hand only if they share it", () => {
    const two = { showdown: true, winners: [{ id: "ann", amount: 50 }, { id: "ben", amount: 40 }], hands: { ann: { label: "A" }, ben: { label: "B" } } };
    expect(pokerHeadline(poker("ben", two))).toEqual({ title: "ann +50, You +40", detail: null, mine: true });
  });
  it("say how blackjack went for you, or for the table if you sat out", () => {
    const titles = (won: (number | null)[]) => houseHeadline(blackjack("ann", won))?.title;
    expect([titles([15]), titles([-10]), titles([0])]).toEqual(["You win 15", "You lose 10", "You break even"]);
    expect([titles([null, 20, -5]), titles([null, -5]), titles([null, 0])]).toEqual(["ben +20", "House wins", "Nobody wins"]);
    expect(houseHeadline(blackjack("ann", [null], "play"))).toBeNull();
    expect(houseHeadline(roulette("ann", [35]))).toEqual({ title: "You win 35", detail: null, mine: true });
    expect(houseHeadline(roulette("ann", [null], "spin"))).toBeNull();
  });
});
