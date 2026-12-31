import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { MAX_SEATS } from "../shared/engine.ts";
import { mediaId } from "../shared/media.ts";
import type { GameEvent } from "../shared/people.ts";
import { GAMES, SOUNDS, textOf, type AnyMove, type AnyView, type ChatMessage, type ServerMessage, type SoundId } from "../shared/protocol.ts";
import { uiFor } from "./games.tsx";
import { Pens, useInk } from "./Ink.tsx";
import { useTable } from "./net.ts";
import { Settings } from "./Settings.tsx";
import { Social } from "./Social.tsx";
import { isMuted, play, playBoard, playCustom, setMuted, type GameSound } from "./sound.ts";
import { betSpot, chips, POT, seatSpots, Stage, type Floater } from "./Stage.tsx";
import { load, save } from "./storage.ts";
import { useMedia } from "./useMedia.ts";

const LIFETIME = { sticker: 7000, react: 2200, bubble: 4500, chips: 650 };
/** The other games borrow poker's sounds. Everything else is named after its own. */
const BORROWED = { flip: "board", hit: "board", stand: "check", bet: "call", insure: "call", double: "raise", split: "raise", bust: "fold", ready: "check" } as const;
let nextKey = 0;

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
      <h1>Table {code}</h1>
      <p>Pick a name and take a seat.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save("poker.name", name.trim());
          onEnter(name.trim());
        }}
      >
        <input autoFocus aria-label="Your name" placeholder="Your name" value={name} maxLength={16} autoComplete="nickname" onChange={(e) => setName(e.target.value)} />
        <button className="primary" disabled={!name.trim()}>Sit down</button>
      </form>
    </main>
  );
}

