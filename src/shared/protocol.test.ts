import { expect, it } from "vitest";
import { anchorOf, ON_LAYOUT } from "./protocol.ts";

it("only lets drawings and stickers follow a seat, or the layout at roulette", () => {
  const people = [{ id: "a", seat: 0 }, { id: "b", seat: null }];
  expect(anchorOf("roulette", people, ON_LAYOUT)).toBe(ON_LAYOUT);
  expect(anchorOf("poker", people, ON_LAYOUT)).toBe(null);
  expect(anchorOf("poker", people, "a")).toBe("a");
  for (const bad of ["b", "nobody", null, undefined, 3]) expect(anchorOf("roulette", people, bad)).toBe(null);
});
