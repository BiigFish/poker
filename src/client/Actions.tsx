import { useEffect, useState } from "react";
import type { Action } from "../shared/engine.ts";
import type { View } from "../shared/protocol.ts";
import { chips } from "./Stage.tsx";

/** Mounted fresh for every turn, so the raise amount always starts at the minimum. */
export function Actions({ view, act }: { view: View; act: (a: Action) => void }) {
  const legal = view.legal!;
  const hand = view.hand!;
  const [to, setTo] = useState(String(legal.minTo));
  const [sent, setSent] = useState(false);
  const bb = view.config.bigBlind;
  const amount = Number(to);
  const valid = Number.isInteger(amount) && amount >= legal.minTo && amount <= legal.maxTo;
  const clamp = (n: number) => Math.min(legal.maxTo, Math.max(legal.minTo, Math.round(n)));
  const potSized = (share: number) => clamp(hand.currentBet + share * (hand.pot + legal.toCall));

  const go = (a: Action) => {
    if (sent) return;
    setSent(true);
    act(a);
  };
  // If the server never answers (dropped message), give the buttons back.
  useEffect(() => {
    if (!sent) return;
    const id = setTimeout(() => setSent(false), 2500);
    return () => clearTimeout(id);
  }, [sent]);

  const passive: Action = { kind: legal.canCheck ? "check" : "call" };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || (e.target as HTMLElement).closest("input, dialog")) return;
      if (e.key === "f") go({ kind: "fold" });
      else if (e.key === "c") go(passive);
      else if (e.key === "r" && legal.canRaise) document.getElementById("raise-to")?.focus();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  const allIn = legal.toCall > 0 && legal.toCall === legal.maxTo - (view.people.find((p) => p.id === view.you)?.bet ?? 0);
  return (
    <form
      className="actions"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) go({ kind: "raise", to: amount });
      }}
    >
      {legal.canRaise && (
        <div className="sizing">
          <div className="presets">
            <button type="button" onClick={() => setTo(String(legal.minTo))}>Min</button>
            <button type="button" onClick={() => setTo(String(potSized(0.5)))}>½ pot</button>
            <button type="button" onClick={() => setTo(String(potSized(1)))}>Pot</button>
            <button type="button" onClick={() => setTo(String(legal.maxTo))}>Max</button>
          </div>
          <input
            type="range" aria-label="Raise amount" min={legal.minTo} max={legal.maxTo} step={1} value={clamp(amount || 0)}
            onChange={(e) => {
              const n = Number(e.target.value);
              // Snap to big blinds, except at the ends.
              setTo(String(n === legal.maxTo ? n : clamp(Math.round(n / bb) * bb)));
            }}
          />
          <input
            id="raise-to" aria-label="Raise to" inputMode="numeric" value={to} aria-invalid={!valid}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setTo(e.target.value.replace(/\D/g, ""))}
          />
        </div>
      )}
      <div className="moves">
        <button type="button" disabled={sent} onClick={() => go({ kind: "fold" })}>Fold<kbd>F</kbd></button>
        <button type="button" disabled={sent} className={legal.canRaise ? "" : "primary"} onClick={() => go(passive)}>
          {legal.canCheck ? "Check" : `${allIn ? "All in" : "Call"} ${chips(legal.toCall)}`}<kbd>C</kbd>
        </button>
        {legal.canRaise && (
          <button className="primary" disabled={sent || !valid}>
            {amount === legal.maxTo ? "All in" : hand.currentBet ? "Raise to" : "Bet"} {valid ? chips(amount) : "–"}<kbd>R</kbd>
          </button>
        )}
      </div>
    </form>
  );
}
