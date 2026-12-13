/**
 * Frostmaw's own defences and the Frozen Wasteland's fight rules (Frostmaw
 * Christmas event, owner 8 Dec 2026): the ONE file every frost number lives
 * in. The seven defences are Frostmaw-only: no player builds them, they stand
 * only in a Frostmaw yard of the Frozen Wasteland.
 *
 * - Frost Spire: slows monsters near it; every few seconds a freeze pulse
 *   freezes them solid.
 * - Aurora Beacon: heals the buildings and the defenders near it.
 * - Icicle Lance: an icicle in a straight line that pierces several monsters.
 * - Snowball Mortar: a lobbed snowball that splashes and briefly slows.
 * - Hush Totem: monsters near it cannot be healed (Zafreeti, Vorg do nothing).
 * - Rime Wall: an ice wall (27,000 health, the owner's) that slowly refreezes.
 * - Ice Spike Trap: a hidden trap that bursts ice spikes under monsters.
 *
 * Every number marked PLACEHOLDER is the combat helper's proposal for the
 * owner's numbers card; its comment names what it is based on. Whole ticks
 * and whole percents where the engine needs them, and no random draws, so
 * the server's replay and the page agree to the bit.
 *
 * This file imports nothing, like `combatStatsData.ts`: `stats.ts` reads it,
 * and the server loads the rules under Bun with no build step.
 */

/* ── The seven types ──────────────────────────────────────────────────────── */

export const FROST_SPIRE_TYPE = 160;
export const AURORA_BEACON_TYPE = 161;
export const ICICLE_LANCE_TYPE = 162;
export const SNOWBALL_MORTAR_TYPE = 163;
export const HUSH_TOTEM_TYPE = 164;
export const RIME_WALL_TYPE = 165;
export const ICE_SPIKE_TRAP_TYPE = 166;

/** The five Frostmaw towers: each stands in a battle's tower list. */
export const FROSTMAW_TOWER_TYPES: readonly number[] = [
  FROST_SPIRE_TYPE,
  AURORA_BEACON_TYPE,
  ICICLE_LANCE_TYPE,
  SNOWBALL_MORTAR_TYPE,
  HUSH_TOTEM_TYPE,
];

/** All seven, in type order. */
export const FROSTMAW_TYPES: readonly number[] = [
  ...FROSTMAW_TOWER_TYPES,
  RIME_WALL_TYPE,
  ICE_SPIKE_TRAP_TYPE,
];

export const isFrostmawType = (type: number): boolean => FROSTMAW_TYPES.includes(type);
export const isFrostmawTower = (type: number): boolean => FROSTMAW_TOWER_TYPES.includes(type);

/** The name each type shows. */
export const FROSTMAW_NAMES: Readonly<Record<number, string>> = {
  [FROST_SPIRE_TYPE]: "Frost Spire",
  [AURORA_BEACON_TYPE]: "Aurora Beacon",
  [ICICLE_LANCE_TYPE]: "Icicle Lance",
  [SNOWBALL_MORTAR_TYPE]: "Snowball Mortar",
  [HUSH_TOTEM_TYPE]: "Hush Totem",
  [RIME_WALL_TYPE]: "Rime Wall",
  [ICE_SPIKE_TRAP_TYPE]: "Ice Spike Trap",
};

/**
 * The levels a Frostmaw tower has: one per Wasteland toughness (1 the outer
 * leaves, 5 the Ice Throne). A level past the end reads the top one.
 */
export const FROSTMAW_LEVELS = 5;

/**
 * The art tier (1-3, the 3D game files' `t1`-`t3`) a level is drawn at:
 * levels 1-2 tier 1, 3-4 tier 2, 5 tier 3.
 */
export const frostmawArtTier = (level: number): 1 | 2 | 3 => (level >= 5 ? 3 : level >= 3 ? 2 : 1);

/* ── Health and footprints ────────────────────────────────────────────────── */

