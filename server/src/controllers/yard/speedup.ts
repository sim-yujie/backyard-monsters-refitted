import { FREE_SPEEDUP_KEYS, type FreeSpeedupItem } from "../../game-data/events/eventRewards.js";
import { YardSpeedupSchema } from "../../schemas/YardSchemas.js";
import { builtEvents } from "../../services/achievements/record.js";
import { boardPointsOf } from "../../services/maproom/v2/outpostEarned.js";
import { freeSpeedupsHeld } from "../../services/yard/freeSpeedups.js";
import { planSpeedup } from "../../services/yard/speedup.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { defineYardAction } from "./yardAction.js";

export { freeSpeedupsHeld };

/**
 * `POST /bm/yard/speedup` — `SP1`..`SP4` on a building's build or upgrade
 * countdown, or `SP1` on a repair with five minutes or less left (#279) (`docs/design/yard-buildings.md` §3.2). The rules and the price
 * are `planSpeedup`'s; the wrapper refuses a Shiny-locked account and a short
 * balance before anything is written. A build it finishes counts for the
 * achievements as a countdown running out would (a Starter Kit's Blocks,
 * issue #204).
 *
 * A free `SP2` or `SP3` the account keeps (an event or quest reward, the
 * main yard's `storedata.FREESP2.q` / `FREESP3.q`) is spent before any Shiny:
 * the speed-up costs nothing and the count goes down by one (`report.free`,
 * `report.freeLeft`). A held one may also finish a job with less time left
 * than it takes off (patch 6.3); the rest of it is lost (`report.unused`).
 *
 * The free ones are the account's, so a job on an outpost or in the Inferno
 * spends them from the main row too (owner, 9 Dec 2026;
 * `services/yard/freeSpeedups.ts`): the count is read from `main` and the
 * new one written back to it (`mainStoredata`). The wrapper locks the main row
 * before the yard's, so two requests from any yards of one player run one
 * after the other and a free one is never spent twice.
 */
export const yardSpeedupAction = defineYardAction({
  schema: YardSpeedupSchema,
  run: ({ save, main, body, now }) => {
    // Where the account's free speed-ups are kept: the main row (`save` itself
    // on the main yard; tests that call `run` directly may leave `main` out).
    const store = main ?? save;
    const heldBefore = freeSpeedupsHeld(store.storedata, body.item);
    const plan = planSpeedup(save, body.id, body.item, now, heldBefore > 0);
    const held = plan.shiny > 0 ? heldBefore : 0;
    const key = held > 0 ? FREE_SPEEDUP_KEYS[body.item as FreeSpeedupItem] : null;
    const spent: JsonObject | null = key
      ? { ...(store.storedata ?? {}), [key]: { ...((store.storedata?.[key] as JsonObject | undefined) ?? {}), q: held - 1 } }
      : null;
    const onMain = store === save;
    return {
      report: key ? { ...plan.report, credits: 0, free: true, freeLeft: held - 1 } : plan.report,
      slices: {
        buildingdata: plan.buildingdata,
        ...(plan.buildinghealthdata && { buildinghealthdata: plan.buildinghealthdata }),
        ...(spent && onMain && { storedata: spent }),
      },
      ...(spent && !onMain && { mainStoredata: spent }),
      shiny: key ? 0 : plan.shiny,
      points: plan.points,
      boardPoints: plan.report.finished ? boardPointsOf(plan.report.finished.t, plan.points) : 0,
      achievementEvents: builtEvents(plan.report.finished ? [plan.report.finished] : []),
    };
  },
  outposts: "allow",
  inferno: "allow",
});
