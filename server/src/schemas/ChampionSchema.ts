import z from "zod";
import {
  CHAMPION_STANCES,
  type BrainStats,
  type BrainWeights,
  type ChampionStance,
  type HabitBook,
  type HabitLearning,
  type HabitStats,
} from "../game-rules/combat/index.js";

/**
 * A single champion as the Flash client serialises it.
 */
export const ChampionSchema = z.object({
  t: z.number().int().min(1).max(7).refine((t) => t !== 6),           // champion type: 1-5, 7 the owned Krampus (6 is wild)
  hp: z.number().catch(0).transform((hp) => Math.max(0, hp)),         // health points
  l: z.number().catch(0),                                             // evolution level
  ft: z.number().catch(0),                                            // feed time
  fd: z.number().catch(0),                                            // feed count
  fb: z.number().catch(0),                                            // food bonus level
  pl: z.number().catch(0),                                            // power level
  status: z.number().catch(0),                                        // 0 = active, 1 = frozen, 2 = juiced
  nm: z.string().optional().catch(undefined),                          // name
  s: z.enum(CHAMPION_STANCES as [ChampionStance, ...ChampionStance[]])  // Mode it last attacked in (#220)
    .optional()
    .catch(undefined),
});

/**
 * A champion as the save stores it: what the client may send, plus its
 * learned brain (issue #219, `game-rules/combat/brain.ts`), `b` its weights
 * and `bs` what it has learned from. Only the server writes those two, after
 * an attack lands (`services/base/combat/championBrain.ts`), as are `h` and
 * `hs` below: they are kept
 * off {@link ChampionSchema} on purpose, so zod drops them from every list a
 * client sends and no save can forge a brain.
 */
export type ChampionData = z.infer<typeof ChampionSchema> & {
  b?: BrainWeights;
  bs?: BrainStats;
  /**
   * Its habits per Mode and what it learned them from (champion modes round
   * 2, `game-rules/combat/habits.ts`), server-written like `b` and `bs`. A
   * champion with habits drops its old `b` and `bs` the first time it
   * learns; Krallen keeps them.
   */
  h?: HabitBook;
  hs?: HabitStats;
  /**
   * How each habit is being learned by the owner's pick B (19 Nov 2026):
   * Active or Unproven, its evidence and the last attack's receipt
   * (`habits.ts` `HabitLearning`). Server-written like `h`; `h` is kept as
   * the weights it gives, which the battle reads.
   */
  hl?: HabitLearning;
  /**
   * Krallen's loot aura runs until then, unix seconds: the Krallen Hunt's 3x
   * mark (`services/events/krallenReward.ts`, `grantKrallenAura`). Written
   * by the server alone and kept off {@link ChampionSchema} like `b`.
   */
  la?: number;
  /**
   * Krallen's hunts are settled up to then, unix seconds: a Krallen Hunt
   * ending later still decides her penalty (`services/events/krallenPenalty.ts`).
   * Written by the server alone and kept off {@link ChampionSchema} like `la`.
   */
  hk?: number;
};

/**
 * Reads the stringified champion payload without throwing, so a malformed
 * field can never take the entire base save down with it.
 *
 * @param {string | undefined} data - The raw value sent by the client
 * @returns {unknown} The parsed payload, or undefined if it was unreadable
 */
const parseChampionJson = (data: string | undefined): unknown => {
  if (!data) return undefined;

  try {
    return JSON.parse(data);
    
  } catch (_) {
    return undefined;
  }
};

const ChampionEntrySchema = ChampionSchema.nullable().catch(null);

/**
 * Parses the stringified champion list sent by the client, dropping anything
 * unusable instead of rejecting it; champion data rides along on every base
 * save, so a throw here would cost the player the whole save.
 *
 * Resolves to undefined rather than an empty array when nothing usable is left.
 * Callers read that as "nothing was sent" and leave stored champions alone; an
 * empty array is truthy and would wipe them.
 */
export const ChampionListSchema = z
  .string()
  .optional()
  .transform(parseChampionJson)
  .pipe(
    z.array(ChampionEntrySchema).transform((entries) => {
      const champions = entries.filter((entry) => entry !== null);

      return champions.length > 0 ? champions : undefined;
    })
)
  .catch(undefined);
