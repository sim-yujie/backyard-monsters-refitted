import type { ServerWebSocket } from "bun";

import type { Clock } from "../services/telegramBridge/outbox.js";
import type { DiscordAttachment, DiscordChannel, DiscordEmbed, DiscordMessage, DiscordTag, DiscordUser } from "../services/discordBot/types.js";

/**
 * A pretend Discord on this machine: the web address and the live line
 * (Gateway) the bot uses, over real HTTP and a real WebSocket. It keeps a
 * small server in memory, sends the events a change would, replays missed
 * ones on Resume, and records every call and every frame the bot sends.
 */

/** Real time, sped up, so waits of minutes take milliseconds. */
export const fastClock = (factor: number): Clock => {
  const start = Date.now();
  return {
    now: () => Math.round(start + (Date.now() - start) * factor),
    setTimeout: (run, ms) => setTimeout(run, ms / factor),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  };
};

/** A Discord id made at `ms`. */
let counter = 0;
export const snowflake = (ms: number): string => String((BigInt(Math.floor(ms) - 1_420_070_400_000) << 22n) + BigInt(++counter % 4096));

export const GUILD = "900000000000000001";
export const OWNER = "900000000000000002";
export const FORUM = "900000000000000003";
export const TICKETS = "900000000000000004";
export const TICKET_THREADS = "900000000000000005";
export const TOOL: DiscordUser = { id: "900000000000000006", username: "TicketTool", bot: true };
export const TAGS: DiscordTag[] = [
  { id: "900000000000000011", name: "Not Planned" },
  { id: "900000000000000012", name: "✅ Already Exists" },
  { id: "900000000000000013", name: "planned" },
  { id: "900000000000000014", name: "Under Review" },
  { id: "900000000000000015", name: "Chat" },
  { id: "900000000000000019", name: "Done" },
  { id: "900000000000000016", name: "Monsters" },
];
const letters = (name: string): string => name.toLowerCase().replace(/[^a-z]/g, "");
export const tagId = (name: string): string => (TAGS.find((tag) => letters(tag.name) === letters(name)) ?? TAGS.find((tag) => letters(tag.name).includes(letters(name))))!.id;

export interface Call {
  readonly method: string;
  readonly path: string;
  readonly body: unknown;
}

type Frame = { op: number; d?: any; s?: number; t?: string };

export class FakeDiscord {
  readonly token = "test-bot-key";
  readonly calls: Call[] = [];
  readonly frames: Frame[] = [];
  readonly channels = new Map<string, DiscordChannel>();
  readonly messages = new Map<string, DiscordMessage[]>();
  readonly files = new Map<string, Uint8Array>();
  /** Answers queued for the next calls whose path matches, before the real one. */
  readonly trouble: { path: RegExp; status: number; body?: unknown }[] = [];
  heartbeatMs = 41_250;
  /** Heartbeats get no answer. */
  deaf = false;
  /** Close code given to the next Identify instead of READY. */
  refuseIdentify: number | null = null;
  invited = true;
  sessionsLeft = 1000;
  archivedPage = 100;
  private history: Frame[] = [];
  private session: string | null = null;
  private sockets = new Set<ServerWebSocket<unknown>>();
  private live = new Set<ServerWebSocket<unknown>>();
  private readonly server;

  constructor(port = 0) {
    this.channels.set(FORUM, { id: FORUM, type: 15, name: "suggestions", available_tags: TAGS });
    this.channels.set(TICKETS, { id: TICKETS, type: 4, name: "Tickets" });
    this.channels.set(TICKET_THREADS, { id: TICKET_THREADS, type: 0, name: "support" });
    this.server = Bun.serve({
      port,
      hostname: "127.0.0.1",
      fetch: async (request, server) => {
        const url = new URL(request.url);
        if (url.pathname === "/gw") return server.upgrade(request, { data: undefined }) ? undefined : new Response("no", { status: 400 });
        const file = this.files.get(url.pathname);
        if (file) return new Response(Buffer.from(file));
        return this.answer(request, url);
      },
      websocket: {
        open: (socket) => {
          this.sockets.add(socket);
          this.send(socket, { op: 10, d: { heartbeat_interval: this.heartbeatMs } });
        },
        message: (socket, raw) => this.hear(socket, JSON.parse(String(raw)) as Frame),
        close: (socket) => {
          this.sockets.delete(socket);
          this.live.delete(socket);
        },
      },
    });
  }

  get apiUrl(): string {
    return `http://127.0.0.1:${this.server.port}/api/v10`;
  }
  private get gatewayUrl(): string {
    return `ws://127.0.0.1:${this.server.port}/gw`;
  }
  get connected(): number {
    return this.live.size;
  }

