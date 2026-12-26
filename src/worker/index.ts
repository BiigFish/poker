import { DurableObject, exports } from "cloudflare:workers";
import * as B from "../shared/blackjack.ts";
import { addBot, nextBot, playBot } from "../shared/bots.ts";
import { randomInt, shuffledDeck } from "../shared/cards.ts";
import * as E from "../shared/engine.ts";
import {
  hashOf, inspect, MAX_IMAGE_BYTES, MAX_PER_PERSON, MAX_TABLE_BYTES, MEDIA_NAME, mediaId, type Media, type MediaKind,
} from "../shared/media.ts";
import { effectiveHost, find, RuleError, type Ctx, type GameEvent, type Member } from "../shared/people.ts";
import {
  GAMES, INKS, MAX_INK, MAX_STICKER_TEXT, REACTIONS, SOUNDS, STICKERS, textOf, textRef, viewFor,
  type AnyTable, type ChatMessage, type ClientMessage, type Game, type ServerMessage, type SocialEvent,
} from "../shared/protocol.ts";

declare global {
  namespace Cloudflare {
    interface GlobalProps {
      mainModule: typeof import("./index.ts");
      durableNamespaces: "PokerTable";
    }
  }
}

// No vowels or look-alikes: codes are easy to read aloud and never spell anything.
const CODE_LETTERS = "BCDFGHJKLMNPQRSTVWXZ";
const CODE = /^[BCDFGHJKLMNPQRSTVWXZ]{6}$/;
const MAX_PEOPLE = 40;
const EMPTY_TABLE_LIFETIME = 15 * 60_000;

