import type { EntityManager } from "@mikro-orm/postgresql";

import { AWAY_SECONDS, SEEN_STORE_SECONDS, radioSetup } from "../../config/RadioTowerConfig.js";
import { SETTING_KEY } from "../discordLink/store.js";

/**
 * What this server process knows of the Radio Tower without asking the
 * database: whether it is on, when each player's game was last heard from,
 * and how to wake the sender. The worker stores the second for players with a
 * tower (`radio_tower.seen_at`); the rest may be lost at a restart.
 */

let on = false;
let wake: (() => void) | null = null;
let onReturn: ((userid: number) => void) | null = null;
const seen = new Map<number, { at: number; stored: number }>();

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

/**
 * The player's game was heard from. In memory only: it runs on every ping.
 * Whoever was away, by the same measure as the looks, has come back.
 */
export const noteRadioSeen = (userid: number, now: number): void => {
  if (!on) return;
  const before = seen.get(userid);
  seen.set(userid, { at: now, stored: before?.stored ?? 0 });
  if (before === undefined || now - before.at >= AWAY_SECONDS) onReturn?.(userid);
};
export const radioSeenAt = (userid: number): number | null => seen.get(userid)?.at ?? null;

/**
 * The signs of a game the database should know of: one a minute while they
 * play, and the last one once they are gone (`all`: every one, the server
 * stops). Who is gone and stored is forgotten here.
 */
export const seenToStore = (now: number, all = false): Map<number, number> => {
  const due = new Map<number, number>();
  for (const [userid, { at, stored }] of seen) {
    const gone = now - at >= AWAY_SECONDS;
    if (at > stored && (all || gone || at - stored >= SEEN_STORE_SECONDS)) due.set(userid, at);
    else if (gone) seen.delete(userid);
  }
  return due;
};
export const seenStored = (some: ReadonlyMap<number, number>): void => {
  for (const [userid, stored] of some) {
    const kept = seen.get(userid);
    if (kept) seen.set(userid, { ...kept, stored });
  }
};
export const forgetRadioSeen = (): void => seen.clear();
