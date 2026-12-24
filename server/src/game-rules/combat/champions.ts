import { TICKS_PER_SECOND, championStat } from "./stats.js";
import { CHAMPION_PROPS } from "./combatStatsData.js";
import { championBasePower, championMaxPower, hasAbility } from "./championAbilities.js";

/**
 * The champions' own abilities, as the Flash champions use them (issue #222).
 *
 * Every number here is read off `client/scripts/com/monsters/monsters/champions/`
 * and the components those classes add; the engine (`engine.ts`) applies them.
 * Timings are the original client's, where every component ticked every frame.
 * The refitted client batches component ticks three frames at a time
 * (`MonsterBase.as:199`, `:516-535`), which changes no figure here except that
 * it makes `ProximityLootBuff`'s `% 50` test miss most of its frames; the
 * engine keeps the per-frame cadence the abilities were written for.
 *
 * ## Gates
 *
 * Abilities are gated on the power level, `pl`, as Flash gates them, and on the
 * evolution level. Flash adds the `bonus*` ladders by the food bonus, `fb`; the
 * engine indexes them by `pl` (issue #202), and the two buffs below follow it.
 */

export const GORGO_ID = "G1";
export const DRULL_ID = "G2";
export const FOMOR_ID = "G3";
export const KORATH_ID = "G4";
export const KRALLEN_ID = "G5";
/** Krampus, the frost tribe's champion: wild (`wildChampions.ts`), an enemy this Christmas. */
export const KRAMPUS_ID = "G6";

/**
 * The player's own Krampus, the Ice Throne's prize (owner, 8 Dec 2026: "an
 * OWNED Krampus L1, nerfed to champion par"): a champion type of its own, so
 * its numbers (`championStats.ts` G7) never mix with the raid boss's (G6,
 * `wildChampions.ts`). He fights, freezes and stomps as the boss does, each
 * at his own level's numbers ({@link isKrampus}).
 */
export const OWNED_KRAMPUS_ID = "G7";

/** Whether a champion id is a Krampus, the raid's (G6) or a player's own (G7). */
export const isKrampus = (id: string | undefined): boolean =>
  id === KRAMPUS_ID || id === OWNED_KRAMPUS_ID;

/**
 * The champion whose art an id draws with: the owned Krampus wears the raid
 * Krampus's sheets, portraits and effects (no art of his own yet), every
 * other champion its own.
 */
export const championLookId = (id: string): string => (id === OWNED_KRAMPUS_ID ? KRAMPUS_ID : id);

/** Krallen clamps her power level to 2 before anything reads it (`Krallen.as:15`, `:25`). */
export const KRALLEN_MAX_POWER_LEVEL = 2;

/**
 * A champion's power level as its own class reads it: whole, 0 to its most
 * (`championMaxPower`): Korath's 3, Krallen's 2, and 4 for Gorgo, Drull and
 * Fomor, who hatch at 1 and gain one per ability (`championAbilities.ts`).
 */
export const championPower = (id: string, powerLevel: number | undefined): number => {
  const whole = Math.max(Math.floor(powerLevel ?? 0), 0);
  return Math.min(whole, id === KRALLEN_ID ? KRALLEN_MAX_POWER_LEVEL : championMaxPower(id));
};

/* ── Frames ───────────────────────────────────────────────────────────────── */

/**
 * A champion's `_frameNumber` starts at a random whole number below 7
 * (`ChampionBase.as:228`, `Krallen.as:47`), and a flying champion's is drawn
 * again below 1,000 (`ChampionBase.as:237`). The engine draws both from the
 * battle's stream when the champion takes the field.
 */
export const START_FRAME_SPREAD = 7;
export const FLYING_START_FRAME_SPREAD = 1000;

/** A champion looks for a new building every 100 of its frames (`ChampionBase.as:804`). */
export const CHAMPION_RETARGET_FRAMES = 100;

/* ── Melee reach to buildings ─────────────────────────────────────────────── */

/**
 * How near a melee champion in {@link MELEE_REACH_CHAMPIONS} must stand to
 * hit a building: yard units from the nearest point of its footprint, one
 * grid cell. A melee monster's route ends in the cell beside the footprint
 * and it stops within 10 screen px of that cell's middle, 0 to 25 units off
 * the tiles; this lets the champion strike no farther out than that.
 */
