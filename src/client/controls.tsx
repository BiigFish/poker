/** What the controls below the table have in common, whichever game they are for. */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

/** Off for the games beside the one you're using: the same key means different things in each. */
export const KeysOn = createContext(true);

/** Stops a double click from sending twice, but gives the buttons back if the server never answers. */
export function useOnce<M>(act: (m: M) => void): [boolean, (m: M) => void] {
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (!sent) return;
    const id = setTimeout(() => setSent(false), 2500);
    return () => clearTimeout(id);
  }, [sent]);
  return [sent, (m) => {
    if (sent) return;
    setSent(true);
    act(m);
  }];
}

/** Single-key shortcuts, except while typing or in a dialog. */
export function useKeys(onKey: (key: string) => void) {
  const on = useContext(KeysOn);
  useEffect(() => {
    if (!on) return;
    const listen = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || (e.target as HTMLElement).closest("input, dialog")) return;
      onKey(e.key);
    };
    addEventListener("keydown", listen);
    return () => removeEventListener("keydown", listen);
  });
}

export const inRange = (value: string, min: number, max: number) => value !== "" && Number(value) >= min && Number(value) <= max;

/** A box for an exact number of chips. */
export function ChipsInput({ id, label, value, setValue, valid }: {
  id?: string; label: string; value: string; setValue: (v: string) => void; valid: boolean;
}) {
  return (
    <input
      id={id} className="amount" aria-label={label} inputMode="numeric" value={value} aria-invalid={!valid}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))}
    />
  );
}

export function Presets({ options }: { options: [label: string, pick: () => void, picked?: boolean][] }) {
  return (
    <div className="presets">
      {options.map(([label, pick, picked]) => <button key={label} type="button" aria-pressed={picked} onClick={pick}>{label}</button>)}
    </div>
  );
}

/** A slider and a box for the same number. The slider snaps to `step`, except at the ends. */
export function Amount({ id, label, min, max, step, value, setValue, children }: {
  id?: string; label: string; min: number; max: number; step: number; value: string; setValue: (v: string) => void; children?: ReactNode;
}) {
  const clamp = (x: number) => Math.min(max, Math.max(min, x));
  return (
    <div className="sizing">
      {children}
      <input
        type="range" aria-label={label} min={min} max={max} step={1} value={clamp(Number(value) || 0)}
        onChange={(e) => {
          const x = Number(e.target.value);
          setValue(String(x === max ? x : clamp(Math.round(x / step) * step)));
        }}
      />
      <ChipsInput id={id} label={`${label}, exact`} value={value} setValue={setValue} valid={inRange(value, min, max)} />
    </div>
  );
}
