/** One game in the room: its table and your controls for it. */
import { Fragment, type ReactNode } from "react";
import { MAX_SEATS } from "../shared/engine.ts";
import { GAMES, type AnyMove, type AnyView, type ClientMessage, type InkChunk, type RoomView } from "../shared/protocol.ts";
import { KeysOn } from "./controls.tsx";
import { uiFor } from "./games.tsx";
import type { Line } from "./Ink.tsx";
import { chips, Stage, type Floater } from "./Stage.tsx";

export function Pane({ room, view, deadline, active, shared, onActive, onMinimize, floaters, armed, onPlace, lines, onInk, pen, send, copy }: {
  room: RoomView;
  view: AnyView;
  deadline: number | null;
  /** The one that keyboard shortcuts go to. */
  active: boolean;
  /** There is room for others beside it, so it can be minimized. */
  shared: boolean;
  onActive: () => void;
  onMinimize: () => void;
  floaters: Floater[];
  armed: string | null;
  onPlace: (x: number, y: number, anchor: string | null) => void;
  lines: Line[];
  onInk: (chunk: InkChunk) => void;
  pen: string | null;
  send: (m: ClientMessage) => void;
  copy: () => void;
}) {
  const { game } = view;
  const ui = uiFor(view);
  const me = view.people.find((p) => p.id === view.you)!;
  const isHost = room.hostId === room.you;
  const able = view.people.filter((p) => p.seat !== null && p.chips >= ui.leastChips && !p.away);
  const ready = able.length;
  const enough = ready >= ui.leastPlayers;
  const playing = able.some((p) => !p.bot && p.connected);
  const canStart = room.canStart.includes(game);
  const hostName = room.people.find((p) => p.id === room.hostId)?.name ?? "the host";
  const act = (action: AnyMove) => send({ t: "act", game, seq: view.seq, action });

  const lobby: ReactNode = view.running ? <p>{!enough ? ui.says.noChips : !playing ? ui.says.nobodyHere : ui.says.next}</p> : (
    <>
      <p>
        {!enough ? ui.says.tooFew(isHost)
          : canStart ? ready === 1 ? "1 player is ready." : `${ready} players are ready.`
          : me.seat === null ? "Take a seat to start the game."
          : `Waiting for ${hostName} to resume.`}
      </p>
      <div className="row">
        <button onClick={copy}>Copy invite link</button>
        {isHost && game === "poker" && <button disabled={view.people.filter((p) => p.seat !== null).length >= MAX_SEATS} onClick={() => send({ t: "addBot" })}>Add bot</button>}
        {canStart && <button className="primary" disabled={!enough} onClick={() => send({ t: "start", game })}>{view.handNo ? "Resume" : "Start game"}</button>}
      </div>
    </>
  );

  return (
    <KeysOn value={active}>
      <section className={`pane${active ? " active" : ""}`} aria-label={GAMES[game]} onPointerDownCapture={onActive} onFocusCapture={onActive}>
        <div className="pane-head">
          <b>{GAMES[game]}</b>
          <span className="limits">{ui.limits}</span>
          {me.seat !== null && !me.standing && (
            <>
              {!me.away ? <button className="plain" onClick={() => send({ t: "away", game, away: true })}>Sit out</button>
                // Otherwise the button is below the table.
                : ui.deciding && <button className="plain" onClick={() => send({ t: "away", game, away: false })}>I'm back</button>}
              <button className="plain" onClick={() => (!ui.standWarning || confirm(ui.standWarning)) && send({ t: "stand", game })}>Leave seat</button>
            </>
          )}
          {isHost && view.running && <button className="plain" onClick={() => send({ t: "pause", game })}>Pause</button>}
          {shared && <button className="plain" aria-label={`Minimize ${GAMES[game]}`} title="Minimize. You keep your seat." onClick={onMinimize}>–</button>}
        </div>
        <Stage view={view} floaters={floaters} armed={armed} lines={lines} pen={pen} onInk={onInk} onPlace={onPlace}>
          {ui.table({ deadline, lobby: !ui.onTable && lobby, act })}
        </Stage>

        <footer>
          {/* Mounted fresh for every decision, so amounts always start over. */}
          {ui.deciding ? <Fragment key={view.seq}>{ui.controls({ act })}</Fragment> : (
            <div className="standby">
              {ui.canShow && (
                <>
                  <button className="primary" onClick={() => send({ t: "show" })}>Show cards</button>
                  <button onClick={() => send({ t: "muck" })}>Muck</button>
                </>
              )}
              {me.seat === null ? (
                <><span>You're watching.</span><button className="primary" onClick={() => send({ t: "sit", game })}>Take a seat</button></>
              ) : me.standing ? (
                <><span>You'll leave your seat after this {ui.word}.</span><button onClick={() => send({ t: "sit", game })}>Stay</button></>
              ) : ui.broke && room.canRebuy ? (
                <><span>{me.chips ? "You can't cover the minimum bet." : "You're out of chips."}</span><button className="primary" onClick={() => send({ t: "rebuy" })}>Buy back in for {chips(room.startingChips)}</button></>
              ) : me.away ? (
                <><span>You're sitting out.</span><button className="primary" onClick={() => send({ t: "away", game, away: false })}>I'm back</button></>
              ) : !ui.canShow && (ui.broke ? <span>Your chips are in play in another game.</span> : ui.idle && <span className="hint">{ui.idle}</span>)}
            </div>
          )}
        </footer>
      </section>
    </KeysOn>
  );
}
