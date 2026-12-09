import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { frostmawDevClock } from "../../../config/FrostmawDevClock.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { logger } from "../../../utils/logger.js";
import { readScheduleDoc, type ScheduleDoc } from "./scheduleDoc.js";
import { buildGameSchedule, type GameSchedule } from "./scheduleGame.js";
import { builtInScheduleDoc, seedScheduleDoc, type LegacyRows } from "./scheduleSeed.js";

/**
 * The stored events schedule in memory (events-sched, 30 Nov 2026).
 *
 * Every base load, event claim, raid and boost reads the schedule, so it is
 * never read from the database on a player's request: this server holds the
 * doc and the game's lists built from it (`scheduleGame.ts`), reads the row
 * again every {@link REFRESH_MS} (another server's dashboard change arrives
 * within a minute) and at once after its own save. The lists are rebuilt on
 * every refresh, so their windows slide with the clock.
 *
 * Cost: one indexed one-row read a minute per server, whatever the number of
 * players; a player's request reads memory only.
 *
 * FALLBACK (owner: never "no events"): until the first read, and whenever
 * the row cannot be read or fails its checks, the game runs on the BUILT-IN
 * schedule, the code's own dates and numbers (`scheduleSeed.ts`), and the
 * dashboard refuses every save. A read that fails after a good one keeps
 * the last good doc. A missing row is not a failure: it is seeded at once
 * from the code and the old dashboard's rows (`seedScheduleIfMissing`).
 */

export const SCHEDULE_TABLE = `bym.event_schedule`;
export const REFRESH_MS = 60_000;
/**
 * A dev server on Frostmaw's fast clock (`config/FrostmawDevClock.ts`)
 * re-reads every 5 s instead, so `bun run frostmaw:dev reset` is seen at once.
 */
export const DEV_FAST_REFRESH_MS = 5_000;

/** How often this server re-reads the schedule. */
export const scheduleRefreshMs = (fastClock: boolean = frostmawDevClock().fast): number => (fastClock ? DEV_FAST_REFRESH_MS : REFRESH_MS);
/** The old dashboard's rows the first stored schedule is made from. */
export const LEGACY_KEYS = ["weekend_events", "monster_madness", "wave_events"] as const;

export type ScheduleSource = "stored" | "fallback";

interface Held {
  readonly doc: ScheduleDoc;
  readonly version: number;
  readonly source: ScheduleSource;
  readonly updatedAt: string | null;
  readonly updatedBy: number | null;
  readonly game: GameSchedule;
}

let held: Held | null = null;

const builtIn = (now: number): Held => {
  const doc = builtInScheduleDoc();
  return { doc, version: 0, source: "fallback", updatedAt: null, updatedBy: null, game: buildGameSchedule(doc, now) };
};

/** What this server holds now (the built-in schedule until the first read). */
export const heldSchedule = (now: number = getCurrentDateTime()): Held => {
  held ??= builtIn(now);
  // The lists' windows slide with the clock even if the database is away.
  if (now - held.game.builtAt >= REFRESH_MS / 1000) held = { ...held, game: buildGameSchedule(held.doc, now) };
  return held;
};

/** The game's lists (`scheduleGame.ts`) as of now. */
export const gameSchedule = (now?: number): GameSchedule => heldSchedule(now).game;

/** Puts a doc in memory: tests, scripts, and after a read or a save. */
export const holdSchedule = (
  doc: ScheduleDoc,
  options: { version?: number; source?: ScheduleSource; updatedAt?: string | null; updatedBy?: number | null; now?: number } = {}
): void => {
  const now = options.now ?? getCurrentDateTime();
  held = {
    doc,
    version: options.version ?? 0,
    source: options.source ?? "stored",
    updatedAt: options.updatedAt ?? null,
    updatedBy: options.updatedBy ?? null,
    game: buildGameSchedule(doc, now),
  };
};

/** Back to the built-in schedule (tests). */
export const resetHeldSchedule = (): void => {
  held = null;
};

const sql = (em: EntityManager): SqlEntityManager => em as SqlEntityManager;

interface ScheduleRow {
  doc: unknown;
  version: number | string;
  updated_at: Date | string | null;
  updated_by: number | null;
}

