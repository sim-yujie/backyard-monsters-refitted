import type { EntityManager } from "@mikro-orm/postgresql";

import { PEPE_CODES } from "../../config/ChatEmojiConfig.js";
import { logger } from "../../utils/logger.js";

/**
 * The dashboard's switch for the Pepe emojis (Chat page, beta 13). Off, a
 * Pepe code shows as its plain text and the picker has no Pepe tab. Starts
 * off, and stays off in effect while the set is empty, whatever the switch
 * says. Kept in `bym.game_setting` under {@link SETTING_KEY}; the game learns
 * it with its mail check (`/player/mailstatus`), so it asks nothing more of
 * the server. Each server reads the row again after {@link FRESH_MS}.
 */

export const SETTING_KEY = "pepe_emojis";
const FRESH_MS = 60_000;

interface PepeSwitch {
  on: boolean;
  updatedAt: string | null;
  updatedBy: number | null;
}

let kept: PepeSwitch = { on: false, updatedAt: null, updatedBy: null };
let readAt = 0;

/** Reads the row into memory. A failed read keeps what was there. */
export const loadPepeSwitch = async (em: EntityManager, now: number = Date.now()): Promise<PepeSwitch> => {
  readAt = now;
  try {
    const [row] = await em.execute<{ value: { on?: unknown } | null; updated_at: Date | string | null; updated_by: number | null }[]>(
      `SELECT value, updated_at, updated_by FROM bym.game_setting WHERE key = ?`,
      [SETTING_KEY],
    );
    kept = {
      on: row?.value?.on === true,
      updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
      updatedBy: row?.updated_by ?? null,
    };
  } catch (error) {
    logger.warn("Pepe emoji switch not read, keeping the last one: {error}", { error: String(error) });
  }
  return kept;
};

export const savePepeSwitch = async (em: EntityManager, on: boolean, by: number): Promise<PepeSwitch> => {
  await em.execute(
    `INSERT INTO bym.game_setting (key, value, updated_at, updated_by) VALUES (?, ?::jsonb, now(), ?)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [SETTING_KEY, JSON.stringify({ on }), by],
  );
  return loadPepeSwitch(em);
};

/** How many Pepe emojis there are; none until the files arrive. */
export const pepeCount = (): number => Object.keys(PEPE_CODES).length;

/** Whether players see the Pepe set now: switched on, and not empty. */
export const pepeShown = async (em: EntityManager, now: number = Date.now()): Promise<boolean> => {
  if (pepeCount() === 0) return false;
  if (now - readAt > FRESH_MS) await loadPepeSwitch(em, now);
  return kept.on;
};
