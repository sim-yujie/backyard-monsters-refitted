import { backoffMs, type Clock } from "../telegramBridge/outbox.js";
import type { GatewayInfo } from "./rest.js";
import { DiscordError } from "./rest.js";

/**
 * The live line to Discord (Gateway v10): Discord pushes each event the
 * moment it happens; nothing is polled.
 *
 * - A dropped line is taken up again where it stopped (Resume): Discord sends
 *   what was missed. When it can no longer do that, a new session starts and
 *   `onNewSession` tells the bot to catch up once from its list.
 * - A {@link Gateway} sends only three things: who it is, "carry on from
 *   here", and the heartbeat Discord asks for. Discord allows 1,000 sign-ins a
 *   day and cancels the key past that, so each new session first asks how many
 *   are left and stops short.
 * - Some refusals cannot be cured by trying again (a wrong key, message
 *   reading not switched on). Then the line stays down with the reason.
 */

/** GUILDS, GUILD_MESSAGES, GUILD_MESSAGE_REACTIONS, MESSAGE_CONTENT. */
export const INTENTS = (1 << 0) | (1 << 9) | (1 << 10) | (1 << 15);

const Op = { Dispatch: 0, Heartbeat: 1, Identify: 2, Resume: 6, Reconnect: 7, InvalidSession: 9, Hello: 10, Ack: 11 } as const;

/** Close codes after which trying again cannot help, in the owner's words. */
export const FATAL_CLOSES: Readonly<Record<number, string>> = {
  4004: "Discord refused the bot's key. Put a new one on the server.",
  4010: "Discord refused the connection (shard).",
  4011: "Discord asks for a bigger setup (sharding).",
  4012: "Discord no longer takes this version of the connection.",
  4013: "Discord refused what the bot asks to read.",
  4014: "Reading message content is not switched on for the bot in Discord's Developer Portal.",
};

/** Sign-ins to leave unused, so a fault can never use them up. */
const IDENTIFY_RESERVE = 50;
/** No Hello, or no Ready, in this time: the line is dead. */
const OPEN_TIMEOUT_MS = 30_000;

export interface GatewaySocket {
  send(data: string): void;
  close(code?: number): void;
  addEventListener(type: "message" | "close" | "error", listener: (event: any) => void): void;
}

export interface GatewayOptions {
  readonly token: string;
  readonly info: () => Promise<GatewayInfo>;
  readonly clock: Clock;
  readonly connect?: (url: string) => GatewaySocket;
  /** Only Discord's own addresses are used, unless a test says otherwise. */
  readonly anyHost?: boolean;
  /** READY of a new session: whatever happened before it was not sent. */
  readonly onNewSession: (guildIds: readonly string[]) => void;
  readonly onEvent: (type: string, data: any) => void;
  readonly onState: (state: "connected" | "down" | "refused", reason: string | null) => void;
  readonly random?: () => number;
}

interface Frame {
  op: number;
  d?: any;
  s?: number | null;
  t?: string | null;
}

export class Gateway {
  private socket: GatewaySocket | null = null;
  private session: { id: string; url: string } | null = null;
  private seq: number | null = null;
  private acked = true;
  private beat: unknown = null;
  private opening: unknown = null;
  private retry: unknown = null;
  private failures = 0;
  private stopped = false;

  constructor(private readonly options: GatewayOptions) {}

  start(): void {
    void this.open();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
    const { socket } = this;
    this.socket = null;
    // 1000 ends the session on Discord's side: the bot shows as offline at once.
    try {
      socket?.close(1000);
    } catch {
      // Already closed.
    }
  }

  private clearTimers(): void {
    for (const timer of [this.beat, this.opening, this.retry]) if (timer !== null) this.options.clock.clearTimeout(timer);
    this.beat = this.opening = this.retry = null;
  }

  private again(reason: string, atLeastMs = 0): void {
    if (this.stopped) return;
    this.clearTimers();
    this.failures += 1;
    this.options.onState("down", reason);
    const jitter = Math.floor((this.options.random ?? Math.random)() * 1000);
    this.retry = this.options.clock.setTimeout(() => void this.open(), Math.max(atLeastMs, backoffMs(this.failures)) + jitter);
  }

  private address(base: string): string {
    const url = new URL(base);
    const discords = url.protocol === "wss:" && (url.hostname === "discord.gg" || url.hostname.endsWith(".discord.gg"));
    if (!discords && !this.options.anyHost) throw new Error("not a Discord address");
    url.search = "?v=10&encoding=json";
    return url.toString();
  }

