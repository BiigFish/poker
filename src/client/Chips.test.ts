import { describe, expect, it } from "vitest";
import { pilesOf, short } from "./Chips.tsx";

const worth = (amount: number) => pilesOf(amount).flat().reduce((sum: number, v) => sum + v, 0);

describe("pilesOf", () => {
  it("puts a few chips in one pile, the most valuable at the bottom", () => {
    expect(pilesOf(625)).toEqual([[500, 100, 25]]);
    expect(pilesOf(5)).toEqual([[5]]);
  });
  it("gives each value its own pile when there are many", () => {
    expect(pilesOf(2850)).toEqual([[1000, 1000], [500], [100, 100, 100], [25, 25]]);
  });
  it("uses plaques from 5,000 up", () => {
    expect(pilesOf(4999)[0]![0]).toBe(1000);
    expect(pilesOf(12_500)).toEqual([[5000, 5000], [1000, 1000, 500]]);
    expect(pilesOf(130_000)).toEqual([[100_000, 25_000, 5000]]);
  });
  it("adds up exactly for ordinary amounts", () => {
    for (let n = 1; n < 30_000; n += 7) expect(worth(n)).toBe(n);
  });
  it("stays small however large the amount", () => {
    for (const n of [999_999, 25_000_000, 1e12]) for (const pile of pilesOf(n)) expect(pile.length).toBeLessThanOrEqual(7);
  });
  it("has nothing to show for nothing", () => {
    expect(pilesOf(0)).toEqual([]);
  });
});

it("shortens amounts to fit on a chip", () => {
  expect([500, 1000, 2500, 25_000, 1_500_000].map(short)).toEqual(["500", "1k", "2.5k", "25k", "1.5m"]);
});