/** Health per level, levels 1-5. */
export const FROSTMAW_HP: Readonly<Record<number, readonly number[]>> = {
  // PLACEHOLDER: like the Tesla Tower L1-L5 (15,000-60,000).
  [FROST_SPIRE_TYPE]: [15000, 22000, 30000, 48000, 60000],
  // PLACEHOLDER: like the Laser Tower L1-L5 (9,000-34,400): soft, so killing it first pays.
  [AURORA_BEACON_TYPE]: [9000, 12600, 17640, 26460, 34400],
  // PLACEHOLDER: like the Sniper Tower L3-L7 (12,600-45,000).
  [ICICLE_LANCE_TYPE]: [12600, 17640, 26460, 34400, 45000],
  // PLACEHOLDER: like the Cannon Tower L3-L7 (12,600-45,000).
  [SNOWBALL_MORTAR_TYPE]: [12600, 17640, 26460, 34400, 45000],
  // PLACEHOLDER: like the Laser Tower L1-L5 (9,000-34,400).
  [HUSH_TOTEM_TYPE]: [9000, 12600, 17640, 26460, 34400],
  // OWNER (Review Desk, 8 Dec 2026): 27,000, the Black Diamond block (Block L5). One level.
  [RIME_WALL_TYPE]: [27000],
  // The Booby Trap's 10: what it takes to break it before it bursts. One level.
  [ICE_SPIKE_TRAP_TYPE]: [10],
};

/** Footprint in yard units: the five towers 70 like every tower, the wall and trap 20. */
export const FROSTMAW_FOOTPRINT: Readonly<Record<number, number>> = {
  [FROST_SPIRE_TYPE]: 70,
  [AURORA_BEACON_TYPE]: 70,
  [ICICLE_LANCE_TYPE]: 70,
  [SNOWBALL_MORTAR_TYPE]: 70,
  [HUSH_TOTEM_TYPE]: 70,
  [RIME_WALL_TYPE]: 20,
  [ICE_SPIKE_TRAP_TYPE]: 20,
};

/* ── The towers' stats block (the shape `combatStatsData.ts` uses) ────────── */

/**
 * One level of a Frostmaw tower, in `TowerLevelStats`' units: `range` in yard
 * units; `damage` per shot (0 for the three that do not shoot); `rate` the
 * re-arm in slow ticks, the tower waiting `rate * 2` fast ticks (40 is one
 * shot a second); `speed` the snowball's; `splash` its blast radius.
 */
export interface FrostmawTowerLevel {
  readonly range: number;
  readonly damage: number;
  readonly rate: number;
  readonly speed?: number;
  readonly splash?: number;
}

export const FROSTMAW_TOWER_STATS: Readonly<Record<number, readonly FrostmawTowerLevel[]>> = {
  // PLACEHOLDER range: between the Laser (160-180) and the Tesla (250-340): it must stand near the
  // fight to slow it. Rate: its slow pulse, every half second (20 slow ticks).
  [FROST_SPIRE_TYPE]: [
    { range: 200, damage: 0, rate: 20 },
    { range: 210, damage: 0, rate: 20 },
    { range: 220, damage: 0, rate: 20 },
    { range: 235, damage: 0, rate: 20 },
    { range: 250, damage: 0, rate: 20 },
  ],
  // PLACEHOLDER range: like the Laser Tower's reach plus a bit (180-230). Rate: its heal pulse,
  // every 2 seconds (80 slow ticks).
  [AURORA_BEACON_TYPE]: [
    { range: 180, damage: 0, rate: 80 },
    { range: 190, damage: 0, rate: 80 },
    { range: 200, damage: 0, rate: 80 },
    { range: 215, damage: 0, rate: 80 },
    { range: 230, damage: 0, rate: 80 },
  ],
  // PLACEHOLDER: like the Sniper Tower L3-L10 (range 316-372, damage 320-1,100, one shot every
  // 2 s), each shot hitting up to {@link LANCE_PIERCE} monsters in a line.
  [ICICLE_LANCE_TYPE]: [
    { range: 316, damage: 320, rate: 80, speed: 20 },
    { range: 332, damage: 540, rate: 80, speed: 20 },
    { range: 348, damage: 760, rate: 80, speed: 20 },
    { range: 364, damage: 980, rate: 80, speed: 20 },
    { range: 372, damage: 1100, rate: 80, speed: 20 },
  ],
  // PLACEHOLDER: like the Cannon Tower L6-L10 (range 210-250, splash 55-75) but heavier and half
  // as fast: 2x the Cannon's damage (240-400), one snowball every 2 s, a slow 6 speed lob.
  [SNOWBALL_MORTAR_TYPE]: [
    { range: 210, damage: 240, rate: 80, speed: 6, splash: 60 },
    { range: 220, damage: 280, rate: 80, speed: 6, splash: 65 },
    { range: 230, damage: 320, rate: 80, speed: 6, splash: 70 },
    { range: 240, damage: 360, rate: 80, speed: 6, splash: 75 },
    { range: 250, damage: 400, rate: 80, speed: 6, splash: 80 },
  ],
  // PLACEHOLDER: the Hush's reach, 150-230 (a Zafreeti heals from about 120 away, so the Hush
  // must cover more than one building). It never shoots: rate 0.
  [HUSH_TOTEM_TYPE]: [
    { range: 150, damage: 0, rate: 0 },
    { range: 170, damage: 0, rate: 0 },
    { range: 190, damage: 0, rate: 0 },
    { range: 210, damage: 0, rate: 0 },
    { range: 230, damage: 0, rate: 0 },
  ],
};

