/**
 * Brukkarg's own powers, for the Brukkarg War event (owner, 23 Dec 2026, beta
 * 13): the ONE file their numbers live in.
 *
 * - The Root Tower, a type only his yards hold: its roots hold monsters on foot
 *   to the spot, where they may still hit what is in their reach.
 * - Twin Teslas and Burning Lasers: the ordinary towers of a yard that fights
 *   with {@link BrukkargPowers} (`BattleOptions.brukkarg`). The power is the
 *   yard's, never the building's, so no player's tower can carry it.
 * - The swamp mist over his yards, which poisons the attacker's monsters as
 *   the Descent's fire burns them (`descentBurn.ts`).
 * - The catapult he fires at the player's yard in the event's later waves
 *   (`RaidEvent.shot`): real Catapult shots (`BOMBS`), by the Town Hall hit.
 *
 * Whole ticks and whole percents where the engine needs them, and no random
 * draws, so the server's replay and the page agree to the bit.
 *
 * This file imports nothing, like `frostmaw.ts`: `stats.ts` reads it.
 */

/* ── The Root Tower ────────────────────────────────────────────────────── */

/** Free in the props table, past the Frostmaw set (160-166). No player builds it. */
export const ROOT_TOWER_TYPE = 170;
export const ROOT_TOWER_NAME = "Strangler Vine";
export const ROOT_LEVELS = 5;

/**
 * Health per level: the Tesla Tower's at levels 1, 3, 4, 6 and 8. As tough as
 * the big towers beside it, so taking it out first is a choice, not a gift.
 */
export const ROOT_HP: readonly number[] = [15000, 30000, 48000, 72000, 90000];

/** Its footprint in yard units: 70, as every tower's. */
export const ROOT_FOOTPRINT = 70;

/**
 * Its levels, in `TowerLevelStats`' units. Range: past the Laser Tower
 * (160-180) and inside the Cannon's top (250), so whoever is held stands under
 * the guns round it, and a Sniper-ranged monster still outreaches it. Rate:
 * 160 slow ticks, a throw every 4 s: a hold of 3 s, then a second to get by.
 * It does no damage: its bite is the time it buys the others.
 */
export const ROOT_STATS: readonly {
  readonly range: number;
  readonly damage: number;
  readonly rate: number;
}[] = [
  { range: 180, damage: 0, rate: 160 },
  { range: 195, damage: 0, rate: 160 },
  { range: 210, damage: 0, rate: 160 },
  { range: 225, damage: 0, rate: 160 },
  { range: 240, damage: 0, rate: 160 },
];

/** Monsters one throw holds at most (owner). */
export const ROOT_TARGETS = 3;
/** How long a monster is held, seconds (owner); a champion half of it. */
export const ROOT_HOLD_SECONDS = 3;
export const ROOT_CHAMPION_SHARE = 0.5;
/** How long it cannot be held again once let go, by any Root Tower (owner). */
export const ROOT_IMMUNE_SECONDS = 4;

/** The level of the Root Towers in a copy of a player's yard, by its Town Hall. */
export const rootTowerLevelFor = (townHall: number): number =>
  Math.max(1, Math.min(ROOT_LEVELS, Math.ceil(townHall / 2)));

/* ── The powers of each yard ──────────────────────────────────────────────── */

/** What a Brukkarg yard has beyond a player's own. */
export interface BrukkargPowers {
  /** Its Tesla Towers zap two monsters at once. */
  readonly twinTesla?: boolean;
  /** Its Laser Towers set what they hit on fire. */
  readonly burningLaser?: boolean;
  /**
   * Its traps hold as a Root Tower does ({@link ROOT_HOLD_SECONDS}): every
   * monster on foot the blast touches and leaves alive (owner, 31 Dec 2026).
   */
  readonly rootTraps?: boolean;
  /**
   * The swamp mist: the share of its full health every attacking monster and
   * champion loses each {@link MIST_SECONDS} it has been on the field.
   */
  readonly mist?: number;
}

