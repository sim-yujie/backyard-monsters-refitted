import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import type { Save } from "../../database/models/save.model.js";
import { playerLevelOf } from "../base/calculateBaseLevel.js";
import { guideHolds } from "../onboarding/state.js";

/**
 * The login tip's memory (beta 13, owner 22 Dec 2026): now and then, after
 * login, a small window suggests one useful thing ("Your Locker is idle!
 * Unlock Crabatron?"). The web client picks the tip from the yard it has
 * (`web/src/game/loginPrompt/`); the server says which kinds may show, by its
 * own clock, and remembers when one was on the screen, so a phone and a PC
 * share it.
 *
 * - **Every login** (owner, 24 Dec 2026), until the player ticks "Don't remind
 *   me again today" in the window: then none for {@link QUIET_S}. That is 24
 *   hours, not a UTC day: midnight UTC falls in the evening in America and at
 *   breakfast in Asia.
 * - **Not again within {@link TIP_EVERY_S}**, so loading the page again is not
 *   a new login.
 * - **They take turns:** the kinds go out with the one shown longest ago
 *   first, and the client takes the first the yard still has something for.
 * - **Who:** level {@link TIP_MIN_LEVEL} and up, with the guided start over.
 *
 * The steps:
 *
 * 1. The own main yard's load carries `logintip`, the kinds that may show
 *    ({@link loginTipKinds}): worked out from the row the load already holds,
 *    no query. Left out when none may.
 * 2. Right before it opens the window the client claims it ({@link claimLoginTip}):
 *    the same check on a fresh read, and a short Redis lease so that of two
 *    devices logging in at once only one shows it. Nothing is saved.
 * 3. Once it has been drawn the client says so ({@link markLoginTipShown}): the
 *    one write, a single conditional UPDATE. A claim whose window never came
 *    (the tab closed, a raid came first) runs out and costs the player nothing.
 * 4. Closed with the box ticked, the client says that too ({@link quietLoginTips}).
 */

export const TIP_KINDS = ["locker", "academy", "lab", "hatchery", "upgrade"] as const;
export type TipKind = (typeof TIP_KINDS)[number];

/** At most one tip in this long. */
export const TIP_EVERY_S = 30 * 60;
/** "Don't remind me again today" lasts this long. */
export const QUIET_S = 24 * 60 * 60;
/** Players below this level get none. */
export const TIP_MIN_LEVEL = 10;
/** How long a claim keeps the other devices out: the window's one drawing and its answer, with room to spare. */
export const CLAIM_S = 60;

/** The save's `logintip` column: unix seconds. */
export interface LoginTipRecord {
  /** When a tip was last on the screen. */
  last: number | null;
  /** When each kind was. */
  kinds: Partial<Record<TipKind, number>>;
  /** When the player last asked for no more that day. */
  quiet: number | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const seconds = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;

/** The column read leniently: anything unreadable counts as never shown. */
export const readLoginTip = (raw: unknown): LoginTipRecord => {
  if (!isRecord(raw)) return { last: null, kinds: {}, quiet: null };
  const kinds: LoginTipRecord["kinds"] = {};
  if (isRecord(raw.kinds)) {
    for (const kind of TIP_KINDS) {
      const at = seconds(raw.kinds[kind]);
      if (at !== null) kinds[kind] = at;
    }
  }
  return { last: seconds(raw.last), kinds, quiet: seconds(raw.quiet) };
};

/**
 * The kinds that may show at `now`, the one shown longest ago first (never
 * shown before all, then {@link TIP_KINDS} order); none right after the last
 * tip or while the player wants none.
 */
export const restedKinds = (record: LoginTipRecord, now: number): TipKind[] => {
  const rested = (at: number | null, every: number): boolean => at === null || now - at >= every;
  if (!rested(record.last, TIP_EVERY_S) || !rested(record.quiet, QUIET_S)) return [];
  return [...TIP_KINDS].sort((a, b) => (record.kinds[a] ?? -1) - (record.kinds[b] ?? -1));
};

/** What the rule reads of a main save. */
export type LoginTipSave = Pick<Save, "points" | "basevalue" | "onboarding" | "logintip">;

/** The kinds of tip the player may be shown at `now`: none below level 10 or in the guided start. */
export const loginTipKinds = (main: LoginTipSave, now: number): TipKind[] =>
  playerLevelOf(main) < TIP_MIN_LEVEL || guideHolds(main) ? [] : restedKinds(readLoginTip(main.logintip), now);

/** The part of Redis a claim uses. */
export interface LeaseStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ex: "EX", ttl: string, nx: "NX"): Promise<string | null>;
}

export const loginTipLeaseKey = (userid: number): string => `login-tip:${userid}`;

/**
 * Takes the player's lease for the page `page` (its own random name), so no
 * other device opens a tip in the next {@link CLAIM_S}. The page that holds it
 * may ask again: its window had to wait for something else.
 */
const takeLease = async (store: LeaseStore, userid: number, page: string): Promise<boolean> => {
  const key = loginTipLeaseKey(userid);
  if ((await store.set(key, page, "EX", String(CLAIM_S), "NX")) === "OK") return true;
  return (await store.get(key)) === page;
};

/**
 * The page is about to open a tip: the kinds it may show, none when another
 * device has the lease or has shown one since this page's yard loaded.
 *
 * The lease comes before the check: whoever gets it after another device's
 * ran out sees what that device wrote.
 *
 * @param readMain - A fresh read of the player's main save.
 */
export const claimLoginTip = async (
  store: LeaseStore,
  readMain: () => Promise<LoginTipSave | null>,
  userid: number,
  page: string,
  now: number
): Promise<TipKind[]> => {
  if (!(await takeLease(store, userid, page))) return [];
  const main = await readMain();
  return main ? loginTipKinds(main, now) : [];
};

/**
 * A tip of `kind` is on the player's screen: remembers it, unless one was
 * remembered within {@link TIP_EVERY_S} already (a repeated call, or a second device).
 * One statement on the player's main row, touching no other column.
 *
 * @returns Whether this call wrote it.
 */
export const markLoginTipShown = async (
  em: EntityManager,
  userid: number,
  kind: TipKind,
  now: number
): Promise<boolean> => {
  const rows = await (em as SqlEntityManager).execute<{ basesaveid: number }[]>(
    `UPDATE bym.save
        SET logintip = COALESCE(logintip, '{}'::jsonb) || jsonb_build_object(
              'last', ?::bigint,
              'kinds', COALESCE(logintip->'kinds', '{}'::jsonb) || jsonb_build_object(?::text, ?::bigint))
      WHERE basesaveid = (SELECT save_basesaveid FROM bym."user" WHERE userid = ?)
        AND type = 'main'
        AND COALESCE((logintip->>'last')::bigint, 0) <= ?
     RETURNING basesaveid`,
    [now, kind, now, userid, now - TIP_EVERY_S]
  );
  return rows.length > 0;
};

/**
 * The player ticked "Don't remind me again today": no tip for {@link QUIET_S}
 * from `now`, on any device. One statement, touching no other column.
 */
export const quietLoginTips = async (em: EntityManager, userid: number, now: number): Promise<void> => {
  await (em as SqlEntityManager).execute(
    `UPDATE bym.save
        SET logintip = COALESCE(logintip, '{}'::jsonb) || jsonb_build_object('quiet', ?::bigint)
      WHERE basesaveid = (SELECT save_basesaveid FROM bym."user" WHERE userid = ?)
        AND type = 'main'`,
    [now, userid]
  );
};
