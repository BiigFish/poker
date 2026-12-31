import { useEffect, useRef, useState } from "react";
import { MAX_SEATS } from "../shared/engine.ts";
import { MAX_STICKER_TEXT, REACTIONS, SOUNDS, STICKERS, textOf, textRef, type ChatMessage, type ClientMessage, type Game, type SoundId, type TableView } from "../shared/protocol.ts";
import { Custom } from "./Custom.tsx";
import type { PastRow } from "./games.tsx";
import { History } from "./History.tsx";
import { isCustomMuted, setCustomMuted } from "./sound.ts";
import { chips, Rebuys } from "./Stage.tsx";
import { load, save } from "./storage.ts";
import type { MediaStore } from "./useMedia.ts";

const TABS = ["Chat", "Stickers", "Sounds", "Players", "History"] as const;

export function Social({ view, word, history, chat, send, armed, setArmed, media, onError, playSound, onClose }: {
  view: TableView & { game: Game };
  word: string;
  history: PastRow[];
  chat: ChatMessage[];
  send: (m: ClientMessage) => void;
  armed: string | null;
  setArmed: (s: string | null) => void;
  media: MediaStore;
  onError: (message: string) => void;
  playSound: (ref: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Chat");
  const [text, setText] = useState("");
  const [words, setWords] = useState(() => load("poker.stickerText") ?? "");
  const writing = armed !== null && textOf(armed) !== null;
  const [quiet, setQuiet] = useState(isCustomMuted);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    log.current?.scrollTo(0, log.current.scrollHeight);
  }, [chat, tab]);
  const host = view.hostId === view.you;
  const arm = (s: string) => {
    setArmed(armed === s ? null : s);
    // On phones the panel covers the table.
    if (armed !== s && matchMedia("(max-width: 860px)").matches) onClose();
  };

  return (
    <aside className="social">
      <nav>
        {TABS.map((t) => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}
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
          <form
            className="compose"
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) send({ t: "chat", text });
              setText("");
            }}
          >
            <input aria-label="Message" placeholder="Message" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} />
            <button>Send</button>
          </form>
        </>
      )}

      {tab === "Stickers" && (
        <div className="panel">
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
          <p className="hint">Everyone at the table hears these.</p>
          <div className="grid two">
            {(Object.keys(SOUNDS) as SoundId[]).map((s) => (
              <button key={s} onClick={() => send({ t: "sound", sound: s })}>{SOUNDS[s]}</button>
            ))}
          </div>
          <Custom kind="sound" you={view.you} media={media} host={host} use={playSound} send={send} onError={onError} />
          <label className="check">
            <input
              type="checkbox" checked={quiet}
              onChange={(e) => {
                setCustomMuted(e.target.checked);
                setQuiet(e.target.checked);
              }}
            />
            Mute players' own sounds for me
          </label>
        </div>
      )}

      {tab === "Players" && (
        <div className="panel">
        <ul className="people">
          {[...view.people].sort((a, b) => Number(a.seat === null) - Number(b.seat === null) || b.net - a.net).map((p) => (
            <li key={p.id} className={p.connected ? "" : "offline"}>
              <span className="name">{p.name}{p.id === view.you && " (you)"}</span>
              <Rebuys count={p.rebuys} />
              <small>{[p.bot && "bot", p.id === view.hostId && "host", p.seat === null && "watching", !p.connected && "offline"].filter(Boolean).join(", ")}</small>
              <span className="net">{p.net > 0 ? "+" : p.net < 0 ? "−" : ""}{chips(Math.abs(p.net))}</span>
              {host && p.id !== view.you && (
                <button
                  aria-label={`Remove ${p.name}`} title="Remove from table"
                  onClick={() => (p.bot || confirm(`Remove ${p.name} from the table? Their chips are lost.`)) && send({ t: "kick", id: p.id })}
                >✕</button>
              )}
            </li>
          ))}
        </ul>
        {host && view.game === "poker" && (
          <div className="row bots">
            <button disabled={view.people.filter((p) => p.seat !== null).length >= MAX_SEATS} onClick={() => send({ t: "addBot" })}>+ Add bot</button>
            {view.people.some((p) => p.bot) && <button onClick={() => send({ t: "removeBots" })}>Remove all bots</button>}
          </div>
        )}
        </div>
      )}

      {tab === "History" && <History rows={history} word={word} />}

      <div className="reactions" role="group" aria-label="React">
        {REACTIONS.map((e) => <button key={e} aria-label={`React ${e}`} onClick={() => send({ t: "react", emoji: e })}>{e}</button>)}
      </div>
    </aside>
  );
}
