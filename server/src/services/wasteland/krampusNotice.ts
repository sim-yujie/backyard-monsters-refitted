import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { OWNED_KRAMPUS_READY } from "../../game-data/events/wastelandNumbers.js";

/**
 * "Krampus unlocked" (patch 11.10, owner 16-17 Dec 2026; migration
 * `20270103_AddKrampusNotice.ts`): while the Ice Throne is cleared and
 * Krampus is not claimed, the main yard's load says the claim is open
 * (`krampusclaim`), and asks for the one-time pop-up (`krampusnotice`) until
 * the player has been shown it. The game claims him by itself
 * (`wasteland/krampus/claim`): when the pop-up shows, and again on a later
 * load while the claim stays open (no room yet, or the call failed). Kept
 * apart from `wastelandStore.ts`: one indexed row read per own main yard
 * load, by primary key.
 */

const sql = (em: EntityManager): SqlEntityManager => em as SqlEntityManager;

/** What the player's next own main yard load says about Krampus. */
export interface KrampusClaimState {
  /** The Throne fell and Krampus is not claimed: the game claims him. */
  readonly claim: boolean;
  /** ...and the player has not been shown "Krampus unlocked" yet. */
  readonly notice: boolean;
}

const NONE: KrampusClaimState = { claim: false, notice: false };

/** Whether the claim is open, and whether the next load shows "Krampus unlocked". */
export const krampusClaimState = async (
  em: EntityManager,
  userid: number,
  ready = OWNED_KRAMPUS_READY
): Promise<KrampusClaimState> => {
  if (!ready) return NONE;
  const rows = await sql(em).execute<{ notice: boolean }[]>(
    `SELECT (krampus_notice_at IS NULL) AS notice FROM bym.frostmaw_wasteland
      WHERE userid = ? AND throne_cleared_at IS NOT NULL AND krampus_claimed_at IS NULL`,
    [userid]
  );
  const row = rows[0];
  return row ? { claim: true, notice: row.notice === true } : NONE;
};

/**
 * Notes that the player was shown "Krampus unlocked", so it does not come
 * back on any device. Nothing changes once shown or with nothing to show.
 *
 * @param now - Unix seconds.
 * @returns Whether this call marked it.
 */
export const markKrampusNoticeSeen = async (em: EntityManager, userid: number, now: number): Promise<boolean> => {
  const rows = await sql(em).execute<{ userid: number }[]>(
    `UPDATE bym.frostmaw_wasteland SET krampus_notice_at = to_timestamp(?), updated_at = now()
      WHERE userid = ? AND throne_cleared_at IS NOT NULL AND krampus_notice_at IS NULL
     RETURNING userid`,
    [now, userid]
  );
  return rows.length > 0;
};
