import { maxLevel } from "../../game-data/buildingCosts.js";
import { FROSTMAW_LEVELS, isBunker, isFrostmawTower, isTower, type ResourceAmounts } from "../../game-rules/combat/index.js";
import { redis } from "../../server.js";

/**
 * The player's answer to Frostmaw after a Frozen Wasteland battle (owner, 13
 * Dec 2026, desk frostmaw-lines2/3): his end-of-battle popup offers two
 * answers. The polite one changes nothing. The trash talk makes him ANGRY:
 * the next Wasteland attack the player starts is on a harder, richer yard,
 * "the next yard harder by (+1 stage)":
 *
 * - its towers stand {@link ANGRY_TOWER_LEVELS} level higher, each held to
 *   its own top level ({@link angryTowers});
 * - its loot pays {@link ANGRY_LOOT_PERCENT}% more ({@link angryLoot}): the
 *   bonus is banked on top of what the replay took, the yard's own pool
 *   only loses what the replay took.
 *
 * Decided and kept on the server (Redis, {@link wastelandAngryKey}); the
 * client only reports the answer (`POST /bm/wasteland/answer`), once per
 * landed attack. The start of the next Wasteland attack takes the anger
 * (`startWastelandAttack`) and keeps it with that attack's facts for its
 * landing; losing or leaving that attack does not give it back.
 */

/** How many levels an angry yard's towers stand higher. */
export const ANGRY_TOWER_LEVELS = 1;

/** How much more an angry yard's loot pays, in percent. */
export const ANGRY_LOOT_PERCENT = 25;

/** The two answers. */
export type FrostmawAnswer = "trash" | "polite";

export const isFrostmawAnswer = (value: unknown): value is FrostmawAnswer => value === "trash" || value === "polite";

/** How long an unused anger waits for the next attack: the event's length and some. */
export const ANGRY_TTL = 30 * 24 * 60 * 60;

/** How long an attack's answer is remembered (one answer per attack): its landed result's day. */
export const ANSWERED_TTL = 24 * 60 * 60;

/** The player's anger, waiting for their next Wasteland attack. */
export const wastelandAngryKey = (userid: number): string => `wasteland-angry:${userid}`;

/** That the player answered after attack `attackid` (one answer per attack). */
export const wastelandAnsweredKey = (userid: number, attackid: number): string => `wasteland-answered:${userid}:${attackid}`;

/** Whether the player's next Wasteland attack is on an angry yard. */
export const readWastelandAngry = async (userid: number): Promise<boolean> =>
  (await redis.get(wastelandAngryKey(userid))) !== null;

/** The trash talk: the player's next Wasteland attack is on an angry yard. */
export const markWastelandAngry = async (userid: number): Promise<void> => {
  await redis.setex(wastelandAngryKey(userid), ANGRY_TTL, "1");
};

/** The next attack has started on the angry yard: the anger is spent. */
export const clearWastelandAngry = async (userid: number): Promise<void> => {
  await redis.del(wastelandAngryKey(userid));
};

/**
 * Takes the answer after attack `attackid`: true the first time, false for any
 * later answer to the same attack.
 */
export const claimWastelandAnswer = async (userid: number, attackid: number): Promise<boolean> =>
  (await redis.set(wastelandAnsweredKey(userid, attackid), "1", "EX", String(ANSWERED_TTL), "NX")) === "OK";

/** The highest level a tower of `type` has: a Frostmaw tower's five, a normal tower's own top; 0 when unknown. */
export const towerTopLevel = (type: number): number => (isFrostmawTower(type) ? FROSTMAW_LEVELS : maxLevel(type));

/** Whether a building of `type` is a tower an angry yard raises: a Frostmaw tower or a shooting defence, never a bunker. */
export const isAngryTower = (type: number): boolean => isFrostmawTower(type) || (isTower(type) && !isBunker(type));

/**
 * An angry yard's buildings: every tower {@link ANGRY_TOWER_LEVELS} level
 * higher, held to its top level (a tower already at its top stays there);
 * everything else as it was. Pure: `buildings` is not changed.
 */
export const angryTowers = <T extends { readonly t?: unknown; readonly l?: unknown }>(
  buildings: Readonly<Record<string, T>>
): Record<string, T> => {
  const out: Record<string, T> = {};
  for (const [key, building] of Object.entries(buildings)) {
    const type = Math.floor(Number(building.t));
    const top = towerTopLevel(type);
    if (!isAngryTower(type) || top <= 0) {
      out[key] = building;
      continue;
    }
    const level = Math.floor(Number(building.l ?? 1)) || 1;
    out[key] = { ...building, l: Math.max(level, Math.min(top, level + ANGRY_TOWER_LEVELS)) };
  }
  return out;
};

/** An angry yard's loot: {@link ANGRY_LOOT_PERCENT}% more of each resource, whole numbers. */
export const angryLoot = (loot: ResourceAmounts): ResourceAmounts => {
  const more = (amount: number) => Math.floor((Math.max(0, amount) * (100 + ANGRY_LOOT_PERCENT)) / 100);
  return { r1: more(loot.r1), r2: more(loot.r2), r3: more(loot.r3), r4: more(loot.r4) };
};
