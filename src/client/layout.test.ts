import { expect, it } from "vitest";
import { fromScreen, toScreen } from "./layout.ts";

it("finds the same number on a wide layout and a tall one", () => {
  // The middle of 1: second of 14 along, third of 5 across. Tall layouts have it at the top, just right of the middle.
  const one = { x: (1.5 / 14) * 100, y: 50 };
  expect(toScreen(one, false)).toEqual(one);
  expect(toScreen(one, true)).toEqual({ x: 50, y: one.x });
  // Outside bets are below the numbers, or to their left.
  expect(toScreen({ x: 50, y: 90 }, true)).toEqual({ x: 10, y: 50 });
});
it("comes back to where it started", () => {
  for (const tall of [false, true]) expect(fromScreen(toScreen({ x: 12, y: 70 }, tall), tall)).toEqual({ x: 12, y: 70 });
});
