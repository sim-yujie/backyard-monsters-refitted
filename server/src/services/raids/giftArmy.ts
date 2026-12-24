import { TICKS_PER_SECOND, type RaidEvent, type RaidGiant } from "../../game-rules/combat/index.js";
import { footprintOf, CHRISTMAS_GIFT_TYPE } from "../../game-data/buildingFootprints.js";
import { DEGREES } from "./raidDirection.js";
import { raidLanding } from "./raidPlan.js";

/**
 * What jumps out of the Christmas present (beta 13, owner 24 Dec 2026): one
 * giant Pokey that bursts into a crowd of ordinary ones as it dies. "Mostly a
 * joke" for the top 100's yards: frightening to look at, soon dead, little
 * damage (tuned on real strong yards, `docs/design/christmas-present.md`).
 *
 * Pure, as `trojanArmy.ts`.
 */

/** Pokey. */
const GIANT_MONSTER = "C1";

/** Every giant and its crowd at Pokey's top level, whatever the player's academy says, so every yard meets the same. */
const GIANT_LEVEL = 6;

/**
 * 60,000 health and 680 a blow. On ten level 40 yards of the local database it
 * lives 8 to 60 seconds, costs under 2% of the yard and steals nothing.
 */
export const GIFT_GIANT: RaidGiant = { size: 7, health: 200, damage: 8, burst: 25, fuse: 60 };

/**
 * Seconds the whole surprise may last: any Pokey still nibbling at a building
 * no tower reaches goes home then, rather than at the raid timer's 3 minutes.
 */
export const GIFT_MAX_SECONDS = 120;

/** The tick it lands on: a second in, once the wrapping is off. */
export const GIFT_SPAWN_TICK = TICKS_PER_SECOND;

/** The present's middle, pulled onto the pathing grid as the horse's door is (`trojanDoorPoint`). */
export const giftLandingPoint = (giftX: number, giftY: number): { readonly x: number; readonly y: number } => {
  const { w, h } = footprintOf(CHRISTMAS_GIFT_TYPE);
  const x = giftX + w / 2;
  const y = giftY + h / 2;
  const landing = raidLanding(Math.atan2(y, x) / DEGREES, Math.hypot(x, y), 0);
  return { x: landing.x, y: landing.y };
};

/** The present's whole army: the giant, alone, and the call home. */
export const giftArmy = (giftX: number, giftY: number): readonly RaidEvent[] => {
  const at = giftLandingPoint(giftX, giftY);
  return [
    {
      kind: "raid",
      t: GIFT_SPAWN_TICK,
      ...at,
      r: 0,
      monsters: { [GIANT_MONSTER]: 1 },
      level: GIANT_LEVEL,
      giant: GIFT_GIANT,
    },
    { kind: "raid", t: GIFT_SPAWN_TICK + GIFT_MAX_SECONDS * TICKS_PER_SECOND, ...at, r: 0, monsters: {}, retreat: true },
  ];
};
