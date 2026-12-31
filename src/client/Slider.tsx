import { useLayoutEffect, useRef, useState } from "react";

/** A row of choices with a highlight that slides to the one you pick. */
export function Slider<T extends string>({ label, options, value, onPick }: {
  label: string; options: readonly (readonly [T, string])[]; value: T; onPick: (v: T) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const see = () => {
      const on = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (on) setThumb({ left: on.offsetLeft, width: on.offsetWidth });
    };
    see();
    // Buttons also change width when the font arrives.
    const watch = new ResizeObserver(see);
    for (const el of row.current!.children) watch.observe(el);
    watch.observe(row.current!);
    return () => watch.disconnect();
  }, [value]);
  return (
    <div className="slider" role="group" aria-label={label} ref={row}>
      {thumb && <i className="thumb" style={thumb} />}
      {options.map(([v, text]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onPick(v)}>{text}</button>)}
    </div>
  );
}