/** The old dashboard's rows in this database, by key. */
export const readLegacyRows = async (em: EntityManager): Promise<LegacyRows> => {
  const rows = await sql(em).execute<{ key: string; value: unknown }[]>(
    `SELECT key, value FROM bym.game_setting WHERE key IN (?, ?, ?)`,
    [...LEGACY_KEYS]
  );
  return Object.fromEntries(rows.map((row) => [row.key, typeof row.value === "string" ? JSON.parse(row.value) : row.value]));
};

/**
 * Stores the first schedule if there is none: made at `now` from the code and
 * this database's old dashboard rows (left as they are, for a rollback).
 * Safe on two servers at once: the second insert does nothing.
 */
export const seedScheduleIfMissing = async (em: EntityManager, now: number = getCurrentDateTime()): Promise<boolean> => {
  const [existing] = await sql(em).execute<{ n: number | string }[]>(`SELECT count(*) AS n FROM ${SCHEDULE_TABLE}`);
  if (Number(existing?.n) > 0) return false;
  const doc = seedScheduleDoc(now, await readLegacyRows(em));
  const inserted = await sql(em).execute<{ id: number }[]>(
    `INSERT INTO ${SCHEDULE_TABLE} (id, doc, version, updated_at, updated_by) VALUES (1, ?::jsonb, 1, now(), NULL)
     ON CONFLICT (id) DO NOTHING RETURNING id`,
    [JSON.stringify(doc)]
  );
  if (inserted.length > 0) {
    await sql(em).execute(
      `INSERT INTO bym.event_schedule_log (at, by_user, action, summary, doc) VALUES (now(), NULL, 'seed', ?, ?::jsonb)`,
      ["First schedule, from the code's events and the old dashboard's settings", JSON.stringify(doc)]
    );
    logger.info("Events schedule seeded from the code and the old dashboard rows");
  }
  return inserted.length > 0;
};

/** Reads the stored row into memory (seeding it first if missing). A failed read keeps what was held. */
export const loadSchedule = async (em: EntityManager, now: number = getCurrentDateTime()): Promise<Held> => {
  try {
    await seedScheduleIfMissing(em, now);
    const [row] = await sql(em).execute<ScheduleRow[]>(`SELECT doc, version, updated_at, updated_by FROM ${SCHEDULE_TABLE} WHERE id = 1`);
    if (!row) throw new Error("no schedule row");
    holdSchedule(readScheduleDoc(row.doc), {
      version: Number(row.version),
      source: "stored",
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
      updatedBy: row.updated_by ?? null,
      now,
    });
  } catch (error) {
    const current = heldSchedule(now);
    logger.error(
      `Events schedule not read (${String(error)}); ${current.source === "stored" ? "keeping the last good one" : "running on the built-in schedule"}`
    );
  }
  return heldSchedule(now);
};

let timer: ReturnType<typeof setInterval> | null = null;

/** What the refresh also does (`scheduleSave.ts`: the catalogue sync on start, the freeze of runs that started). */
export interface RefreshHooks {
  readonly onStart?: (em: EntityManager, now: number) => Promise<unknown>;
  readonly afterLoad?: (em: EntityManager, now: number) => Promise<unknown>;
}

const quietly = async (what: string, work: () => Promise<unknown>): Promise<void> => {
  try {
    await work();
  } catch (error) {
    logger.error(`Events schedule ${what} failed: ${String(error)}`);
  }
};

/** Reads the schedule now and every {@link REFRESH_MS} ({@link scheduleRefreshMs}). */
export const startScheduleRefresh = (em: () => EntityManager, hooks: RefreshHooks = {}): void => {
  void (async () => {
    await loadSchedule(em());
    if (hooks.onStart) await quietly("catalogue sync", () => hooks.onStart!(em(), getCurrentDateTime()));
    if (hooks.afterLoad) await quietly("freeze", () => hooks.afterLoad!(em(), getCurrentDateTime()));
  })();
  if (timer) return;
  timer = setInterval(() => {
    void (async () => {
      await loadSchedule(em());
      if (hooks.afterLoad) await quietly("freeze", () => hooks.afterLoad!(em(), getCurrentDateTime()));
    })();
  }, scheduleRefreshMs());
  timer.unref?.();
};
