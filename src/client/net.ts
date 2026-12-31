import { useCallback, useEffect, useRef, useState } from "react";
import { GAME_IDS, type ClientMessage, type Game, type RoomView, type ServerMessage } from "../shared/protocol.ts";
import { seatToken } from "./storage.ts";

export type Status = "connecting" | "open" | "reconnecting" | "gone" | "removed" | "full";

/** Keeps one live connection to the room, rejoining with the same seat after any drop. */
export function useRoom(code: string, name: string | null, onMessage: (m: ServerMessage) => void) {
  const [status, setStatus] = useState<Status>("connecting");
  const [view, setView] = useState<RoomView | null>(null);
  /** Local time at which the current turn in each game runs out. */
  const [deadlines, setDeadlines] = useState<Partial<Record<Game, number | null>>>({});
  const socket = useRef<WebSocket | null>(null);
  const handler = useRef(onMessage);
  handler.current = onMessage;

  useEffect(() => {
    if (!name) return;
    let stopped = false;
    let attempts = 0;
    let retry: ReturnType<typeof setTimeout>;
    let lastHeard = Date.now();

    const connect = () => {
      const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/tables/${code}/ws`);
      socket.current = ws;
      lastHeard = Date.now();
      ws.onopen = () => ws.send(JSON.stringify({ t: "join", token: seatToken(), name } satisfies ClientMessage));
      ws.onmessage = (e) => {
        lastHeard = Date.now();
        if (e.data === "pong") return;
        const msg = JSON.parse(e.data) as ServerMessage;
        if (msg.t === "closed") {
          stopped = true;
          setStatus(msg.reason);
          return;
        }
        if (msg.t === "state") {
          attempts = 0;
          setStatus("open");
          setView(msg.view);
          const { games } = msg.view;
          setDeadlines(Object.fromEntries(GAME_IDS.map((g) => [g, games[g].turnLeft === null ? null : Date.now() + games[g].turnLeft])));
        }
        handler.current(msg);
      };
      ws.onclose = () => {
        if (stopped || socket.current !== ws) return;
        setStatus("reconnecting");
        clearTimeout(retry);
        retry = setTimeout(connect, Math.min(8000, 400 * 2 ** attempts++));
      };
    };

    connect();
    // Phones and laptops can sleep without ever reporting a closed socket.
    const heartbeat = setInterval(() => {
      const ws = socket.current;
      if (ws?.readyState === WebSocket.OPEN) {
        if (Date.now() - lastHeard > 25_000) {
          ws.onclose?.(new CloseEvent("close"));
          ws.onclose = null;
          ws.close();
        } else ws.send("ping");
      }
    }, 10_000);

    return () => {
      stopped = true;
      clearTimeout(retry);
      clearInterval(heartbeat);
      socket.current?.close();
      socket.current = null;
    };
  }, [code, name]);

  const send = useCallback((msg: ClientMessage) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(msg));
  }, []);

  return { status, view, deadlines, send };
}