  private async open(): Promise<void> {
    this.retry = null;
    let url: string;
    try {
      if (this.session) url = this.address(this.session.url);
      else {
        const info = await this.options.info();
        if (this.stopped) return;
        const limit = info.session_start_limit;
        if (limit?.remaining !== undefined && limit.remaining <= IDENTIFY_RESERVE) {
          return this.again("Too many sign-ins today; waiting for Discord's limit to reset.", limit.reset_after ?? 3_600_000);
        }
        url = this.address(info.url);
      }
    } catch (error) {
      if (this.stopped) return;
      if (error instanceof DiscordError && error.status === 401) return this.options.onState("refused", FATAL_CLOSES[4004]!);
      this.session = null;
      return this.again("Discord could not be reached.");
    }
    let socket: GatewaySocket;
    try {
      socket = (this.options.connect ?? ((to) => new WebSocket(to) as unknown as GatewaySocket))(url);
    } catch {
      return this.again("Discord could not be reached.");
    }
    this.socket = socket;
    this.acked = true;
    this.opening = this.options.clock.setTimeout(() => this.drop(socket, "Discord did not answer."), OPEN_TIMEOUT_MS);
    socket.addEventListener("message", (event) => {
      if (this.socket !== socket) return;
      try {
        this.read(socket, JSON.parse(String(event.data)) as Frame);
      } catch {
        // One frame that cannot be read is skipped; the next one is unaffected.
      }
    });
    socket.addEventListener("close", (event) => this.closed(socket, Number(event?.code ?? 1006)));
    // A failed connection also closes; this only keeps the error from being unhandled.
    socket.addEventListener("error", () => undefined);
  }

  /** Leaves a line that is dead or that Discord asked to leave, and takes it up again. Not with 1000, which would end the session. */
  private drop(socket: GatewaySocket, reason: string, atLeastMs = 0): void {
    if (this.socket !== socket) return;
    this.socket = null;
    try {
      socket.close(4000);
    } catch {
      // Already closed.
    }
    this.again(reason, atLeastMs);
  }

  private closed(socket: GatewaySocket, code: number): void {
    if (this.socket !== socket) return;
    this.socket = null;
    if (this.stopped) return;
    const fatal = FATAL_CLOSES[code];
    if (fatal) {
      this.clearTimers();
      this.session = null;
      this.options.onState("refused", fatal);
      return;
    }
    // A wrong place in the stream or a lapsed session: only a new one helps.
    if (code === 4007 || code === 4009 || code === 4003) this.session = null;
    this.again(`The line to Discord dropped (${code}).`);
  }

  private send(socket: GatewaySocket, op: 1 | 2 | 6, d: unknown): void {
    try {
      socket.send(JSON.stringify({ op, d }));
    } catch {
      // The close event follows and starts the line again.
    }
  }

  private heartbeat(socket: GatewaySocket, everyMs: number): void {
    if (this.socket !== socket) return;
    if (!this.acked) return this.drop(socket, "Discord stopped answering.");
    this.acked = false;
    this.send(socket, Op.Heartbeat, this.seq);
    this.beat = this.options.clock.setTimeout(() => this.heartbeat(socket, everyMs), everyMs);
  }

  private read(socket: GatewaySocket, frame: Frame): void {
    if (typeof frame.s === "number") this.seq = frame.s;
    switch (frame.op) {
      case Op.Hello: {
        const every = Math.max(1000, Number(frame.d?.heartbeat_interval) || 41_250);
        this.beat = this.options.clock.setTimeout(
          () => this.heartbeat(socket, every),
          Math.floor(every * (this.options.random ?? Math.random)())
        );
        const { token } = this.options;
        if (this.session) this.send(socket, Op.Resume, { token, session_id: this.session.id, seq: this.seq });
        else {
          this.seq = null;
          this.send(socket, Op.Identify, { token, intents: INTENTS, properties: { os: "linux", browser: "bymr", device: "bymr" } });
        }
        return;
      }
      case Op.Ack:
        this.acked = true;
        return;
      case Op.Heartbeat:
        return this.send(socket, Op.Heartbeat, this.seq);
      case Op.Reconnect:
        return this.drop(socket, "Discord asked the bot to connect again.");
      case Op.InvalidSession:
        if (frame.d !== true) this.session = null;
        // Discord asks for a short wait before signing in anew.
        return this.drop(socket, "Discord ended the session.", 2000);
      case Op.Dispatch:
        return this.dispatch(String(frame.t), frame.d);
    }
  }

  private dispatch(type: string, data: any): void {
    if (type === "READY" || type === "RESUMED") {
      if (this.opening !== null) this.options.clock.clearTimeout(this.opening);
      this.opening = null;
      this.failures = 0;
      if (type === "READY") this.session = { id: String(data.session_id), url: String(data.resume_gateway_url) };
      this.options.onState("connected", null);
      if (type === "READY") {
        this.options.onNewSession(((data.guilds ?? []) as { id: unknown }[]).map((guild) => String(guild.id)));
      }
      return;
    }
    this.options.onEvent(type, data);
  }
}