/** 0 ground only, 1 ground and air (`FLYER_MODE`'s meaning). */
export const FROSTMAW_FLYER_MODE: Readonly<Record<number, 0 | 1>> = {
  // The Spire's cold reaches flyers too.
  [FROST_SPIRE_TYPE]: 1,
  // PLACEHOLDER: like the Sniper Tower, which hits flyers: a Frostmaw yard has
  // no other answer to them.
  [ICICLE_LANCE_TYPE]: 1,
  // A lobbed snowball, like the Cannon: ground only.
  [SNOWBALL_MORTAR_TYPE]: 0,
  [AURORA_BEACON_TYPE]: 0,
  [HUSH_TOTEM_TYPE]: 1,
};

/** A level's entry of a ladder, the top one past it. */
const byLevel = (ladder: readonly number[], level: number): number =>
  ladder[Math.max(0, Math.min(ladder.length - 1, Math.floor(level) - 1))] ?? 0;

/* ── Frost Spire ──────────────────────────────────────────────────────────── */

/**
 * PLACEHOLDER: how much slower a monster in the Spire's reach moves and
 * swings, whole percent, levels 1-5. Like Krampus's frost aura on defenders
 * (15-40% at L1-L6).
 */
export const SPIRE_SLOW = [20, 25, 30, 35, 40] as const;
/**
 * How long each slow pulse lasts, seconds: the pulse comes every 0.5 s, so
 * it holds while in reach.
 */
export const SPIRE_SLOW_SECONDS = 1;
/**
 * PLACEHOLDER: seconds between freeze pulses, levels 1-5 ("every few
 * seconds", owner). The first comes this long after the Spire first sees a monster.
 */
export const SPIRE_FREEZE_EVERY_SECONDS = [8, 7.5, 7, 6.5, 6] as const;
/**
 * PLACEHOLDER: how long a freeze pulse holds a monster solid, seconds, levels
 * 1-5. Like Krampus's frozen-solid tower blow (about 1-2 s).
 */
export const SPIRE_FREEZE_SECONDS = [1, 1.25, 1.5, 1.75, 2] as const;

export const spireSlow = (level: number): number => byLevel(SPIRE_SLOW, level);
export const spireFreezeEverySeconds = (level: number): number =>
  byLevel(SPIRE_FREEZE_EVERY_SECONDS, level);
export const spireFreezeSeconds = (level: number): number => byLevel(SPIRE_FREEZE_SECONDS, level);

/* ── Aurora Beacon ────────────────────────────────────────────────────────── */

/**
 * PLACEHOLDER: health each heal pulse (every 2 s) gives every standing
 * building in reach, levels 1-5; never past full, never a fallen one, never
 * itself or another Beacon. About a Vorg's heal a second (150-500 a second).
 */