export const MELEE_BUILDING_REACH = 10;

/**
 * The melee champions, which hit a building from beside it rather than from
 * their stat `range` (patch 7.10, owner 19 Nov 2026, after player arC's
 * report that Gorgo hit his Town Hall from about four tiles off): Gorgo,
 * Drull, Korath and Krallen, and Krampus (beta 10, B10-11), who punches and
 * stomps as Korath does. Their range stays theirs against monsters (`fight`,
 * the cage), for Korath's quake and Krampus's Ice Shards and Blizzard Stomp.
 * Fomor, ranged, keeps his.
 */
export const MELEE_REACH_CHAMPIONS: readonly string[] = [
  GORGO_ID,
  DRULL_ID,
  KORATH_ID,
  KRALLEN_ID,
  KRAMPUS_ID,
  OWNED_KRAMPUS_ID,
];

/**
 * The share of its stat range from which a ranged monster or Fomor reaches a
 * building, in yard units from the nearest tile: 1/√2 (owner's pick C,
 * 24 Nov 2026, after D.A.V.E. was seen firing from much farther than in Flash).
 *
 * Flash measured `range` in screen pixels (`CreepBase.as:735-741`). Since
 * patch 7.9 reach is yard units from the nearest tile (`reachSquared`), and a
 * yard circle shows on screen as a 2:1 ellipse, √2 times as wide as the range
 * in pixels. Scaled by 1/√2, a ranged monster beside a building fires from
 * Flash's `range` pixels off the tiles again; head on it fires from half of
 * that. Its range against monsters (`fight`) is screen pixels and unchanged.
 */
export const RANGED_BUILDING_REACH_SCALE = Math.SQRT1_2;

/**
 * A champion's or monster's reach to a building, given its stat range: one
 * cell for a melee champion (patch 7.10), else its range scaled by
 * {@link RANGED_BUILDING_REACH_SCALE}. Every building reach in the engine
 * (`canShootBuilding` and Fomor's support reach) goes through here.
 */
export const buildingReachOf = (id: string, champion: boolean, range: number): number =>
  champion && MELEE_REACH_CHAMPIONS.includes(id)
    ? MELEE_BUILDING_REACH
    : range * RANGED_BUILDING_REACH_SCALE;

/* ── Korath (G4) ──────────────────────────────────────────────────────────── */

/**
 * Korath's powers (`Korath.as:11-15`): 1 Burn, 2 Breath of Fire, 3 Fists of
 * Doom, as Monster Madness awards them. Flash named power 1 `NORMAL` and left
 * the flame on every Korath; here the flame is the Burn power's (owner,
 * 11 Nov 2026: "No one has korath with burns yet so remove it"), so a Korath
 * at power 0 hits without one.
 */
export const KORATH_POWER_BURN = 1;
export const KORATH_POWER_FIREBALL = 2;
export const KORATH_POWER_STOMP = 3;

/** Whether Korath's hits and fireballs leave his flame: from the Burn power, power level 1. */
export const hasFlame = (id: string, power: number): boolean =>
  id === KORATH_ID && power >= KORATH_POWER_BURN;

/**
 * Korath shoots a fireball at a flyer from power level 2 at level 4 and up
 * (`Korath.as:72`, `:99`, `:118`, `:131`); without it he cannot hit one.
 */
export const hasFireball = (id: string, level: number, power: number): boolean =>
  (id === KORATH_ID && power >= KORATH_POWER_FIREBALL && level > 3) ||
  krampusAbilities(id, level, power) >= 2;

/** The quake, from power level 3 at level 5 and up (`Korath.as:184`). */
export const hasQuake = (id: string, level: number, power: number): boolean =>
  (id === KORATH_ID && power >= KORATH_POWER_STOMP && level > 4) ||
  krampusAbilities(id, level, power) >= 3;

/** The fireball deals a quarter of his damage, as an `int` (`Korath.as:114`). */
export const KORATH_FIREBALL_DIVISOR = 4;

