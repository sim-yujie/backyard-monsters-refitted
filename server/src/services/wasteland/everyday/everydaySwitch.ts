import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { logger } from "../../../utils/logger.js";

/**
 * The owner's one switch for the everyday Frozen Wasteland (dashboard, Events
 * page; `docs/design/everyday-wasteland.md`). Off, which is how it starts,
 * nothing of it shows, starts or can be called; every player's progress is
 * kept. Kept in `bym.game_setting` under {@link SETTING_KEY}, as the Pepe
 * emojis' switch is; each server reads the row again after {@link FRESH_MS}.
 */

export const SETTING_KEY = "everyday_wasteland";
export const FRESH_MS = 60_000;

export interface EverydaySwitch {
  readonly on: boolean;
  readonly updatedAt: string | null;
  readonly updatedBy: number | null;
}

let kept: EverydaySwitch = { on: false, updatedAt: null, updatedBy: null };
let readAt = 0;

const sql = (em: EntityManager): SqlEntityManager => em as SqlEntityManager;

/** Reads the row into memory. A failed read keeps what was there. */
export const loadEverydaySwitch = async (em: EntityManager, now: number = Date.now()): Promise<EverydaySwitch> => {
  readAt = now;
  try {
    const [row] = await sql(em).execute<{ value: { on?: unknown } | null; updated_at: Date | string | null; updated_by: number | null }[]>(
      `SELECT value, updated_at, updated_by FROM bym.game_setting WHERE key = ?`,
      [SETTING_KEY]
    );
    kept = {
      on: row?.value?.on === true,
      updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
      updatedBy: row?.updated_by ?? null,
    };
  } catch (error) {
    logger.warn("Everyday Frozen Wasteland switch not read, keeping the last one: {error}", { error: String(error) });
  }
  return kept;
};

export const saveEverydaySwitch = async (em: EntityManager, on: boolean, by: number): Promise<EverydaySwitch> => {
  await sql(em).execute(
    `INSERT INTO bym.game_setting (key, value, updated_at, updated_by) VALUES (?, ?::jsonb, now(), ?)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [SETTING_KEY, JSON.stringify({ on }), by]
  );
  return loadEverydaySwitch(em);
};

/** Whether the everyday Frozen Wasteland is switched on. */
export const everydayOn = async (em: EntityManager, now: number = Date.now()): Promise<boolean> => {
  if (now - readAt > FRESH_MS) await loadEverydaySwitch(em, now);
  return kept.on;
};

/** Replaces the copy in memory (tests). */
export const setEverydaySwitchForTest = (on: boolean): void => {
  kept = { ...kept, on };
  readAt = Date.now();
};