  stop(): void {
    void this.server.stop(true);
  }

  /** Cuts the line. `forget`: the session is lost too, so the bot has to start anew. */
  drop(code = 4000, forget = false): void {
    if (forget) this.session = null;
    for (const socket of this.sockets) socket.close(code);
    this.live.clear();
  }

  private send(socket: ServerWebSocket<unknown>, frame: Frame): void {
    socket.send(JSON.stringify(frame));
  }

  sendAll(frame: Frame): void {
    for (const socket of this.live) this.send(socket, frame);
  }

  /** An event: remembered for a Resume, and sent when the bot is on the line. */
  emit(type: string, data: unknown): void {
    const frame = { op: 0, t: type, d: data, s: this.history.length + 1 };
    this.history.push(frame);
    this.sendAll(frame);
  }

  private hear(socket: ServerWebSocket<unknown>, frame: Frame): void {
    this.frames.push(frame);
    if (frame.op === 1) {
      if (!this.deaf) this.send(socket, { op: 11 });
      return;
    }
    if (frame.op === 2) {
      if (this.refuseIdentify !== null || frame.d.token !== this.token) return socket.close(this.refuseIdentify ?? 4004);
      this.session = `s${Date.now()}`;
      this.history = [];
      this.live.add(socket);
      this.emit("READY", { session_id: this.session, resume_gateway_url: this.gatewayUrl, user: { id: "1" }, guilds: this.invited ? [{ id: GUILD, unavailable: true }] : [] });
      if (this.invited) {
        const all = [...this.channels.values()];
        this.emit("GUILD_CREATE", {
          id: GUILD,
          owner_id: OWNER,
          channels: all.filter((channel) => channel.type < 10 || channel.type > 12),
          threads: all.filter((channel) => channel.type >= 10 && channel.type <= 12 && !channel.thread_metadata?.archived),
        });
      }
      return;
    }
    if (frame.op === 6) {
      if (frame.d.session_id !== this.session) return this.send(socket, { op: 9, d: false });
      for (const missed of this.history.filter((one) => one.s! > frame.d.seq)) this.send(socket, missed);
      this.live.add(socket);
      this.emit("RESUMED", {});
    }
  }

  private async answer(request: Request, url: URL): Promise<Response> {
    const path = url.pathname.replace("/api/v10", "") + url.search;
    const text = await request.text();
    this.calls.push({ method: request.method, path, body: text ? JSON.parse(text) : undefined });
    if (request.headers.get("authorization") !== `Bot ${this.token}`) return Response.json({ message: "401" }, { status: 401 });
    const at = this.trouble.findIndex((one) => one.path.test(path));
    if (at >= 0) {
      const { status, body } = this.trouble.splice(at, 1)[0]!;
      return Response.json(body ?? {}, { status });
    }
    const none = () => Response.json({ code: 10003, message: "Unknown Channel" }, { status: 404 });
    const [, top, id, what, last] = url.pathname.replace("/api/v10", "").split("/");
    if (top === "gateway") return Response.json({ url: this.gatewayUrl, session_start_limit: { remaining: this.sessionsLeft, reset_after: 1000 } });
    const all = [...this.channels.values()];
    if (top === "guilds") {
      if (what === "channels") return Response.json(all.filter((channel) => channel.type < 10 || channel.type > 12));
      return Response.json({ threads: all.filter((channel) => channel.type >= 10 && channel.type <= 12 && !channel.thread_metadata?.archived) });
    }
    const channel = this.channels.get(id!);
    if (!channel) return none();
    if (what === "threads") {
      const before = url.searchParams.get("before") ?? "9";
      const old = all
        .filter((one) => one.parent_id === id && one.thread_metadata?.archived && one.thread_metadata.archive_timestamp! < before)
        .sort((a, b) => b.thread_metadata!.archive_timestamp!.localeCompare(a.thread_metadata!.archive_timestamp!));
      return Response.json({ threads: old.slice(0, this.archivedPage), has_more: old.length > this.archivedPage });
    }
    if (what === "messages") {
      const messages = this.messages.get(id!) ?? [];
      if (!last) return Response.json([...messages].reverse().slice(0, 100));
      const message = messages.find((one) => one.id === last);
      return message ? Response.json(message) : Response.json({ code: 10008 }, { status: 404 });
    }
    if (request.method === "PATCH") {
      const body = JSON.parse(text) as { applied_tags?: string[]; archived?: boolean };
      const archived = body.archived ?? channel.thread_metadata?.archived ?? false;
      this.change(id!, { ...(body.applied_tags && { applied_tags: body.applied_tags }), thread_metadata: { ...channel.thread_metadata, archived } });
    }
    return Response.json(this.channels.get(id!));
  }