/*
 * Breath of Fire's pace (owner, 5 Dec 2026, Review Desk korath-breath3d-r2:
 * "Yes, build it now (for beta 11)"): a slower, heavier breath with time to
 * animate, the same damage a second. Krampus's Ice Shards' pace is the model.
 *
 * - Pace: a breath every {@link KORATH_BREATH_DELAY_MULTIPLIER} times the
 *   real gap between his blows (an 80-tick delay plus the tick that swings:
 *   81, so 130 ticks, about 1.6 s), shortened and stretched with it by
 *   whatever speeds or slows his swing (enrage, the Monster Speed Buff, a
 *   chill): {@link korathBreathDelay}.
 * - Timer: the breath's own. His punches at ground monsters and buildings
 *   keep their swing timer (81 ticks), as before; neither waits for the other.
 * - Hit: {@link KORATH_BREATH_HIT_TICKS} after he breathes, as the flame
 *   reaches the flyer, on that flyer wherever it has gone (it cannot miss);
 *   wasted if it is dead or gone by then; landed even if he has fallen or
 *   left since. His flame catches with it, before its damage, as before.
 * - Damage: what his quarter-damage fireballs dealt over the same time
 *   ({@link korathBreathDamage}), so his damage a second at a flyer stays
 *   what it was, fed or not, at every level and pace.
 */

/** A breath comes once in this many of his blow gaps (rounded to a whole tick). */
export const KORATH_BREATH_DELAY_MULTIPLIER = 1.6;

/**
 * Ticks from the breath to the hit (275 ms at 80 ticks a second): the damage
 * and the flame land then, and the drawing's number pops then
 * (`attack/creepFx.ts` `BREATH_JET_LOOK`, `FLYER_SHOT_LOOKS`).
 */
export const KORATH_BREATH_HIT_TICKS = 22;

/** Ticks from one breath to the next, from the real gap between his blows (`swingDelay + 1`). */
export const korathBreathDelay = (blowGap: number): number =>
  Math.round(KORATH_BREATH_DELAY_MULTIPLIER * blowGap);

/**
 * A breath's damage from his `damage`: his fireball's whole quarter for every
 * blow gap in the breath gap, `trunc(trunc(damage / 4) * breathGap / blowGap)`.
 * Unfed at levels 4 / 5 / 6, 1524 / 2006 / 2608 a breath every 130 ticks
 * (950 / 1250 / 1625 every 81 before).
 */
export const korathBreathDamage = (damage: number, breathGap: number, blowGap: number): number =>
  Math.trunc((Math.trunc(damage / KORATH_FIREBALL_DIVISOR) * breathGap) / blowGap);

/**
 * How far Korath's Breath of Fire and Krampus's Ice Shards reach a FLYER, in
 * screen pixels, at levels 4, 5 and 6 (owner, 1 Dec 2026, "Near Fomor" on the
 * Review Desk): about 0.87 of Fomor's 190/200/210, so they read as real ranged
 * shots and Fomor still fires first. Attacking and defending alike: Flash's
 * defending Korath fired at a flyer from twice his range (`ChampionBase.as:876`),
 * and the owner dropped that double with this reach. Ground monsters and
 * buildings are still struck from the champion's `range`, and the quake and the
 * frost aura keep theirs.
 */
export const FLYER_SHOT_REACH: readonly number[] = [165, 175, 185];

/**
 * A champion's reach to a flyer it shoots ({@link hasFireball}) at `level`:
 * {@link FLYER_SHOT_REACH} from level 4, where the shots start; below that it
 * has none, so its stat `range` stands.
 */
export const flyerReachOf = (level: number, range: number): number =>
  FLYER_SHOT_REACH[level - 4] ?? range;

/**
 * The flame each hit leaves, once he has Burn ({@link hasFlame}): a tenth of
 * his damage (`Korath.as:162-165`).
 */
export const FLAME_SHARE = 0.1;

/**
 * The flame burns every 40 ticks (`CStatusEffect._MAX_TICKS`,
 * `CStatusEffect.as:15`, `:96-108`), for as long as its target lives: the
 * effect's `_curLife` is reset by a second flame and read by nothing, so it
 * never runs out. A second flame on a burning creep renews the first and adds
 * nothing (`MonsterBase.addStatusEffect`, `:408-416`).
 */
