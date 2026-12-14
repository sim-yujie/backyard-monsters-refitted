import { logger } from "../../utils/logger.js";
import type { PressInput } from "./mouseCheck.js";

/**
 * Writes that reach the server without the game's note (patch 11.7, the bot
 * ban wave; owner 13 Dec 2026, security audit box 4).
 *
 * Since 11.7 the game page puts a note on EVERY write it sends
 * (`web/src/api/pointerSignal.ts`, `?pi=`): `m1`/`m0` for a mouse press,
 * `t` for a touch, and `n` when no press is fresh (a key, a timer, Repeat's
 * setup, a request the game makes by itself, a retry after a reconnect).
 * So a real action that arrives with no note at all was not sent by an 11.7
 * page: either a script talking to the server itself, or a tab still running
 * a page from before 11.7. The second must never count against anyone, so a
 * no-note action is sorted ({@link PageSorter}) by the page build it names
 * (`?pb=`, `middleware/pageBuild.ts`):
 *
 * - `unsigned`: counted for the ban wave's candidate list
 *   (`suspicious/banWave.ts`). A build known to send notes (seen with `n`),
 *   no build at all (every production page since beta 10 names its build,
 *   and a development page sends notes), or any build once the
 *   {@link OLD_PAGE_GRACE_MS} after the first note-sending page has passed.
 * - `oldpage`: an unknown build inside that grace: most likely a tab from
 *   before 11.7. Counted apart and never used for the list.
 *
 * Nothing is refused and nothing in the game changes: it is only counted
 * (`mouseCounts.ts`, column `unsigned` / `oldpage` of `bym.play_mouse`).
 */

/** What a write said: a press, `n` (the game's "no fresh press"), or `none` (no note, or one the game never sends). */
export type WriteNote = Exclude<PressInput, ""> | "n" | "none";

/** How a no-note action is counted. */
export type NoNoteKind = "unsigned" | "oldpage";

/** The note a write's `pi` value carries; anything the game never sends is `none`. */
export const writeNoteOf = (raw: unknown): WriteNote =>
  raw === "m1" || raw === "m0" || raw === "t" || raw === "n" ? raw : "none";

const DAY_MS = 86_400_000;

/**
 * How long after the first note-sending page (the 11.7 release) an unknown
 * build still counts as an old tab. The game asks an old tab to reload every
 * 5 minutes (`web/src/app/updateCheck.ts`), so after two weeks no real tab
 * from before 11.7 is left playing.
 */
export const OLD_PAGE_GRACE_MS = 14 * DAY_MS;

/** Redis: when this server first saw a write with the `n` note, unix ms (no expiry). */
export const NOTE_SINCE_KEY = "ban-wave:note-since";

/** Builds remembered at most; past this the set starts again (a release adds one or two). */
export const KNOWN_BUILDS_MAX = 256;

/** Where "since" is kept across restarts and servers. */
export interface NoteSinceStore {
  /** Stores `nowMs` if nothing is stored yet; answers what is stored. */
  claim(nowMs: number): Promise<number | null>;
  /** What is stored, or null. */
  read(): Promise<number | null>;
}

export class PageSorter {
  private readonly known = new Set<string>();
  private since: number | null = null;
  private asking: Promise<void> | null = null;

  constructor(private readonly store: NoteSinceStore | null) {}

  /** Reads "since" once (the server's start); a failure is logged and tried again on the next note. */
  load(): Promise<void> {
    if (!this.store || this.since !== null) return Promise.resolve();
    return this.ask(() => this.store!.read());
  }

  /** A write that carried the game's `n` note: its build is a note-sending page. */
  learn(build: string | null, nowMs: number): void {
    if (build && !this.known.has(build)) {
      if (this.known.size >= KNOWN_BUILDS_MAX) this.known.clear();
      this.known.add(build);
    }
    if (this.since === null && this.store) void this.ask(() => this.store!.claim(nowMs));
  }

  /** How a real action with no note from a page naming `build` is counted. */
  sort(build: string | null, nowMs: number): NoNoteKind {
    if (!build || this.known.has(build)) return "unsigned";
    if (this.since === null || nowMs < this.since + OLD_PAGE_GRACE_MS) return "oldpage";
    return "unsigned";
  }

  /** When the first note-sending page was seen, unix ms, or null. */
  get noteSince(): number | null {
    return this.since;
  }

  private ask(read: () => Promise<number | null>): Promise<void> {
    if (this.asking) return this.asking;
    const run = (async () => {
      try {
        const value = await read();
        if (value !== null && Number.isFinite(value)) this.since = value;
      } catch (err) {
        logger.warn(`Ban wave: note start not read: ${err}`);
      }
    })();
    this.asking = run;
    void run.finally(() => {
      if (this.asking === run) this.asking = null;
    });
    return run;
  }
}

const numberOr = (value: unknown): number | null => {
  const n = Number(value);
  return value !== null && value !== undefined && Number.isFinite(n) ? n : null;
};

/** The server's Redis, loaded on first use so a test never reaches it. */
const redisSinceStore: NoteSinceStore = {
  claim: async (nowMs) => {
    const { redis } = await import("../../server.js");
    await redis.send("SET", [NOTE_SINCE_KEY, String(nowMs), "NX"]);
    return numberOr(await redis.get(NOTE_SINCE_KEY));
  },
  read: async () => {
    const { redis } = await import("../../server.js");
    return numberOr(await redis.get(NOTE_SINCE_KEY));
  },
};

/** This process's sorter (`middleware/playerWatch.ts`). */
export const pageSorter = new PageSorter(redisSinceStore);
