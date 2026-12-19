import { createHash } from "node:crypto";
import { serialize } from "bun:jsc";
import type { AbandonedOutcome } from "./abandonedAttack.js";
import { ReplayTimeoutError } from "./replayErrors.js";

/**
 * One battle replay per attack save, shared by every copy of that save
 * (owner's fix on desk card replay-pileup1, 17 Dec 2026).
 *
 * On 17 Dec 15:04 UTC Repeat attacks kept both battle workers busy while
 * Wasteland saves were resent every 5-10 s. Each save gave up on its replay at
 * 5 s and its worker was stopped and started afresh (26 times in 2 minutes),
 * so every resend fought the same battle again from the start, on a cold
 * worker, and timed out again. Now:
 *
 * - **The save stops waiting, the battle does not.** A caller waits up to its
 *   own `waitMs` and is then told {@link ReplayTimeoutError}, as before; the
 *   battle runs on to the runner's hard limit (`REPLAY_HARD_LIMIT_MS`), and
 *   only past that is its worker stopped.
 * - **A resend of the same save joins it.** Battles are known by a key the
 *   caller gives: `replayKeyOf`, a hash of the replay's whole input. While
 *   the battle is fighting, a caller with the same key waits on it instead of
 *   starting a second one; once it has ended, its answer is kept
 *   {@link SharedReplayOptions.keepMs} and handed straight to the next caller.
 * - **Never a stale answer.** The replay is a pure function of its input
 *   (`replayWorker.ts`: no database, no clock, no state between battles), so
 *   an answer kept under the same key is exactly the one a new battle would
 *   give. A save that differs in anything the battle reads (its log, tick,
 *   `left`, the session's rules, the yard as served) has another key.
 * - **A failure is not kept.** A battle that failed or ran past the hard limit
 *   is forgotten at once, so the next caller fights it afresh.
 */

export interface SharedReplayOptions {
  /** How long a finished battle's answer is kept for a resend. */
  readonly keepMs: number;
  /** The most finished answers kept at once; the oldest go first. */
  readonly maxKept: number;
}

/** How a caller got its answer: a battle it started, one already fighting, or one that had ended. */
export type ReplayClaim = "fresh" | "joined" | "kept";

interface Entry<T> {
  readonly promise: Promise<T>;
  /** The battle ended with an answer: kept until this timer fires. */
  done: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

/** Counts since the server started, for the health page and the load test. */
export interface SharedReplayCounts {
  fresh: number;
  joined: number;
  kept: number;
  /** Callers that stopped waiting at their own deadline. */
  gaveUp: number;
  /** Battles that failed (their worker crashed, or past the hard limit). */
  failed: number;
}

/**
 * The key a save's replay is known by: a SHA-256 of its input as the worker
 * receives it (the structured clone `postMessage` makes, `bun:jsc`
 * `serialize`), so two inputs share a key only when the worker could not tell
 * them apart. Takes a few milliseconds for a big yard.
 */
export const replayKeyOf = (input: unknown): string =>
  createHash("sha256").update(new Uint8Array(serialize(input))).digest("hex");

export class SharedReplays<T> {
  private readonly entries = new Map<string, Entry<T>>();
  readonly counts: SharedReplayCounts = { fresh: 0, joined: 0, kept: 0, gaveUp: 0, failed: 0 };

  constructor(private readonly opts: SharedReplayOptions) {}

  /** Battles fighting (or queued for a worker) now. */
  get fighting(): number {
    let n = 0;
    for (const entry of this.entries.values()) if (!entry.done) n++;
    return n;
  }

  /** Finished answers kept now. */
  get kept(): number {
    return this.entries.size - this.fighting;
  }

  /**
   * The battle known by `key`: joined if it is fighting or has just ended,
   * else started with `start`.
   *
   * @param start - Starts the battle; its own hard limit is its business.
   * @param waitMs - How long this caller waits, from now.
   * @throws {ReplayTimeoutError} This caller's wait ran out; the battle goes on.
   */
  async run(key: string, start: () => Promise<T>, waitMs: number): Promise<{ value: T; claim: ReplayClaim }> {
    let entry = this.entries.get(key);
    const claim: ReplayClaim = entry ? (entry.done ? "kept" : "joined") : "fresh";
    if (!entry) entry = this.begin(key, start);
    this.counts[claim]++;
    if (entry.done) return { value: await entry.promise, claim };
    try {
      return { value: await waitUpTo(entry.promise, waitMs), claim };
    } catch (err) {
      if (err instanceof ReplayTimeoutError) this.counts.gaveUp++;
      throw err;
    }
  }

  /** Forgets every battle (tests). Battles already fighting still end, unseen. */
  clear(): void {
    for (const entry of this.entries.values()) if (entry.timer) clearTimeout(entry.timer);
    this.entries.clear();
  }

  private begin(key: string, start: () => Promise<T>): Entry<T> {
    const entry: Entry<T> = { promise: start(), done: false, timer: null };
    this.entries.set(key, entry);
    // Always handled here, so a battle nobody waits on any more never rejects unheard.
    entry.promise.then(
      () => {
        if (this.entries.get(key) !== entry) return;
        entry.done = true;
        entry.timer = setTimeout(() => {
          if (this.entries.get(key) === entry) this.entries.delete(key);
        }, this.opts.keepMs);
        (entry.timer as { unref?: () => void }).unref?.();
        this.trim();
      },
      () => {
        this.counts.failed++;
        if (this.entries.get(key) === entry) this.entries.delete(key);
      }
    );
    return entry;
  }

  /** Past {@link SharedReplayOptions.maxKept} finished answers, the oldest go (a Map keeps insertion order). */
  private trim(): void {
    let over = this.kept - this.opts.maxKept;
    for (const [key, entry] of this.entries) {
      if (over <= 0) return;
      if (!entry.done) continue;
      if (entry.timer) clearTimeout(entry.timer);
      this.entries.delete(key);
      over--;
    }
  }
}

/** `promise`, or {@link ReplayTimeoutError} once `ms` have passed; the promise itself goes on. */
const waitUpTo = <T>(promise: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ReplayTimeoutError(ms)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    );
  });

/**
 * How long a finished save battle's answer is kept for a resend: the client
 * resends a tribe save once after 4 s (`REPLAY_RESEND_DELAY_MS`, web
 * `attack/plugins/end.ts`) and then on the player's "Try again", so a minute
 * covers both with room to spare.
 */
export const REPLAY_RESULT_KEEP_MS = 60_000;

/** The most finished save battles kept at once (each a few tens of KB). */
export const REPLAY_RESULT_MAX_KEPT = 64;

/**
 * The attack saves' battles (`replayRunner.ts` `replayForSave`). Here, not in
 * the runner, so the tests' preload can forget them between tests without
 * loading the runner (`testing/preload.ts`).
 */
export const saveReplays = new SharedReplays<AbandonedOutcome>({
  keepMs: REPLAY_RESULT_KEEP_MS,
  maxKept: REPLAY_RESULT_MAX_KEPT,
});