export const FLAME_INTERVAL = 40;

/** The quake starts after three swings (`Korath.as:184`). */
export const QUAKE_SWINGS = 3;

/**
 * The quake's frames (`Korath.as:172-181`): it lands when
 * `_frameNumber / 8 % 10 + 20 == 26`, frame 48 after it starts, and is over at
 * `== 29`, frame 72. Korath does nothing else in between.
 */
export const QUAKE_STRIKE_FRAME = 48;
export const QUAKE_END_FRAME = 72;

/** `_frameNumber / 8 % 10` repeats every 80 frames, so the tests are on the frame mod 80. */
export const QUAKE_FRAME_CYCLE = 80;

/** Its reach, and the inner circle that takes full damage, in ranges (`Korath.as:200-202`). */
export const QUAKE_RADIUS_RANGES = 2.5;
export const QUAKE_INNER_RANGES = 1.5;

/**
 * What `Targeting.DealLinearAEDamage` deals at `distance` (`Targeting.as:340-389`):
 * everything inside `inner`, then a straight fall to the edge, never below a
 * fifth. Each figure lands in an `int`, so each truncates. Undefined past the
 * edge.
 */
export const linearAreaDamage = (
  damage: number,
  radius: number,
  inner: number,
  distance: number,
): number | undefined => {
  const near = inner > radius ? radius - 1 : inner;
  const away = Math.trunc(distance);
  if (radius < away) return undefined;
  let dealt = away < near ? Math.trunc(damage) : Math.trunc((damage / radius) * (radius - away));
  if (dealt < damage / 5) dealt = Math.trunc(damage / 5);
  return dealt;
};

/**
 * Building types `getBuildingsInRange` skips: the ones whose props are
 * `isUntargetable` (`BFOUNDATION.as:695-697`, `GameObject.as:98-100`). Every
 * other building the quake reaches takes it, walls, traps and scenery too.
 * 171 is this project's Christmas present (Beta 13), a prop as the Trojan
 * Horse (27) is.
 */
export const UNTARGETABLE_TYPES: readonly number[] = [27, 127, 139, 171];

/* ── Fomor (G3) ───────────────────────────────────────────────────────────── */

/**
 * Fomor's `_buff`: its `buffs` rung plus the power level's `bonusBuffs`
 * (`ChampionBase.as:154-159`), which its enrage aura is built from.
 *
 * Only the first rung is still added, at the power level every Fomor hatches
 * with (1, `CHAMPION_BASE_POWER`): the power levels above it are his new
 * abilities now (Monster Madness redesign, 27 Nov 2026), not Flash's bigger
 * rage, so a Fomor with abilities rages exactly as every live Fomor does.
 */
export const fomorBuff = (level: number, power: number): number => {
  const base = championStat(FOMOR_ID, "buffs", level);
  if (power < championBasePower(FOMOR_ID) || power <= 0) return base;
  const bonus = CHAMPION_PROPS[FOMOR_ID]?.props.bonusBuffs?.[0];
  return base + (typeof bonus === "number" ? bonus : 0);
};

/** `AOEEnrage(250, 1 + _buff * 2, _buff)` (`Fomor.as:18`). */
export const ENRAGE_RADIUS = 250;

/** How often the aura looks around, in ticks (`AOEEnrage.RANGE_CHECK_INTERVAL`). */
export const ENRAGE_INTERVAL = 30;

/** An enraged ally's speed and swing rate multiplier (`Enrage.as:21-25`). */
export const enrageMultiplier = (buff: number): number => 1 + buff * 2;

/**
 * An enraged ally's armour: `ArmorPropertyModifier(_buff)` over a base of 0
 * (`GameObject.as:55`), which `MonsterBase.modifyHealth` takes off every hit
 * as `1 - armor` (`MonsterBase.as:378-379`). A value outside (0, 1] is read
 * as 1 (`ArmorPropertyModifier.as:6-10`).
 */
export const enrageArmour = (buff: number): number => (buff > 1 || buff <= 0 ? 1 : buff);

/** How far Fomor looks for a wounded ally to follow (`Fomor.as:64`). */
export const FOMOR_BUFF_SEARCH = 1500;

