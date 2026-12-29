import { chatSocketUrl } from "./chat";

/**
 * Player watch's live socket (owner 12 Dec 2026, decision 12; server
 * `chat/watchGateway.ts`), shared by the dashboard's live feed and the
 * game's live yard view: one owner-only ticket per connection, then the
 * watched player's feed lines pushed as they happen. Never polls: the only
 * timer is the keep-alive ping the server's idle timeout asks for, and the
 * wait before a reconnect.
 */

/** One feed line (`server/src/services/watch/watchStore.ts` WatchEvent). */
export interface WatchFeedEvent {
  readonly at: number;
  /** `map`: a look at the map (an area, a yard, a takeover price; beta 12), not a real action. */
  readonly kind: "action" | "attacked" | "map";
  readonly route: string;
  readonly detail: string;
  readonly device: string;
  readonly dev: string;
  readonly net: string;
  readonly input: string;
}

export interface WatchTicket {
  readonly server: string;
  readonly ticket: string;
}

export interface WatchLinkSocket {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
}

export type WatchLinkState = "connecting" | "live" | "retrying" | "stopped" | "off";

export interface WatchLinkOptions {
  readonly userid: number;
  /** An owner-only ticket for this player (`POST /admin/watch/ticket`); throws when there is none. */
  readonly ticket: () => Promise<WatchTicket>;
  readonly onEvent: (event: WatchFeedEvent) => void;
  readonly onState?: (state: WatchLinkState, why?: string) => void;
  readonly socket?: (url: string) => WatchLinkSocket;
  readonly secure?: boolean;
}

/** The server drops a quiet socket after 120 s. */
export const WATCH_PING_MS = 45_000;
const FIRST_RETRY_MS = 2_000;
const MAX_RETRY_MS = 30_000;

export const browserSocket = (url: string): WatchLinkSocket => {
  const ws = new WebSocket(url);
  const socket: WatchLinkSocket = { send: (d) => ws.send(d), close: () => ws.close(), onopen: null, onmessage: null, onclose: null };
  ws.onopen = () => socket.onopen?.();
  ws.onmessage = (event) => socket.onmessage?.(event);
  ws.onclose = (event) => socket.onclose?.(event);
  return socket;
};

export class WatchLink {
  private socket: WatchLinkSocket | null = null;
  private ping = 0;
  private retry = 0;
  private retryMs = FIRST_RETRY_MS;
  private closed = false;

  constructor(private readonly options: WatchLinkOptions) {}

  start(): void {
    this.closed = false;
    void this.connect();
  }

  /** Closes it for good (the page left, or the watch stopped). */
  stop(): void {
    this.closed = true;
    window.clearInterval(this.ping);
    window.clearTimeout(this.retry);
    const socket = this.socket;
    this.socket = null;
    socket?.close();
  }

  private state(state: WatchLinkState, why?: string): void {
    this.options.onState?.(state, why);
  }

  private async connect(): Promise<void> {
    if (this.closed) return;
    this.state("connecting");
    let ticket: WatchTicket;
    try {
      ticket = await this.options.ticket();
    } catch (err) {
      // No ticket: the watch stopped, the chat server is off, or a network blip (tried again).
      const failed = err as { body?: { reason?: unknown }; details?: { data?: { reason?: unknown } } } | null;
      const reason = failed?.body?.reason ?? failed?.details?.data?.reason;
      if (reason === "notWatched" || reason === "noSocket") {
        this.state(reason === "notWatched" ? "stopped" : "off", (err as Error).message);
        return;
      }
      this.later();
      return;
    }
    if (this.closed) return;
    const secure = this.options.secure ?? (typeof location !== "undefined" && location.protocol === "https:");
    const socket = (this.options.socket ?? browserSocket)(chatSocketUrl(ticket.server, secure));
    this.socket = socket;
    socket.onopen = () => socket.send(JSON.stringify({ type: "watch.auth", ticket: ticket.ticket }));
    socket.onmessage = (event) => {
      let message: { type?: unknown; e?: unknown };
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (message.type === "watch.ok") {
        this.retryMs = FIRST_RETRY_MS;
        window.clearInterval(this.ping);
        this.ping = window.setInterval(() => socket.send('{"type":"watch.ping"}'), WATCH_PING_MS);
        this.state("live");
      } else if (message.type === "watch.event" && message.e && typeof message.e === "object") {
        this.options.onEvent(message.e as WatchFeedEvent);
      } else if (message.type === "watch.stopped") {
        this.stop();
        this.state("stopped");
      }
    };
    socket.onclose = () => {
      window.clearInterval(this.ping);
      if (this.socket !== socket || this.closed) return;
      this.socket = null;
      this.later();
    };
  }

  private later(): void {
    if (this.closed) return;
    this.state("retrying");
    this.retry = window.setTimeout(() => void this.connect(), this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, MAX_RETRY_MS);
  }
}
