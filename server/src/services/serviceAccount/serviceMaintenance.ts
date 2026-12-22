import type { EntityManager } from "@mikro-orm/postgresql";

import {
  applyMaintenanceChange,
  loadMaintenance,
  MAINTENANCE_OFF,
  saveMaintenance,
  type MaintenanceChange,
  type MaintenanceState,
} from "../admin/maintenance.js";
import { logAction, readAccount, SERVICE_ACCOUNT_ID } from "./account.js";

/**
 * The game's one maintenance switch (`services/admin/maintenance.ts`), turned
 * with the limited key, only on the owner's order.
 *
 * - **On** needs the service account not to be switched off. It works on
 *   suggest only too: that setting is about bug reports, and a release is
 *   the owner's own order.
 * - **Off** works whatever the switch says, so switching the account off
 *   during a release cannot leave the game closed.
 * - Either only touches maintenance the account itself turned on (told by its
 *   start time). Maintenance the owner started is the owner's to change.
 *
 * The owner's own switch on Server health does not come through here and
 * always works.
 */

export type MaintenanceResult =
  | { readonly ok: true; readonly state: MaintenanceState; readonly summary: string }
  | { readonly ok: false; readonly reason: "switchedOff" | "ownerMaintenance" };

export const changeServiceMaintenance = (em: EntityManager, change: MaintenanceChange, now: number): Promise<MaintenanceResult> =>
  em.transactional(async (tx): Promise<MaintenanceResult> => {
    const account = await readAccount(tx, "UPDATE");
    if (change.action === "on" && account.mode === "off") return { ok: false, reason: "switchedOff" };
    const current = await loadMaintenance(tx);
    if (current.on && current.startedAt !== account.maintenanceStartedAt) return { ok: false, reason: "ownerMaintenance" };
    if (!current.on && change.action === "off") return { ok: true, state: MAINTENANCE_OFF, summary: "Maintenance was already off." };

    const next = applyMaintenanceChange(current, change, now);
    const summary =
      change.action === "off"
        ? "Turned maintenance off."
        : current.on
          ? "Changed the maintenance message or back-at time."
          : `Turned maintenance on, with a ${change.minutes}-minute countdown.`;
    await tx.execute(`UPDATE bym.service_account SET maintenance_started_at = ?`, [next.on ? next.startedAt : null]);
    await logAction(tx, { actor: "key", action: `maintenance-${change.action}`, summary, now });
    await saveMaintenance(tx, next, SERVICE_ACCOUNT_ID);
    return { ok: true, state: next, summary };
  });
