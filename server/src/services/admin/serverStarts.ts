import type { EntityManager } from "@mikro-orm/postgresql";
import { logger } from "../../utils/logger.js";

/**
 * When the game server started (`bym.server_start`, migration
 * `20270106_CreateServerStart`): one row per boot, plus every release before
 * the table existed. The dashboard's Flagged list reads them to mark entries
 * that came soon after an update (`flaggedPlayers.ts`, owner 17 Dec 2026).
 */

/** Writes this boot's row. Never throws: a missing row only leaves entries unmarked. */
export const recordServerStart = async (em: EntityManager, at: Date = new Date()): Promise<void> => {
  try {
    await em.execute(`INSERT INTO bym.server_start (started_at) VALUES (?)`, [at.toISOString()]);
  } catch (err) {
    logger.warn("Could not record the server start: {error}", { error: err });
  }
};

/** Every start as epoch milliseconds, oldest first; empty when the table cannot be read. */
export const serverStarts = async (em: EntityManager): Promise<number[]> => {
  try {
    const rows = await em.execute<{ started_at: Date | string }[]>(
      `SELECT started_at FROM bym.server_start ORDER BY started_at`,
    );
    return rows.map((row) => new Date(row.started_at).getTime()).filter((ms) => Number.isFinite(ms));
  } catch (err) {
    logger.warn("Could not read the server starts: {error}", { error: err });
    return [];
  }
};
