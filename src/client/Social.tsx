import { useEffect, useRef, useState } from "react";
import { MAX_SEATS } from "../shared/engine.ts";
import { GAME_IDS, GAMES, MAX_STICKER_TEXT, REACTIONS, SOUNDS, STICKERS, textOf, textRef, type ChatMessage, type ClientMessage, type Game, type RoomView, type SoundId } from "../shared/protocol.ts";
import { Custom } from "./Custom.tsx";
import { uiFor } from "./games.tsx";
import { History } from "./History.tsx";
import { Pens } from "./Ink.tsx";
import { Slider } from "./Slider.tsx";
import { chips, Rebuys } from "./Stage.tsx";
import { load, save } from "./storage.ts";
import type { MediaStore } from "./useMedia.ts";

const TABS = ["Chat", "Draw", "Sounds", "Players", "History"] as const;

export function Social({ view, active, chat, send, armed, setArmed, pen, setPen, media, onError, playSound, onClose }: {
  view: RoomView;
  /** The game being used, whose results the History tab shows until another is picked. */
  active: Game | null;
  chat: ChatMessage[];
  send: (m: ClientMessage) => void;
  armed: string | null;
  setArmed: (s: string | null) => void;
  pen: string | null;
  setPen: (color: string | null) => void;
  media: MediaStore;
  onError: (message: string) => void;
  playSound: (ref: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Chat");
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Game | null>(null);
  const past = picked ?? active ?? "poker";
  const [words, setWords] = useState(() => load("poker.stickerText") ?? "");
  const writing = armed !== null && textOf(armed) !== null;
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    log.current?.scrollTo(0, log.current.scrollHeight);
  }, [chat, tab]);
  const host = view.hostId === view.you;
  // On phones the panel covers the tables.
  const reveal = () => matchMedia("(max-width: 860px)").matches && onClose();
  const arm = (s: string) => {
    setArmed(armed === s ? null : s);
    if (armed !== s) reveal();
  };

  return (
    <aside className="social">
      <nav>
        <Slider label="Panel" options={TABS.map((t) => [t, t] as const)} value={tab}
          onPick={(t) => {
            setTab(t);
            // Its Stop button is only in that tab, and while it is on, clicks on the tables only draw.
            if (pen && t !== "Draw") setPen(null);
          }}
        />
        <button className="close" aria-label="Close panel" onClick={onClose}>✕</button>
      </nav>

      {tab === "Chat" && (
        <>
          <div className="log" ref={log} role="log">
            {chat.length === 0 && <p className="hint">No messages yet. Say hi.</p>}
            {chat.map((m) => (
              <p key={m.id}><b className={m.from === view.you ? "me" : ""}>{m.name}</b> {m.text}</p>
            ))}
          </div>
          <div className="reactions" role="group" aria-label="React">
            {REACTIONS.map((e) => <button key={e} aria-label={`React ${e}`} onClick={() => send({ t: "react", emoji: e })}>{e}</button>)}
          </div>
          <form
            className="compose"
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) send({ t: "chat", text });
              setText("");
            }}
          >
            <input aria-label="Message" placeholder="Message" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} />
            <button className="primary">Send</button>
          </form>
        </>
      )}

      {tab === "Draw" && (
        <div className="panel">
          <h3>Draw on the table</h3>
          <Pens
            pen={pen}
            setPen={(color) => {
              setPen(color);
              if (color) reveal();
            }}
          />
          <p className="hint">{pen ? "Now drag on any table. Lines fade after a few seconds." : "Pick a color, then drag on any table."}</p>
          <h3>Stickers</h3>
          <p className="hint">{armed ? "Now click the table to stick it." : "Pick one, then click the table. They peel off after a few seconds."}</p>
          <div className="grid">
            {STICKERS.map((s) => (
              <button
                key={s} aria-pressed={armed === s} className={/[A-Z]/.test(s) ? "word" : "emoji"}
                onClick={() => arm(s)}
              >{s}</button>
            ))}
          </div>
          {media.on && (
            <section className="custom">
              <h3>Write your own</h3>
              <form
                className="write"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (words.trim()) arm(textRef(words.trim()));
                }}
              >
                <input
                  aria-label="Sticker text" placeholder="Type anything" value={words} maxLength={MAX_STICKER_TEXT}
                  onChange={(e) => {
                    const next = e.target.value;
                    setWords(next);
                    save("poker.stickerText", next);
                    // Still waiting to be placed: keep up with the typing.
                    if (writing) setArmed(next.trim() ? textRef(next.trim()) : null);
                  }}
                />
                <button aria-pressed={writing} disabled={!words.trim()}>Place</button>
              </form>
              {words.trim() && <div className="sample"><span className="stamp typed">{words.trim()}</span></div>}
            </section>
          )}
          <Custom kind="sticker" you={view.you} media={media} host={host} active={armed} use={arm} send={send} onError={onError} />
        </div>
      )}

      {tab === "Sounds" && (
        <div className="panel">
          <p className="hint">Everyone in the room hears these.</p>
          <div className="grid two">
            {(Object.keys(SOUNDS) as SoundId[]).map((s) => (
              <button key={s} onClick={() => send({ t: "sound", sound: s })}>{SOUNDS[s]}</button>
            ))}
          </div>
          <Custom kind="sound" you={view.you} media={media} host={host} use={playSound} send={send} onError={onError} />
        </div>
      )}

      {tab === "Players" && (
        <div className="panel">
        <ul className="people">
          {[...view.people].sort((a, b) => Number(!a.playing.length) - Number(!b.playing.length) || b.net - a.net).map((p) => (
            <li key={p.id} className={p.connected ? "" : "offline"}>
              <span className="name">{p.name}{p.id === view.you && " (you)"}</span>
              <Rebuys count={p.rebuys} />
              <small>{[p.bot && "bot", p.id === view.hostId && "host", p.bot ? null : p.playing.length ? p.playing.map((g) => GAMES[g].toLowerCase()).join(", ") : "watching", !p.connected && "offline"].filter(Boolean).join(", ")}</small>
              <span className="net">{p.net > 0 ? "+" : p.net < 0 ? "−" : ""}{chips(Math.abs(p.net))}</span>
              {host && p.id !== view.you && (
                <button
                  aria-label={`Remove ${p.name}`} title="Remove from the room"
                  onClick={() => (p.bot || confirm(`Remove ${p.name} from the room? Their chips are lost.`)) && send({ t: "kick", id: p.id })}
                >✕</button>
              )}
            </li>
          ))}
        </ul>
        {host && (
          <div className="row bots">
            <button disabled={view.people.filter((p) => p.playing.includes("poker")).length >= MAX_SEATS} onClick={() => send({ t: "addBot" })}>+ Add poker bot</button>
            {view.people.some((p) => p.bot) && <button onClick={() => send({ t: "removeBots" })}>Remove all bots</button>}
          </div>
        )}
        </div>
      )}

      {tab === "History" && (
        <>
          <div className="which"><Slider label="Game" options={GAME_IDS.map((g) => [g, GAMES[g]] as const)} value={past} onPick={setPicked} /></div>
          <History rows={uiFor(view.games[past]).history} word={uiFor(view.games[past]).word} />
        </>
      )}
    </aside>
  );
}