export default {
  async fetch(request): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (pathname === "/api/tables" && request.method === "POST") {
      const game = await gameFrom(request);
      if (!game) return new Response("Unknown game", { status: 400 });
      for (;;) {
        const code = Array.from({ length: 6 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");
        if (await exports.PokerTable.getByName(code).create(code, game)) return Response.json({ code });
      }
    }

    const code = pathname.match(/^\/api\/tables\/([^/]+)\/ws$/)?.[1];
    if (code && CODE.test(code) && request.headers.get("Upgrade") === "websocket")
      return exports.PokerTable.getByName(code).fetch(request);

    const media = pathname.match(/^\/api\/tables\/([^/]+)\/media(?:\/[0-9a-f]{32})?$/)?.[1];
    if (media && CODE.test(media)) return exports.PokerTable.getByName(media).fetch(request);

    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler;

/** No body means poker: a page loaded before there was a choice sends none. */
async function gameFrom(request: Request): Promise<Game | null> {
  const body = await request.text();
  if (!body) return "poker";
  try {
    const game: unknown = JSON.parse(body)?.game;
    return typeof game === "string" && Object.hasOwn(GAMES, game) ? (game as Game) : null;
  } catch {
    return null;
  }
}

/** The parts of the rules that every game has, so the server needn't care which one it is. */
interface Rules {
  addPerson(t: AnyTable, id: string, token: string, name: string): Member;
  sit(t: AnyTable, p: Member, ctx: Ctx): boolean;
  stand(t: AnyTable, p: Member, ctx: Ctx): void;
  remove(t: AnyTable, p: Member, ctx: Ctx): void;
  rebuy(t: AnyTable, p: Member, ctx: Ctx): void;
  setAway(t: AnyTable, p: Member, away: boolean, ctx: Ctx): void;
  setRunning(t: AnyTable, running: boolean, ctx: Ctx): void;
  configure(t: AnyTable, c: E.Config | B.Config, ctx: Ctx): void;
  scheduleNext(t: AnyTable, ctx: Ctx): void;
  tick(t: AnyTable, ctx: Ctx): boolean;
}
const rulesOf = (t: AnyTable): Rules => (t.game === "blackjack" ? B : E);
const botDue = (t: AnyTable) => (t.game === "poker" ? nextBot(t) : null);

interface Saved {
  table: AnyTable;
  chat: ChatMessage[];
  /** When an empty table deletes itself. */
  closeAt: number | null;
  /** When a bot makes its next move. */
  botAt?: number | null;
}

/** Which of the table's files exist. The files themselves are stored one by one. */
interface SavedMedia extends Media {
  /** Removed by the host: these can't come back to this table. */
  blocked: string[];
}
const NO_MEDIA: SavedMedia = { on: true, items: [], blocked: [] };

/**
 * One table, for either game. State is kept in memory and mirrored to this object's own
 * storage so a restart mid-hand is invisible; it is erased once everyone leaves.
 */
export class PokerTable extends DurableObject {
  private saved: Saved | null = null;
  private media = NO_MEDIA;
  private social = new Map<string, { tokens: number; at: number }>();

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.saved = (await ctx.storage.get<Saved>("saved")) ?? null;
      // Tables saved before blackjack existed don't say which game they are.
      if (this.saved) this.saved.table.game ??= "poker";
      this.media = (await ctx.storage.get<SavedMedia>("media")) ?? NO_MEDIA;
    });
    // Answers keep-alives without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async create(code: string, game: Game): Promise<boolean> {
    if (this.saved) return false;
    this.saved = { table: game === "blackjack" ? B.newTable(code) : E.newTable(code), chat: [], closeAt: Date.now() + EMPTY_TABLE_LIFETIME };
    this.commit([]);
    return true;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      if (request.method === "POST") return this.upload(request);
      return this.download(new URL(request.url).pathname.split("/").pop()!);
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    if (!this.saved) this.close(server, "gone");
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (!this.saved) return this.close(ws, "gone");
    if (typeof raw !== "string" || raw.length > 2000) return;
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (typeof msg !== "object" || msg === null) return;
    const ctx = this.gameCtx();
    try {
      if (msg.t === "join") this.join(ws, msg, ctx);
      else {
        const me = find<Member>(this.saved.table, this.idOf(ws));
        if (!me || me.removed) return;
        if (this.handleMedia(me, msg) || this.handleSocial(ws, me, msg)) return;
        this.handleGame(me, msg, ctx);
      }
    } catch (err) {
      if (!(err instanceof RuleError)) throw err;
      this.send(ws, { t: "error", message: err.message });
    }
    this.commit(ctx.events);
  }

  async webSocketClose(ws: WebSocket) {
    this.dropped(ws);
  }

  async webSocketError(ws: WebSocket) {
    this.dropped(ws);
  }

  async alarm() {
    if (!this.saved) return;
    const { closeAt, table } = this.saved;
    if (closeAt !== null && closeAt <= Date.now()) {
      this.saved = null;
      this.media = NO_MEDIA;
      await this.ctx.storage.deleteAll();
      return;
    }
    const ctx = this.gameCtx();
    rulesOf(table).tick(table, ctx);
    if (this.saved.botAt && this.saved.botAt <= ctx.now) {
      this.saved.botAt = null;
      const bot = botDue(table);
      if (bot && table.game === "poker") playBot(table, bot as E.Person, ctx);
    }
    this.commit(ctx.events);
  }

  // -------------------------------------------------------------- messages

  private join(ws: WebSocket, msg: { token: string; name: string }, ctx: Ctx) {
    const { table, chat } = this.saved!;
    const rules = rulesOf(table);
    if (this.idOf(ws) || typeof msg.token !== "string" || msg.token.length < 16 || msg.token.length > 64) return;
    const name = clean(msg.name, 16);
    if (!name) throw new RuleError("Enter a name first.");

    let me: Member | undefined = (table.people as Member[]).find((p) => p.token === msg.token);
    if (me?.removed) return this.close(ws, "removed");
    if (me) {
      me.connected = true;
      me.name = name;
      if (me.away === "timeout") rules.setAway(table, me, false, ctx);
      rules.scheduleNext(table, ctx);
    } else {
      if (table.people.length >= MAX_PEOPLE) return this.close(ws, "full");
      me = rules.addPerson(table, crypto.randomUUID().slice(0, 8), msg.token, name);
      rules.sit(table, me, ctx);
    }
    ws.serializeAttachment({ id: me.id });
    this.saved!.closeAt = null;
    this.send(ws, { t: "history", messages: chat });
    this.send(ws, { t: "media", on: this.media.on, items: this.media.items });
  }

  // -------------------------------------------------------------- players' own stickers and sounds

  private async upload(request: Request): Promise<Response> {
    const no = (status: number, error: string) => Response.json({ error }, { status });
    const token = request.headers.get("x-seat");
    const me = (this.saved?.table.people as Member[] | undefined)?.find((p) => p.token === token && !p.removed && p.connected);
    if (!me) return no(403, "Join the table first.");
    const size = Number(request.headers.get("content-length"));
    if (!size || size > MAX_IMAGE_BYTES) return no(413, "That file is too big.");
    if (!this.spend(`${me.id} upload`, 1, 10, 0.2)) return no(429, "Slow down a little.");

    const bytes = await request.arrayBuffer();
    const id = await hashOf(bytes);
    const what = inspect(bytes);
    // Everything from here runs in one go, so two uploads can't both squeeze under a limit.
    if (!this.saved) return no(404, "This table has closed.");
    if (!this.media.on) return no(403, "The host has turned off custom stickers and sounds.");
    if (!what) return no(415, "That file can't be used.");
    const { items, blocked } = this.media;
    if (blocked.includes(id)) return no(403, "The host removed that from this table.");
    if (items.some((x) => x.id === id)) return Response.json({ id });
    if (items.filter((x) => x.by === me.id).length >= MAX_PER_PERSON) return no(409, `You can share up to ${MAX_PER_PERSON} at one table.`);
    if (items.reduce((sum, x) => sum + x.size, 0) + bytes.byteLength > MAX_TABLE_BYTES) return no(409, "This table has no room for more files.");

    let name = "";
    try {
      name = clean(decodeURIComponent(request.headers.get("x-name") ?? ""), MEDIA_NAME);
    } catch {
      // Not valid text: fall through to the default.
    }
    this.ctx.storage.put(`media:${id}`, { type: what.type, bytes });
    this.setMedia({ ...this.media, items: [...items, { id, ...what, name: name || "Custom", size: bytes.byteLength, by: me.id, byName: me.name }] });
    return Response.json({ id });
  }

  private async download(id: string): Promise<Response> {
    const file = this.media.on && this.media.items.some((x) => x.id === id)
      ? await this.ctx.storage.get<{ type: string; bytes: ArrayBuffer }>(`media:${id}`) : null;
    if (!file) return new Response("Not found", { status: 404 });
    return new Response(file.bytes, {
      headers: {
        "content-type": file.type,
        // The address contains the file's hash, so it can never change.
        "cache-control": "private, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
      },
    });
  }

  private handleMedia(me: Member, msg: ClientMessage): boolean {
    if (msg.t !== "unshare" && msg.t !== "uploads") return false;
    const host = effectiveHost(this.saved!.table) === me.id;
    if (msg.t === "uploads") {
      if (!host) throw new RuleError("Only the host can do that.");
      this.setMedia({ ...this.media, on: msg.on === true });
      return true;
    }
    const item = this.media.items.find((x) => x.id === msg.id);
    if (!item || (!host && item.by !== me.id)) return true;
    this.ctx.storage.delete(`media:${item.id}`);
    this.setMedia({
      ...this.media,
      items: this.media.items.filter((x) => x !== item),
      blocked: item.by === me.id ? this.media.blocked : [...this.media.blocked, item.id],
    });
    return true;
  }

  private setMedia(media: SavedMedia) {
    this.media = media;
    this.ctx.storage.put("media", media);
    for (const ws of this.ctx.getWebSockets()) if (this.idOf(ws)) this.send(ws, { t: "media", on: media.on, items: media.items });
  }

  private shared(kind: MediaKind, ref: unknown): boolean {
    const id = typeof ref === "string" ? mediaId(ref) : null;
    return id !== null && this.media.on && this.media.items.some((x) => x.id === id && x.kind === kind);
  }

  private handleGame(me: Member, msg: ClientMessage, ctx: Ctx) {
    const { table } = this.saved!;
    const rules = rulesOf(table);
    const poker = () => {
      if (table.game !== "poker") throw new RuleError("Only poker has that.");
      return table;
    };
    const hostOnly = () => {
      if (effectiveHost(table) !== me.id) throw new RuleError("Only the host can do that.");
    };
    switch (msg.t) {
      case "act": {
        // A click that crossed paths with a timeout or another tab is simply dropped.
        if (msg.seq !== table.seq) return;
        if (table.game === "blackjack") {
          if (!["bet", "insure", "hit", "stand", "double", "split"].includes(msg.action?.kind)) return;
          return B.act(table, me as B.Player, msg.action as B.Move, ctx);
        }
        if (!["fold", "check", "call", "raise"].includes(msg.action?.kind)) return;
        return E.act(table, me as E.Person, msg.action as E.Action, ctx);
      }
      case "sit":
        if (!rules.sit(table, me, ctx)) throw new RuleError("Every seat is taken.");
        return;
      case "stand":
        return rules.stand(table, me, ctx);
      case "rebuy":
        return rules.rebuy(table, me, ctx);
      case "away":
        return rules.setAway(table, me, msg.away === true, ctx);
      case "show":
      case "muck":
        return E.showOrMuck(poker(), me as E.Person, msg.t === "show", ctx);
      case "start":
        hostOnly();
        return rules.setRunning(table, true, ctx);
      case "pause":
        hostOnly();
        return rules.setRunning(table, false, ctx);
      case "settings":
        hostOnly();
        if (typeof msg.config !== "object" || msg.config === null) return;
        return rules.configure(table, msg.config, ctx);
      case "addBot":
        hostOnly();
        if (table.people.length >= MAX_PEOPLE) throw new RuleError("There's no room for more people.");
        addBot(poker(), crypto.randomUUID().slice(0, 8), crypto.randomUUID(), ctx);
        return;
      case "removeBots":
        hostOnly();
        for (const p of [...table.people]) if (p.bot && !p.removed) rules.remove(table, p, ctx);
        return;
      case "kick": {
        hostOnly();
        const target = find<Member>(table, String(msg.id));
        if (!target || target === me) return;
        for (const ws of this.ctx.getWebSockets()) if (this.idOf(ws) === target.id) this.close(ws, "removed");
        return rules.remove(table, target, ctx);
      }
    }
  }

  /** Chat, reactions, stickers, drawings and sounds. They never touch game state. */
  private handleSocial(from: WebSocket, me: Member, msg: ClientMessage): boolean {
    let out: SocialEvent;
    const anchor = "anchor" in msg && this.saved!.table.people.some((p) => p.id === msg.anchor && p.seat !== null) ? msg.anchor : null;
    if (msg.t === "draw") {
      const { points, stroke, color } = msg;
      if (!INKS.includes(color) || !Number.isInteger(stroke) || anchor !== (msg.anchor ?? null)) return true;
      if (!Array.isArray(points) || !points.length || points.length % 2 || points.length > MAX_INK) return true;
      if (!points.every((n) => Number.isFinite(n) && Math.abs(n) <= 200)) return true;
      // Lines arrive in many small pieces, so they have their own faster allowance.
      if (!this.spend(`${me.id} ink`, 1, 20, 10)) return true;
      const line: SocialEvent = { t: "draw", from: me.id, stroke, color, anchor, points };
      // The artist's own browser has already drawn it.
      for (const ws of this.ctx.getWebSockets()) if (ws !== from && this.idOf(ws)) this.send(ws, line);
      return true;
    }
    if (msg.t === "chat") {
      const text = clean(msg.text, 300);
      if (!text) return true;
      out = { t: "chat", message: { id: crypto.randomUUID(), from: me.id, name: me.name, text } };
    } else if (msg.t === "react") {
      if (!REACTIONS.includes(msg.emoji)) return true;
      out = { t: "react", from: me.id, emoji: msg.emoji };
    } else if (msg.t === "sound") {
      if (!Object.hasOwn(SOUNDS, msg.sound) && !this.shared("sound", msg.sound)) return true;
      out = { t: "sound", from: me.id, name: me.name, sound: msg.sound };
    } else if (msg.t === "sticker") {
      let { sticker } = msg;
      const typed = typeof sticker === "string" ? textOf(sticker) : null;
      if (typed !== null) {
        const words = clean(typed, MAX_STICKER_TEXT);
        if (!words || !this.media.on) return true;
        sticker = textRef(words);
      } else if (!STICKERS.includes(sticker) && !this.shared("sticker", sticker)) return true;
      if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return true;
      const inside = (n: number) => (anchor ? Math.min(20, Math.max(-20, n)) : Math.min(95, Math.max(5, n)));
      out = { t: "sticker", from: me.id, sticker, anchor, x: inside(msg.x), y: inside(msg.y) };
    } else return false;

    // Sounds are the loudest, so they cost the most: bursts of five, then about one every two seconds.
    if (!this.spend(me.id, msg.t === "sound" ? 2 : 1)) {
      for (const ws of this.ctx.getWebSockets())
        if (this.idOf(ws) === me.id) this.send(ws, { t: "error", message: "Slow down a little." });
      return true;
    }
    if (out.t === "chat") {
      this.saved!.chat = [...this.saved!.chat, out.message].slice(-50);
      this.ctx.storage.put("saved", this.saved);
    }
    for (const ws of this.ctx.getWebSockets()) if (this.idOf(ws)) this.send(ws, out);
    return true;
  }

  private spend(id: string, cost: number, most = 10, perSecond = 1): boolean {
    const now = Date.now();
    const last = this.social.get(id) ?? { tokens: most, at: now };
    const tokens = Math.min(most, last.tokens + ((now - last.at) / 1000) * perSecond);
    const ok = tokens >= cost;
    this.social.set(id, { tokens: ok ? tokens - cost : tokens, at: now });
    return ok;
  }

  // -------------------------------------------------------------- plumbing

  private dropped(ws: WebSocket) {
    if (!this.saved) return;
    const { table } = this.saved;
    const me = find<Member>(table, this.idOf(ws));
    if (!me) return;
    const others = this.ctx.getWebSockets().filter((x) => x !== ws && x.readyState === WebSocket.OPEN && this.idOf(x));
    if (others.some((x) => this.idOf(x) === me.id)) return;
    const ctx = this.gameCtx();
    me.connected = false;
    if (table.game === "blackjack") B.dropped(table, me as B.Player, ctx);
    // Spectators who never bought in have nothing to come back to.
    if (me.seat === null && me.bought === 0) rulesOf(table).remove(table, me, ctx);
    if (others.length === 0) this.saved.closeAt = Date.now() + EMPTY_TABLE_LIFETIME;
    this.commit(ctx.events);
  }

  /** Save, re-arm the clock and tell everyone. */
  private commit(events: GameEvent[]) {
    if (!this.saved) return;
    const { table, closeAt } = this.saved;
    // A short think before each turn, and less for small things.
    const turn = table.game === "poker" && !!table.hand?.turn;
    if (!botDue(table)) this.saved.botAt = null;
    else this.saved.botAt ??= Date.now() + (turn ? 700 : 300) + randomInt(turn ? 900 : 400);
    this.ctx.storage.put("saved", this.saved);
    const due = [table.timer?.at, closeAt, this.saved.botAt].filter((x) => x != null);
    if (due.length) this.ctx.storage.setAlarm(Math.min(...due));
    else this.ctx.storage.deleteAlarm();
    const now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      const id = this.idOf(ws);
      if (id) this.send(ws, { t: "state", view: viewFor(table, id, now), events });
    }
  }

  private gameCtx(): Ctx {
    return { now: Date.now(), shuffle: () => shuffledDeck(this.saved?.table.game === "blackjack" ? B.DECKS : 1), events: [] };
  }

  private idOf(ws: WebSocket): string | null {
    return (ws.deserializeAttachment() as { id: string } | null)?.id ?? null;
  }

  private send(ws: WebSocket, msg: ServerMessage) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Already closing; webSocketClose does the bookkeeping.
    }
  }

  private close(ws: WebSocket, reason: "gone" | "removed" | "full") {
    this.send(ws, { t: "closed", reason });
    ws.serializeAttachment(null);
    ws.close(1000, reason);
  }
}

function clean(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return [...value.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim()].slice(0, max).join("");
}