  /* ── What people do on it ─────────────────────────────────────────── */

  change(id: string, to: Partial<DiscordChannel>): void {
    const channel = { ...this.channels.get(id)!, ...to };
    this.channels.set(id, channel);
    this.emit(channel.type >= 10 && channel.type <= 12 ? "THREAD_UPDATE" : "CHANNEL_UPDATE", { ...channel, guild_id: GUILD });
  }

  remove(id: string): void {
    const channel = this.channels.get(id)!;
    this.channels.delete(id);
    this.messages.delete(id);
    const thread = channel.type >= 10 && channel.type <= 12;
    this.emit(thread ? "THREAD_DELETE" : "CHANNEL_DELETE", { id, guild_id: GUILD, parent_id: channel.parent_id, type: channel.type });
  }

  /** A suggestion: a post in the forum. */
  post(
    title: string,
    text: string,
    { by = "p1", tags = ["Chat"], at = Date.now(), archivedAt, reactions = 0 }: { by?: string; tags?: string[]; at?: number; archivedAt?: number; reactions?: number } = {}
  ): string {
    const id = snowflake(at);
    const thread: DiscordChannel = {
      id,
      type: 11,
      name: title,
      parent_id: FORUM,
      owner_id: userId(by),
      applied_tags: tags.map(tagId),
      thread_metadata: archivedAt ? { archived: true, archive_timestamp: new Date(archivedAt).toISOString() } : { archived: false },
    };
    this.channels.set(id, thread);
    const message: DiscordMessage = {
      id,
      channel_id: id,
      author: user(by),
      content: text,
      ...(reactions && { reactions: [{ count: reactions, emoji: { name: "👍" } }, { count: 9, emoji: { name: "👎" } }] }),
    };
    this.messages.set(id, [message]);
    this.emit("THREAD_CREATE", { ...thread, guild_id: GUILD, newly_created: true });
    this.emit("MESSAGE_CREATE", { ...message, guild_id: GUILD });
    return id;
  }

  /** A ticket: a channel in the ticket category, or a thread in the support channel. */
  ticket(name: string, { thread = false, at = Date.now(), locked = false }: { thread?: boolean; at?: number; locked?: boolean } = {}): string {
    const id = snowflake(at);
    const channel: DiscordChannel = thread
      ? { id, type: 12, name, parent_id: TICKET_THREADS, thread_metadata: { archived: false, locked } }
      : { id, type: 0, name, parent_id: TICKETS };
    this.channels.set(id, channel);
    this.messages.set(id, []);
    this.emit(thread ? "THREAD_CREATE" : "CHANNEL_CREATE", { ...channel, guild_id: GUILD });
    return id;
  }

  say(
    channelId: string,
    author: string | DiscordUser,
    content: string,
    extra: { attachments?: DiscordAttachment[]; embeds?: DiscordEmbed[]; mentions?: DiscordUser[] } = {}
  ): string {
    const id = snowflake(Date.now());
    const message: DiscordMessage = { id, channel_id: channelId, author: typeof author === "string" ? user(author) : author, content, ...extra };
    const list = this.messages.get(channelId) ?? [];
    list.push(message);
    this.messages.set(channelId, list);
    this.emit("MESSAGE_CREATE", { ...message, guild_id: GUILD });
    return id;
  }

  edit(channelId: string, id: string, change: Partial<DiscordMessage>): void {
    const list = this.messages.get(channelId)!;
    const at = list.findIndex((message) => message.id === id);
    list[at] = { ...list[at]!, ...change };
    this.emit("MESSAGE_UPDATE", { ...list[at], guild_id: GUILD });
  }

  unsay(channelId: string, id: string): void {
    this.messages.set(channelId, this.messages.get(channelId)!.filter((message) => message.id !== id));
    this.emit("MESSAGE_DELETE", { id, channel_id: channelId, guild_id: GUILD });
  }

  /** A picture on the pretend file server. */
  file(bytes: Uint8Array, type = "image/png"): DiscordAttachment {
    const id = snowflake(Date.now());
    this.files.set(`/files/${id}`, bytes);
    return { id, url: `http://127.0.0.1:${this.server.port}/files/${id}`, content_type: type, size: bytes.length, width: 100, height: 100 };
  }
}

/** "p1" is always the same made-up Discord account. */
export const userId = (name: string): string => (name === "owner" ? OWNER : `9100000000${Bun.hash.crc32(name).toString().padStart(10, "0")}`.slice(0, 19));
export const user = (name: string): DiscordUser => ({ id: userId(name), username: `disc_${name}`, global_name: `Mighty ${name}` });
