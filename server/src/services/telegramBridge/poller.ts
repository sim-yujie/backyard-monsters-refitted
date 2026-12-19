import type { BotApi, TgUpdate } from "./botApi.js";
import { backoffMs } from "./outbox.js";

/**
 * Telegram's long poll for the chat bridge: one `getUpdates` held open up to
 * {@link LONG_POLL_S} seconds, answered at once when the owner writes. So the
 * game server asks Telegram about once a minute while nobody writes, and
 * needs no public address (a webhook would need a Caddy route and a secret).
 *
 * Where it got to (Telegram's update offset) is kept in Redis, so a restart
 * neither repeats nor loses the owner's messages. The offset is saved before
 * the messages are handled: a crash in between loses a message rather than
 * posting it twice. Telegram down or refusing: wait 2 s, 4 s, ... up to a
 * minute (or the `retry_after` Telegram asks for), log, and try again; it
 * never throws into the chat server.
 */

export const LONG_POLL_S = 50;
export const OFFSET_KEY = "telegram-bridge:offset";

export interface OffsetStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<unknown>;
}

export interface PollerOptions {
  readonly api: Pick<BotApi, "getUpdates">;
  readonly store: OffsetStore;
  readonly handle: (update: TgUpdate) => Promise<unknown>;
  readonly signal: AbortSignal;
  /** Waits, or ends early when the signal aborts. */
  readonly sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  readonly onOk?: () => void;
  readonly onFailure?: (reason: string, failures: number) => void;
}

export const abortableSleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });

const readOffset = async (store: OffsetStore): Promise<number> => {
  try {
    const raw = Number(await store.get(OFFSET_KEY));
    return Number.isSafeInteger(raw) && raw > 0 ? raw : 0;
  } catch {
    return 0;
  }
};

/** Runs until the signal aborts. */
export const runPoller = async ({ api, store, handle, signal, sleep = abortableSleep, onOk, onFailure }: PollerOptions): Promise<void> => {
  let offset = await readOffset(store);
  let failures = 0;
  while (!signal.aborted) {
    const answer = await api.getUpdates(offset, LONG_POLL_S, signal);
    if (signal.aborted) return;
    if (!answer.ok) {
      failures += 1;
      onFailure?.(answer.reason, failures);
      await sleep(answer.retryAfterS !== null ? answer.retryAfterS * 1000 : backoffMs(failures), signal);
      continue;
    }
    failures = 0;
    onOk?.();
    const updates = Array.isArray(answer.result) ? answer.result : [];
    if (updates.length === 0) continue;
    offset = Math.max(offset, ...updates.map((update) => update.update_id + 1));
    await store.set(OFFSET_KEY, String(offset)).catch((err) => onFailure?.(`offset not saved in Redis: ${err}`, failures));
    for (const update of updates) {
      if (signal.aborted) return;
      await handle(update).catch((err) => onFailure?.(`update ${update.update_id} not handled: ${err}`, failures));
    }
  }
};
