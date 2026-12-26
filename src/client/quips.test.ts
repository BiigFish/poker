import { describe, expect, it } from "vitest";
import type { Outcome, Round } from "../shared/blackjack.ts";
import type { BlackjackView } from "../shared/protocol.ts";
import { moodOf, QUIPS, quipFor } from "./quips.ts";

/** Each player is a list of [cards, outcome] hands. */
const view = (dealer: string, players: [string, Outcome | null][][], phase: Round["phase"] = "done", handNo = 1) => ({
  code: "BCDFGH", handNo,
  people: players.map((hands) => ({ hands: hands.map(([cards, outcome]) => ({ cards: cards.split(" "), bet: 10, outcome })) })),
  round: { phase, dealer: dealer.split(" ").map((c) => (c === "?" ? null : c)), turn: null, hand: 0 },
}) as unknown as BlackjackView;

describe("dealer quips", () => {
  it("are plentiful, short and never repeated", () => {
    const all = Object.values(QUIPS).flat();
    expect(all.length).toBeGreaterThan(400);
    expect(new Set(all).size).toBe(all.length);
    for (const q of all) expect(q.length).toBeLessThanOrEqual(45);
  });
  it("match how the round went", () => {
    expect(moodOf(view("As Kd", [[["Ts 9d", "lose"]]]))).toBe("blackjack");
    expect(moodOf(view("Ts 6d Kc", [[["Ts 9d", "win"]], [["Ts 6h 9d", "bust"]]]))).toBe("bust");
    expect(moodOf(view("Ts 6d", [[["Ts 6h 9d", "bust"]]]))).toBe("allBust");
    expect(moodOf(view("Ts 9d", [[["As Kh", "blackjack"]], [["Ts 8d", "lose"]]]))).toBe("playerBlackjack");
    expect(moodOf(view("Ts 9d", [[["Ts 8d", "lose"]], [["Ts 6h 9d", "bust"]]]))).toBe("houseWins");
    expect(moodOf(view("Ts 8d", [[["Ts 9d", "win"]]]))).toBe("playersWin");
    expect(moodOf(view("Ts 8d", [[["Ts 8c", "push"]]]))).toBe("push");
    expect(moodOf(view("Ts 8d", [[["8s Tc", "push"], ["8s 9c", "lose"]]]))).toBe("mixed");
  });
  it("say nothing until the hidden card is turned over", () => {
    for (const phase of ["bets", "deal", "insurance", "play"] as const) expect(quipFor(view("6s ?", [[["Ts 9d", null]]], phase))).toBeNull();
  });
  it("only announce a draw when one is coming", () => {
    expect(moodOf(view("Ts 6d", [[["Ts 9d", null]]], "dealer"))).toBe("draw");
    expect(moodOf(view("As 6d", [[["Ts 9d", null]]], "dealer"))).toBe("draw");
    expect(moodOf(view("Ts 7d", [[["Ts 9d", null]]], "dealer"))).toBeNull();
    expect(moodOf(view("Ts 6d", [[["Ts 6h 9d", null]], [["As Kh", null]]], "dealer"))).toBeNull();
  });
  it("change from round to round", () => {
    const said = QUIPS.push.map((_, i) => quipFor(view("Ts 8d", [[["Ts 8c", "push"]]], "done", i)));
    expect(new Set(said).size).toBe(QUIPS.push.length);
  });
});
