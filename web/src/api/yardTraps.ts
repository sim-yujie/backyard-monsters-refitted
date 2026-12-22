import { armOffer } from "@/game/yard/usedTraps";
import { actionKey, type YardActionResult, type YardStore } from "@/game/yard/YardStore";
import { post } from "./http";
import type { UpgradeCost, YardResponse } from "./types";
import { yardBody } from "./yard";

/**
 * Arming used traps (`docs/server-api.md` "Yard actions"):
 *
 *   POST /api/:apiVersion/bm/yard/traps/arm   ids (JSON array)
 *
 * All or nothing at the traps' build price. An id that is no longer used is
 * skipped and not charged.
 */

/** `report` of `traps/arm`. */
export interface ArmTrapsReport {
  armed: number[];
  cost: UpgradeCost;
  points: number;
}

/** Refusals: `notUsed`, `shortfall`, `underAttack`, `raidInProgress`. */
export const armTraps = (ids: readonly number[], baseid?: string): Promise<YardResponse<ArmTrapsReport>> =>
  post<YardResponse<ArmTrapsReport>>(
    "/api/:apiVersion/bm/yard/traps/arm",
    yardBody({ ids: JSON.stringify(ids) }, baseid),
  );

/** The queue key, for `store.isRunning`: one for every arming, so two never wait side by side. */
export const ARM_TRAPS_KEY = actionKey("arm", "traps");

/**
 * Arms through `store.run`, re-checked against the state the answer ahead of
 * it left (T4), so a second tap finds the trap armed and sends nothing.
 */
export const armTrapsAction = (
  store: YardStore,
  ids: readonly number[],
  send: typeof armTraps = armTraps,
): Promise<YardActionResult<ArmTrapsReport>> =>
  store.run({
    key: ARM_TRAPS_KEY,
    check: (reader) => {
      const offer = armOffer(reader, ids);
      if (!offer) return { reason: "notUsed", message: "Already armed.", detail: {}, local: true };
      return offer.short
        ? { reason: "shortfall", message: "Not enough resources.", detail: {}, local: true }
        : null;
    },
    send: (_api, ...yard) => send(ids, ...yard),
  });
