import z from "zod";
import type { AttackData } from "./AttackSchema.js";
import { optionalJsonField } from "./jsonField.js";

export const BaseLoadSchema = z.object({
  /**
   * The baseMode type to load.
   * @type {string}
   */
  type: z.string(),

  /**
   * The user ID of the user making the request.
   * @type {string}
   */
  userid: z.string(),

  /**
   * The base ID of the base to load.
   * @type {string}
   */
  baseid: z.string(),

  /**
   * The map room version the client is currently in (1, 2, or 3).
   * @type {number | undefined}
   */
  mapversion: z.coerce
    .number()
    .transform((version) => (Number.isNaN(version) ? undefined : version))
    .optional(),

  /**
   * The attack payload, transformed from a JSON string to an AttackPayload object.
   * @type {AttackData | undefined}
   */
  attackData: optionalJsonField<AttackData>("attackData"),

  /**
   * Which screen opened the own yard: the yard itself, or a map finding its
   * home cell (patch 7.12). Logged with Moloch's emergence only; anything
   * else is dropped, never refused.
   */
  screen: z.enum(["yard", "map"]).optional().catch(undefined),

  /**
   * Smart moving (beta 9, `services/base/autoAttack/smartMove.ts`): on a
   * `wmattack`, the `movesKey` of the moves the player agreed to ("Move &
   * attack"). Only compared with the server's own plan, never moved from.
   */
  smartmoves: z.string().min(1).max(4_000).optional(),

  /**
   * The player's shielded outposts in reach (owner, 15 Dec 2026, desk card
   * pvp-war1, `services/maproom/v2/shieldedYards.ts`): `keep` leaves them out
   * of the attack's roster, so none loses its shield; `use` is the player's
   * yes to flinging from them (smart moving's moves need them). Left out, an
   * older page's attack flings from every yard in reach, as before, spending
   * the unshielded ones first.
   */
  shields: z.enum(["keep", "use"]).optional().catch(undefined),

  // No `attackcost`: Map Room 3 took its attack cost from here, and a negative
  // one paid the attacker (security audit 2026-10-29, C1). A field sent anyway
  // is dropped by the parse.
});