/** Fomor looks again every 100 frames, and every 120 while idle (`Fomor.as:119`, `:217`). */
export const FOMOR_LOOK_FRAMES = 100;
export const FOMOR_IDLE_FRAMES = 120;

/** It lets a healed ally go on a frame divisible by 20 (`Fomor.as:204`). */
export const FOMOR_HEALED_FRAMES = 20;

/** It stops shooting when its ally drifts past 1.25 of its range (`Fomor.as:220`). */
export const FOMOR_DRIFT = 1.25;

/* ── Krallen (G5) ─────────────────────────────────────────────────────────── */

/**
 * Her loot aura needs the Krallen Hunt's 3x goal (owner, 13 Nov 2026): a
 * Krallen of any level, 1 to 5, whose player looted three times their hunt
 * goal carries it until the end of the next hunt
 * (`server/src/game-data/events/events.ts`, `KRALLEN_AURA_GOAL_TIMES`); every
 * other Krallen carries none. Flash gave `ProximityLootBuff`, her third
 * ability, to the Krallen whose player reached the second loot mark, 3x the
 * first (power level 2, `CHAMPIONCAGE.as:265`, `KOTHHandler.as:76-84`), at any
 * level. From 23 Oct to 13 Nov 2026 every Krallen of level 3 and up had it
 * without the 3x; from 13 to 15 Nov it needed level 3 too; levels 1-2 added
 * 15 Nov 2026 (owner: a level 1 Krallen won with the 3x must use it).
 */
export const KRALLEN_AURA_LEVEL = 1;

/**
 * Whether a champion carries the loot aura: an attacking Krallen from
 * {@link KRALLEN_AURA_LEVEL} whose aura was earned and running when the attack
 * began (`earned`, the log's `aura`, which the server stamps). A Krallen
 * defending from her cage never lifts the loot of the monsters attacking her
 * yard.
 */
export const hasLootAura = (
  id: string,
  level: number,
  friendly: boolean,
  earned: boolean,
): boolean =>
  id === KRALLEN_ID && !friendly && earned && Math.floor(level) >= KRALLEN_AURA_LEVEL;

/** The aura's radius: her `buffRadius` rung, on screen (`ProximityLootBuff.as:24`). */
export const krallenAuraRadius = (level: number): number =>
  championStat(KRALLEN_ID, "buffRadius", level);

/**
 * AURA STRENGTH, the one place to change it. What the aura adds to a looting
 * property at her levels 1 to 5, added as `LootingMultiplier` adds
 * (`LootingMultiplier.as:46-53`). An ordinary monster loots 0.5, a resource
 * hunter or champion 2.
 * - Level 5: Flash's own `1 + _buff` at her top `buffs` rung, 0.3
 *   (`ProximityLootBuff.as:51`): 1.3, so 0.5 becomes 1.8 (3.6 times) and a
 *   looter's 2 becomes 3.3 (1.65 times).
 * - Level 4: 0.9 (2.8 times, 1.45 times). Level 3: 0.5 (twice, 1.25 times).
 *   Owner, 2026-10-23; kept 13 Nov 2026.
 * - Level 2: 0.35 (1.7 times, 1.175). Level 1: 0.2 (1.4 times, 1.1 times).
 *   Owner, 15 Nov 2026.
 */
export const LOOT_AURA_BONUS: readonly number[] = [0.2, 0.35, 0.5, 0.9, 1.3];

/** What the aura adds to a looting property at her `level`, 0 below {@link KRALLEN_AURA_LEVEL}. */
export const lootAuraBonus = (level: number): number => {
  const rung = Math.floor(level) - KRALLEN_AURA_LEVEL;
  if (!(rung >= 0)) return 0;
  return LOOT_AURA_BONUS[Math.min(rung, LOOT_AURA_BONUS.length - 1)] ?? 0;
};

/** The aura looks around every 50 of her frames (`ProximityLootBuff.as:42`). */
export const LOOT_AURA_FRAMES = 50;

/* ── Krampus's frost aura (beta 10, frost tribe) ─────────────────────────── */


/**
 * The frost aura looks around every 30 ticks, as Fomor's enrage does
 * (`ENRAGE_INTERVAL`): everything of the other side inside its radius is
 * chilled, and everything it chilled that is no longer inside is let go.
 */
