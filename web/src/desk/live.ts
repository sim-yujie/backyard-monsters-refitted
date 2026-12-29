import { chatSocketUrl } from "@/api/chat";
import { browserSocket, WATCH_PING_MS, type WatchLinkSocket, type WatchTicket } from "@/api/watchSocket";
import { isNotFound } from "../admin/api";
import { reasonOf } from "./parts";

/**
 * The dashboard's live line (docs/design/new-dashboard.md; server
 * `chat/deskGateway.ts`). The server says only which part changed; the page
 * reads that part again through the usual owner-only routes. Every time the
 * line comes up, the page reads everything it shows, so nothing that happened
 * while it was down is missed.
 */

export const TOPICS = [
  "reports",
  "tickets",
  "suggestions",
  "chat",
  "photos",
  "moderation",
  "shiny",
  "repairs",
  "announcements",
  "events",
  "settings",
  "service",
  "words",
  "moderators",
  "watches",
  "scans",
  "bans",
  "alliances",
  "player",
] as const;
export type Topic = (typeof TOPICS)[number];

/**
 * - `lost`: tries again by itself.
 * - `off`: this server has no chat server, so there is no line to be had.
 * - `out`: the sign-in ended.
 */
export type LiveState = "connecting" | "live" | "lost" | "off" | "out";

export interface LiveOptions {
  readonly ticket: () => Promise<WatchTicket>;
  readonly onChange: (topics: ReadonlySet<Topic>) => void;
  readonly onState: (state: LiveState) => void;
  readonly socket?: (url: string) => WatchLinkSocket;
  readonly secure?: boolean;
}

const FIRST_RETRY_MS = 2_000;
const MAX_RETRY_MS = 30_000;
/** No answer to a ping in this long: the line is dead, whatever the browser thinks. */
export const PONG_WAIT_MS = 10_000;

export class LiveLine {
  private socket: WatchLinkSocket | null = null;
  private state: LiveState = "connecting";
  private ping = 0;
  private pong = 0;
  private retry = 0;
  private retryMs = FIRST_RETRY_MS;
  private looking = 0;
  /** Counts connections, so an answer for an older one is dropped. */
  private attempt = 0;

  constructor(private readonly options: LiveOptions) {}

  start(): void {
    void this.connect();
  }

  /** Closes the line for good. */
  stop(state: "out" | "off" = "out"): void {
    this.drop();
    this.say(state);
  }

  /** "Try now", the device back on the network, a newer sign-in. */
  again(): void {
    if (this.state === "live") return this.check();
    this.drop();
    this.retryMs = FIRST_RETRY_MS;
    void this.connect();
  }

  /** The network went away, or the page came back after a while. */
  check(): void {
    if (this.state !== "live" || !this.socket) return;
    this.send({ type: "desk.ping" });
    if (!this.pong) this.pong = window.setTimeout(() => this.lost(), PONG_WAIT_MS);
  }

  /** The player whose page is open, 0 for none: their own actions are pushed too. */
  look(player: number): void {
    if (this.looking === player) return;
    this.looking = player;
    if (this.state === "live") this.send({ type: "desk.look", player });
  }

  private send(message: object): void {
    try {
      this.socket?.send(JSON.stringify(message));
    } catch {
      this.lost();
    }
  }

  private say(state: LiveState): void {
    if (this.state === state) return;
    this.state = state;
    this.options.onState(state);
  }

  private drop(): void {
    this.attempt += 1;
    window.clearInterval(this.ping);
    window.clearTimeout(this.pong);
    window.clearTimeout(this.retry);
    this.pong = 0;
    const socket = this.socket;
    this.socket = null;
    socket?.close();
  }

  private lost(): void {
    this.drop();
    this.say("lost");
    this.retry = window.setTimeout(() => void this.connect(), this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, MAX_RETRY_MS);
  }

  private async connect(): Promise<void> {
    const attempt = ++this.attempt;
    let ticket: WatchTicket;
    try {
      ticket = await this.options.ticket();
    } catch (err) {
      if (attempt !== this.attempt) return;
      if (reasonOf(err) === "noSocket") return this.stop("off");
      if (isNotFound(err)) return this.stop("out");
      return this.lost();
    }
    if (attempt !== this.attempt) return;
    const secure = this.options.secure ?? location.protocol === "https:";
    const socket = (this.options.socket ?? browserSocket)(chatSocketUrl(ticket.server, secure));
    this.socket = socket;
    // A server that takes the socket and never answers is a dead line too.
    this.pong = window.setTimeout(() => this.lost(), PONG_WAIT_MS);
    socket.onopen = () => this.send({ type: "desk.auth", ticket: ticket.ticket });
    socket.onmessage = (event) => {
      if (this.socket === socket) this.hear(String(event.data));
    };
    socket.onclose = () => {
      if (this.socket === socket) this.lost();
    };
  }

  private hear(raw: string): void {
    let message: { type?: unknown; t?: unknown };
    try {
      message = JSON.parse(raw) as typeof message;
    } catch {
      return;
    }
    window.clearTimeout(this.pong);
    this.pong = 0;
    if (message.type === "desk.ok") {
      this.retryMs = FIRST_RETRY_MS;
      window.clearInterval(this.ping);
      this.ping = window.setInterval(() => this.check(), WATCH_PING_MS);
      if (this.looking) this.send({ type: "desk.look", player: this.looking });
      this.say("live");
    } else if (message.type === "desk.changed" && Array.isArray(message.t)) {
      const topics = new Set(message.t.filter((topic): topic is Topic => (TOPICS as readonly unknown[]).includes(topic)));
      if (topics.size) this.options.onChange(topics);
    } else if (message.type === "desk.out") {
      // Signed out, or signed in again elsewhere: the next ticket says which.
      this.lost();
    }
  }
}
