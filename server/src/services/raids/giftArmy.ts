import { TICKS_PER_SECOND, type RaidEvent, type RaidGiant } from "../../game-rules/combat/index.js";
import { footprintOf, CHRISTMAS_GIFT_TYPE } from "../../game-data/buildingFootprints.js";
import { DEGREES } from "./raidDirection.js";
import { raidLanding } from "./raidPlan.js";

/**
 * What jumps out of the Christmas present (beta 13, owner 24 Dec 2026): one
 * giant Pokey with a horde of ordinary ones pouring out around it, that bursts
 * into a crowd more as it dies. "Mostly a joke":
 * frightening to look at, soon dead, little damage (tuned on real strong
 * yards, `docs/design/christmas-present.md`).
 *
 * Pure, as `trojanArmy.ts`.
 */

/** Pokey. */
const GIANT_MONSTER = "C1";

/** Every giant and its crowd at Pokey's top level, whatever the player's academy says, so every yard meets the same. */
const GIANT_LEVEL = 6;

/** 60,000 health and 680 a blow. */
export const GIFT_GIANT: RaidGiant = { size: 12, health: 200, damage: 8, burst: 50, fuse: 60 };

/**
 * The horde around the giant (owner, 24 Dec 2026: the giant alone felt
 * lackluster): 120 Pokeys, 20 at a time every second, the first with the
 * giant, so that all of them swarm round it before it has walked far (at every
 * 3 seconds they came out behind it and followed in single file; as hard on
 * 22 strong yards either way). On 22 strong Town Hall 10 yards of the local database the whole fight
 * lasts about a minute, costs most of them 4 to 9% of the yard and at most two
 * buildings, and steals nothing the giant alone did not; at 200 most lose two.
 */
export const GIFT_HORDE = { batches: 6, each: 20, everySeconds: 1, spread: 200 } as const;

/**
 * The lowest Town Hall that meets it at full strength (owner, 24 Dec 2026):
 * below it the giant, its horde and its burst are {@link GIFT_SMALL_SHARE} of
 * it, as big to look at. On 98 yards of active players, 14 for each Town Hall
 * from 4 to 10, the full one cost a Town Hall 4 yard 15% (the worst 57% and a
 * third of its resources), half of it 6% (the worst 17%), and Town Halls 6 to
 * 10 1 to 5% (the worst 14%).
 */
export const GIFT_FULL_TOWN_HALL = 6;
const GIFT_SMALL_SHARE = 0.5;

/**
 * Seconds the whole surprise may last: any Pokey still nibbling at a building
 * no tower reaches goes home then, rather than at the raid timer's 3 minutes.
 */
export const GIFT_MAX_SECONDS = 90;

/** The tick it lands on: a second in, once the wrapping is off. */
export const GIFT_SPAWN_TICK = TICKS_PER_SECOND;

/** The tick the horde's last batch lands on (`RaidFightInput.raidSpawnsUntil`). */
export const GIFT_LAST_SPAWN_TICK =
  GIFT_SPAWN_TICK + (GIFT_HORDE.batches - 1) * GIFT_HORDE.everySeconds * TICKS_PER_SECOND;

/** The present's middle, pulled onto the pathing grid as the horse's door is (`trojanDoorPoint`). */
export const giftLandingPoint = (giftX: number, giftY: number): { readonly x: number; readonly y: number } => {
  const { w, h } = footprintOf(CHRISTMAS_GIFT_TYPE);
  const x = giftX + w / 2;
  const y = giftY + h / 2;
  const landing = raidLanding(Math.atan2(y, x) / DEGREES, Math.hypot(x, y), 0);
  return { x: landing.x, y: landing.y };
};

/** The present's whole army: the giant (first, as the view follows it), the horde, and the call home; weaker for a Town Hall under {@link GIFT_FULL_TOWN_HALL}. */
export const giftArmy = (giftX: number, giftY: number, townHall: number): readonly RaidEvent[] => {
  const at = giftLandingPoint(giftX, giftY);
  const share = townHall < GIFT_FULL_TOWN_HALL ? GIFT_SMALL_SHARE : 1;
  const giant: RaidGiant = {
    ...GIFT_GIANT,
    health: GIFT_GIANT.health * share,
    damage: GIFT_GIANT.damage * share,
    burst: GIFT_GIANT.burst * share,
  };
  return [
    {
      kind: "raid",
      t: GIFT_SPAWN_TICK,
      ...at,
      r: 0,
      monsters: { [GIANT_MONSTER]: 1 },
      level: GIANT_LEVEL,
      giant,
    },
    ...Array.from({ length: GIFT_HORDE.batches }, (_, batch): RaidEvent => ({
      kind: "raid",
      t: GIFT_SPAWN_TICK + batch * GIFT_HORDE.everySeconds * TICKS_PER_SECOND,
      ...at,
      r: GIFT_HORDE.spread,
      monsters: { [GIANT_MONSTER]: GIFT_HORDE.each * share },
      level: GIANT_LEVEL,
    })),
    { kind: "raid", t: GIFT_SPAWN_TICK + GIFT_MAX_SECONDS * TICKS_PER_SECOND, ...at, r: 0, monsters: {}, retreat: true },
  ];
};
