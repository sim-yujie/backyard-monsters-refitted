import { codesAsUnicode } from "../chat/emojiText.js";
import { escapeHtml, TG_MAX_TEXT, type BotApi } from "./botApi.js";

/**
 * Global chat lines on their way to the owner's Telegram (chat bridge,
 * owner 12 Dec 2026).
 *
 * Telegram takes about one message a second in one chat. So a line is sent
 * at once when the chat is quiet, and lines that come while a message is
 * being sent or within {@link MIN_GAP_MS} of the last one wait and go
 * together as one message, one line each ("<b>Ann</b> (Lv 12): hi"). However busy
 * the chat, the owner gets at most one message a second, each up to
 * Telegram's 4,096 characters.
 *
 * Nothing runs while the chat is quiet: a timer is set only when a line
 * waits. Telegram's "slow down" (429) is obeyed to the second; a failed
 * send keeps its lines and is tried again after 2 s, 4 s, ... up to a
 * minute. A message Telegram refuses outright (a bad request, a wrong
 * token) is dropped, so one bad line cannot block the rest. At most
 * {@link MAX_WAITING} lines wait: past that the oldest are left out and the
 * next message says how many.
 */

export const MIN_GAP_MS = 1_100;
export const MAX_WAITING = 300;
/** Lines in one message, so a busy minute still reads as a conversation. */
export const MAX_LINES_PER_MESSAGE = 40;
export const MAX_BACKOFF_MS = 60_000;

export interface ForwardLine {
  readonly userId: number;
  /** As chat shows it: "[45] Bob". */
  readonly displayName: string;
  readonly body: string;
  readonly gm?: boolean;
  readonly mod?: boolean;
}

export interface Clock {
  now(): number;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (run, ms) => {
    const handle = setTimeout(run, ms);
    (handle as { unref?: () => void }).unref?.();
    return handle;
  },
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * Longest chat line forwarded whole. Chat lines are far shorter; the cap only
 * makes sure one line, even escaped (`&` is 5 characters as `&amp;`), always
 * fits one Telegram message.
 */
export const MAX_BODY = 700;

/** "[45] Bob" → { name: "Bob", tag: "Lv 45" }; a name without a level keeps no tag. */
const speakerOf = (line: ForwardLine): { name: string; tag: string } => {
  const match = /^\[(\d+)\]\s*(.+)$/.exec(line.displayName);
  const name = match ? match[2]! : line.displayName;
  const role = line.gm ? "GM" : line.mod ? "Mod" : "";
  const tag = [match ? `Lv ${match[1]}` : "", role].filter(Boolean).join(", ");
  return { name, tag };
};

const bodyOf = (line: ForwardLine): string => {
  // Telegram has no picture for a code like :catangry:, so it gets the nearest ordinary emoji (beta 13).
  const body = codesAsUnicode(line.body).replace(/\s+/g, " ").trim();
  return body.length > MAX_BODY ? `${body.slice(0, MAX_BODY - 1)}…` : body;
};

/** One line as the owner sees it in Telegram: "Bob (Lv 45): hello", "Sim (Lv 60, GM): ...". */
export const formatLine = (line: ForwardLine): string => {
  const { name, tag } = speakerOf(line);
  return `${name}${tag ? ` (${tag})` : ""}: ${bodyOf(line)}`;
};

/**
 * The same line as sent (Telegram HTML): the name in bold so each speaker
 * stands out, "<b>Bob</b> (Lv 45): hello". Every player's word is escaped,
 * so a name or line can never become markup.
 */
export const formatLineHtml = (line: ForwardLine): string => {
  const { name, tag } = speakerOf(line);
  return `<b>${escapeHtml(name)}</b>${tag ? ` (${tag})` : ""}: ${escapeHtml(bodyOf(line))}`;
};

export const backoffMs = (failures: number): number => Math.min(MAX_BACKOFF_MS, 2_000 * 2 ** Math.max(0, failures - 1));

export interface OutboxOptions {
  readonly api: Pick<BotApi, "sendMessage">;
  readonly chatId: string;
  readonly clock?: Clock;
  /** Read before each send: the dashboard switch. Off drops what waits. */
  readonly enabled?: () => boolean;
  /** A message went out: its Telegram id and the lines in it (for "reply to a line"). */
  readonly onSent?: (messageId: number, lines: readonly ForwardLine[]) => void;
  readonly onFailure?: (reason: string, failures: number) => void;
}

export class TelegramOutbox {
  private readonly waiting: ForwardLine[] = [];
  private leftOut = 0;
  private timer: unknown = null;
  private sending = false;
  private nextAt = 0;
  private failures = 0;
  private stopped = false;
  private readonly clock: Clock;

