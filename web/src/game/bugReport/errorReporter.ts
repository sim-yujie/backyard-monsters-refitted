import { getAuthToken, requestUrlOf } from "@/api/http";
import { sendClientErrors, type ClientErrorItem, type ClientErrorSendResult } from "@/api/clientErrors";
import { GAME_VERSION } from "@/data/gameVersion";
import { describeValue } from "./errorLog";
import { currentScreenName } from "./screenCapture";

/**
 * Sends the game's uncaught errors and unhandled promise rejections to the
 * server on its own, for the owner's dashboard (`api/clientErrors.ts`; the
 * Privacy Policy says so). Unlike the bug report's list (`errorLog.ts`) it
 * leaves out `console.error` lines, and it sends only the error's words,
 * where in the game's code it happened, the game version and the screen;
 * the server adds the account number when signed in and cleans out anything
 * personal before keeping it.
 *
 * Kept small on purpose:
 * - noise is skipped: browser extensions' errors, the browser's
 *   "Script error." for other sites' scripts, and ResizeObserver's warnings;
 * - the same error is counted, not sent again;
 * - a batch holds at most {@link BATCH_MAX} kinds and goes at most once per
 *   {@link SEND_GAP_MS}, a few seconds after the first error so a burst goes
 *   as one;
 * - after {@link BATCHES_MAX} batches, or once the server says to stop
 *   (too many, or not signed in any more), nothing more is sent until the
 *   page is loaded again.
 *
 * Patch 9.3: what is waiting goes at once, as a request that outlives the
 * page, when the page is hidden or closed (it used to be dropped), and a
 * report the game marks urgent ({@link reportCaughtErrorNow}: the map's
 * graphics stopped) goes at once the same way, not 5 to 30 s later.
 */

export const BATCH_MAX = 10;
export const SEND_GAP_MS = 30_000;
export const FIRST_SEND_DELAY_MS = 5_000;
export const BATCHES_MAX = 5;
/** Kinds waiting at once; more are dropped. */
const PENDING_MAX = 30;
const MESSAGE_MAX = 1000;
const PLACE_MAX = 400;
const STACK_MAX = 4000;
const STACK_LINES = 10;
/**
 * A stack's length in a batch sent as the page goes or at once (`keepalive`):
 * the browser allows 64 KB for all such requests together, the page's last
 * save included.
 */
export const KEEPALIVE_STACK_MAX = 800;

const EXTENSION_URL = /\b(?:chrome|moz|safari|safari-web|ms-browser)-extension:\/\//i;
const NOISE = [/^Script error\.?$/i, /ResizeObserver loop/i];

export interface ErrorReporterDeps {
  readonly send: (
    batch: Parameters<typeof sendClientErrors>[0],
    signedIn: boolean,
    options?: { readonly keepalive?: boolean },
  ) => Promise<ClientErrorSendResult>;
  readonly signedIn: () => boolean;
  readonly context: () => { gameVersion: string; screen: string };
  readonly now: () => number;
  readonly setTimer: (run: () => void, ms: number) => unknown;
  readonly clearTimer: (timer: unknown) => void;
}