export const BEACON_BUILDING_HEAL = [300, 450, 600, 800, 1000] as const;
/**
 * PLACEHOLDER: health each pulse gives every defending monster in reach,
 * levels 1-5 (half the buildings').
 */
export const BEACON_DEFENDER_HEAL = [150, 225, 300, 400, 500] as const;

export const beaconBuildingHeal = (level: number): number => byLevel(BEACON_BUILDING_HEAL, level);
export const beaconDefenderHeal = (level: number): number => byLevel(BEACON_DEFENDER_HEAL, level);

/* ── Icicle Lance ─────────────────────────────────────────────────────────── */

/** PLACEHOLDER: how many monsters one icicle goes through, levels 1-5. */
export const LANCE_PIERCE = [3, 3, 4, 4, 5] as const;
/**
 * PLACEHOLDER: the icicle's half-width, yard units: a monster whose middle is
 * this close to the line is hit. Like the Railgun's beam (20 px, 14-28 units).
 */
export const LANCE_HALF_WIDTH = 24;
/**
 * PLACEHOLDER: each monster after the first takes this share of the one
 * before it, whole percent (100 = all take the full shot).
 */
export const LANCE_PIERCE_KEEP = 80;

export const lancePierce = (level: number): number => byLevel(LANCE_PIERCE, level);

/* ── Snowball Mortar ──────────────────────────────────────────────────────── */

/** PLACEHOLDER: how much slower its splash leaves a monster, whole percent, levels 1-5. */
export const MORTAR_SLOW = [20, 22, 25, 28, 30] as const;
/** PLACEHOLDER: how long that slow lasts, seconds ("briefly"). Like a frostball's 2 s. */
export const MORTAR_SLOW_SECONDS = 2;

export const mortarSlow = (level: number): number => byLevel(MORTAR_SLOW, level);

/* ── Rime Wall ────────────────────────────────────────────────────────────── */

/**
 * PLACEHOLDER: health a standing Rime Wall refreezes each second, once
 * {@link RIME_REFREEZE_DELAY_SECONDS} have passed since its last hit ("slowly
 * refreezes"): 0.5% of its 27,000 a second, so a wall left alone for a
 * minute is whole again from half.
 */
export const RIME_REFREEZE_PER_SECOND = 135;
/** PLACEHOLDER: seconds after its last hit before a Rime Wall starts to refreeze. */
export const RIME_REFREEZE_DELAY_SECONDS = 3;

/* ── Ice Spike Trap ───────────────────────────────────────────────────────── */

/** A trap's numbers in `TrapStats`' shape. */
export interface FrostmawTrapStats {
  readonly damage: number;
  readonly size: number;
  readonly hp: number;
}

/**
 * The Ice Spike Trap. PLACEHOLDER damage 2,500: between the Booby Trap
 * (1,000) and the Heavy Trap (10,000), with no big-monster rule: anything
 * trips it. Size 60 yard units: about the art's 1.21-tile burst (owner "size
 * = ok"), between the Booby's 50 and the Heavy's 90. Falls off like a trap's.
 */
export const ICE_SPIKE_TRAP: FrostmawTrapStats = { damage: 2500, size: 60, hp: 10 };

/* ── The warm bonus ───────────────────────────────────────────────────────── */

/**
 * PLACEHOLDER: how much harder a warm attacker hits in a Frostmaw yard, whole
 * percent: its blows on buildings and on defenders.
 */
export const WARM_BONUS_PERCENT = 25;

/**
 * PLACEHOLDER list of the warm attackers ("fire, Inferno and Korath"): every
 * Inferno monster (IC1-IC9), the fireball-throwing Teratorn (C14), and Korath
 * (champion G4, his fire breath).
 */
export const WARM_MONSTERS: ReadonlySet<string> = new Set([
  "IC1",
  "IC2",
  "IC3",
  "IC4",
  "IC5",
  "IC6",
  "IC7",
  "IC8",
  // Gobbard (beta 12), the revamp's Inferno monster: magma in its throat.
  "IC9",
  "C14",
  "G4",
]);

export const isWarm = (monsterId: string): boolean => WARM_MONSTERS.has(monsterId);

