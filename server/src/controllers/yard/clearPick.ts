import z from "zod";

import { planClearPrize } from "../../services/events/clearPrize.js";
import { CLEAR_PRIZES, clearStore, type ClearPrize, type EventClearStore, type PlayerClears } from "../../services/events/eventClears.js";
import { yardRefusedErr } from "../../services/yard/yardErrors.js";
import { defineYardAction } from "./yardAction.js";

/**
 * `events/clear/pick { run, prize }`: the prize of a battle event clear the
 * player has not picked yet (beta 10, owner 30 Nov 2026;
 * `services/events/eventClears.ts`, `services/events/clearPrize.ts`).
 * `prize` is `cannon` (one more Spurtz Cannon, up to two), `upgrade` (the
 * next tier for the cannon in `slot`, standing as building `cannon`) or
 * `crystal` (one champion crystal). A yard action on
 * the main yard: the pick is recorded in `bym.event_clear` through the
 * request's transaction, under the save lock,
 * so the pick and its prize commit or roll back together, and a second tab or
 * a double tap finds the prize picked.
 *
 * Refusals: `409 cannonsFull` (two cannons won), `409 noCannon` (no such
 * cannon), `409 staleCannon` (the building named is not the one standing for
 * it now), `409 cannonTop` (it is Black), then `409 noClear` (no such clear,
 * or its prize was picked already).
 *
 * The report says what the prize came to, the yard's `rewards` after it (the
 * page keeps them in its save; a yard answer does not carry them), and the
 * clears still waiting.
 */

export const ClearPickSchema = z.object({
  run: z.string().min(1).max(64),
  prize: z.enum(CLEAR_PRIZES),
  /** An upgrade's cannon: its slot (0 or 1, in the order won)... */
  slot: z.coerce.number().int().min(0).max(1).optional(),
  /** ...and the building the page showed for it; absent for one not built yet. */
  cannon: z.coerce.number().int().min(0).optional(),
});

export interface ClearPickReport {
  run: string;
  event: string;
  prize: ClearPrize;
  /** The cannons won now, as tiers (1 plain, 2 Gold, 3 Black). */
  cannons: readonly number[];
  /** The building type the prize concerns: the new cannon's, or the raised one's new type. */
  cannon: number | null;
  /** Ids of the cannons in the yard that changed tier in place. */
  upgraded: readonly string[];
  /** Crystals held now. */
  crystals: number;
  rewards: Record<string, unknown>;
  /** The player's clears after the pick: the prizes still waiting. */
  clears: PlayerClears;
}

/** The action over `store` (tests); the database's store otherwise. */
export const clearPickAction = (fixed?: EventClearStore) =>
  defineYardAction({
    schema: ClearPickSchema,
    run: async ({ save, user, body, now, em }) => {
      const store = fixed ?? clearStore();
      // Worked out first: a refused cannon must not use up the clear.
      const plan = planClearPrize(save, body.prize, { slot: body.slot, cannon: body.cannon });
      const clear = await store.pick(em, user.userid, body.run, body.prize, now);
      if (!clear) {
        throw yardRefusedErr("noClear", "That prize has been picked already.", { run: body.run });
      }
      const clears = await store.read(em, user.userid);
      const report: ClearPickReport = {
        run: clear.run,
        event: clear.event,
        prize: plan.prize,
        cannons: plan.cannons,
        cannon: plan.cannon,
        upgraded: plan.upgraded,
        crystals: plan.crystals,
        rewards: plan.rewards,
        clears,
      };
      return {
        report,
        slices: { rewards: plan.rewards, ...(plan.buildingdata && { buildingdata: plan.buildingdata }) },
      };
    },
  });