/**
 * Brukkarg War's yards by base id: the one table to tune. A power stays once
 * it has shown (owner, 24 Dec 2026): Twin Teslas from the first yard, Burning
 * Lasers from the second, Root Towers from the third, one more in each yard
 * (2 and 3 in the layouts of 903 and 904, then {@link COPY_ROOT_TOWERS}). The
 * fifth is the player's own yard, captured. 916-918 are
 * the three bonus yards (owner, 24 Dec 2026), which fight as the fifth does;
 * 906-915 are Creature Carnage's. Every yard's traps hold monsters (owner, 31 Dec
 * 2026), so the first one already teaches it.
 */
export const BRUKKARG_YARD_POWERS: Readonly<Record<string, BrukkargPowers>> = {
  "901": { twinTesla: true, rootTraps: true },
  "902": { twinTesla: true, burningLaser: true, rootTraps: true, mist: 0.02 },
  "903": { twinTesla: true, burningLaser: true, rootTraps: true, mist: 0.03 },
  "904": { twinTesla: true, burningLaser: true, rootTraps: true, mist: 0.04 },
  "905": { twinTesla: true, burningLaser: true, rootTraps: true, mist: 0.025 },
  "916": { twinTesla: true, burningLaser: true, rootTraps: true, mist: 0.025 },
  "917": { twinTesla: true, burningLaser: true, rootTraps: true, mist: 0.025 },
  "918": { twinTesla: true, burningLaser: true, rootTraps: true, mist: 0.025 },
};

/** How many Root Towers the yards copied from a player's get (owner), on from 904's three. */
export const COPY_ROOT_TOWERS: Readonly<Record<string, number>> = {
  "905": 4,
  "916": 5,
  "917": 6,
  "918": 7,
};

/** The powers of yard `baseid`; undefined for any but Brukkarg War's. */
export const brukkargPowersOf = (baseid: unknown): BrukkargPowers | undefined => {
  const id = String(baseid ?? "");
  return Object.hasOwn(BRUKKARG_YARD_POWERS, id) ? BRUKKARG_YARD_POWERS[id] : undefined;
};

/** Seconds between two bites of the mist, as the Descent's burn (`DESCENT_BURN_INTERVAL`). */
export const MIST_SECONDS = 10;

/**
 * Whether the mist poisons an attacker: all but Slimeattikus (C17), born in the
 * swamps, his copies and his Minis (owner). Flyers, the Inferno's monsters and
 * champions breathe it too, and no Obsidian Hide helps: it is no burn.
 */
export const mistPoisons = (monsterId: string): boolean => !MIST_IMMUNE.includes(monsterId);
const MIST_IMMUNE: readonly string[] = ["C17", "C18"];

/* ── Twin Teslas and Burning Lasers ───────────────────────────────────────── */

/** Whole percent of a zap each of a Twin Tesla's two targets takes; a lone one takes it all. */
export const TWIN_TESLA_PERCENT = 60;

/** A Burning Laser's burn: this share of what the beam did to the monster, over these seconds. */
export const LASER_BURN_SHARE = 0.25;
export const LASER_BURN_SECONDS = 4;

/* ── The catapult ─────────────────────────────────────────────────────────── */

/** Seconds the red ring lies on the ground before the shot is fired (owner). */
export const CATAPULT_WARN_SECONDS = 3;

/** What he throws. */
export type CatapultShot = "twig" | "pebble" | "goo";

/** Each shot's `BOMBS` id by the Town Hall it is fired at, up to and including `upTo` (owner). */
const CATAPULT_SIZES: readonly {
  readonly upTo: number;
  readonly ids: Readonly<Record<CatapultShot, string>>;
}[] = [
  { upTo: 2, ids: { twig: "tw0", pebble: "pb0", goo: "gj0" } },
  { upTo: 6, ids: { twig: "tw1", pebble: "pb1", goo: "gj1" } },
  { upTo: 8, ids: { twig: "tw2", pebble: "pb2", goo: "gj2" } },
  { upTo: Number.POSITIVE_INFINITY, ids: { twig: "tw2", pebble: "pb3", goo: "gj3" } },
];

/** The `BOMBS` id he fires as `shot` at a yard of Town Hall `townHall`. */
export const catapultBomb = (shot: CatapultShot, townHall: number): string =>
  (CATAPULT_SIZES.find((size) => townHall <= size.upTo) ?? CATAPULT_SIZES[0]!).ids[shot];
