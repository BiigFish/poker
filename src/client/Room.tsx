import { useCallback, useEffect, useRef, useState } from "react";
import { mediaId } from "../shared/media.ts";
import type { GameEvent } from "../shared/people.ts";
import { GAME_IDS, GAMES, SOUNDS, textOf, type AnyConfig, type AnyView, type ChatMessage, type Game as GameId, type RoomEvents, type RoomView, type ServerMessage, type SoundId } from "../shared/protocol.ts";
import { cuesFor } from "./cues.ts";
import { uiFor } from "./games.tsx";
import { Stack } from "./Chips.tsx";
import { useInk } from "./Ink.tsx";
import { useRoom } from "./net.ts";
import { Pane } from "./Pane.tsx";
import { Settings, type TableProps } from "./Settings.tsx";
import { Social } from "./Social.tsx";
import { play, playBoard, playCustom } from "./sound.ts";
import { betSpot, chips, POT, seatSpots, type Floater } from "./Stage.tsx";
import { load, save } from "./storage.ts";
import { Tabs } from "./Tabs.tsx";
import { useMedia } from "./useMedia.ts";

const LIFETIME = { sticker: 7000, react: 2200, bubble: 4500, chips: 650 };
let nextKey = 0;
/** The least width for a game beside others. Any narrower and the seats of a full poker table would cover the board. */
const PANE = 350;

const ABOUT: Record<GameId, string> = {
  poker: "Texas Hold'em, against each other.",
  blackjack: "Everyone against the house.",
  roulette: "Double zero, one wheel for all.",
};

export function Room({ code }: { code: string }) {
  const [name, setName] = useState<string | null>(null);
  if (!name) return <Welcome code={code} onEnter={setName} />;
  return <Game code={code} name={name} />;
}

/** Also gives the browser the click it needs before it will play sound. */
function Welcome({ code, onEnter }: { code: string; onEnter: (name: string) => void }) {
  const [name, setName] = useState(load("poker.name") ?? "");
  return (
    <main className="home">
      <h1>Room {code}</h1>
      <p>Pick a name and come in.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save("poker.name", name.trim());
          onEnter(name.trim());
        }}
      >
        <input autoFocus aria-label="Your name" placeholder="Your name" value={name} maxLength={16} autoComplete="nickname" onChange={(e) => setName(e.target.value)} />
        <button className="primary" disabled={!name.trim()}>Enter</button>
      </form>
    </main>
  );
}

const CLOSED = {
  gone: ["This room has closed", "Rooms disappear a while after everyone leaves. Open a new one and share its link."],
  removed: ["You were removed from the room", "The host took you out of this room."],
  full: ["This room is full", "There's no room for more people, even to watch."],
};

/** What someone had in front of them. */
function betOf(view: AnyView, id: string): number {
  const p = (view.people as { id: string; bet: number; hands?: { bet: number }[] }[]).find((x) => x.id === id);
  return p?.hands?.length ? p.hands.reduce((sum, h) => sum + h.bet, 0) : p?.bet ?? 0;
}

/** Your chips up or down in the hand or round that just ended, or null if you weren't in it. */
function resultOf(view: AnyView): number | null {
  const last = view.history.at(-1);
  if (!last) return null;
  return "players" in last ? last.players.find((p) => p.id === view.you)?.won ?? null : last.won;
}

