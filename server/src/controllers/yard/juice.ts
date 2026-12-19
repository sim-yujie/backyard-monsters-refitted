import { isInfernoMonster } from "../../game-data/monsterCatalogue.js";
import { YardJuiceSchema } from "../../schemas/YardSchemas.js";
import { countJuiced } from "../../services/goals/counters.js";
import { planJuice } from "../../services/yard/juice.js";
import { infernoAcademyOf } from "../../services/inferno/surfaceLevels.js";
import { yardKindOf } from "../../services/yardplanner/costs.js";
import { withWaitingHoused } from "./housingFreed.js";
import { defineYardAction } from "./yardAction.js";

/**
 * The Monster Juicer's route (`docs/design/yard-buildings.md` §7.3, issue
 * #122). The rule and the rate are `services/yard/juice.ts`; the wrapper
 * clamps the goo to the cap and writes once. Juicing from a bunker is
 * `bunker/remove`. It works on the Inferno yard too, for the Inferno roster
 * paid in Magma (`docs/design/inferno.md` WP 2.3). An Inferno monster juiced
 * on the main yard or an outpost pays at its Inferno Academy level (beta 12),
 * so the player's Inferno yard's Academy is read only for such a juice.
 *
 * On an outpost (desk outpost-juice1, 15 Dec 2026) the Magma goes into the
 * player's Inferno purse on the main row: the plan is handed the main row's
 * `iresources`, and the purse it leaves is written back as `mainIresources`,
 * in the same transaction as the outpost's housing, so a refused or failed
 * juice credits nothing and a retry finds the monsters already gone.
 */

/** `POST /bm/yard/juice` — juice housed monsters for goo (capped). */
export const yardJuiceAction = defineYardAction({
  schema: YardJuiceSchema,
  run: async ({ save, body, now, em, main }) => {
    const kind = yardKindOf(save);
    const infernoToo = kind !== "inferno" && Object.keys(body.monsters).some(isInfernoMonster);
    // The player's main row: `save` itself on the main yard.
    const owner = main ?? save;
    const yard = infernoToo
      ? {
          ...save,
          infernoAcademy: await infernoAcademyOf(owner, em),
          ...(kind === "outpost" && { iresources: owner.iresources ?? null }),
        }
      : save;
    // Room freed in housing: a hatchery waiting for it houses its monster now (bug report 88).
    const juiced = planJuice(yard, body.monsters);
    const { iresources, ...outpostSlices } = juiced.slices;
    const paid =
      kind === "outpost" && iresources
        ? { ...juiced, slices: outpostSlices, mainIresources: iresources }
        : juiced;
    const plan = withWaitingHoused(save, paid, now);
    // Goals BL1-BL4 count every surface monster juiced (#227); on an outpost it lands on
    // the main row. Inferno monsters are left out: the goals are the surface tutorial's.
    const surface = Object.entries(plan.report.juiced).reduce(
      (sum, [id, count]) => (isInfernoMonster(id) ? sum : sum + count),
      0
    );
    const onboarding = countJuiced(save, surface);
    // Daily quests count the same surface monsters.
    const questEvents = { ...plan.questEvents, juice: surface };
    return onboarding ? { ...plan, slices: { ...plan.slices, onboarding }, questEvents } : { ...plan, questEvents };
  },
  outposts: "allow",
  inferno: "allow",
});
