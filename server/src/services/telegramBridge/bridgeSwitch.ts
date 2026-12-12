import type { EntityManager } from "@mikro-orm/postgresql";

import { logger } from "../../utils/logger.js";

/**
 * The chat bridge's dashboard switch (Chat page): on, global chat goes to
 * the owner's Telegram and the owner's replies come back; off, neither.
 * Kept in `bym.game_setting` under {@link SETTING_KEY} like the bot checks'
 * switches, held in memory, and read again on every chat server when one
 * changes it (the chat control channel, `chat/chatGateway.ts`). Starts on:
 * the bridge only runs at all once its Telegram settings are in place.
 */

export const SETTING_KEY = "telegram_bridge";

let on = true;
let meta: { updatedAt: string | null; updatedBy: number | null } = { updatedAt: null, updatedBy: null };

export const bridgeSwitchOn = (): boolean => on;

export const bridgeSwitchState = () => ({ on, ...meta });

/** Replaces the copy in memory (tests). */
export const setBridgeSwitch = (value: boolean): void => {
  on = value;
};

/** Reads the row into memory. A failed read keeps what was there. */
export const loadBridgeSwitch = async (em: EntityManager): Promise<boolean> => {
  try {
    const [row] = await em.execute<{ value: { on?: unknown } | null; updated_at: Date | string | null; updated_by: number | null }[]>(
      `SELECT value, updated_at, updated_by FROM bym.game_setting WHERE key = ?`,
      [SETTING_KEY]
    );
    on = typeof row?.value?.on === "boolean" ? row.value.on : true;
    meta = { updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null, updatedBy: row?.updated_by ?? null };
  } catch (error) {
    logger.warn("Telegram chat bridge switch not read, keeping the last one: {error}", { error: String(error) });
  }
  return on;
};

export const saveBridgeSwitch = async (em: EntityManager, value: boolean, by: number): Promise<boolean> => {
  await em.execute(
    `INSERT INTO bym.game_setting (key, value, updated_at, updated_by) VALUES (?, ?::jsonb, now(), ?)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [SETTING_KEY, JSON.stringify({ on: value }), by]
  );
  on = value;
  meta = { updatedAt: new Date().toISOString(), updatedBy: by };
  return on;
};
