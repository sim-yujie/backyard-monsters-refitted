import type { SeenBuilding } from "@/game/yard/visitChanges";
import { chatSocketUrl } from "./chat";
import type { YardLiveTicket } from "./types";
import { WATCH_PING_MS, type WatchLinkSocket } from "./watchSocket";

/**
 * A visit's live yard (server `chat/yardGateway.ts`): what changes in someone
 * else's yard while it is on screen, pushed at the second it does. The load
 * of the visit hands over a one-use ticket; after a drop the yard is loaded
 * again, which brings a new one and whatever was missed. Never polls.
 *
 * It only adds to a visit: with no ticket, a refusal or no server, the yard
 * stands as it was loaded.
 */

export interface YardLinkOptions {
  /** Buildings that changed; with `all`, they are the whole yard. */
  readonly onChange: (changes: readonly SeenBuilding[], all: boolean) => void;
  /** Loads the yard again after a drop and shows it; its new ticket, or null to stop. Throws to be tried again. */
  readonly reload: () => Promise<YardLiveTicket | null>;
  readonly socket?: (url: string) => WatchLinkSocket;
  readonly secure?: boolean;
  readonly random?: () => number;
}

const FIRST_RETRY_MS = 3_000;
const MAX_RETRY_MS = 120_000;
/** Drops in a row before the visit goes on without it. */
const MOST_TRIES = 6;

const browserSocket = (url: string): WatchLinkSocket => {
  const ws = new WebSocket(url);
  const socket: WatchLinkSocket = { send: (d) => ws.send(d), close: () => ws.close(), onopen: null, onmessage: null, onclose: null };
  ws.onopen = () => socket.onopen?.();
  ws.onmessage = (event) => socket.onmessage?.(event);
  ws.onclose = (event) => socket.onclose?.(event);
  return socket;
};

export class YardLink {
  private socket: WatchLinkSocket | null = null;
  private ping = 0;
  private retry = 0;
  private tries = 0;
  private stopped = false;

  constructor(private readonly options: YardLinkOptions) {}

  start(ticket: YardLiveTicket): void {
    const secure = this.options.secure ?? location.protocol === "https:";
    const socket = (this.options.socket ?? browserSocket)(chatSocketUrl(ticket.server, secure));
    this.socket = socket;
    socket.onopen = () => socket.send(JSON.stringify({ type: "yard.auth", ticket: ticket.ticket }));
    socket.onmessage = (event) => {
      let message: { type?: unknown; c?: unknown; all?: unknown };
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (message.type === "yard.ok") {
        this.tries = 0;
        this.ping = window.setInterval(() => socket.send('{"type":"yard.ping"}'), WATCH_PING_MS);
      } else if (message.type === "yard.fail") {
        this.stop();
      } else if (message.type === "yard.change" && Array.isArray(message.c)) {
        this.options.onChange(message.c as SeenBuilding[], message.all === true);
      }
    };
    socket.onclose = () => {
      window.clearInterval(this.ping);
      if (this.socket !== socket || this.stopped) return;
      this.socket = null;
      this.later();
    };
  }

  /** Closes it for good: the visit is over. */
  stop(): void {
    this.stopped = true;
    window.clearInterval(this.ping);
    window.clearTimeout(this.retry);
    const socket = this.socket;
    this.socket = null;
    socket?.close();
  }

  /** Tries again after a wait that doubles, and is never the same for everyone a restart dropped at once. */
  private later(): void {
    if (this.stopped || this.tries >= MOST_TRIES) return;
    const wait = Math.min(FIRST_RETRY_MS * 2 ** this.tries++, MAX_RETRY_MS);
    this.retry = window.setTimeout(() => void this.again(), wait * (0.5 + (this.options.random ?? Math.random)()));
  }

  private async again(): Promise<void> {
    try {
      const ticket = await this.options.reload();
      if (ticket && !this.stopped) this.start(ticket);
    } catch {
      this.later();
    }
  }
}