/** The warm multiplier on a blow by `monsterId` in a Frostmaw yard. */
export const warmMultiplier = (monsterId: string): number =>
  isWarm(monsterId) ? 1 + WARM_BONUS_PERCENT / 100 : 1;

/* ── The Ice Throne's boss ────────────────────────────────────────────────── */

/**
 * The Ice Throne yard's defender: Krampus (champion type 6) at level 6 with
 * his 3 crystals (power level 3), at the raid boss's numbers
 * (`wildChampions.ts` G6 L6: 170,500 health, 4,675 damage, speed 2.4). He
 * defends from the yard's Champion Cage, or the Throne (Town Hall) when the
 * yard has no cage. PLACEHOLDER scales: 1 keeps the raid boss's numbers.
 */
export const THRONE_KRAMPUS = {
  t: 6,
  level: 6,
  powerLevel: 3,
  healthScale: 1,
  damageScale: 1,
} as const;

/* ── A placeholder layout made Frostmaw's ─────────────────────────────────── */

/**
 * What a normal building in a placeholder layout (a copied camp) becomes in a
 * Frostmaw yard, while the owner's own layouts are still to come. Towers that
 * shoot one target become Lances, splash towers Mortars, the Tesla a Spire;
 * Blocks become Rime Walls and both traps Ice Spike Traps. The Aerial Defense
 * becomes an Aurora Beacon and the Monster Bunker a Hush Totem, so every
 * converted yard has both. Anything else stays.
 */
export const FROSTIFY: Readonly<Record<number, number>> = {
  17: RIME_WALL_TYPE, // Block
  18: RIME_WALL_TYPE, // Stone Block
  20: SNOWBALL_MORTAR_TYPE, // Cannon Tower
  21: ICICLE_LANCE_TYPE, // Sniper Tower
  22: HUSH_TOTEM_TYPE, // Monster Bunker
  23: SNOWBALL_MORTAR_TYPE, // Laser Tower
  24: ICE_SPIKE_TRAP_TYPE, // Booby Trap
  25: FROST_SPIRE_TYPE, // Tesla Tower
  115: AURORA_BEACON_TYPE, // Aerial Defense Tower
  117: ICE_SPIKE_TRAP_TYPE, // Heavy Trap
  118: ICICLE_LANCE_TYPE, // Railgun
  129: FROST_SPIRE_TYPE, // Quake Tower
  130: SNOWBALL_MORTAR_TYPE, // Inferno Cannon
  132: ICICLE_LANCE_TYPE, // Magma Tower
};

/** A converted building's level: its own, scaled from 10 levels to {@link FROSTMAW_LEVELS}. */
const frostLevelOf = (type: number, level: number): number => {
  if (type === RIME_WALL_TYPE || type === ICE_SPIKE_TRAP_TYPE) return 1;
  return Math.max(1, Math.min(FROSTMAW_LEVELS, Math.ceil(Math.max(1, level) / 2)));
};

/** One building as a layout spells it: type `t`, level `l`, and the rest kept. */
export interface FrostifyBuilding {
  readonly t?: unknown;
  readonly l?: unknown;
  readonly [key: string]: unknown;
}

/**
 * A layout's buildings, Frostmaw's: each in {@link FROSTIFY} becomes its
 * Frostmaw type at {@link frostLevelOf}, and with no health kept (a new yard).
 * `minLevel` lifts every Frostmaw tower to at least that level (a tougher ring).
 */
export const frostifyLayout = <T extends FrostifyBuilding>(
  buildings: Readonly<Record<string, T>>,
  minLevel = 1,
): Record<string, T> => {
  const out: Record<string, T> = {};
  for (const [key, building] of Object.entries(buildings)) {
    const type = Math.floor(Number(building.t));
    const into = FROSTIFY[type];
    if (into === undefined) {
      out[key] = building;
      continue;
    }
    const level = Math.floor(Number(building.l ?? 1)) || 1;
    const frost = frostLevelOf(into, level);
    const least = Math.min(FROSTMAW_LEVELS, minLevel);
    const lifted = isFrostmawTower(into) ? Math.max(frost, least) : frost;
    out[key] = { ...building, t: into, l: lifted };
  }
  return out;
};
