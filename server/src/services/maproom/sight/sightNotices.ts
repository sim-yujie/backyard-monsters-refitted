import type pg from "pg";

import { listenForNotices, type PgNotices } from "../../../utils/pgNotices.js";
import { forgetAllAllianceSights, noteMemberChanged, noteMembershipChanged } from "./allianceSight.js";

/**
 * Hears the database's notices of Map Room 2 sight changes (server lag fix,
 * 15 Dec 2026) and turns each into the mark a write path would have made
 * (`allianceSight.ts`): the safety net behind the explicit marks, so a write
 * that announces nothing (a forgotten path, `nativeUpdate`, hand-run SQL)
 * still reaches the alliance's union the moment it commits.
 *
 * The triggers and their notices: migration `20261226_AddSightNotices`.
 * Listens on a connection of its own (`utils/pgNotices.ts`). Notices sent
 * while it is not connected are lost, so every (re)connect has every alliance
 * read whole at its next look (`forgetAllAllianceSights`); until then the
 * explicit marks still apply.
 */

/** The channel the triggers notify on. */
export const SIGHT_CHANNEL = "bym_sight";

/**
 * One notice, as the triggers send it: `y:<alliance>:<userid>:<baseid>` (that
 * member's sight, and that yard's Flinger) or `m:<alliance>` (the member
 * list). Anything else is ignored.
 */
export const applySightNotice = (payload: string): void => {
  const [kind, alliance, userid, ...rest] = payload.split(":");
  const allianceId = Number(alliance);
  if (!Number.isSafeInteger(allianceId) || allianceId <= 0) return;
  if (kind === "m") {
    noteMembershipChanged(allianceId);
    return;
  }
  const member = Number(userid);
  if (kind !== "y" || !Number.isSafeInteger(member)) return;
  const baseid = rest.join(":");
  noteMemberChanged(allianceId, member, baseid ? { yards: [baseid] } : "all");
};

/** The listener, for stopping it. */
export type SightNotices = PgNotices;

/**
 * Starts listening (see the file comment). Never throws: a database that
 * cannot be reached is tried again, and the explicit marks work meanwhile.
 *
 * @param config - The connection, the same database the ORM uses.
 * @param onListening - Called after each (re)connect's `LISTEN` (tests).
 */
export const startSightNotices = (config: pg.ClientConfig, onListening?: () => void): SightNotices =>
  listenForNotices({
    config,
    channel: SIGHT_CHANNEL,
    name: "Sight notices",
    onNotice: applySightNotice,
    onListening: () => {
      // Anything sent before LISTEN was missed: every alliance is read whole at its next look.
      forgetAllAllianceSights();
      onListening?.();
    },
  });