export const KRAMPUS_AURA_INTERVAL = 30;

/**
 * Owner, 27 Nov 2026: "frost aura slows nearby towers AND monsters"; 28 Nov
 * (desk frost-abil): "The aura should be invisible like fomor ... change aura
 * to reduce 'visibility range' of tower". The slow at Krampus's level, as a
 * share, now on the other side's MONSTERS only: a chilled monster moves and
 * swings that much slower. Towers are no longer slowed by it; they see less
 * far instead ({@link krampusSightCut}). Its `buffs` ladder, the boss's
 * (`wildChampions.ts` G6): PROPOSED 15% at level 1 up to 40% at level 6; a
 * player's own Krampus's (`championStats.ts` G7): 15% up to 30%. By id, so
 * each fights with his own.
 */
export const frostAuraSlow = (id: string, level: number): number =>
  championStat(id, "buffs", level);

/** The raid Krampus's (G6) slow at a level ({@link frostAuraSlow}). */
export const krampusAuraSlow = (level: number): number => frostAuraSlow(KRAMPUS_ID, level);

/**
 * The aura's radius of a Krampus (G6 or G7), in the engine's range space
 * (`buffRadius`): PROPOSED 200 to 300.
 */
export const frostAuraRadius = (id: string, level: number): number =>
  championStat(id, "buffRadius", level);

/** The raid Krampus's (G6) aura radius at a level ({@link frostAuraRadius}). */
export const krampusAuraRadius = (level: number): number => frostAuraRadius(KRAMPUS_ID, level);

/**
 * How much shorter a tower's sight is while its middle is inside Krampus's
 * aura, whole percent of its range, by level (owner, 28 Nov 2026: "reduce
 * 'visibility range' of tower? So they cant detect as far"). PROPOSED. Only
 * what the tower finds and keeps in its sights shrinks; a Quake Tower's blast
 * still reaches its full range once it fires.
 */
export const KRAMPUS_SIGHT_CUT = [10, 12, 14, 16, 18, 20] as const;

/** A level's entry of a six-level ladder, the top one past it. */
const krampusRung = (ladder: readonly number[], level: number): number =>
  ladder[Math.max(0, Math.min(ladder.length - 1, Math.floor(level) - 1))] ?? 0;

/** The sight cut at Krampus's level, whole percent. */
export const krampusSightCut = (level: number): number => krampusRung(KRAMPUS_SIGHT_CUT, level);

/*
 * Krampus's three active abilities (owner, 27 Nov 2026: "3 'active' abilities
 * similar to Korath"), beside his frost aura. The raid's Krampus (G6) gets
 * them by his level, as Korath's level gates his fireball and quake; a
 * player's own (G7) by the crystals spent on him ({@link krampusAbilities}).
 * The levels below are G6's.
 *
 * 1. Frostbite (every level): each blow and ice shard leaves
 *    frostbite on the monster or building it hit (`frost.ts`, the frost
 *    Fang's): {@link KRAMPUS_FROSTBITE_SHARE} of his damage a second for
 *    `FROSTBITE_SECONDS`, refreshed, never stacked. Korath's Burn. A blow on
 *    a tower also has a {@link krampusFreezeChance} chance (owner, 28 Nov
 *    2026: "Frostbite grants a chance to completely freeze buildings (prevent
 *    firing)") to freeze it solid for {@link krampusFreezeTicks}: it does
 *    nothing at all till it thaws (no shots, no reload).
 * 2. Ice Shards (level {@link KRAMPUS_ICE_SHARDS_LEVEL} and up): he hits
 *    flyers with a shard ({@link krampusShardDamage}, twice Korath's
 *    quarter-damage fireball) on its own, slower timer
 *    ({@link KRAMPUS_SHARD_DELAY_MULTIPLIER}), that lands
 *    {@link KRAMPUS_SHARD_HIT_TICKS} later and chills the flyer
 *    {@link KRAMPUS_SHARD_SLOW}% for {@link KRAMPUS_SHARD_SECONDS} s.
 *    Korath's Breath of Fire.
 * 3. Blizzard Stomp (level {@link KRAMPUS_BLIZZARD_LEVEL} and up): after
 *    three blows, Korath's quake (same reach and fall-off), and every tower
 *    whose middle is inside it acts {@link KRAMPUS_BLIZZARD_SLOW}% slower for
 *    {@link KRAMPUS_BLIZZARD_SECONDS} s (owner, 28 Nov 2026: "reduce to 30%").
 *    Korath's Fists of Doom.
 */
