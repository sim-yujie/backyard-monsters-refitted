import { YardRecycleSchema } from "../../schemas/YardSchemas.js";
import { fundedBuildingIds } from "../../services/onboarding/guidedStart.js";
import { guideOpen, readOnboarding } from "../../services/onboarding/state.js";
import { planRecycle } from "../../services/yard/recycle.js";
import { yardRefusedErr } from "../../services/yard/yardErrors.js";
import { defineYardAction } from "./yardAction.js";

/**
 * `POST /bm/yard/recycle` — take a building off the yard for half of what
 * its levels cost, a decoration into storage (`docs/design/yard-buildings.md`
 * §5.4). The rules are `services/yard/recycle.ts`; the wrapper credits the
 * refund under the storage cap and writes.
 */
export const yardRecycleAction = defineYardAction({
  schema: YardRecycleSchema,
  run: ({ save, body, now }) => {
    // A building the guided start paid for stays while the guide runs, as a
    // cancel does (`build.ts`): its later steps need it (the Sniper Tower for
    // the raid, the Map Room and the Flinger for the practice attack), and
    // with no Skip a player who recycled one could never finish (owner, 11 Dec 2026).
    const onboarding = readOnboarding(save);
    if (guideOpen(onboarding) && fundedBuildingIds(onboarding).includes(body.id)) {
      throw yardRefusedErr("guideBuilding", "Bob paid for this one: it stays until the guided start is over.", {
        id: body.id,
      });
    }
    return planRecycle(save, body.id, now);
  },
  // `msg_recycleoutpostbuilding` (`client/scripts/BFOUNDATION.as:2536-2540`).
  outposts: { refuse: "You cannot Recycle buildings in Outposts." },
  inferno: "allow",
});
