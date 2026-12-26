/**
 * Bots for filling a table. They follow the same rules as people and never look
 * at any cards, their own included: every choice is a weighted coin toss.
 */
import { act, addPerson, canShow, find, legal, rebuy, RuleError, showOrMuck, sit, type Ctx, type Person, type Table } from "./engine.ts";

const NAMES = ["Maya", "Theo", "Priya", "Jonas", "Lucia", "Kwame", "Sana", "Felix", "Noor", "Otto"];

export function addBot(t: Table, id: string, token: string, ctx: Ctx): Person {
  const name = NAMES.find((n) => !t.people.some((p) => p.name === n)) ?? "Bot";
  const bot = addPerson(t, id, token, name);
  bot.bot = true;
  if (!sit(t, bot, ctx)) {
    t.people = t.people.filter((p) => p !== bot);
    throw new RuleError("Every seat is taken.");
  }
  return bot;
}

/** The bot with something to do, if any. Turns come first, because everyone is waiting. */
export function nextBot(t: Table): Person | null {
  const turn = find(t, t.hand?.turn ?? null);
  if (turn?.bot) return turn;
  const bots = t.people.filter((p) => p.bot && !p.removed);
  return bots.find((p) => canShow(t, p)) ?? bots.find((p) => p.chips === 0 && (!p.inHand || t.hand?.result)) ?? null;
}

export function playBot(t: Table, p: Person, ctx: Ctx, random: () => number = Math.random) {
  const can = legal(t, p);
  if (!can) return canShow(t, p) ? showOrMuck(t, p, random() < 0.5, ctx) : rebuy(t, p, ctx);
  const r = random();
  if (can.canRaise && r < 0.12) act(t, p, { kind: "raise", to: Math.min(can.maxTo, can.minTo * (r < 0.02 ? 100 : 1)) }, ctx);
  else act(t, p, { kind: can.canCheck ? "check" : r < 0.75 ? "call" : "fold" }, ctx);
}
