import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Media, type MediaKind } from "../shared/media.ts";
import { deleteOwn, listOwn, MAX_OWN, saveOwn, type OwnItem } from "./library.ts";
import { seatToken } from "./storage.ts";

/** Your saved items, plus whatever people have shared at this table. */
export function useMedia(code: string) {
  const [own, setOwn] = useState<OwnItem[]>([]);
  const [table, setTable] = useState<Media>({ on: true, items: [] });
  const latest = useRef(table);
  latest.current = table;
  const base = `/api/tables/${code}/media`;

  useEffect(() => {
    listOwn().then(setOwn, () => {}); // Storage blocked: the game still works without a library.
  }, []);

  // Fetch early, so the first use shows up without a delay.
  const fetched = useRef(new Set<string>());
  const onMedia = useCallback((next: Media) => {
    setTable(next);
    if (!next.on) return;
    for (const { id } of next.items) {
      if (fetched.current.has(id)) continue;
      fetched.current.add(id);
      fetch(`${base}/${id}`).then((r) => r.arrayBuffer()).catch(() => fetched.current.delete(id));
    }
  }, [base]);

  const ownUrls = useMemo(() => new Map(own.map((x) => [x.id, URL.createObjectURL(new Blob([x.bytes], { type: x.type }))])), [own]);
  useEffect(() => () => ownUrls.forEach((u) => URL.revokeObjectURL(u)), [ownUrls]);

  const pending = useRef(new Map<string, Promise<void>>());
  /** Give the table a copy, unless it has one. Throws a message fit to show. */
  const share = useCallback((item: OwnItem): Promise<void> => {
    if (latest.current.items.some((x) => x.id === item.id)) return Promise.resolve();
    const running = pending.current.get(item.id);
    if (running) return running;
    const job = (async () => {
      let res: Response;
      try {
        res = await fetch(base, { method: "POST", headers: { "x-seat": seatToken(), "x-name": encodeURIComponent(item.name) }, body: item.bytes });
      } catch {
        throw new Error("The upload didn't go through. Try again.");
      }
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "The upload didn't go through. Try again.");
    })().finally(() => pending.current.delete(item.id));
    pending.current.set(item.id, job);
    return job;
  }, [base]);

  const add = useCallback(async (item: OwnItem) => {
    const have = await listOwn().catch(() => null);
    if (!have) throw new Error("This browser is blocking storage, so it can't be saved.");
    if (!have.some((x) => x.id === item.id)) {
      if (have.filter((x) => x.kind === item.kind).length >= MAX_OWN) throw new Error(`You can keep up to ${MAX_OWN} ${item.kind}s. Remove one first.`);
      await saveOwn(item);
    }
    setOwn(await listOwn());
    await share(item);
  }, [share]);

  const forget = useCallback(async (id: string) => {
    await deleteOwn(id);
    setOwn((all) => all.filter((x) => x.id !== id));
  }, []);

  const others = (kind: MediaKind) => table.items.filter((x) => x.kind === kind && !own.some((o) => o.id === x.id));
  return {
    on: table.on, items: table.items, latest, own, others, onMedia, share, add, forget,
    tableUrl: (id: string) => `${base}/${id}`,
    ownUrl: (id: string) => ownUrls.get(id)!,
  };
}
export type MediaStore = ReturnType<typeof useMedia>;