  constructor(private readonly options: OutboxOptions) {
    this.clock = options.clock ?? realClock;
  }

  /** Lines waiting now (tests, the dashboard). */
  get size(): number {
    return this.waiting.length;
  }

  push(line: ForwardLine): void {
    if (this.stopped || !(this.options.enabled?.() ?? true)) return;
    this.waiting.push(line);
    this.trim();
    this.schedule();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    this.waiting.length = 0;
  }

  private trim(): void {
    const over = this.waiting.length - MAX_WAITING;
    if (over > 0) {
      this.waiting.splice(0, over);
      this.leftOut += over;
    }
  }

  private schedule(): void {
    if (this.stopped || this.sending || this.timer !== null || this.waiting.length === 0) return;
    // Even with no wait, a timer: lines arriving in the same moment go together.
    const wait = Math.max(0, this.nextAt - this.clock.now());
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, wait);
  }

  /** Takes the oldest lines that fit one message. */
  private takeBatch(): { text: string; lines: ForwardLine[] } {
    const head = this.leftOut > 0 ? `<i>(${this.leftOut} line${this.leftOut === 1 ? "" : "s"} left out: chat was too busy)</i>` : null;
    const parts: string[] = head ? [head] : [];
    let length = head ? head.length : 0;
    const lines: ForwardLine[] = [];
    while (this.waiting.length > 0 && lines.length < MAX_LINES_PER_MESSAGE) {
      const text = formatLineHtml(this.waiting[0]!);
      const added = (parts.length ? 1 : 0) + text.length;
      if (lines.length > 0 && length + added > TG_MAX_TEXT) break;
      parts.push(text);
      length += added;
      lines.push(this.waiting.shift()!);
    }
    return { text: parts.join("\n"), lines };
  }

  /** Sends one message now (the timer's job; tests call it). */
  async flush(): Promise<void> {
    if (this.stopped || this.sending || this.waiting.length === 0) return;
    if (!(this.options.enabled?.() ?? true)) {
      this.waiting.length = 0;
      this.leftOut = 0;
      return;
    }
    const leftOut = this.leftOut;
    const { text, lines } = this.takeBatch();
    this.leftOut = 0;
    this.sending = true;
    const result = await this.options.api.sendMessage(this.options.chatId, text, undefined, "HTML");
    this.sending = false;
    if (this.stopped) return;
    const now = this.clock.now();
    if (result.ok) {
      this.failures = 0;
      this.nextAt = now + MIN_GAP_MS;
      this.options.onSent?.(result.result.message_id, lines);
    } else {
      this.failures += 1;
      // Not reached, Telegram's own trouble, or "slow down": the lines wait for the next try.
      const keep = result.status === 0 || result.status === 429 || result.status >= 500;
      if (keep) {
        this.waiting.unshift(...lines);
        this.leftOut += leftOut;
        this.trim();
      }
      this.nextAt = now + (result.retryAfterS !== null ? result.retryAfterS * 1000 : backoffMs(this.failures));
      this.options.onFailure?.(`${result.reason}${keep ? "" : " (lines dropped)"}`, this.failures);
    }
    this.schedule();
  }
}
