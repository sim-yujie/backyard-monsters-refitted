import type { EntityManager } from "@mikro-orm/postgresql";

import { AWAY_SECONDS, radioSetup } from "../../config/RadioTowerConfig.js";
import { SETTING_KEY } from "../discordLink/store.js";

/**
 * What this server process knows of the Radio Tower without asking the
 * database: whether it is on, when each player's game was last heard from,
 * and how to wake the sender. All of it may be lost at a restart.
 */

let on = false;
let wake: (() => void) | null = null;
let onReturn: ((userid: number) => void) | null = null;
const seen = new Map<number, number>();

/** On, as last read (every half minute at most). While off, nothing is noted. */
export const radioOn = (): boolean => on;
export const setRadioOn = (value: boolean): void => {
  on = value;
};

/** Reads whether players may have it: the flag and the keys here, the dashboard's "Connect Discord" switch in the database. */
export const readRadioOn = async (em: EntityManager, setup = radioSetup()): Promise<boolean> => {
  if (!setup) return false;
  const [row] = await em.execute<{ on: boolean | null }[]>(`SELECT value->>'on' = 'true' AS "on" FROM bym.game_setting WHERE key = ?`, [SETTING_KEY]);
  return row?.on === true;
};

export const setRadioHooks = (hooks: { wake: () => void; onReturn: (userid: number) => void } | null): void => {
  wake = hooks?.wake ?? null;
  onReturn = hooks?.onReturn ?? null;
};
/** Something new waits. */
export const wakeRadio = (): void => wake?.();

const SWEEP_SECONDS = 5 * 60;
const KEEP_SECONDS = 2 * 60 * 60;
let sweptAt = 0;

/**
 * The player's game was heard from. In memory only: it runs on every ping.
 * Whoever was away, by the same measure as the looks, has come back.
 */
export const noteRadioSeen = (userid: number, now: number): void => {
  if (!on) return;
  const before = seen.get(userid);
  seen.set(userid, now);
  if (before === undefined || now - before >= AWAY_SECONDS) onReturn?.(userid);
  if (now - sweptAt < SWEEP_SECONDS) return;
  sweptAt = now;
  for (const [id, at] of seen) if (now - at > KEEP_SECONDS) seen.delete(id);
};
export const radioSeenAt = (userid: number): number | null => seen.get(userid) ?? null;
export const forgetRadioSeen = (): void => seen.clear();