export const KRAMPUS_FROSTBITE_SHARE = 0.15;

/**
 * How many of Krampus's three abilities fight, in unlock order (1 Frostbite
 * with its tower freeze, 2 Ice Shards, 3 Blizzard Stomp); 0 for any other
 * champion. His frost aura and Unstoppable are not counted: they are
 * always on.
 *
 * - The raid's and the Wasteland's Krampus (G6) by his level, as before:
 *   Frostbite at every level, Ice Shards from {@link KRAMPUS_ICE_SHARDS_LEVEL},
 *   Blizzard Stomp from {@link KRAMPUS_BLIZZARD_LEVEL}.
 * - A player's own Krampus (G7) by the Monster Madness crystals spent on him
 *   (owner, 20 Dec 2026: "Krampus should get his 3 abilities from crystals,
 *   same as the others"): his power level, which hatches at 0 and holds his
 *   count as Korath's does (`championAbilities.ts` `powerForAbilities`,
 *   `services/events/championCrystals.ts`). Before this he fought by his
 *   level as G6 does; a battle fought under those rules sets his power to
 *   {@link krampusLevelAbilities} instead (`BattleOptions.krampusCrystals`).
 */
export const krampusAbilities = (id: string, level: number, power: number): number => {
  if (id === KRAMPUS_ID) return krampusLevelAbilities(level);
  if (id !== OWNED_KRAMPUS_ID) return 0;
  return Math.min(Math.max(Math.floor(power) || 0, 0), 3);
};

/** Krampus's abilities by his level, the raid boss's rule ({@link krampusAbilities}). */
export const krampusLevelAbilities = (level: number): number =>
  1 + (level >= KRAMPUS_ICE_SHARDS_LEVEL ? 1 : 0) + (level >= KRAMPUS_BLIZZARD_LEVEL ? 1 : 0);

/**
 * Whether a Krampus's blows and shards leave Frostbite, and his blows on a
 * tower may freeze it ({@link krampusFreezeChance}): ability 1
 * ({@link krampusAbilities}).
 */
export const hasFrostbite = (id: string, level: number, power: number): boolean =>
  krampusAbilities(id, level, power) >= 1;
export const KRAMPUS_ICE_SHARDS_LEVEL = 4;
export const KRAMPUS_SHARD_SLOW = 30;
export const KRAMPUS_SHARD_SECONDS = 2;

/*
 * The Ice Shards' pace (owner, 2 Dec 2026, Review Desk: "can we make krampus
 * ice shard attack slow, but increase damage? so overall DPS remains the
 * same, but with enough time to animate"; answers pace=x2, timer=own,
 * hit=cluster). Korath's fireball is untouched.
 *
 * - Pace: a shard every {@link KRAMPUS_SHARD_DELAY_MULTIPLIER} times the
 *   real gap between his blows (a 56-tick delay plus the tick that swings:
 *   57, so 114 ticks, about 1.43 s), shortened and stretched with it by
 *   whatever speeds or slows his swing (enrage, the Monster Speed Buff, a
 *   chill), so his damage a second at a flyer stays what it was.
 * - Timer: the shards' own. His blows at ground monsters and buildings keep
 *   their swing timer, as before; neither waits for the other.
 * - Hit: {@link KRAMPUS_SHARD_HIT_TICKS} after the shot, as the ice closes
 *   round the flyer, on that flyer wherever it has gone (it cannot miss);
 *   wasted if it is dead or gone by then; landed even if he has fallen
 *   since. The chill and the frostbite land with it.
 */

/** A shard comes once in this many of his blow gaps. */
export const KRAMPUS_SHARD_DELAY_MULTIPLIER = 2;

/** A shard deals this many times Korath's fireball share ({@link KORATH_FIREBALL_DIVISOR}). */
export const KRAMPUS_SHARD_DAMAGE_MULTIPLIER = 2;

