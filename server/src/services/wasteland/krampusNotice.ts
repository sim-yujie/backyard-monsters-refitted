import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { OWNED_KRAMPUS_READY } from "../../game-data/events/wastelandNumbers.js";

/**
 * "Krampus unlocked" (patch 11.10, owner 16 Dec 2026; migration
 * `20270103_AddKrampusNotice.ts`): the main yard's load asks for the one-time
 * pop-up (`krampusnotice`) while the Ice Throne is cleared, Krampus is not
 * claimed and the player has not been shown it; the pop-up's button claims
 * him (`wasteland/krampus/claim`). Kept apart from `wastelandStore.ts`: one
 * indexed row read per own main yard load, by primary key.
 */

const sql = (em: EntityManager): SqlEntityManager => em as SqlEntityManager;

/** Whether the player's next own main yard load shows "Krampus unlocked". */
export const krampusNoticeDue = async (em: EntityManager, userid: number, ready = OWNED_KRAMPUS_READY): Promise<boolean> => {
  if (!ready) return false;
  const rows = await sql(em).execute<{ userid: number }[]>(
    `SELECT userid FROM bym.frostmaw_wasteland
      WHERE userid = ? AND throne_cleared_at IS NOT NULL AND krampus_claimed_at IS NULL AND krampus_notice_at IS NULL`,
    [userid]
  );
  return rows.length > 0;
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
