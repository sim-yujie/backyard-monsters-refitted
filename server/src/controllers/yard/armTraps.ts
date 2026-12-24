import { YardArmTrapsSchema } from "../../schemas/YardSchemas.js";
import { planArmTraps } from "../../services/yard/armTraps.js";
import { defineYardAction } from "./yardAction.js";

/**
 * `POST /bm/yard/traps/arm` — arm used traps again, charged at their build
 * price. The rules are `services/yard/armTraps.ts`.
 */
export const yardArmTrapsAction = defineYardAction({
  schema: YardArmTrapsSchema,
  run: ({ save, body }) => planArmTraps(save, body),
  outposts: "allow",
  inferno: "allow",
});
