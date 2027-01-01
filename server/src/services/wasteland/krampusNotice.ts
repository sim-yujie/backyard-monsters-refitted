import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { OWNED_KRAMPUS_READY } from "../../game-data/events/wastelandNumbers.js";
import { everydayOn } from "./everyday/everydaySwitch.js";

/**
 * "Krampus unlocked" (patch 11.10, owner 16-17 Dec 2026; migration
 * `20270103_AddKrampusNotice.ts`): while the Ice Throne is cleared and
 * Krampus is not claimed, the main yard's load says the claim is open
 * (`krampusclaim`), and asks for the one-time pop-up (`krampusnotice`) until
 * the player has been shown it. The game claims him by itself
 * (`wasteland/krampus/claim`): when the pop-up shows, and again on a later
 * load while the claim stays open (the call failed). Since patch 14.2
 * (owner, 1 Jan 2027: "identical behavior" to Korath) the claim only settles
 * the Throne: he is unlocked (`krampusunlocked`) from the Throne's fall on,
 * and the player raises him in the Champion Cage. Kept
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
  /** The cage raises him: a Throne fell, or he was claimed in any run. */
  readonly unlocked: boolean;
}

const NONE: KrampusClaimState = { claim: false, notice: false, unlocked: false };

/**
 * Whether the claim is open, and whether the next load shows "Krampus
 * unlocked": for the event's Ice Throne, or the everyday map's while that is
 * switched on (`everyday/`). One Krampus ever: claimed on either, the other's
 * Throne opens no claim.
 */
export const krampusClaimState = async (
  em: EntityManager,
  userid: number,
  ready = OWNED_KRAMPUS_READY,
  everyday?: boolean
): Promise<KrampusClaimState> => {
  if (!ready) return NONE;
  const rows = await sql(em).execute<{ claim: boolean; notice: boolean }[]>(
    `SELECT (COALESCE(w.krampus_claimed_at, e.krampus_claimed_at) IS NULL) AS claim,
            (COALESCE(w.krampus_notice_at, e.krampus_notice_at) IS NULL) AS notice
       FROM (SELECT ?::int AS userid) p
       LEFT JOIN bym.frostmaw_wasteland w ON w.userid = p.userid
       LEFT JOIN bym.everyday_wasteland e ON e.userid = p.userid
      WHERE COALESCE(w.krampus_claimed_at, e.krampus_claimed_at) IS NOT NULL
         OR (w.throne_cleared_at IS NOT NULL OR (? AND e.throne_cleared_at IS NOT NULL))`,
    [userid, everyday ?? (await everydayOn(em))]
  );
  const row = rows[0];
  if (!row) return NONE;
  const claim = row.claim === true;
  return { claim, notice: claim && row.notice === true, unlocked: true };
};

/** Whether the cage may raise Krampus for this player now. */
export const krampusRaisable = async (em: EntityManager, userid: number): Promise<boolean> =>
  (await krampusClaimState(em, userid)).unlocked;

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
  const everyday = await sql(em).execute<{ userid: number }[]>(
    `UPDATE bym.everyday_wasteland SET krampus_notice_at = to_timestamp(?), updated_at = now()
      WHERE userid = ? AND throne_cleared_at IS NOT NULL AND krampus_notice_at IS NULL
     RETURNING userid`,
    [now, userid]
  );
  return rows.length > 0 || everyday.length > 0;
};