/**
 * Ticks from the shot to the hit (0.5 s at 80 ticks a second): the damage,
 * chill and frostbite land then, and the drawing's number pops then
 * (`attack/iceShard/iceShardFx.ts` `iceShardLook`).
 */
export const KRAMPUS_SHARD_HIT_TICKS = 40;

/**
 * A shard's damage from his `damage`: twice the fireball's whole quarter,
 * 1924 / 2200 / 2336 at levels 4 / 5 / 6.
 */
export const krampusShardDamage = (damage: number): number =>
  Math.trunc(damage / KORATH_FIREBALL_DIVISOR) * KRAMPUS_SHARD_DAMAGE_MULTIPLIER;
export const KRAMPUS_BLIZZARD_LEVEL = 5;
export const KRAMPUS_BLIZZARD_SLOW = 30;
export const KRAMPUS_BLIZZARD_SECONDS = 3;

/** The chance a blow freezes the tower it hit, whole percent, by level. PROPOSED. */
export const KRAMPUS_FREEZE_CHANCE = [10, 12, 14, 16, 18, 20] as const;

/** How long a frozen tower stays frozen, seconds, by level. PROPOSED. */
export const KRAMPUS_FREEZE_SECONDS = [1.5, 1.5, 2, 2, 2.5, 2.5] as const;

export const krampusFreezeChance = (level: number): number =>
  krampusRung(KRAMPUS_FREEZE_CHANCE, level);
export const krampusFreezeTicks = (level: number): number =>
  Math.round(krampusRung(KRAMPUS_FREEZE_SECONDS, level) * TICKS_PER_SECOND);

/** The slow in whole percent, 0-90, for the towers' tick count (integers: same everywhere). */
export const frostSlowPercent = (id: string, level: number): number =>
  Math.max(0, Math.min(90, Math.round(frostAuraSlow(id, level) * 100)));

/** The raid Krampus's (G6) slow at a level, whole percent ({@link frostSlowPercent}). */
export const krampusSlowPercent = (level: number): number => frostSlowPercent(KRAMPUS_ID, level);

/* ── Counters: what a champion shrugs off (beta 10) ──────────────────────── */

/**
 * The champion pentagon (owner, 1 Dec 2026: "I dont want there to be a
 * popular champion simply based on how strong it is"): at level 6 with every
 * unlock each champion beats two and loses to two, through counters a player
 * can see.
 *
 * - Drull's Obsidian Hide (`championAbilities.ts`), once unlocked, also keeps
 *   off every burn (Korath's flame, a ranked Sabnox's burn, the Descent's yard
 *   burn), every chill (Krampus's frost aura, his Ice Shards, a frostball)
 *   and every frostbite (Krampus's, a frost Fang's).
 * - Korath's Inner fire comes with his Burn power ({@link KORATH_POWER_BURN}):
 *   frost can't chill or frostbite him.
 * - Krampus is Unstoppable: nothing stuns him. Gorgo's Ground Slam is the
 *   only stun on a monster or champion.
 *
 * A blocked effect is dropped whole, and the drawing pops an "immune" mark
 * over the champion (`BattleVisualEvent` `immune`).
 */
export type ImmuneTo = "burn" | "chill" | "frostbite" | "stun";

/** What {@link immuneTo} reads off a fighter: the engine's creep has all four. */
export interface ImmuneFighter {
  readonly monsterId: string;
  readonly champion: boolean;
  /** Gorgo's, Drull's and Fomor's unlocked abilities, 0 to 3. */
  readonly abilities: number;
  /** The champion's power level as its class reads it (`championPower`). */
  readonly power: number;
}

/** Whether `fighter` shrugs off `what` (see {@link ImmuneTo}). */
export const immuneTo = (what: ImmuneTo, fighter: ImmuneFighter): boolean => {
  if (!fighter.champion) return false;
  const id = fighter.monsterId;
  if (what === "stun") return isKrampus(id);
  const hide = id === DRULL_ID && hasAbility(id, fighter.abilities, "obsidianHide");
  if (what === "burn") return hide;
  return hide || hasFlame(id, fighter.power);
};
