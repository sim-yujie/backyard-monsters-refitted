import type { BotApi, BotCall, TgUpdate } from "../services/telegramBridge/botApi.js";
import type { Clock } from "../services/telegramBridge/outbox.js";

/**
 * Test stand-ins for the chat bridge: a clock whose timers run only when a
 * test moves time on, and a Telegram that records each call and answers what
 * the test queued (by default: fine).
 */

export class FakeClock implements Clock {
  private at = 1_000_000;
  private timers: { due: number; run: () => void; id: number }[] = [];
  private nextId = 1;

  now = () => this.at;

  setTimeout = (run: () => void, ms: number) => {
    const id = this.nextId++;
    this.timers.push({ due: this.at + ms, run, id });
    return id;
  };

  clearTimeout = (handle: unknown) => {
    this.timers = this.timers.filter((timer) => timer.id !== handle);
  };

  get pending(): number {
    return this.timers.length;
  }

  /** Moves time on, running each timer that falls due and letting its promises settle. */
  async advance(ms: number): Promise<void> {
    const end = this.at + ms;
    for (;;) {
      await settle();
      this.timers.sort((a, b) => a.due - b.due);
      const next = this.timers[0];
      if (!next || next.due > end) break;
      this.timers.shift();
      this.at = Math.max(this.at, next.due);
      next.run();
    }
    this.at = end;
    await settle();
  }
}

export const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

export type SentMessage = { chatId: string; text: string; replyTo?: number; parseMode?: "HTML" };

export const ok = <T>(result: T): BotCall<T> => ({ ok: true, result });
export const failed = (status: number, retryAfterS: number | null = null): BotCall<never> => ({
  ok: false,
  status,
  reason: `Telegram answered ${status}`,
  retryAfterS,
});

export class FakeTelegram implements BotApi {
  readonly sent: SentMessage[] = [];
  readonly reactions: { messageId: number; emoji: string }[] = [];
  readonly sendAnswers: BotCall<{ message_id: number }>[] = [];
  readonly updateAnswers: BotCall<TgUpdate[]>[] = [];
  readonly offsets: number[] = [];
  private nextMessageId = 500;

  async sendMessage(chatId: string, text: string, replyTo?: number, parseMode?: "HTML") {
    this.sent.push({ chatId, text, ...(replyTo !== undefined && { replyTo }), ...(parseMode && { parseMode }) });
    return this.sendAnswers.shift() ?? ok({ message_id: this.nextMessageId++ });
  }

  async react(_chatId: string, messageId: number, emoji: string) {
    this.reactions.push({ messageId, emoji });
    return ok(true);
  }

  async getUpdates(offset: number, _timeoutS: number, signal?: AbortSignal) {
    this.offsets.push(offset);
    const answer = this.updateAnswers.shift();
    if (answer) return answer;
    // Nothing queued: hold like a long poll until the test aborts.
    if (signal?.aborted) return failed(0);
    await new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true }));
    return failed(0);
  }
}