const CLOSED = {
  gone: ["This table has closed", "Tables disappear a while after everyone leaves. Open a new one and share its link."],
  removed: ["You were removed from the table", "The host took you off this table."],
  full: ["This table is full", "There's no room for more people, even to watch."],
};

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
  const [muted, setMutedState] = useState(isMuted);
  const previous = useRef<AnyView | null>(null);

  const float = useCallback((f: Omit<Floater, "key">) => {
    const key = nextKey++;
    // A newer bubble replaces the same person's older one.
    setFloaters((all) => [...all.filter((x) => !(f.kind === "bubble" && x.kind === "bubble" && x.from === f.from)), { ...f, key }]);
    setTimeout(() => setFloaters((all) => all.filter((x) => x.key !== key)), LIFETIME[f.kind]);
  }, []);

  const onGame = (view: AnyView, events: GameEvent[]) => {
    const before = previous.current;
    previous.current = view;
    const spots = seatSpots(view);
    const ui = uiFor(view);
    for (const e of events) {
      if (e.k === "collect" && before) {
        for (const id of ui.paysIn(before)) {
          const s = seatSpots(before).get(id);
          if (s) float({ kind: "chips", at: betSpot(s, view.game), to: ui.middle, text: "" });
        }
        play("collect");
      } else if (e.k === "win") {
        const s = spots.get(e.id);
        if (s) float({ kind: "chips", at: ui.middle, to: s, text: chips(e.amount) });
        if (e.id === view.you) play("win");
      } else if (e.k === "turn") {
        if (e.id === view.you) play("turn");
      } else if (e.k === "bets") {
        if (ui.deciding) play("turn");
      } else if (e.k === "board") play(view.game === "poker" && view.hand?.board.length === 3 ? "flop" : "board");
      else if (e.k !== "collect") play(e.k in BORROWED ? BORROWED[e.k as keyof typeof BORROWED] : (e.k as GameSound));
    }
  };

  const onMessage = (m: ServerMessage) => {
    if (m.t === "state") onGame(m.view, m.events);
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
        kind: "sticker", at: m, anchor: m.anchor, typed: typed !== null, text: item ? item.name : typed ?? m.sticker, image: item ? media.tableUrl(item.id) : undefined,
        tilt: ((m.x * 7 + m.y * 13) % 30) - 15,
      });
    }
    else if (m.t === "draw") ink.add(m.from, m);
    else if (m.t === "sound") {
      const id = mediaId(m.sound);
      if (id) void playCustom(media.tableUrl(id));
      else playBoard(m.sound as SoundId);
      const label = id ? media.latest.current.items.find((x) => x.id === id)?.name ?? "Custom sound" : SOUNDS[m.sound as SoundId];
      float({ kind: "bubble", from: m.from, at: POT, text: `♪ ${label}` });
    }
  };

  const { status, view, deadline, send } = useTable(code, name, onMessage);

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
  const mine = view?.people.find((p) => p.id === view.you);
  const ui = view && uiFor(view);
  const myTurn = !!ui?.awaited;
  // Give the server a moment to free the seat, but never get stuck here if it can't be reached.
  const left = leaving && (!mine || mine.seat === null || mine.standing);
  useEffect(() => {
    if (!leaving) return;
    const id = setTimeout(() => location.assign("/"), left ? 0 : 1000);
    return () => clearTimeout(id);
  }, [leaving, left]);
  const title = view ? `${GAMES[view.game]} ${code}` : `Table ${code}`;
  useEffect(() => {
    document.title = myTurn ? "● Your turn" : title;
  }, [myTurn, title]);

  if (status === "gone" || status === "removed" || status === "full") {
    const [title, body] = CLOSED[status];
    return <main className="home"><h1>{title}</h1><p>{body}</p><a className="button primary" href="/">Go to start</a></main>;
  }
  if (!view || !ui) return <main className="home"><p role="status">{status === "reconnecting" ? "Can't reach the table. Trying again…" : "Joining table…"}</p></main>;

  const me = view.people.find((p) => p.id === view.you)!;
  const isHost = view.hostId === view.you;
  const able = view.people.filter((p) => p.seat !== null && p.chips >= ui.leastChips && !p.away);
  const ready = able.length;
  const enough = ready >= ui.leastPlayers;
  const playing = able.some((p) => !p.bot && p.connected);
  const hostName = view.people.find((p) => p.id === view.hostId)?.name ?? "the host";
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
  const act = (action: AnyMove) => send({ t: "act", seq: view.seq, action });

  /** Your chips stay with the table, so coming back with the link picks up where you left off. */
  const goHome = () => {
    if (ui.leaveWarning && !confirm(ui.leaveWarning)) return;
    if (me.seat !== null) send({ t: "stand" });
    setLeaving(true);
  };

  const lobby = view.running ? <p>{!enough ? ui.says.noChips : !playing ? ui.says.nobodyHere : ui.says.next}</p> : (
    <>
      <p>
        {!enough ? ui.says.tooFew(isHost)
          : isHost ? ready === 1 ? "1 player is ready." : `${ready} players are ready.`
          : `Waiting for ${hostName} to ${ui.says.begin}.`}
      </p>
      <div className="row">
        <button onClick={copy}>Copy invite link</button>
        {isHost && view.game === "poker" && <button disabled={view.people.filter((p) => p.seat !== null).length >= MAX_SEATS} onClick={() => send({ t: "addBot" })}>Add bot</button>}
        {isHost && <button className="primary" disabled={!enough} onClick={() => send({ t: "start" })}>{view.handNo ? "Resume" : "Start game"}</button>}
      </div>
    </>
  );

  return (
    <div className={`room${panel ? " with-panel" : ""}`}>
      <header>
        <button onClick={goHome} disabled={leaving} aria-label="Home" title="Leave the table"><span className="wide">Home</span><span className="narrow">←</span></button>
        <button onClick={copy} title="Copy invite link"><span className="wide">{code} Copy invite link</span><span className="narrow">Invite</span></button>
        <span className="blinds">{ui.limits}</span>
        <span className="spacer" />
        {isHost && view.running && <button onClick={() => send({ t: "pause" })}>Pause</button>}
        <button onClick={() => setSettings(true)}>Settings</button>
        <button
          aria-pressed={muted}
          onClick={() => {
            setMuted(!muted);
            setMutedState(!muted);
          }}
        >{muted ? "Unmute" : "Mute"}</button>
        <button
          aria-pressed={panel} className={unread && !panel ? "unread" : ""}
          onClick={() => {
            setPanel(!panel);
            setUnread(false);
          }}
        >Chat</button>
      </header>

      <main className="play">
        <Stage
          view={view} floaters={onTable} armed={armed}
          lines={ink.lines} pen={pen}
          onInk={(chunk) => {
            ink.add(view.you, chunk);
            send({ t: "draw", ...chunk });
          }}
          onPlace={(x, y, anchor) => {
            const sticker = armed!;
            void withMedia(sticker, () => send({ t: "sticker", sticker, x, y, anchor }));
            setArmed(null);
          }}
        >
          {ui.table({ deadline, lobby: !ui.onTable && lobby, act })}
        </Stage>

        <footer>
          {/* Mounted fresh for every decision, so amounts always start over. */}
          {ui.deciding ? <Fragment key={view.seq}>{ui.controls({ act, sitOut: () => send({ t: "away", away: true }) })}</Fragment> : (
            <div className="standby">
              {ui.canShow && (
                <>
                  <button className="primary" onClick={() => send({ t: "show" })}>Show cards</button>
                  <button onClick={() => send({ t: "muck" })}>Muck</button>
                </>
              )}
              {me.seat === null ? (
                <><span>You're watching.</span><button className="primary" onClick={() => send({ t: "sit" })}>Take a seat</button></>
              ) : me.standing ? (
                <><span>You'll leave your seat after this {ui.word}.</span><button onClick={() => send({ t: "sit" })}>Stay</button></>
              ) : ui.broke ? (
                <><span>{me.chips ? "You can't cover the minimum bet." : "You're out of chips."}</span><button className="primary" onClick={() => send({ t: "rebuy" })}>Buy back in for {chips(view.config.startingChips)}</button></>
              ) : me.away ? (
                <><span>You're sitting out.</span><button className="primary" onClick={() => send({ t: "away", away: false })}>I'm back</button></>
              ) : !ui.canShow && (
                <>
                  <button onClick={() => send({ t: "away", away: true })}>Sit out</button>
                  <button onClick={() => send({ t: "stand" })}>Leave seat</button>
                </>
              )}
            </div>
          )}
          <div className={`extras${pen ? " drawing" : ""}`}>
            {ui.strength && <span className="strength">{ui.strength}</span>}
            <Pens
              pen={pen}
              setPen={(color) => {
                setPen(color);
                setArmed(null);
              }}
            />
          </div>
        </footer>
      </main>

      {panel && <Social view={view} word={ui.word} history={ui.history} chat={chat} send={send} media={media} onError={setToast} playSound={(ref) => void withMedia(ref, () => send({ t: "sound", sound: ref }))} armed={armed}
        setArmed={(s) => {
          setArmed(s);
          setPen(null);
        }}
        onClose={() => setPanel(false)} />}
      {settings && (
        <Settings
          table={isHost ? {
            game: view.game,
            config: view.config,
            locked: ui.underway,
            onSave: (config) => send({ t: "settings", config }),
          } : null}
          onClose={() => setSettings(false)}
        />
      )}
      <div className="toasts" role="status">
        {status === "reconnecting" ? <span>Connection lost. Reconnecting…</span>
          : toast ? <span>{toast}</span>
          : armed ? <span>Click the table to place {mediaId(armed) ? "your sticker" : textOf(armed) !== null ? `“${textOf(armed)}”` : armed}. Esc cancels.</span> : null}
      </div>
    </div>
  );
}