const defaultDeps: ErrorReporterDeps = {
  send: sendClientErrors,
  signedIn: () => getAuthToken() !== null,
  // The full version, patch number included (`data/gameVersion.ts`): the changelog's names only the
  // release whose "What's new" cards pop up, so every patch's errors read as that release.
  context: () => ({ gameVersion: GAME_VERSION, screen: currentScreenName() }),
  now: () => Date.now(),
  setTimer: (run, ms) => setTimeout(run, ms),
  clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

const clip = (text: string, max: number): string => (text.length > max ? text.slice(0, max) : text);

/** The top of an error's stack, or "" for something that is not an error. */
const stackOf = (value: unknown): string =>
  value instanceof Error && value.stack ? value.stack.split("\n").slice(0, STACK_LINES).join("\n") : "";

const messageOf = (value: unknown): string => {
  // A failed request's address is kept out of its message (players read that), but the report names it.
  const url = value instanceof Error ? requestUrlOf(value) : "";
  return `${describeValue(value)}${url ? ` (${url})` : ""}`;
};

/** Whether an error is someone else's (an extension, another site) or a harmless browser warning. */
export const isNoise = (message: string, place: string, stack: string): boolean =>
  message.trim() === "" || NOISE.some((pattern) => pattern.test(message.trim())) || EXTENSION_URL.test(place) || EXTENSION_URL.test(stack);

let uninstall: (() => void) | null = null;
let reportCaught: ((error: unknown, urgent: boolean, detail?: string, kind?: "error" | "info") => void) | null = null;

/**
 * Sends an error the game caught itself but still wants on the owner's
 * dashboard (graphics switched off: the game shows its own message, and this
 * is the evidence). Counted and batched like an uncaught one; does nothing
 * before {@link installErrorReporter}.
 */
export const reportCaughtError = (error: unknown): void => {
  reportCaught?.(error, false);
};

/**
 * {@link reportCaughtError} with words that change from one time to the next
 * (a frame rate, the device) kept apart from the message, in the entry's
 * detail (its stack field). The server makes one row per message, so the
 * message must stay the same each time for one kind of problem to be one row
 * (patch 11.7, the smoothness guard's steps).
 */
export const reportCaughtErrorWithDetail = (message: string, detail: string): void => {
  reportCaught?.(message, false, detail);
};

/**
 * {@link reportCaughtError} for something the game handled and only records,
 * not an error: a graphics fallback (graphics off in the browser, the map on
 * Low or plain tiles, graphics lowered to keep the game smooth). Sent as
 * `info`, so the dashboard lists it under Watch, not as an error (owner,
 * 17 Dec 2026). `detail` as in {@link reportCaughtErrorWithDetail}.
 */
export const reportCaughtInfo = (message: unknown, detail?: string): void => {
  reportCaught?.(message, false, detail, "info");
};

/** {@link reportCaughtInfo}, sent at once as a request that outlives the page (the map held at Low or on plain tiles). */
export const reportCaughtInfoNow = (message: unknown): void => {
  reportCaught?.(message, true, undefined, "info");
};

/**
 * {@link reportCaughtError}, sent at once as a request that outlives the page
 * (patch 9.3): for a problem after which the player is likely to reload or
 * close the tab (the map's graphics stopped). Still counted against the
 * page's batches.
 */
export const reportCaughtErrorNow = (error: unknown): void => {
  reportCaught?.(error, true);
};

/**
 * {@link reportCaughtErrorWithDetail}, sent at once as a request that
 * outlives the page: the game could not start (patch 12.1, `main.ts`), and
 * the player is about to press Reload. The detail is cut to
 * {@link KEEPALIVE_STACK_MAX}, so its most useful words go first.
 */
export const reportCaughtErrorNowWithDetail = (message: string, detail: string): void => {
  reportCaught?.(message, true, detail);
};

/**
 * Starts listening (once; a second call does nothing). Returns the function
 * that stops it, dropping anything not yet sent.
 */
export const installErrorReporter = (target: Window = window, overrides: Partial<ErrorReporterDeps> = {}): (() => void) => {
  if (uninstall) return uninstall;
  const deps = { ...defaultDeps, ...overrides };

  const pending = new Map<string, ClientErrorItem & { count: number }>();
  let batchesSent = 0;
  let stopped = false;
  /** Batches on their way. */
  let sending = 0;
  let lastSentAt = -Infinity;
  let timer: unknown = null;

  const clearScheduled = (): void => {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
  };

  const schedule = (): void => {
    if (timer !== null || sending > 0 || stopped || pending.size === 0) return;
    const wait = Math.max(FIRST_SEND_DELAY_MS, lastSentAt + SEND_GAP_MS - deps.now());
    timer = deps.setTimer(() => {
      timer = null;
      void flush(false);
    }, wait);
  };

  /**
   * Sends one batch of what is waiting. `now`: at once and as a request that
   * outlives the page, even while another batch is on its way (an urgent
   * report, or the page going).
   */
  const flush = async (now: boolean): Promise<void> => {
    if (stopped || pending.size === 0 || (sending > 0 && !now)) return;
    if (now) clearScheduled();
    const keys = [...pending.keys()].slice(0, BATCH_MAX);
    const errors = keys.map((key) => {
      const item = { ...pending.get(key)! };
      return now ? { ...item, stack: clip(item.stack, KEEPALIVE_STACK_MAX) } : item;
    });
    for (const key of keys) pending.delete(key);
    sending += 1;
    lastSentAt = deps.now();
    batchesSent += 1;
    // The last batch allowed: nothing more is taken after it.
    if (batchesSent >= BATCHES_MAX) stopped = true;
    let result: ClientErrorSendResult = "failed";
    try {
      result = await deps.send({ errors, ...deps.context() }, deps.signedIn(), now ? { keepalive: true } : {});
    } catch {
      result = "failed";
    }
    sending -= 1;
    if (result === "stop" || stopped) {
      stopped = true;
      pending.clear();
      return;
    }
    schedule();
  };

  const add = (kind: ClientErrorItem["kind"], message: string, place: string, stack: string, urgent = false): void => {
    if (stopped) return;
    try {
      if (isNoise(message, place, stack)) return;
      const item = { kind, message: clip(message, MESSAGE_MAX), place: clip(place, PLACE_MAX), stack: clip(stack, STACK_MAX), count: 1 };
      const key = `${kind}\n${item.message}\n${item.place}`;
      const known = pending.get(key);
      if (known) known.count += 1;
      else if (pending.size < PENDING_MAX) pending.set(key, item);
      if (urgent) void flush(true);
      else schedule();
    } catch {
      // Reporting an error must never become one.
    }
  };

  const onError = (event: ErrorEvent): void => {
    const place = event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : "";
    add("error", event.error ? messageOf(event.error) : event.message || "", place, stackOf(event.error));
  };
  const onRejection = (event: PromiseRejectionEvent): void => {
    add("rejection", messageOf(event.reason), "", stackOf(event.reason));
  };

  // The page going (closed, reloaded, or hidden, which on a phone may be its last moment): what is
  // waiting goes now, as a request that outlives the page, instead of being dropped (patch 9.3).
  const onLeave = (): void => {
    void flush(true);
  };
  const onVisibility = (): void => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") onLeave();
  };

  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onRejection);
  target.addEventListener("pagehide", onLeave);
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);
  reportCaught = (error, urgent, detail, kind = "error") => add(kind, messageOf(error), "", detail ?? stackOf(error), urgent);

  uninstall = () => {
    target.removeEventListener("error", onError);
    target.removeEventListener("unhandledrejection", onRejection);
    target.removeEventListener("pagehide", onLeave);
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
    clearScheduled();
    stopped = true;
    reportCaught = null;
    uninstall = null;
  };
  return uninstall;
};
