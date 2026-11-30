import { actionKey, type YardActionResult, type YardStore } from "@/game/yard/YardStore";
import { post } from "./http";
import type { YardResponse } from "./types";

/**
 * Battle event clears and their prize (beta 10, owner 30 Nov 2026; server
 * `services/events/eventClears.ts`, `controllers/yard/clearPick.ts`):
 *
 *   GET  /api/:apiVersion/bm/events                 … `clears`, the player's clears
 *   POST /api/:apiVersion/bm/yard/events/clear/pick { run, prize }
 *
 * Each clear of Brukkarg War (5th yard), Wild Monster Invasion 1 or 2 (wave
 * 30) or Monster Madness (100M points) pays ONE prize the player picks: a
 * Spurtz Cannon (up to two), a cannon's next tier, or a champion crystal. It
 * waits until picked.
 */

/** A Spurtz Cannon (up to two), a cannon's next tier, or one champion crystal. */
export type ClearPrize = "cannon" | "upgrade" | "crystal";

/** One cleared run. */
export interface EventClearView {
  readonly run: string;
  /** `brukwar`, `wmi1`, `wmi2`, `monster-madness`. */
  readonly event: string;
  readonly clearedAt: number;
  readonly pick: ClearPrize | null;
}

/** The player's clears: how many in all, and those whose prize waits, oldest first. */
export interface PlayerClears {
  readonly total: number;
  readonly waiting: readonly EventClearView[];
}

export const NO_CLEARS: PlayerClears = { total: 0, waiting: [] };

export interface ClearPickReport {
  readonly run: string;
  readonly event: string;
  readonly prize: ClearPrize;
  /** The cannons won now, as tiers (1 plain, 2 Gold, 3 Black). */
  readonly cannons: readonly number[];
  /** The building type the prize concerns: the new cannon's, or the raised one's new type. */
  readonly cannon: number | null;
  /** Ids of the cannons in the yard that changed tier in place. */
  readonly upgraded: readonly string[];
  /** Crystals held now. */
  readonly crystals: number;
  /** The yard's `rewards` after it (no yard answer carries them). */
  readonly rewards: Record<string, unknown>;
  readonly clears: PlayerClears;
}

/**
 * Refusals: 409 `cannonsFull` (two won), `noCannon`, `staleCannon` (the yard
 * changed since the page drew it), `cannonTop` (Black), `noClear` (picked already).
 */
/** Which cannon an upgrade is for: its slot (0 or 1, in the order won) and the building standing for it, if built. */
export interface UpgradeTarget {
  readonly slot: number;
  readonly cannon?: number;
}

export const pickClearPrize = (run: string, prize: ClearPrize, target?: UpgradeTarget): Promise<YardResponse<ClearPickReport>> =>
  post<YardResponse<ClearPickReport>>("/api/:apiVersion/bm/yard/events/clear/pick", { run, prize, ...target });

/** The pick's key in the store's queue: one pick of a clear at a time. */
export const clearPickKey = (run: string): string => actionKey("events", `clear-${run}`);

/**
 * The pick through the store's one-at-a-time queue, which merges the new
 * buildings; the yard's `rewards` (the tier, the crystals) are merged here.
 */
export const pickClearPrizeIn = async (
  store: Pick<YardStore, "run" | "mergeWrite">,
  run: string,
  prize: ClearPrize,
  target?: UpgradeTarget,
  send: typeof pickClearPrize = pickClearPrize,
): Promise<YardActionResult<ClearPickReport>> => {
  const result = await store.run({ key: clearPickKey(run), send: () => send(run, prize, target) });
  if (result.ok) store.mergeWrite({ rewards: result.report.rewards });
  return result;
};