function Game({ code, name }: { code: string; name: string }) {
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [floaters, setFloaters] = useState<Floater[]>([]);
  const [toast, setToast] = useState("");
  const [armed, setArmed] = useState<string | null>(null);
  const [pen, setPen] = useState<string | null>(null);
  const ink = useInk();
  const media = useMedia(code);
  const [panel, setPanel] = useState(() => matchMedia("(min-width: 861px)").matches);
  const [unread, setUnread] = useState(false);
  const [settings, setSettings] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const previous = useRef<RoomView | null>(null);
  /** Games on screen, the latest opened last. null until we know where you sit. */
  const [opened, setOpened] = useState<GameId[] | null>(null);
  const [active, setActive] = useState<GameId | null>(null);
  const [missed, setMissed] = useState<Partial<Record<GameId, number>>>({});
  const [fit, setFit] = useState(1);
  const measure = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const see = () => setFit(innerHeight < 500 ? 1 : Math.max(1, Math.floor(el.clientWidth / PANE)));
    const watch = new ResizeObserver(see);
    watch.observe(el);
    see();
    return () => watch.disconnect();
  }, []);
  // When they don't all fit, the ones opened longest ago are minimized.
  const visible = GAME_IDS.filter((g) => (opened ?? []).slice(-fit).includes(g));
  const focused = active && visible.includes(active) ? active : visible.at(-1) ?? null;

  const float = useCallback((f: Omit<Floater, "key">) => {
    const key = nextKey++;
    // A newer bubble replaces the same person's older one.
    setFloaters((all) => [...all.filter((x) => !(f.kind === "bubble" && x.kind === "bubble" && x.from === f.from)), { ...f, key }]);
    setTimeout(() => setFloaters((all) => all.filter((x) => x.key !== key)), LIFETIME[f.kind]);
  }, []);

  const onGame = (view: AnyView, before: AnyView | null, events: GameEvent[]) => {
    const { game } = view;
    const spots = seatSpots(view);
    const ui = uiFor(view);
    const seen = visible.includes(game);
    for (const e of events) {
      if (e.k === "collect" && before) {
        for (const id of ui.paysIn(before)) {
          const s = seatSpots(before).get(id);
          if (s) float({ kind: "chips", game, at: betSpot(s, game), to: ui.middle, text: "", amount: betOf(before, id) });
        }
      } else if (e.k === "win") {
        if (spots.has(e.id)) float({ kind: "chips", game, at: ui.middle, toSeat: e.id, text: chips(e.amount), amount: e.amount });
      }
    }
    const seated = spots.has(view.you);
    for (const [sound, after] of cuesFor(view, before, events)) {
      // From a game you can't see, only what concerns you.
      if (seen || (seated && ["turn", "win", "lose"].includes(sound))) play(sound, after);
    }
    if (!seen && before && view.history.at(-1)?.no !== before.history.at(-1)?.no) {
      const won = resultOf(view);
      if (won !== null) setMissed((all) => ({ ...all, [game]: won }));
    }
  };
  const onRoom = (view: RoomView, events: RoomEvents) => {
    const before = previous.current;
    previous.current = view;
    // After a refresh, you're back at the games you were playing.
    if (!before) setOpened((all) => all ?? view.people.find((p) => p.id === view.you)!.playing);
    for (const g of GAME_IDS) onGame(view.games[g], before?.games[g] ?? null, events[g] ?? []);
  };

  const onMessage = (m: ServerMessage) => {
    if (m.t === "state") onRoom(m.view, m.events);
    else if (m.t === "history") setChat(m.messages);
    else if (m.t === "error") setToast(m.message);
    else if (m.t === "chat") {
      setChat((c) => [...c, m.message].slice(-100));
      if (!panel) setUnread(true);
      const { text } = m.message;
      float({ kind: "bubble", from: m.message.from, at: POT, text: text.length > 60 ? text.slice(0, 58) + "…" : text });
    } else if (m.t === "react") float({ kind: "react", from: m.from, at: POT, text: m.emoji });
    else if (m.t === "media") media.onMedia(m);
    else if (m.t === "sticker") {
      const id = mediaId(m.sticker);
      const typed = textOf(m.sticker);
      const item = id && media.latest.current.items.find((x) => x.id === id);
      float({
        kind: "sticker", game: m.game, at: m, anchor: m.anchor, typed: typed !== null, text: item ? item.name : typed ?? m.sticker, image: item ? media.tableUrl(item.id) : undefined,
        tilt: ((m.x * 7 + m.y * 13) % 30) - 15,
      });
    }
    else if (m.t === "draw") ink.add(m.from, m.game, m);
    else if (m.t === "sound") {
      const id = mediaId(m.sound);
      if (id) void playCustom(media.tableUrl(id));
      else playBoard(m.sound as SoundId);
      const label = id ? media.latest.current.items.find((x) => x.id === id)?.name ?? "Custom sound" : SOUNDS[m.sound as SoundId];
      float({ kind: "bubble", from: m.from, at: POT, text: `♪ ${label}` });
    }
  };

  const { status, view, deadlines, send } = useRoom(code, name, onMessage);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(id);
  }, [toast]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setArmed(null);
      setPen(null);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  const waiting = view ? GAME_IDS.filter((g) => uiFor(view.games[g]).awaited) : [];
  const seats = view ? GAME_IDS.flatMap((g) => {
    const m = view.games[g].people.find((p) => p.id === view.you);
    return m && m.seat !== null ? [{ game: g, standing: m.standing }] : [];
  }) : [];
  // Give the server a moment to free your seats, but never get stuck here if it can't be reached.
  const left = leaving && seats.every((x) => x.standing);
  useEffect(() => {
    if (!leaving) return;
    const id = setTimeout(() => location.assign("/"), left ? 0 : 1000);
    return () => clearTimeout(id);
  }, [leaving, left]);
  const calling = waiting.map((g) => GAMES[g]).join(", ");
  useEffect(() => {
    document.title = calling ? `● Your turn: ${calling}` : `Room ${code}`;
  }, [calling, code]);
  const seenNow = visible.join();
  useEffect(() => {
    setMissed((all) => Object.fromEntries(Object.entries(all).filter(([g]) => !seenNow.split(",").includes(g))));
  }, [seenNow]);

  if (status === "gone" || status === "removed" || status === "full") {
    const [title, body] = CLOSED[status];
    return <main className="home"><h1>{title}</h1><p>{body}</p><a className="button primary" href="/">Go to start</a></main>;
  }
  if (!view) return <main className="home"><p role="status">{status === "reconnecting" ? "Can't reach the room. Trying again…" : "Joining room…"}</p></main>;

  const me = view.people.find((p) => p.id === view.you)!;
  const isHost = view.hostId === view.you;
  /** Custom items reach the table the first time you use them there. */
  const withMedia = async (ref: string, then: () => void) => {
    const item = media.own.find((x) => x.id === mediaId(ref));
    try {
      if (item) await media.share(item);
      then();
    } catch (err) {
      setToast((err as Error).message);
    }
  };
  // Whatever the host removes also comes off the table at once.
  const onTable = floaters.filter((f) => (!f.typed || media.on) && (!f.image || media.on && media.items.some((x) => media.tableUrl(x.id) === f.image)));
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      setToast("Invite link copied.");
    } catch {
      setToast(`Share this link: ${location.href}`);
    }
  };
  const open = (game: GameId) => {
    setOpened([...(opened ?? []).filter((g) => g !== game), game]);
    setActive(game);
  };
  // Only what is on screen stays open, so minimizing one never brings back another.
  const minimize = (game: GameId) => setOpened(visible.filter((g) => g !== game));

  /** Your chips stay with the room, so coming back with the link picks up where you left off. */
  const goHome = () => {
    const warnings = GAME_IDS.flatMap((g) => uiFor(view.games[g]).leaveWarning ?? []);
    if (warnings.length && !confirm(warnings.join("\n"))) return;
    for (const { game } of seats) send({ t: "stand", game });
    setLeaving(true);
  };
  /** Chat and reactions belong to a person, not a game: they show wherever that person sits, or else in one place. */
  const inPane = (f: Floater, game: GameId) => {
    if (f.game) return f.game === game;
    const at = visible.filter((g) => view.games[g].people.some((p) => p.id === f.from && p.seat !== null));
    return at.length ? at.includes(game) : game === focused;
  };

  return (
    <div className={`room${panel ? " with-panel" : ""}`}>
      <header>
        <button className="plain" onClick={goHome} disabled={leaving} aria-label="Home" title="Leave the room"><span className="wide">Home</span><span className="narrow">←</span></button>
        <button onClick={copy} title="Copy invite link"><span className="wide">Invite · {code}</span><span className="narrow">Invite</span></button>
        <span className="purse" title="Your chips, for every game"><Stack amount={me.chips} most={1} />{chips(me.chips)}</span>
        <Tabs
          room={view} deadlines={deadlines} visible={visible} missed={missed}
          onPick={(g) => !visible.includes(g) ? open(g) : fit > 1 && minimize(g)}
        />
        <button className="plain" onClick={() => setSettings(true)}>Settings</button>
        <button
          aria-pressed={panel} className={unread && !panel ? "unread" : ""}
          onClick={() => {
            setPanel(!panel);
            setUnread(false);
            // The panel opens on Chat, where nothing would show that the pen is still on.
            if (!panel) setPen(null);
          }}
        >Chat</button>
      </header>

      <main className={`play${visible.length > 1 ? " split" : ""}`} ref={measure}>
        {visible.map((game) => (
          <Pane
            key={game} room={view} view={view.games[game]} deadline={deadlines[game] ?? null}
            active={focused === game} shared={fit > 1} onActive={() => setActive(game)} onMinimize={() => minimize(game)}
            floaters={onTable.filter((f) => inPane(f, game))} armed={armed}
            lines={ink.lines.filter((l) => l.game === game)}
            onInk={(chunk) => {
              ink.add(view.you, game, chunk);
              send({ t: "draw", game, ...chunk });
            }}
            onPlace={(x, y, anchor) => {
              const sticker = armed!;
              void withMedia(sticker, () => send({ t: "sticker", game, sticker, x, y, anchor }));
              setArmed(null);
            }}
            pen={pen}
            send={send} copy={copy}
          />
        ))}
        {!visible.length && (
          <div className="pick">
            <h1>What do you want to play?</h1>
            <p className="hint">Open one, or several at once. Your {chips(me.chips)} chips count in all of them.</p>
            <div className="games">
              {GAME_IDS.map((g) => {
                const n = view.people.filter((p) => p.playing.includes(g)).length;
                return (
                  <button key={g} onClick={() => open(g)}>
                    <b>{GAMES[g]}</b><small>{ABOUT[g]}</small><small>{n ? `${n} playing` : "Nobody here yet"}</small>
                  </button>
                );
              })}
            </div>
            <button onClick={copy}>Copy invite link</button>
          </div>
        )}
      </main>

      {panel && <Social view={view} active={focused} chat={chat} send={send} media={media} onError={setToast} playSound={(ref) => void withMedia(ref, () => send({ t: "sound", sound: ref }))} armed={armed}
        setArmed={(s) => {
          setArmed(s);
          setPen(null);
        }}
        pen={pen}
        setPen={(color) => {
          setPen(color);
          setArmed(null);
        }}
        onClose={() => setPanel(false)} />}
      {settings && (
        <Settings
          first={focused ?? "poker"}
          tables={isHost ? Object.fromEntries(GAME_IDS.map((game) => [game, {
            config: view.games[game].config,
            locked: uiFor(view.games[game]).underway,
            onSave: (config: AnyConfig) => send({ t: "settings", game, config }),
          }])) as Record<GameId, TableProps> : null}
          onClose={() => setSettings(false)}
        />
      )}
      <div className="toasts" role="status">
        {status === "reconnecting" ? <span>Connection lost. Reconnecting…</span>
          : toast ? <span>{toast}</span>
          : armed ? <span>Click a table to place {mediaId(armed) ? "your sticker" : textOf(armed) !== null ? `“${textOf(armed)}”` : armed}. Esc cancels.</span>
          // With the panel closed, this is the only way to put the pen down without a keyboard.
          : pen && !panel ? <span>Drawing on the tables <button onClick={() => setPen(null)}>Stop</button></span> : null}
      </div>
    </div>
  );
}
