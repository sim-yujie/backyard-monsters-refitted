import { createEndFacts, type EndFacts } from "./sessionEnd.js";
import {
  CHAMPION_RETARGET_FRAMES,
  DRULL_ID,
  ENRAGE_INTERVAL,
  ENRAGE_RADIUS,
  FLAME_INTERVAL,
  FLAME_SHARE,
  FLYING_START_FRAME_SPREAD,
  FOMOR_BUFF_SEARCH,
  FOMOR_DRIFT,
  FOMOR_HEALED_FRAMES,
  FOMOR_ID,
  FOMOR_IDLE_FRAMES,
  GORGO_ID,
  FOMOR_LOOK_FRAMES,
  KORATH_BREATH_HIT_TICKS,
  KORATH_ID,
  KRALLEN_ID,
  KRAMPUS_AURA_INTERVAL,
  KRAMPUS_BLIZZARD_SECONDS,
  KRAMPUS_BLIZZARD_SLOW,
  KRAMPUS_FROSTBITE_SHARE,
  KRAMPUS_SHARD_DELAY_MULTIPLIER,
  KRAMPUS_SHARD_HIT_TICKS,
  KRAMPUS_SHARD_SECONDS,
  KRAMPUS_SHARD_SLOW,
  isKrampus,
  krampusShardDamage,
  korathBreathDamage,
  korathBreathDelay,
  frostAuraRadius,
  krampusFreezeChance,
  krampusFreezeTicks,
  krampusSightCut,
  frostSlowPercent,
  LOOT_AURA_FRAMES,
  QUAKE_END_FRAME,
  QUAKE_FRAME_CYCLE,
  QUAKE_INNER_RANGES,
  QUAKE_RADIUS_RANGES,
  QUAKE_STRIKE_FRAME,
  QUAKE_SWINGS,
  START_FRAME_SPREAD,
  UNTARGETABLE_TYPES,
  buildingReachOf,
  championPower,
  enrageArmour,
  enrageMultiplier,
  flyerReachOf,
  fomorBuff,
  hasFireball,
  hasFlame,
  hasLootAura,
  hasFrostbite,
  hasQuake,
  krampusLevelAbilities,
  OWNED_KRAMPUS_ID,
  immuneTo,
  krallenAuraRadius,
  linearAreaDamage,
  lootAuraBonus,
} from "./champions.js";
import type { ImmuneTo } from "./champions.js";
import {
  FROSTBALL_RADIUS,
  FROSTBALL_TICKS,
  FROSTBITE_SECONDS,
  frostAreaRadius,
  frostAreaSlow,
  frostAreaTicks,
  frostballSlow,
  frostbiteShare,
  mergeChill,
} from "./frost.js";
import {
  AURORA_BEACON_TYPE,
  FROST_SPIRE_TYPE,
  HUSH_TOTEM_TYPE,
  ICICLE_LANCE_TYPE,
  LANCE_HALF_WIDTH,
  LANCE_PIERCE_KEEP,
  MORTAR_SLOW_SECONDS,
  RIME_REFREEZE_DELAY_SECONDS,
  RIME_REFREEZE_PER_SECOND,
  RIME_WALL_TYPE,
  SNOWBALL_MORTAR_TYPE,
  SPIRE_SLOW_SECONDS,
  beaconBuildingHeal,
  beaconDefenderHeal,
  lancePierce,
  mortarSlow,
  spireFreezeEverySeconds,
  spireFreezeSeconds,
  spireSlow,
  warmMultiplier,
} from "./frostmaw.js";
import {
  LASER_BURN_SECONDS,
  LASER_BURN_SHARE,
  ROOT_CHAMPION_SHARE,
  ROOT_HOLD_SECONDS,
  ROOT_IMMUNE_SECONDS,
  ROOT_TARGETS,
  ROOT_TOWER_TYPE,
  MIST_SECONDS,
  TWIN_TESLA_PERCENT,
  mistPoisons,
  type BrukkargPowers,
} from "./brukkarg.js";
import { brainBase } from "./brain.js";
import {
  ACID_SPIT_EVERY,
  ACID_SPIT_TICKS,
  BUBBLE_EVERY,
  BUBBLE_TICKS,
  CHEST_POUND_EVERY,
  CHEST_POUND_RETRY,
  FOMOR_ABILITY_RADIUS,
  GROUND_SLAM_BLOWS,
  HEALING_MIST_CHAMPION_SHARE,
  HEALING_MIST_EVERY,
  OBSIDIAN_HIDE_LAYERS,
  OBSIDIAN_HIDE_TICKS,
  STONE_SKIN_BELOW,
  STONE_SKIN_COOLDOWN,
  STONE_SKIN_TICKS,
  TWIN_BITE_BLOWS,
  acidSpitShare,
  bloodthirstShare,
  bubbleHealth,
  championAbilities,
  chestPoundRadius,
  chestPoundTicks,
  groundSlamRadius,
  groundSlamTicks,
  hasAbility,
  healingMistShare,
  obsidianHideShare,
  stoneSkinCut,
  twinBiteShare,
  type ChampionAbilityId,
} from "./championAbilities.js";
import {
  DECOY_BUILDING_REACH,
  DECOY_FRAME_TICKS,
  decoyPlan,
  decoyStandPoint,
  decoyTouchesBuilding,
} from "./decoy.js";
import type { DecoyPlan } from "./decoy.js";
import { DESCENT_BURN_INTERVAL, burnsInDescent, descentBurnShare } from "./descentBurn.js";
import { DECOY, JARS, VACUUM } from "./siege.js";
import type { SiegeId } from "./siege.js";
import {
  JAR_CHECK_TICKS,
  JAR_FRAMES,
  JAR_TOWER_TYPES,
  jarFrame,
  jarShot,
  jarsPlan,
  JAR_SHOT_MULTIPLIER,
} from "./jars.js";
import {
  VACUUM_FRAME_TICKS,
  VACUUM_TARGET_TYPES,
  shootsHose,
  vacuumGain,
  vacuumHoseY,
  vacuumLootCap,
  vacuumPlan,
  vacuumTake,
} from "./vacuum.js";
import type { VacuumPlan } from "./vacuum.js";
import type { BrainKey, BrainWeights, ChampionLesson } from "./brain.js";
import { CURIOUS_EVERY, habitMind, hasHabits } from "./habits.js";
import { buildPathGrid, cellOf, footprintCellAxis, GRID_WIDTH, pointTarget } from "./grid.js";
import {
  FOMOR_CROWD_CAP,
  FOMOR_CROWD_RANGE,
  GUN_TOWERS_MIN,
  HABIT_FEATURE_KEYS,
  MONSTER_HABIT_KEYS,
  NEAR_RANGE,
  QUAKE_CROWD_CAP,
  cannotBeat,
  exposure,
  focusFeature,
  stanceBonus,
  stanceWeights,
  threatFeature,
  towerPerTick,
} from "./stance.js";
import type {
  ChampionStance,
  HabitFeatureKey,
  HabitKey,
  StanceWeights,
  TargetFeatures,
} from "./stance.js";
import { mulberry32 } from "./rng.js";
import { REZGHUL_ID, SPLIT_CHILD_ID } from "./potential.js";
import {
  ATTACK_COUNTDOWN_SECONDS,
  BEHAVIOUR_SPEED,
  RAID_MAX_SECONDS,
  RAID_AFTER_LAST_WAVE_SECONDS,
  RAID_QUIET_SECONDS,
  BOMBS,
  type BombStats,
  bombParticleDamage,
  bombReaches,
  jamSecondsOn,
  CATAPULT_WARN_TICKS,
  puttyReach,
  TICKS_PER_SECOND,
  DECLARE_WAR_COUNTDOWN_SECONDS,
  MR2_FLINGER_LEVEL,
  RETARGET_TICKS,
  RETREAT_GRACE_SECONDS,
  STORAGE_TYPES,
  TARGET_GROUP,
  SPECIALIST_DAMAGE_MULTIPLIER,
  HUNT_DAMAGE_MULTIPLIER,
  TOWER_ACQUIRE_TICKS,
  TOWER_REARM_MULTIPLIER,
  TRAP_RETARGET_TICKS,
  TRAP_TRIGGER_RANGE,
  WILD_MONSTER_LOOT_DIVISOR,
  capacity,
  championAttackDelay,
  championByType,
  isWildChampion,
  championMode,
  championStat,
  championStatWithFood,
  fortifiedDamage,
  runeAuraRadius,
  runedDamage,
  runeSlowPercent,
  lootingMultiplier,
  isLootable,
  isWildMonsterAttack,
  storageFallLoot,
  storageScalar,
  withLowLevelBonus,
  monsterAttackDelay,
  monsterMovement,
  monsterRange,
  monsterStat,
  monsterTickSpeed,
  propsSizeOf,
  RAILGUN_BEAM_RADIUS,
  RAILGUN_MUZZLE_DROP,
  RAILGUN_REACH,
  RAILGUN_SEGMENT,
  RAILGUN_SEGMENTS,
  RAILGUN_TYPE,
  BALTHAZAR_ID,
  KING_WORMZER_ID,
  SABNOX_ID,
  GOBBARD_ID,
  GOBBARD_SPLASH_INNER,
  GOBBARD_SPLASH_RADIUS,
  GOBBARD_SPLASH_SHARE,
  HOUSING_BUNKER_INTERCEPTORS,
  HOUSING_BUNKER_TARGETS,
  HOUSING_BUNKER_TYPE,
  QUAKE_ANIM_FRAMES,
  QUAKE_FRAME_TICKS,
  QUAKE_TOWER_TYPE,
  quakeDamage,
  AERIAL_DEFENSE_TYPE,
  AERIAL_SHOT_TICKS,
  aerialSalvo,
  LASER_DROP,
  LASER_PULSE_TICKS,
  LASER_TICKS,
  LASER_TYPE,
  laserEnd,
  laserPulse,
  laserSweep,
  type LaserSweep,
  TESLA_CHARGE_END,
  TESLA_LOOP_END,
  TESLA_TICKS_PER_FRAME,
  TESLA_TYPE,
  TESLA_WIND_END,
  TESLA_ZAP_FRAMES,
  SPURTZ_CULL_FRAMES,
  FLASH_SPURTZ_HATCH,
  MAIN_YARD_SPURTZ_RELOAD,
  towerRateScale,
  type SpurtzHatchRule,
  SPURTZ_CULL_ROLL,
  SPURTZ_CULL_TICKS,
  SPURTZ_ID,
  SPURTZ_LOOK,
  SPURTZ_MAX_TARGETS,
  SPURTZ_MUZZLE_RISE,
  SPURTZ_RELOOK_FRAMES,
  SPURTZ_SCALE_MIN,
  SPURTZ_SCALE_SPREAD,
  SPURTZ_SCATTER,
  SPURTZ_SHOT_TICKS,
  SPURTZ_START_ANGLE,
  SPURTZ_SWITCH_ANGLE,
  isSpurtzCannon,
  seriesAtan2Degrees,
  seriesCos,
  seriesSin,
  spurtzBlastRadius,
  turnSpurtzBarrel,
  beamHits,
  towerHealthScale,
  towerShotDamage,
  specialistMultiplier,
  ticks,
  towerRange,
  towerStats,
  HEAVY_TRAP_TYPE,
  heavyTrapFlyerDamageAt,
  trapDamageAt,
  trapStats,
  tripsTrap,
  isKnownMonster,
} from "./stats.js";
import {
  canHit,
  TARGETS_ATTACKERS,
  TARGETS_DEFENDERS,
  TARGETS_FLYING,
  TARGETS_GROUND,
  TARGETS_INVISIBLE,
  CREEP_CELL_SIZE,
  createCreepIndex,
  defenseFlags,
  findBuildingTarget,
  findChampionTarget,
  unlootedForKrallen,
  canJam,
  isBunker,
  isFlyingMovement,
  oldStyleTargets,
  towerTargets,
  shellBlastTargets,
  QUAKE_TARGETS,
  TRAP_TARGETS,
} from "./targeting.js";
import {
  distanceSquared,
  fromIso,
  isMainTarget,
  rangePointOf,
  reachesBuilding,
  reachSquared,
  sightPointOf,
  screenDistanceSquared,
  screenOf,
  screenPointOf,
  towerScanPoint,
} from "./yard.js";
import type { Cart, EngineBuilding, EngineYard } from "./yard.js";
import {
  screenPxBlastDistance,
  screenPxCreepsSquared,
  screenPxToCornerSquared,
  towerHolds,
  yardToAnchorSquared,
  yardToCentreSquared,
} from "./reach.js";
import type { PathGrid } from "./grid.js";
import type { Rng } from "./rng.js";
import type { ChampionScoring, CreepHit, CreepIndex } from "./targeting.js";
import { numberOf } from "./types.js";
import type {
  CombatBuildingData,
  CombatBuildingDataMap,
  FlingEvent,
  RaidEvent,
  RaidGiant,
  MonsterLevels,
  MonsterRanks,
  ResourceAmounts,
  Roster,
} from "./types.js";
import {
  AIRBURST_BUILDING_RADIUS,
  AIRBURST_CREEP_RADIUS,
  BANDITO_ID,
  BANDITO_RADIUS,
  BLINK_HOPS,
  BOLT_ID,
  BOUNCE_RADIUS,
  BRAIN_ID,
  CRABATRON_ID,
  CRIT_MULTIPLIER,
  DAVE_ID,
  EYE_RA_ID,
  FANG_ID,
  FINK_ID,
  FINK_RADIUS,
  ICHI_ID,
  OCTO_ID,
  POKEY_ID,
  PROJECT_X_ID,
  SLIMEATTIKUS_ID,
  SPLIT_COPY_DAMAGE_SHARE,
  PROJECT_X_RADIUS,
  SWARM_SIZE,
  TERATORN_ID,
  VENOM_INTERVAL_SECONDS,
  WEAKEN_SECONDS,
  WORMZER_ID,
  WORMZER_RADIUS,
  airburstPercent,
  airburstRadius,
  banditoSpeedPercent,
  blinkRange,
  blinkRouteLimit,
  bounceCount,
  cloakDelaySeconds,
  critChance,
  daveRange,
  finkExtraTargets,
  projectXMultiplier,
  rankOf,
  splitCopyCount,
  splitCopyHealthShare,
  swarmSpeedShare,
  thornsShare,
  venomShare,
  weakenShare,
  wormzerMultiplier,
  GROKUS_ID,
  MALPHUS_ID,
  MOLOCH_RAID_RANKS,
  SABNOX_BURN_SECONDS,
  VALGOS_ID,
  VALGOS_WALL_RADIUS,
  ZAGNOID_ID,
  balthazarMonsterMultiplier,
  grokusRadius,
  grokusSplashShare,
  kingWormzerMultiplier,
  kingWormzerRadius,
  malphusDodgeChance,
  sabnoxBurnShare,
  spurtzFury,
  valgosExtraWalls,
  zagnoidHealShare,
} from "./specialMoves.js";

/** Half the grid, the cell of yard 0 (`PATHING`). */
const GRID_HALF = GRID_WIDTH >> 1;

/**
 * How far a giant's crowd lands from where it fell, in screen pixels for each
 * size it was drawn, across; half that up and down ({@link RaidEvent.giant}).
 */
const GIANT_BURST_SPREAD = 14;

/**
 * The yard middle of the grid cell nearest `value` along one axis, kept
 * within a building's own cells (`anchor` its grid anchor, `size` its extent).
 */
const ownCellMiddle = (
  value: number,
  anchor: number,
  size: number,
  footprintCells: boolean,
): number => {
  const first = footprintCells
    ? footprintCellAxis(anchor, GRID_WIDTH)
    : Math.trunc(anchor * 0.1 + GRID_HALF);
  const last = first + Math.ceil(size * 0.1) - 1;
  const cell = Math.trunc(value * 0.1 + GRID_HALF);
  return ((cell < first ? first : cell > last ? last : cell) - GRID_HALF) * 10 + 5;
};

/**
 * The deterministic battle: one fixed-timestep simulation both trees run.
 *
 * `docs/design/server-combat.md` §1.2 makes this engine the thing the Wild
 * Monster Baiter (issue #22) simulates with, the thing the web client's attack
 * renderer draws, and the thing the server replays in Phase B (§2.8). All three
 * must agree to the digest, so the engine takes its clock and its randomness as
 * inputs, iterates in one fixed order, and calls no transcendental function
 * (§3.4). It reads the world through `stats.ts` and mutates nothing outside the
 * {@link EngineYard} it is handed.
 *
 * One tick is 1/80 s (`stats.ts` `TICKS_PER_SECOND`). The order inside a tick
 * is fixed and is the order the client's `BASE.TickFast` runs its lists in:
 * traps, towers, bunkers, then creeps, each by ascending id, after the Laser
 * beams still sweeping, oldest first (fidelity note 16).
 *
 * ## What is simulated
 *
 * Creeps with their six target groups and their specialist multipliers; the
 * pathing grid and the wall that gets in the way; ranged and melee swings;
 * Eye-ra's blast; Slimeattikus splitting as it dies; the healers; Rezghul
 * raising the dead; towers with
 * their acquire delay, re-arm and splash, the Railgun's beam, the Laser's
 * sweeping beam, the Aerial Defense's salvo and the Tesla's charge and zaps;
 * the two traps; bunkers dispatching
 * defenders; resource bombs; loot out of harvesters and storage, hit by hit,
 * and the share of the pool a fallen storage building gives up; the countdown
 * and the retreat; a wild monster raid on the player's own yard (note 17); and
 * the Spurtz Cannon's burst of shells and the Spurtz they hatch (note 18).
 *
 * ## Fidelity notes — every place this is not Flash
 *
 * Each is a deliberate simplification, cited, and each is a candidate for a
 * later pass rather than a bug.
 *
 * 1. **Tower shells fly, as Flash's do, but from fresh.** The Cannon, Sniper,
 *    Aerial Defense, Inferno Cannon and Magma shots are shells that home on
 *    their target at half their `speed` a loop (`BTOWER.as:107`,
 *    `PROJECTILE.as`, `FIREBALL.as`) and hurt when they land; one whose target
 *    has died is wasted. The Laser, Tesla, Railgun and Quake hurt at once, as
 *    in Flash. Where it is not Flash: Flash pools its shells and a reused one
 *    keeps its old frame count and heading, where every shell here starts
 *    fresh (as the Spurtz's do, note 18); a flyer's height leaves out its
 *    five-pixel bob; and a shell at a monster that retreated is gone, as the
 *    monster is (note 7). A splash shell blasts where it lands, short of its
 *    target and, at a flyer, up in the air, as Flash's does; that one quirk
 *    hangs off {@link SHELL_BLASTS_WHERE_IT_LANDS}.
 * 2. **Unit steps use a normalised vector, not `cos(atan2(…))`.** The client
 *    advances `_tmpPoint`, a screen point, by `cos(atan2(dy, dx)) * speed` and
 *    the matching sine (`CreepBase.as:1679-1680`), which is the unit vector
 *    written the long way. The engine takes the same step on screen but
 *    divides by the length instead, because §3.4 rule 3 forbids trigonometry:
 *    two runtimes may round `atan2` differently and a digest cannot survive
 *    that. The values agree to within floating-point noise.
 * 3. **Spawn bearings are rejection-sampled.** `ATTACK.Spawn` places each
 *    creep at a random bearing and a random distance from the drop point, on
 *    screen, with `sin` and `cos` (`ATTACK.as:546-547`). The engine draws the
 *    bearing as a point in the unit square, rejected until it is inside the
 *    unit circle, and scales it to length with `sqrt`, which needs no
 *    trigonometry. The distance is drawn as the client draws it, uniform along
 *    the radius, so the scatter crowds the middle just as Flash's does
 *    ({@link scatterRadius}).
 * 4. **Flyers fly straight.** `findTarget` puts a flying creep on a ring 120
 *    units out and circles it in until it is within 170
 *    (`MonsterBase.as:1121-1158`), which costs two random draws per retarget.
 *    The engine flies straight at the target and uses the same 170 threshold.
 *    Flight paths differ; arrival times barely do.
 * 5. **Burrowers do not pick a side.** `_movement == "burrow"` picks one of a
 *    building's four sides at random (`MonsterBase.as:1093-1119`). The engine
 *    treats a burrower as a ground creep that ignores walls, which is the part
 *    that matters for damage. It does tunnel as Flash's does: underground and
 *    untargetable whenever it is not swinging ({@link tickBurrow}).
 * 6. **Only the closest target is routed to.** The client asks the grid for a
 *    route to the closest *and* the second closest and takes whichever answers
 *    first, because its flood is asynchronous (`MonsterBase.as:1163-1169`). The
 *    engine's flood answers within the tick, so it routes to the closest and
 *    the second is reported but unused.
 * 7. **Retreat removes a creep.** A creep with nothing left to attack, or one
 *    caught by the retreat at the end of the countdown, is taken off the field
 *    rather than walked to the edge (`ATTACK.as:237-240`). It deals no more
 *    damage either way.
 * 8. **Not modelled at all**, each because it is out of Map Room 2's scope:
 *    the Stronghold's four emitters (the siege weapons are, Inferno WP 6.5 to
 *    6.7, {@link BattleOptions.siege}), and the per-creep
 *    `_hitLimit`, even for a raid (note 17, owner decision 2026-10-06). A yard
 *    holding one of those buildings fires it as an ordinary single-target
 *    tower. The Monster Lab's moves (Brain's cloak, Bolt's blink, Fang's
 *    venom, Teratorn's bounces and the rest) are modelled since issue #352,
 *    with the owner's numbers (`docs/design/special-moves.md`).
 * 9. **The defence is supplied, and its rules are the owner's.** The defender's
 *    bunker blob is opaque to the server (§6 item 5), so
 *    {@link BattleOptions.bunkers} carries it, read off `buildingdata` by
 *    {@link bunkerGarrisons}; the caged champions come in as
 *    {@link BattleOptions.defenderChampions}. A bunker with no entry dispatches
 *    nothing and is not a valid group 4 or group 6 target, which is what an
 *    empty bunker is. The fight-back rules below are the owner's decisions of
 *    2026-09-29 (issue #195), not traced Flash:
 *    - An attacker turns on a defender that hits it or that comes within its
 *      reach, fights it until one of them dies, then goes back to buildings.
 *      Healers and Eye-ras do not. A ground attacker in melee cannot reach a
 *      flying defender. It walks straight at its foe, but an attacker on foot
 *      never steps into a standing wall to get there (patch 10.2, owner, desk
 *      gorgo-wall, 6 Dec 2026, fix B, {@link BattleOptions.wallStopsChase}):
 *      with a wall on the line and the foe out of its reach, it drops that
 *      foe and goes back to its building route, which mostly breaks the wall
 *      in its way. A foe within its reach it still strikes across the wall.
 *      Defenders keep walking through walls, as Flash's do: a creep or a
 *      champion that `defend`s routes with walls priced as open ground
 *      (`MonsterBase.as:1173-1185`, `PATHING.as:355-357`) or walks straight
 *      in close (`CreepBase.as:577-579`, `ChampionBase.as:486-488`).
 *      Krallen alone, since patch 8.6 (owner, 25 Nov 2026,
 *      {@link BattleOptions.flashKrallen}), turns as Flash's did: only on a
 *      defender that reaches or hits her, or strikes within 50 of her
 *      (`CreepBase.as:1106-1110`, `:1176-1203`); one merely in her reach is
 *      walked past. Flash's 50 counts the first five attackers by the
 *      striker, nearest first, and so does this.
 *    - A bunker's defender chases attackers inside the bunker's range and no
 *      further, walks back in when none is left, and can be sent out again.
 *      A bunker keeps its healers in. Every defender that dies is counted
 *      against its bunker ({@link BattleState.bunkerLosses}, issue #130), and
 *      {@link BattleState.bunkerGarrisons} is what each holds afterwards: a
 *      fallen bunker keeps only the defenders that were out.
 *    - The champion in the Champion Cage comes out at its stored health, at
 *      its level plus its food bonus, and fights on if the cage
 *      falls. When it comes out and what it chases are Flash's (note 14).
 *    - Towers, traps and bombs never hurt a defender.
 * 10. **Storage loot is not capped by the attacker's pool.** `ATTACK.Loot`
 *    clamps a gain to the attacker's storage cap (`ATTACK.as:696-710`); the cap
 *    is a property of the attacker's row, not the battle, so the audit derives
 *    it (§2.4 `lootOverCap`) and the engine reports the uncapped gain.
 * 11. **The looting property.** A creep loots at 0.5 and a resource
 *    specialist or a champion at 2 (`MonsterBase.as:260`, `CreepBase.as:224-226`,
 *    `ChampionBase.as:221`), Krallen included, whose `_lootMults` is never read
 *    (issue #178). Krallen's aura adds to it (note 12). The Vacuum's
 *    `lootBonus` is no looting property: it sucks the pool itself.
 * 12. **The champions' own behaviour (issue #222)**, from
 *    `com/monsters/monsters/champions/*.as` and the numbers in `champions.ts`:
 *    their target lists (`ChampionBase.findTarget`, Krallen's loot first) and
 *    100-frame look; Korath's fireball at flyers, his flame and his quake;
 *    Fomor's enrage aura, its following of wounded allies and its fireball's
 *    loot of 1; Krallen's loot aura; and the "Retreat" on a champion's own
 *    button, the `championRetreat` event. Only a ranged champion, or Korath
 *    with his fireball, can hit a flyer. A ground Fomor walks to the ally it
 *    follows by the grid, round walls, as Flash's `WaypointTo` does. Where the
 *    engine still parts from Flash: a champion that leaves walks straight back
 *    to its spawn point, and only so its aura lasts until it is off the field
 *    (otherwise note 7 holds); the flung Fomor's render-only first look on
 *    landing (`Fomor.as:13-16`) is not taken. A bunker's defenders still
 *    choose their quarry by the owner's rules of note 9; the caged champion
 *    by Flash's (note 14).
 * 13. **Modes (issue #220) are not Flash.** An attacking champion flung in
 *    Offensive or Defensive scores Flash's candidate lists rather than taking
 *    the closest (`stance.ts`); Hybrid, and a log that names no Mode, is the
 *    Flash champion. A defending champion has no Mode. The Mode's weights sit
 *    on the champion's learned brain (issue #219, `brain.ts`), which the log
 *    carries as the attack froze it; with `learn`, the battle also records
 *    each attacking champion's lesson, reading the field and changing nothing.
 * 14. **The caged champion defends as Flash's does (issue #260).** It waits in
 *    its cage at a random point (`CHAMPIONCAGE.as:623`, `:280-283`), off the
 *    field, and every {@link CAGE_LOOK_FRAMES} of its frames looks
 *    {@link CHAMPION_DEFEND_SCAN} around itself (`ChampionBase.tickBPen`,
 *    `:1055-1057`; `getTargetCreeps`, `:500-502`). It comes out at the nearest
 *    attacker it can hit, passing over one that is retreating and, unless it
 *    flies, an Eye-ra (`FindDefenseTargets`, `:504-534`). Out, it has no leash
 *    (`tickBDefend`, `:851-918`): it swings at its foe inside its range, keeps
 *    swinging until the foe is twice that away, and while it chases one it is
 *    not yet hitting looks again every {@link CHASE_LOOK_FRAMES} frames for a
 *    nearer one. When its foe dies it looks again from where it stands; with
 *    nobody left inside 800 it walks back to the cage (`changeModeCage`,
 *    `:295-303`), still looking every 200 frames, and goes back in when it
 *    gets there (`tickBCage`, `:1113-1137`), to come out again the same way.
 *    Where the engine parts from Flash: its frame count starts with the
 *    battle rather than with the yard's load; it walks straight at its foe
 *    and straight home, rather than pathing round walls or heading for where
 *    the foe is going (`interceptTarget`, `:462-498`); and back in the cage it
 *    stands where it stopped rather than pacing.
 *    A cage holding both a basic champion and a Krallen sends out both (issue
 *    #310): `SpawnGuardian` pens each at its own random point (`:619-655`;
 *    `CREATURES.addGuardian`, `:241-257`), so each waits, looks, fights and
 *    goes back in on its own, with its own health and tally, and both walk
 *    back to the same door.
 * 15. **The Tesla's frames are every second tick.** Its charge, zaps and
 *    wind-down run in an `ENTER_FRAME` handler (`BUILDING25.as:98`), so they
 *    count frames of the 40 fps stage, not loops, and skip catch-up frames
 *    (`GLOBAL._catchup`). The engine runs them on every second tick, which is
 *    a frame at the 80 loops a second it keeps ({@link TESLA_TICKS_PER_FRAME}).
 * 16. **The Laser's beam does not wobble with the clock.** Its length swings
 *    by a twentieth with `sin((duration / 4 + getTimer() / 1000) / 20)`
 *    (`LASER.as:104-105`), so in Flash it depends on how long the player had
 *    been running; the engine reads `getTimer()` as 0. Its beams tick at the
 *    start of a step rather than after the frame's loops (`EFFECTS.Tick`), so
 *    a beam pulses first on the tick after it is fired ({@link LASER_TYPE}).
 * 17. **Wild monster raids (issue #226, `docs/design/wild-raids.md` §6.2) and
 *    the Trojan Horse's army (issue #325, `docs/design/trojan-horse.md`
 *    §4-5).** A battle given {@link BattleOptions.raid} is a raid on the
 *    player's own yard, fought as a main yard and never as a wild camp. It
 *    takes `raid` events and nothing else, and no other battle takes them.
 *    Each wave spawns its raiders at the defender's own academy level for
 *    their type ({@link BattleOptions.defenderLevels}, an absent one level
 *    1), not Flash's level 0 (`CREATURES.as:243-255`), with plain stats
 *    otherwise: Flash's wild-raid x0.4 to x0.9 strength (`WMATTACK.as:729-753`)
 *    is the owner's to drop, and was dropped (owner decisions, 2026-10-05 and
 *    2026-10-06); the Trojan Horse keeps its own strength figure, x0.4 to
 *    x1.0 by the player's score, as {@link RaidEvent.strength} (absent, 1,
 *    so a wild raid is unchanged). They scatter in the disc the planner
 *    chose, with no recomputed radius. There is no hit limit (`_hitLimit`,
 *    `CreepBase.as:926-941`, dropped by owner decision 2026-10-06): a raider
 *    fights on like an attacker, until it dies or has nothing left to attack
 *    and retreats (note 7). There is no countdown: a wild raid's single wave
 *    lands at tick 0, so the raid ends as soon as no raider is left once one
 *    has come (`WMATTACK.as:331-347`); the Trojan Horse's army keeps landing
 *    for about 45.8 s, so {@link BattleOptions.raidSpawnsUntil} holds the
 *    fight open through the gaps between its spawns the way Flash's own horse
 *    did not (`BUILDING27.as:51-81`) — every wave must have landed, not only
 *    the field be empty. Either way the raid timer below caps it. Flash
 *    also ended a wild raid when no raider was still attacking, looting or
 *    hunting; a raider with nothing left to attack retreats and is gone (note
 *    7), so the two agree. A spawn off the pathing grid has no route, so the
 *    raider walks straight at its target until a look from on the grid
 *    routes it. Beta 10 (owner 27 Nov 2026, `wild-raids.md` §11): a
 *    threat-raised wild raid lands in timed groups from up to four sides,
 *    held open the same way (`raidSpawnsUntilOf`); a wave may bring a wild
 *    champion ({@link RaidEvent.champion}, which may leave after a set time)
 *    and a last wave with `retreat` sends every raider still here home.
 *    The raid timer (owner's pick A, desk raidtimer1, 20 Dec 2026), not
 *    Flash: once every wave has landed, a raid ends when
 *    {@link RAID_QUIET_SECONDS} pass with no building or monster losing
 *    health and no monster falling (either side), and in any case
 *    {@link RAID_AFTER_LAST_WAVE_SECONDS} after its last wave lands. It ends
 *    as the cap does, on the tick the time is up and without fighting it:
 *    damage and loot are what they were, and the raiders left are frozen in
 *    the battle (the screen walks them off, `walkOff.ts`). Hidden: nothing
 *    shows a countdown. An attack never reads it.
 * 18. **The Spurtz Cannon (issue #313, `SpurtzCannon.as`).** Its burst, the
 *    shells' flight and the hatching are Flash's, and its shells, unlike
 *    note 1, are in the air until they land. Where it is not Flash: a shell
 *    flies straight along its heading from its first loop (the pooled
 *    `FIREBALL`'s leftover frame and direction are not reproduced); each
 *    landing's blast is that shell's own size, damage and point, where Flash
 *    borrows the newest shell's; a fallen cannon stops firing at once, where
 *    Flash's finishes its burst at half damage (both the owner's calls,
 *    2026-10-06). The jar is not modelled; the tower overdrive is (note 19). The cull
 *    goes on once the cannon has fallen. A hatched Spurtz walks straight at
 *    its foe, and an attacker that hits it does not make it turn on that
 *    attacker. Its level is the defender's for it from
 *    {@link BattleOptions.defenderLevels}, else 1. Its damage and kills go on
 *    its cannon's report row; Flash has no such report.
 * 19. **The shop's boosts (`STORE.as:2431-2500`, {@link BattleOptions.buffs}).**
 *    Tower Overdrive multiplies every defending tower's shot by 1.25, the
 *    Spurtz Cannon's shells too (`BUILDING20.as:27-31` and the other towers),
 *    before the shot is cut to a whole number. Monster Overdrive multiplies
 *    a side's monsters' and champions' damage by 1.25 (`MonsterDust.as`), the
 *    defensive buff takes 30% off every hit they take, on top of any other
 *    armour (`BeastMode.as`, `ArmorPropertyModifier`), and the speed buff makes
 *    them walk 1.5 times as fast and swing 1.5 times as often
 *    (`HyperSpeed.as`). The defender's boosts are its yard's; the attacker's
 *    are its main yard's, copied at attack start (`GLOBAL.as:816-822`,
 *    `MonsterBase.updateBuffs`, `:799-845`), and a wild raid has none. Each
 *    runs for the whole seconds it had left at the start ({@link BuffSpan}),
 *    as in Flash: Tower Overdrive is looked at on every shot and stops the
 *    moment it runs out; a monster's boosts are the ones on when it joins the
 *    field, and it keeps them, since Flash never takes the modifiers off.
 * 20. **Walls block a shot on foot, as Flash's do (owner decision
 *    2026-10-23).** An attacker on foot shoots a building only with no
 *    standing Wall between it and the building's anchor, the target aside
 *    (`PATHING.LineOfSight`, `PATHING.as:573-597`; `CreepBase.as:735-748`,
 *    `ChampionBase.as:424-438`); until then it keeps walking its route, round
 *    the walls or to the wall in its way. A flyer shoots over them. Against a
 *    defender a monster, and Fomor even in the air (`Fomor.as:34-46`), needs
 *    the same clear line unless within 50 screen px; other champions do not
 *    (`ChampionBase.as:1461`). An attacking champion that a defending champion
 *    on the ground is at swings back from where it stands, however far and
 *    whatever is between (`ChampionBase.as:894`). A shot in flight never hits a wall, and towers
 *    and defenders shoot over walls as before. The flying monsters with a
 *    range heal rather than shoot, so Flash's check on them never bites.
 *
 * ## The random stream's order
 *
 * One stream. Before the first step each caged champion in turn draws its place
 * in its cage (four draws) and its start frame (one draw, and a second for a
 * flyer).
 * After that, drawn in the order the step runs: the bunkers' interceptor picks
 * (towers and traps draw nothing), then each creep in id order (its route's
 * scatter, a storage hit's resource pick), then the Slimeattikus Minis born at
 * the step's end.
 * An event draws when it is applied, before the next step: a fling draws each
 * creep's landing point in monster id order and then the champion's, followed
 * by the champion's start frame (one draw, and a second for a flyer). A raid
 * wave draws each raider's landing point in monster id order.
 */

/* ── Inputs ───────────────────────────────────────────────────────────────── */

/**
 * One thing the attacker did, at a tick.
 *
 * The union is `types.ts`'s {@link FlingEvent}, which is the §3.10 contract the
 * web client's attack flow (issue #32) builds against. The engine consumes it
 * directly rather than restating it, so the two cannot drift apart. A `siege`
 * event drops the Decoy, the Vacuum or the Jars at the attacker's level
 * ({@link BattleOptions.siege}); any other weapon, or one with no level, is
 * accepted and ignored (fidelity
 * note 8). A raid battle's waves are
 * the server's own {@link RaidEvent}s (fidelity note 17).
 */
export type AttackEvent = FlingEvent | RaidEvent;

/** A fling, narrowed out of the union. */
export type FlingDrop = Extract<FlingEvent, { kind: "fling" }>;

/** A resource bomb, narrowed out of the union. */
export type BombDrop = Extract<FlingEvent, { kind: "bomb" }>;

/** Everything a battle needs that the yard does not carry. */
export interface BattleOptions {
  /** The attack session's seed; the whole battle hangs off it. */
  readonly seed: number;
  /** Academy levels per monster id; an absent id is level 1. */
  readonly levels?: MonsterLevels;
  /** The attacker's player level, for the low-level loot bonus. */
  readonly playerLevel?: number;
  /** Declare War lengthens the countdown to 420 s (`GLOBAL.as:839-842`). */
  readonly declareWar?: boolean;
  /** What each bunker holds, keyed by building id (fidelity note 9). */
  readonly bunkers?: Readonly<Record<number, Roster>>;
  /**
   * The defender's levels: for the defenders a bunker sends out, which default
   * to the attacker's, and a Spurtz Cannon's Spurtz, which default to 1.
   */
  readonly defenderLevels?: MonsterLevels;
  /**
   * The attacker's Monster Lab ranks per monster id (issue #352): what its
   * flung monsters fight with. An absent id, or none at all, is rank 0, the
   * plain monster. A wild raid passes none.
   */
  readonly ranks?: MonsterRanks;
  /**
   * The defender's Lab ranks (issue #352): what a bunker's monsters fight
   * with. Never the attacker's; absent, they are rank 0.
   */
  readonly defenderRanks?: MonsterRanks;
  /**
   * The defender's champions in its Champion Cage (issues #195, #310): its
   * basic champion and its Krallen, each defending on its own, in the order
   * given. None, or an empty list, is no caged champion.
   */
  readonly defenderChampions?: readonly DefenderChampion[] | null;
  /**
   * Record each attacking champion's lesson for its learning brain (issue
   * #219, {@link BattleState.lessons}). Reads only: the battle, its random
   * stream and its checkpoints are the same with it or without it. The
   * server's landing replay sets it; nothing else needs to pay for it.
   */
  readonly learn?: boolean;
  /**
   * Fight a wild monster raid rather than an attack (fidelity note 17): the
   * raiders spawn at {@link defenderLevels} too, the player's own academy,
   * alongside their bunkers' defenders.
   */
  readonly raid?: boolean;
  /**
   * The last tick a raid wave is due (fidelity note 17): a raid does not end
   * merely because no raider is on the field, only once this tick is behind
   * it too (or the raid timer's limits, whichever comes first) — set it to
   * the last wave's own tick, not one past it, so the caller's own
   * `runTo(tick); apply(event)` for that wave still lands first. Absent, 0:
   * every wave has already landed, as a wild raid's single wave at tick 0
   * does. The Trojan Horse's army spreads its waves to about 45.8 s
   * (`docs/design/trojan-horse.md` §5), so it sets this to its last spawn.
   */
  readonly raidSpawnsUntil?: number;
  /**
   * The shop's boosts each side fights with (fidelity note 19), as the server
   * read them off the yards at attack start. None, or a side without any,
   * fights exactly as it did before the boosts existed. A wild raid's
   * attacker never has any.
   */
  readonly buffs?: BattleBuffs;
  /**
   * Map Room 2's neighbour defence bonus (`docs/mr2-neighbours.md`): what the
   * friendly cells around the defending cell add to its defence, as the attack
   * load froze it ({@link DefenceBonus}). Absent, or both parts 0, the battle
   * runs exactly as it did before the bonus existed.
   */
  readonly defenceBonus?: DefenceBonus;
  /**
   * The attacker's Siege Lab levels per weapon (Inferno WP 6.5 to 6.7): what a
   * `siege` event fights at. An absent weapon, or none at all, is level 0,
   * and its event is ignored, so a log from before the Decoy replays as it did.
   */
  readonly siege?: Readonly<Partial<Record<SiegeId, number>>>;
  /**
   * The Descent yard fought, 1 to 13 (Inferno WP 1.21): from yard 7 its burn
   * takes health from every surface monster (`descentBurn.ts`). Absent for
   * any fight outside the Descent, which then burns nothing.
   */
  readonly descentYard?: number;
  /**
   * Obey a fling log's wild champion (Krampus, `wildChampions.ts`). Only a
   * test or a dev practice fight sets it: no player owns one, the server's
   * audit refuses one, and without this the engine does not bring one on.
   * The game's own armies bring theirs through a raid wave instead.
   */
  readonly wildChampions?: boolean;
  /**
   * The attacking side is the frost tribe (`frost.ts`): its Eye-ras, Teratorns
   * and Fangs fight with frost. Only a test or a dev practice fight sets it:
   * no player owns a frost monster, and the server never sets it for an
   * attack. A frost raid says so on its waves instead ({@link RaidEvent.frost}).
   */
  readonly frostAttackers?: boolean;
  /**
   * The yard's own monsters are the frost tribe's (a frost camp's defenders,
   * `frost.ts`). The server sets it from the target it handed out, never from
   * the page; absent, they fight as themselves.
   */
  readonly frostDefenders?: boolean;
  /**
   * The monsters the yard's bunkers send out are the frost tribe's (a Frozen
   * Wasteland yard, owner 12 Dec 2026, desk bunker-frost B: "for the monsters
   * in the bunker i want them to be the frost variants"). Only a bunker's
   * defenders: a caged champion (the Wasteland's Krampus), a Spurtz and a
   * Slimeattikus's Minis fight as themselves. The server sets it on the
   * defence it serves (`DefenderForces.frostBunkers`); absent, they fight as
   * themselves.
   */
  readonly frostBunkers?: boolean;
  /** Overrides {@link SHELL_BLASTS_WHERE_IT_LANDS} for this battle; absent, it holds. */
  readonly shellBlastsWhereItLands?: boolean;
  /**
   * Overrides {@link FLASH_SPURTZ_HATCH}, how a Spurtz Cannon hatches Spurtz
   * on a player's main yard, for this battle (tests and balance runs); absent,
   * it holds. Other yards hatch as Flash's whatever this says.
   */
  readonly spurtzHatch?: SpurtzHatchRule;
  /**
   * Overrides {@link MAIN_YARD_SPURTZ_RELOAD}, how many times Flash's load and
   * reload a Spurtz Cannon takes on a player's main yard, for this battle
   * (tests and balance runs); absent, it holds. Other yards reload as Flash's
   * whatever this says.
   */
  readonly spurtzReload?: number;
  /**
   * Whether an attacking Krallen fights by Flash's two rules of patch 8.6
   * (owner, 25 Nov 2026; fidelity note 9): she keeps her route on her walking
   * look unless the new one is shorter, and turns only on a defender that
   * reaches or hits her or hits beside her ({@link fightsAsFlashKrallen}).
   * Absent or true, she does, as every page on these rules fights her. False
   * is the rule before, for an attack started under older rules (the server's
   * replay of its session, `battleReplayInput`), which plays as it was fought.
   */
  readonly flashKrallen?: boolean;
  /**
   * Whether health stays whole, as Flash's does: `setHealth` keeps it in a
   * `SecNum`, whose `Set` rounds it (`com/cc/utils/SecNum.as:27`), for a
   * monster, a champion (on the field or in its cage) and a building alike,
   * so 0.4 falls to 0 and 0.5 stands on 1. Without it a trap's fall-off left
   * a fraction, and the Quake Tower's `int(health)` clamp then left a monster
   * it should have killed alive on less than 1 health (player report, Reii,
   * 25 Nov 2026). Absent or true, it
   * stays whole; false is the rule before, for an attack started under older
   * rules (the server's replay of its session), which plays as it was fought.
   */
  readonly wholeHealth?: boolean;
  /**
   * Whether a Rezghul's zombie rises on a whole full health (patch 9.4,
   * owner's option 1, 30 Nov 2026), as a split copy does. A level 2 Rezghul
   * raises on 1.1 times the full health, and 2800 x 1.1 is 3080.0000000000005
   * in floating point, while whole health set the zombie's health to 3080:
   * it stood wounded by a sliver for ever, so Vorgs, Zafreeti and Fomor kept
   * healing it for nothing and left the really hurt alone. Absent or true,
   * the full health is rounded as the zombie rises (only while
   * {@link wholeHealth} holds); false is the rule before, for an attack
   * started under older rules (the server's replay of its session), which
   * plays as it was fought.
   */
  readonly wholeZombieHealth?: boolean;
  /**
   * Whether Korath fights with no powers whatever his power level (patch 9.6,
   * owner, 1 Dec 2026: "remove all abilities for korath in BETA 9"): no Burn
   * flame, no Breath of Fire at a flyer, no Fists of Doom quake, attacking or
   * caged. Beta 10 gives his powers back, unlocked with event gems, so here
   * only true takes them away: the server's replay of an attack whose session
   * was minted under 9.6's rules (`8021e5803bbdf2e4`), which plays as it was
   * fought. Absent or false, he fights with the powers his power level gives,
   * as every page and the server fight a new attack.
   */
  readonly powerlessKorath?: boolean;
  /**
   * Whether an attacker on foot keeps out of standing walls when it turns on a
   * defender (patch 10.2, owner, desk gorgo-wall, 6 Dec 2026, fix B): while
   * the defender is out of its reach and a standing wall lies on the straight
   * line to it ({@link PathGrid.walkClear}), it does not chase that defender
   * and keeps to its building route; within its reach it still strikes across
   * the wall. Before, it walked straight at its foe through any wall (issue
   * #195; Gorgo was seen crossing a wall to a bunker's D.A.V.E.s). Flyers and
   * burrowers are not on foot. Absent or true, walls stop the chase; false
   * is the rule before, for an attack started under older rules (the
   * server's replay of its session), which plays as it was fought.
   */
  readonly wallStopsChase?: boolean;
  /**
   * A Frostmaw yard of the Frozen Wasteland (`frostmaw.ts`): warm attackers
   * (fire, Inferno, Korath) hit {@link WARM_BONUS_PERCENT} harder, and with
   * no Champion Cage the caged champion (the Ice Throne's Krampus) defends
   * from the Town Hall. The Frostmaw defences fight in any yard they stand
   * in; this is only the yard's own rules. The server sets it from the
   * target it handed out, never from the page.
   */
  readonly frostmaw?: boolean;
  /**
   * Whether a building holds the pathing cells whose corner lies in its
   * footprint (owner, 9 Dec 2026; `PathGridOptions.footprintCells`). A creep
   * walks along cell corners, so a building whose anchor ends in 5, off
   * Flash's 10-unit lattice, used to leave the cell past its far edge open
   * though half of it lay under the building: Gorgo walked along a wall line
   * 5 units inside it and stopped inside it to break a wall (yardtester's
   * yard, 6 Dec 2026). On the lattice the cells are the same. Absent or true,
   * the cells are the footprint's; false is the rule before, for an attack
   * started under older rules (the server's replay of its session), which
   * plays as it was fought.
   */
  readonly footprintCells?: boolean;
  /**
   * Whether Fomor's "Aerial Defense first" habit is real (patch 11.4, owner's
   * pick A, 12 Dec 2026, reported by Nikoooo): while an attacking Fomor has
   * the habit (`aerial` above 0) and an Aerial Defense stands that counts for
   * it (it shoots him, or a flier of his side is out), he goes for an Aerial
   * Defense first, and backs a wounded monster only while that monster is
   * itself hitting an Aerial Defense. Before, he backed the nearest wounded
   * monster whatever it hit, and the habit only took its few distance units
   * off an Aerial Defense's score when he picked his own building, so it
   * changed nothing. Absent or true, the habit is real; false is the rule
   * before, for an attack started under older rules (the server's replay of
   * its session), which plays as it was fought.
   */
  readonly fomorAerialFirst?: boolean;
  /**
   * Whether an attacking Fomor in Defensive stays with his side's biggest
   * group while nobody is hurt (patch 13.3, owner, 25 Dec 2026, reported by a
   * player): he follows the monster with the most others round it, healers
   * not counted, and takes on the building it is on. Before, he picked his
   * own building whenever nobody was hurt, often a resource building far from
   * his monsters. A hurt monster still comes first, and so does his "Aerial
   * Defense first" habit; Hybrid and Offensive are as they were. Absent or
   * true, he stays; false is the rule before, for an attack started under
   * older rules (the server's replay of its session), which plays as it was
   * fought.
   */
  readonly fomorStays?: boolean;
  /**
   * Whether a player's own Krampus (G7) fights with the abilities the Monster
   * Madness crystals unlocked (owner, 20 Dec 2026, patch 12.4): his power
   * level is his count, 0 to 3, so at 0 he has no Frostbite and no freeze
   * (`champions.ts` `krampusAbilities`). Absent or true, that is the rule;
   * false is the rule before, which gave him the raid Krampus's abilities by
   * his level, for an attack started under older rules (the server's replay
   * of its session), which plays as it was fought. The raid's Krampus (G6)
   * fights by his level under both.
   */
  readonly krampusCrystals?: boolean;
  /**
   * Whether a Housing Bunker's defender that walks back in keeps the health it
   * has, and comes out again with it (bug #103, patch 12.5). In Flash it is
   * the same monster throughout: an Inferno creature home again stays on the
   * field (`CreepBase.tickBBunker`, `CreepBase.as:1448`), and nothing heals
   * it. Before, it went back as a bare count and the next one out was whole,
   * so a King Wormzer could be worn down over and over and never die. A
   * Monster Bunker's still come out whole, as Flash spawned them anew
   * (`BUILDING22.as:414`). Absent or true, the health is kept; false is the
   * rule before, for an attack started under older rules (the server's replay
   * of its session), which plays as it was fought.
   */
  readonly housedWounds?: boolean;
  /**
   * Whether an attack on a player's outpost takes only what the owner's bank
   * holds (owner, 22 Dec 2026). An outpost's producers are given a stock to be
   * robbed of ({@link outpostHarvesterStock}) that the owner never banked;
   * Flash paid it out whatever the bank held. Now it only says how much one
   * producer can give: the resources themselves come from the bank, as a
   * storage hit's do, and stop when it is empty. And a storage hit takes from
   * the owner just what it pays the attacker, without the tenth that Flash
   * took and gave to nobody. So on an outpost the attacker's gain, before the
   * low-level bonus, is the owner's loss. No other yard reads it. Absent or
   * true, that rule; false is the one before, for an attack started under
   * older rules, which plays as it was fought.
   */
  readonly outpostBank?: boolean;
  /**
   * What a Brukkarg War yard has beyond a player's (`brukkarg.ts`, beta 13):
   * Twin Teslas, Burning Lasers, the poison mist. The Root Tower is a type
   * of its own and needs nothing here. The server sets it from the event yard
   * it handed out, never from the page; absent, a yard fights as a player's.
   */
  readonly brukkarg?: BrukkargPowers;
}

/**
 * The boosts one side's shop items give it in a battle (fidelity note 19):
 * Tower Overdrive (`TOD`), Monster Overdrive (`MOD`), the Monster Defensive
 * Buff (`MDOD`) and the Monster Speed Buff (`MSOD`). Each is a {@link BuffSpan}
 * or absent.
 */
export interface SideBuffs {
  /** Tower Overdrive: the side's towers do {@link TOWER_OVERDRIVE} times the damage. */
  readonly towerDamage?: BuffSpan;
  /** Monster Overdrive: its monsters do {@link MONSTER_OVERDRIVE} times the damage. */
  readonly monsterDamage?: BuffSpan;
  /** Monster Defensive Buff: its monsters take {@link MONSTER_ARMOUR_BUFF} off every hit. */
  readonly monsterArmour?: BuffSpan;
  /** Monster Speed Buff: its monsters walk and swing {@link MONSTER_SPEED_BUFF} times as fast. */
  readonly monsterSpeed?: BuffSpan;
}

/**
 * How long a boost runs (fidelity note 19): the whole seconds it had left
 * when the battle began, its end `e` less the start, or `true` for the whole
 * battle, which is what a defence frozen before boosts could run out holds;
 * `false` is off.
 */
export type BuffSpan = boolean | number;

/**
 * Whether a boost is on at `tick`: Flash's `boost.Get() >= GLOBAL.Timestamp()`
 * (`BUILDING20.as:29`, `MonsterBase.as:802`), with the clock in whole seconds
 * from the battle's start.
 */
export const buffOn = (span: BuffSpan | undefined, tick: number): boolean =>
  span === true || (typeof span === "number" && Math.trunc(tick / TICKS_PER_SECOND) <= span);

/**
 * A defence bonus as fractions (`docs/mr2-neighbours.md`): `damage` 0.08 makes
 * every tower shot 1.08 times as hard, on top of Tower Overdrive; `hp` 0.08
 * makes every building take 1 / 1.08 of each hit, as if it had 1.08 times its
 * health, after fortification. Neither changes a building's stored health, its
 * health bar's ceiling or the loot it holds: it only takes longer to empty.
 */
export interface DefenceBonus {
  readonly damage?: number;
  readonly hp?: number;
  /**
   * Tower range, from a Map Room 2 land feature (`landFeatures.ts`): -0.1
   * makes every tower reach `int(range * 90 / 100)`, after the cell's height.
   */
  readonly range?: number;
  /**
   * Trap damage, from the defender's alliance constellations (beta 7,
   * `allianceDefenceBonus` in `defence.ts`): 0.1 makes every trap blast 1.1
   * times as hard. Absent or 0, traps hit exactly as they always did.
   */
  readonly trap?: number;
}

/**
 * One part of a {@link DefenceBonus} as the battle uses it: 0 when absent or
 * unreadable, and 0 for -100% or less, which no table gives. A land feature
 * can lower a part (marsh: -10% health), so a share between -1 and 0 counts.
 */
export const bonusShare = (share: number | undefined): number =>
  typeof share === "number" && Number.isFinite(share) && share > -1 ? share : 0;

/** Each side's boosts ({@link SideBuffs}); the attacker's towers never fire. */
export interface BattleBuffs {
  readonly attacker?: SideBuffs;
  readonly defender?: SideBuffs;
}

/** Tower Overdrive's damage multiplier (`BUILDING20.as:29-31`). */
export const TOWER_OVERDRIVE = 1.25;
/** Monster Overdrive's damage multiplier (`MonsterDust.k_value`). */
export const MONSTER_OVERDRIVE = 1.25;
/**
 * The Monster Defensive Buff's armour: the share of each hit shrugged off
 * (`BeastMode.k_value`).
 */
export const MONSTER_ARMOUR_BUFF = 0.3;
/** The Monster Speed Buff's move and swing multiplier (`HyperSpeed.k_value`). */
export const MONSTER_SPEED_BUFF = 1.5;

/** The champion a Champion Cage holds, as the defender's save keeps it (issue #195). */
export interface DefenderChampion {
  /** The champion type, `t` in the save (`G{t}`). */
  readonly t: number;
  /** Its level, `l`. */
  readonly l: number;
  /** The health it has now, which is what it comes out with. */
  readonly hp: number;
  /** Its power level, `pl`, 0 to 3, which gates its abilities. */
  readonly pl?: number;
  /** Its food-bonus rank, `fb`, 0 to 3, which picks its `bonus*` stats. */
  readonly fb?: number;
}

/* ── Outputs ──────────────────────────────────────────────────────────────── */

/** What one tower did, which issue #22's per-tower report asks for (§6 item 14). */
export interface TowerReport {
  readonly id: number;
  readonly type: number;
  readonly level: number;
  /** Health actually removed, after fortification. */
  damageDealt: number;
  shots: number;
  kills: number;
  /** The tick of its first shot, or null while it has not fired (issue #22). */
  firstShotTick: number | null;
  /** The tick it fell, or null while it stands (issue #22). */
  destroyedTick: number | null;
}

/** What one trap that went off did (issue #22). */
export interface TrapReport {
  readonly id: number;
  readonly type: number;
  /** The tick it went off. */
  readonly tick: number;
  /** Health it removed from creeps, attackers or not. */
  damageDealt: number;
  kills: number;
}

/**
 * What one bunker's garrison did (issue #22): the defenders it sent out, the
 * health they took off attackers and the attackers they finished. A creep a
 * defender leaves behind (a Slimeattikus Mini, a zombie) fights for nobody's
 * tally.
 */
export interface BunkerReport {
  readonly id: number;
  readonly level: number;
  sent: number;
  damageDealt: number;
  kills: number;
  /** The tick it fell, or null while it stands. */
  destroyedTick: number | null;
}

/** What one caged champion did once out (issues #22, #310), its flame included. */
export interface DefenderChampionReport {
  /** The champion type, as {@link DefenderChampion.t}. */
  readonly t: number;
  /**
   * Its health (issue #195): what it came out with less what it took, 0 when
   * it died, its stored health when it never came out.
   */
  hp: number;
  damageDealt: number;
  kills: number;
}

/**
 * One attacking monster type, or one champion, over the battle (issue #22).
 * Monsters are one row per monster id; each champion is its own row.
 */
export interface AttackerReport {
  /** The monster id, `C1`..`C19`, or the champion's `G1`..`G5`. */
  readonly monsterId: string;
  readonly champion: boolean;
  readonly level: number;
  /** Flung by the attacker. */
  sent: number;
  /** Born on the field rather than flung: Slimeattikus Minis and zombies. */
  spawned: number;
  /** Died, an Eye-ra's own blast included; one that walked home is not lost. */
  lost: number;
  /** Health it took off buildings, after fortification. */
  buildingDamage: number;
}

/** The battle at one moment. */
export interface BattleState {
  readonly tick: number;
  /** Every building below full health, `id -> int(health)` (`BFOUNDATION.as:452-455`). */
  readonly health: Record<string, number>;
  /** Ids at zero health, ascending. */
  readonly destroyedIds: readonly number[];
  /** Trap ids that went off, ascending. */
  readonly firedTraps: readonly number[];
  /** What the attacker gained, before the storage cap (fidelity note 10). */
  readonly loot: ResourceAmounts;
  /** What the defender lost, which is the gain before every scalar. */
  readonly defenderLoss: ResourceAmounts;
  readonly creepsFlung: number;
  readonly creepsAlive: number;
  readonly creepsKilled: number;
  /**
   * The champion's remaining health, or null when none was flung. Zero only
   * when it died; a champion that retreated or walked home keeps the health
   * it left the field with. With two champions on the field this is whichever
   * one the last step touched; {@link championsHp} keeps them apart.
   */
  readonly championHp: number | null;
  /**
   * Every flung champion's health, keyed by champion id (`G1`..`G5`), empty
   * when none was flung. The same rule as {@link championHp}: zero only for a
   * death. An attack may field one ordinary champion and Krallen together
   * (`client/scripts/UI_TOP.as:336-347`), and `championHp` alone cannot tell
   * the two apart, so a caller that writes champions back reads this.
   */
  readonly championsHp: Readonly<Record<string, number>>;
  readonly towers: readonly TowerReport[];
  /** Draws taken from the battle's random stream, a cheap divergence tripwire. */
  readonly rngDraws: number;
  readonly over: boolean;
  /**
   * Each bunker's defenders that died, by building id and monster id; a bunker
   * that lost none is absent (issue #130). A defender that dies is gone from
   * its bunker for good, and one that lives is still counted in it
   * (`CreepBase.as:1004-1030`), so this is what the attack takes off the
   * garrison. Not a checkpoint value: the creeps it counts are already there.
   */
  readonly bunkerLosses: Readonly<Record<number, Readonly<Record<string, number>>>>;
  /**
   * What each supplied bunker holds after the battle, by building id and
   * monster id (issue #195): what it never sent, plus the defenders still out,
   * who walk back in; a fallen bunker keeps only the ones that were out. Empty
   * when no bunker was supplied.
   */
  readonly bunkerGarrisons: Readonly<Record<number, Readonly<Record<string, number>>>>;
  /** Each trap that went off, in the order they did (issue #22). */
  readonly traps: readonly TrapReport[];
  /** Each bunker on the field at the start, by id (issue #22). */
  readonly bunkers: readonly BunkerReport[];
  /**
   * Each caged champion's health and tally (issues #22, #195, #310), in the
   * order {@link BattleOptions.defenderChampions} gave them; empty when there
   * is none to defend.
   */
  readonly defenderChampions: readonly DefenderChampionReport[];
  /** Every attacker row: monsters by id, then champions in the order flung (issue #22). */
  readonly attackers: readonly AttackerReport[];
  /**
   * What each attacking champion learned (issue #219, `brain.ts`), in the
   * order they were flung; present only for a battle run with
   * {@link BattleOptions.learn}. Not a checkpoint value.
   */
  readonly lessons?: readonly ChampionLesson[];
}

/**
 * A defending champion waiting in its Champion Cage, as {@link Battle.cagedChampions}
 * gives it (bug report #47): its type and level, and the yard point it stands
 * on in there, which is where it comes out from. Drawing only.
 */
export interface CagedChampionSnapshot {
  /** The champion type, `t` in the save (`G{t}`). */
  readonly t: number;
  /** Its level, `l`. */
  readonly l: number;
  /** Where it waits, in yard units, as {@link CreepSnapshot.ix} and `iy`. */
  readonly ix: number;
  readonly iy: number;
}

/**
 * One creep as the live renderer sees it (issue #32, WP5).
 *
 * A read-only copy taken by {@link Battle.creeps}; nothing the renderer does
 * with it reaches the simulation. Positions are yard units, the space
 * `buildingdata.X/Y` and a fling's `x`/`y` are in; the renderer draws them
 * through `toIso` like a building.
 */
/** A frost Eye-ra's frost area on the ground ({@link Battle.frostAreas}). */
export interface FrostArea {
  /** The burst's yard point. */
  readonly ix: number;
  readonly iy: number;
  /** Radius in yard units (cartesian, as a tower's range). */
  readonly radius: number;
  /** The tick it burst on and the tick it melts on. */
  readonly from: number;
  readonly until: number;
}

export interface CreepSnapshot {
  readonly id: number;
  /** The creature id: `C1`, `G1`. */
  readonly monsterId: string;
  readonly level: number;
  readonly champion: boolean;
  /** A bunker's defender rather than an attacker. */
  readonly friendly: boolean;
  readonly ix: number;
  readonly iy: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly flying: boolean;
  /** `attacking` while it swings at what it is on; `walking` otherwise. */
  readonly state: "walking" | "attacking";
  /** The building it is on, or -1. */
  readonly targetBuilding: number;
  /** The creep it is on — a defender's quarry — or -1. */
  readonly targetCreep: number;
  /** Korath's flame (issue #222) or the Descent burn (Inferno WP 1.21) is on it. */
  readonly burning?: boolean;
  /** Inside Fomor's enrage aura: faster, and harder to hurt. */
  readonly enraged?: boolean;
  /** Under a putty bomb's boost: drawn with a pink glow. */
  readonly puttied?: boolean;
  /** Inside Krallen's loot aura. */
  readonly lootBoosted?: boolean;
  /** Inside Krampus's frost aura: slower (beta 10). Absent when not. */
  readonly chilled?: boolean;
  /** Frozen solid by a Frostmaw Frost Spire's freeze pulse (`frostmaw.ts`). Absent when not. */
  readonly iced?: boolean;
  /** One of the frost tribe's (`frost.ts`): drawn in its frost skin. Absent when not. */
  readonly frost?: boolean;
  /** Frostbitten by a frost Fang (`frost.ts`). Absent when not. */
  readonly frostbitten?: boolean;
  /** Korath standing in his quake. */
  readonly quaking?: boolean;
  /** Its Monster Lab rank, 1 to 3; absent at rank 0 (issue #352). */
  readonly rank?: number;
  /** A Brain that cannot be targeted: drawn see-through (issue #352). */
  readonly invisible?: boolean;
  /** A Wormzer tunnelling: drawn as nothing but its dirt, and untargetable. */
  readonly burrowed?: boolean;
  /** A Bolt in mid-blink, flickering and untargetable (issue #352). */
  readonly blinking?: boolean;
  /** Fang's venom stacks on it; absent when it is not poisoned (issue #352). */
  readonly poisonStacks?: number;
  /** Malphus mid-hop over a wall: ticks since it took off, under {@link HOP_TICKS}. */
  readonly hop?: number;
  /** A ranked Pokey in a swarm of 5 or more on one target, swinging faster (Lab "Swarm"). */
  readonly swarming?: boolean;
  /** Oozed by an Octo-ooze it killed: dealing less damage for a while (Lab "Weakening Ooze"). */
  readonly weakened?: boolean;
  /** A copy a ranked Slimeattikus left as it died (Lab "Split"): drawn small, split-marked. */
  readonly splitCopy?: boolean;
  /** A raid's giant (`RaidEvent.giant`): drawn this many times its usual size. */
  readonly giantSize?: number;
  /** Raised by a Rezghul (`Zombiefy.as:26-34`): drawn grey, with green sparks. */
  readonly zombie?: boolean;
  /** Gorgo under his Stone Skin (`championAbilities.ts`). */
  readonly stone?: boolean;
  /** Stunned by Gorgo's Ground Slam: it neither moves nor swings. */
  readonly stunned?: boolean;
  /** Inside a Fomor's Bubble: the damage it still soaks up. */
  readonly shield?: number;
  /** Marked by a Fomor's Acid Spit: every blow on it does more. */
  readonly marked?: boolean;
  /** Drull's Obsidian Hide: the scale layers he wears, 1 to 5. */
  readonly scales?: number;
  /** Held to the spot by the roots of a Root Tower, this building id (`brukkarg.ts`). */
  readonly rootedBy?: number;
  /** In a Brukkarg yard's poison mist, which it feels. */
  readonly misted?: boolean;
}

/** A shot of Brukkarg's catapult ({@link Battle.catapultShots}), drawing only. */
export interface CatapultAim {
  /** Its `BOMBS` id. */
  readonly id: string;
  /** The middle of the blast, yard units. */
  readonly x: number;
  readonly y: number;
  /** The tick the red ring went down, and the tick the shot is fired. */
  readonly aimedAt: number;
  readonly firesAt: number;
}

/**
 * Something the renderer draws a moment for: a tower firing, a creep
 * swinging, a creep taking damage, a creep dying.
 *
 * Kept for {@link VISUAL_MEMORY_TICKS} ticks and read back through
 * {@link Battle.recentEvents}; never folded into the checkpoint.
 */
export type BattleVisualEvent =
  | {
      readonly kind: "shot";
      readonly tick: number;
      readonly towerId: number;
      readonly creepId: number;
      /** Where the shot landed: the creep's yard position that tick. */
      readonly ix: number;
      readonly iy: number;
      /**
       * The Railgun's beam (issue #261): the line it hurt along, from its
       * muzzle to 1,600 screen px on, in yard units. Absent for other towers.
       */
      readonly beam?: BeamLine;
      /**
       * The Laser's beam (issue #267): from its origin, below the tower, to
       * the target's point when it fired, in yard units. The beam sweeps on
       * from there for {@link LASER_TICKS} ticks ({@link laserSweep},
       * {@link laserEnd}); its pulses arrive as `hurt`s. Absent for other towers.
       */
      readonly sweep?: BeamLine;
      /**
       * A Spurtz Cannon's shell (issue #313): from its muzzle to the ground
       * point it goes off at, in yard units, landing on `landTick`. It hurts
       * whatever is round it then, not `creepId`, which is only what the
       * barrel aimed at. Absent for other towers.
       */
      readonly lob?: LobLine;
      /**
       * A Frostmaw Icicle Lance's icicle (`frostmaw.ts`): from the tower's
       * scan point to where it stops, its range on or its last monster, in
       * yard units. It hurt every monster it went through at once; the
       * drawing flies it along the line. Absent for other towers.
       */
      readonly icicle?: BeamLine;
    }
  | {
      /**
       * A Frostmaw tower's pulse (`frostmaw.ts`): a Frost Spire's freeze
       * (`"freeze"`) or an Aurora Beacon's heal (`"heal"`) round the tower,
       * `radius` yard units. Drawing only.
       */
      readonly kind: "frostPulse";
      readonly tick: number;
      readonly towerId: number;
      readonly what: "freeze" | "heal";
      readonly radius: number;
    }
  | {
      /**
       * A heal a Frostmaw Hush Totem stopped (`frostmaw.ts`): the monster at
       * `creepId` could not be healed. Drawing only.
       */
      readonly kind: "hushed";
      readonly tick: number;
      readonly creepId: number;
      readonly ix: number;
      readonly iy: number;
    }
  | {
      /** A Root Tower's roots caught this monster (`brukkarg.ts`). Drawing only. */
      readonly kind: "root";
      readonly tick: number;
      readonly towerId: number;
      readonly creepId: number;
      readonly ix: number;
      readonly iy: number;
    }
  | {
      /** A Tesla Tower began to charge (issue #266); its zaps follow as shots. */
      readonly kind: "charge";
      readonly tick: number;
      readonly towerId: number;
    }
  | {
      /**
       * A Quake Tower's wind-up drew strip cell `cell` (`INFERNOQUAKETOWER.TickAttack`,
       * `:107-122`): a cell every 6 ticks, the last few every tick, as it raises its
       * hammer. Drawing only.
       */
      readonly kind: "towerCell";
      readonly tick: number;
      readonly towerId: number;
      readonly cell: number;
    }
  | {
      /**
       * A Quake Tower's quake went off (`DelayedFire`, `:137-159`): rings out to
       * `radius` round the tower (`QuakeGraphic`) and the tower shakes. Drawing only.
       */
      readonly kind: "towerQuake";
      readonly tick: number;
      readonly towerId: number;
      readonly radius: number;
    }
  | {
      /**
       * A Tesla Tower stopped zapping and winds down (drawing only). `rearmBy`
       * is the latest tick its next charge can begin if a target is still in
       * reach, its charge spent; null when it stopped for want of a target.
       */
      readonly kind: "coilRest";
      readonly tick: number;
      readonly towerId: number;
      readonly rearmBy: number | null;
    }
  | {
      /**
       * A Monster Bunker's door starts to open or to shut (drawing only), as
       * the Flash one's `TickFast` drove it (`BUILDING22.as:433-455`). It is
       * fully up {@link BUNKER_DOOR_FRAMES} frames after it starts to open,
       * and only then does the bunker send a monster out.
       */
      readonly kind: "bunkerDoor";
      readonly tick: number;
      readonly buildingId: number;
      readonly open: boolean;
    }
  | {
      /** A bunker sent a monster out (drawing only). */
      readonly kind: "release";
      readonly tick: number;
      readonly buildingId: number;
    }
  | {
      /** A creep landed a swing on a building or on another creep. */
      readonly kind: "hit";
      readonly tick: number;
      readonly creepId: number;
      /** The building struck, or -1 when the quarry was a creep. */
      readonly buildingId: number;
      /** The creep struck, or -1 when the target was a building. */
      readonly creepTargetId: number;
      /** The attacker's yard position that tick. */
      readonly ix: number;
      readonly iy: number;
      /**
       * The target's yard position: a creep's spot, or a building's anchor;
       * for a monster's shot or Fomor's fireball at a building, its footprint
       * point nearest the shooter.
       */
      readonly targetIx: number;
      readonly targetIy: number;
      /** True when the creep fights from range (`range > 1`): a projectile, not a bite. */
      readonly ranged: boolean;
      readonly flying: boolean;
      /** Health the swing took off, after fortification; 0 when it hit nothing. */
      readonly amount: number;
      /** What a Crabatron's critical hit added to `amount`, after fortification. */
      readonly bonus?: number;
      /** What an Octo-ooze's weakening took off the swing, after fortification. */
      readonly reduced?: number;
    }
  | {
      /** A creep lost health: a tower shot, splash, a trap, or another creep. */
      readonly kind: "hurt";
      readonly tick: number;
      readonly creepId: number;
      readonly friendly: boolean;
      /** The creep's yard position that tick. */
      readonly ix: number;
      readonly iy: number;
      /** Health actually taken, capped at what the creep had left. */
      readonly amount: number;
      /** What a Crabatron's critical hit added to the blow. */
      readonly bonus?: number;
      /**
       * What an Octo-ooze's weakening (a weakened tower or monster) or Fomor's
       * enrage armour on the creep took off the blow.
       */
      readonly reduced?: number;
      /** The blow is an Ichi's thorns: damage it reflected back at whoever hit it. */
      readonly thorns?: boolean;
    }
  | {
      /**
       * An Ichi's thorns struck a tower (Lab "Thorns"): `amount`, after
       * fortification, off the building that shot it, at its yard anchor.
       */
      readonly kind: "thorns";
      readonly tick: number;
      readonly creepId: number;
      readonly buildingId: number;
      readonly ix: number;
      readonly iy: number;
      readonly amount: number;
    }
  | {
      /** A ranked Malphus dodged a hit (Lab "Dodge", beta 9): nothing landed. At its yard point. */
      readonly kind: "dodge";
      readonly tick: number;
      readonly creepId: number;
      readonly ix: number;
      readonly iy: number;
    }
  | {
      /**
       * A ranked splash went off (issue #352): a Fink's, Wormzer's or Bandito's
       * swing, or a Project X's death blast, `moveId` the monster's id; or an
       * Eye-ra's blast, ranked or not. Round the striker's yard point, `radius`
       * screen px; `hits` is how many it reached.
       */
      readonly kind: "splash";
      readonly tick: number;
      readonly creepId: number;
      readonly moveId: string;
      readonly ix: number;
      readonly iy: number;
      readonly radius: number;
      readonly hits: number;
    }
  | {
      /** A Bolt hopped (issue #352): `hop` of {@link BLINK_HOPS}, now at `ix`, `iy`. */
      readonly kind: "blink";
      readonly tick: number;
      readonly creepId: number;
      readonly hop: number;
      readonly ix: number;
      readonly iy: number;
    }
  | {
      /** A Teratorn's fireball jumped between buildings (issue #352), yard points. */
      readonly kind: "bounce";
      readonly tick: number;
      readonly creepId: number;
      readonly fromBuildingId: number;
      readonly toBuildingId: number;
      readonly fromIx: number;
      readonly fromIy: number;
      readonly toIx: number;
      readonly toIy: number;
      /** Health the jump took off, after fortification. */
      readonly amount: number;
    }
  | {
      /**
       * A Rezghul threw its raise (`ResurrectProjectile.as`): it flies from
       * the `from` yard point to the `to` one, 2 screen px a loop, and lands
       * on `landTick`. Both points are the orb's corner, as Flash moves it;
       * its 20 px sprite is drawn from there. Drawing only.
       */
      readonly kind: "raiseOrb";
      readonly tick: number;
      readonly creepId: number;
      readonly fromIx: number;
      readonly fromIy: number;
      readonly toIx: number;
      readonly toIy: number;
      readonly landTick: number;
    }
  | {
      /**
       * A Rezghul's raise brought `creepId` back where it fell
       * (`RezghulResurrectAttack.resurrect`, `:71-89`): a `Dig` and dirt below
       * it, and it rises 20 px out of the ground over 0.8 s. Drawing only.
       */
      readonly kind: "rise";
      readonly tick: number;
      readonly creepId: number;
      readonly ix: number;
      readonly iy: number;
    }
  | {
      /**
       * One of Gorgo's, Drull's or Fomor's abilities went off
       * (`championAbilities.ts`), at the champion's yard point. `radius` is
       * its reach in screen px for a ring, 0 for none; `toIx`, `toIy` where it
       * lands (a Bubble's or Acid Spit's target).
       */
      readonly kind: "ability";
      readonly tick: number;
      readonly creepId: number;
      readonly ability: ChampionAbilityId;
      readonly friendly: boolean;
      readonly ix: number;
      readonly iy: number;
      readonly radius: number;
      readonly toIx?: number;
      readonly toIy?: number;
      /** What it caught: towers stunned or taunted, creeps healed, turned or stunned. */
      readonly count?: number;
    }
  | {
      /**
       * A champion shrugged off `what` (the champion pentagon, owner, 1 Dec
       * 2026; `champions.ts` `immuneTo`): a burn, chill or frostbite on Drull
       * with Obsidian Hide, a chill or frostbite on Korath with his Burn
       * power, a stun on Krampus. Nothing landed. At its yard point. It comes
       * every time one is blocked (a frost aura's every look), so the
       * drawing keeps its own pace. Drawing only.
       */
      readonly kind: "immune";
      readonly tick: number;
      readonly creepId: number;
      readonly what: ImmuneTo;
      readonly ix: number;
      readonly iy: number;
    }
  | {
      /** Korath's quake landed (issue #222): a ring on the ground, `radius` screen px. */
      readonly kind: "quake";
      readonly tick: number;
      readonly creepId: number;
      readonly ix: number;
      readonly iy: number;
      readonly radius: number;
    }
  | {
      readonly kind: "death";
      readonly tick: number;
      readonly creepId: number;
      readonly monsterId: string;
      readonly champion: boolean;
      readonly friendly: boolean;
      readonly flying: boolean;
      readonly ix: number;
      readonly iy: number;
    }
  | {
      /**
       * Loot taken from a building by a hit or its fall (`ATTACK.Loot` with a
       * building, `ATTACK.as:722-733`): the drawing pops an orb and a number
       * there. `amount` is what the attacker banks, the low-level bonus in;
       * `resource` is 1-4. `vacuum`: the Vacuum Hose took it, whose own ball
       * is drawn by the hose (`ParticleVacuumLoot`), so only the number shows.
       * A storage building's fall passes no building in Flash
       * (`BSTORAGE.as:140`), so it makes none.
       */
      readonly kind: "loot";
      readonly tick: number;
      readonly buildingId: number;
      readonly resource: number;
      readonly amount: number;
      readonly vacuum: boolean;
    };

/** A beam's line, yard units at both ends. */
export interface BeamLine {
  readonly fromIx: number;
  readonly fromIy: number;
  readonly toIx: number;
  readonly toIy: number;
}

/**
 * A Spurtz Cannon shell's flight (issue #313): a {@link BeamLine} from the
 * muzzle to where it goes off, when it does, and its graphic's scale, which
 * sizes its blast ({@link spurtzBlastRadius}) and the Spurtz it may hatch.
 */
export interface LobLine extends BeamLine {
  readonly landTick: number;
  readonly scale: number;
}

/**
 * The siege weapon on the field (Inferno WP 6.8), for the renderer and the
 * attack screen's siege button. Reads only; the battle is unchanged by it.
 */
export interface SiegeSnapshot {
  /** The weapon holding Flash's one siege slot (`SiegeWeapons.activeWeaponID`), or null. */
  readonly active: SiegeId | null;
  /** The Decoy until it blows up: its drop point in yard units and its clock. */
  readonly decoy: {
    readonly x: number;
    readonly y: number;
    readonly droppedAt: number;
    readonly landsAt: number;
    readonly explodesAt: number;
    readonly range: number;
  } | null;
  /** The Vacuum's hose until it lets go: the building it hangs over and its health. */
  readonly vacuum: {
    readonly buildingId: number;
    readonly droppedAt: number;
    readonly endsAt: number;
    readonly health: number;
    readonly durability: number;
    /** The resource its last frame took (1-4), for the balls drawn up it; null when none. */
    readonly took: number | null;
  } | null;
  /**
   * Every jar still on a tower, its strip included: `health` is null before
   * it lands and once it breaks; `frame` is its cell of the 23-cell strip.
   */
  readonly jars: readonly {
    readonly buildingId: number;
    readonly landsAt: number;
    readonly frame: number;
    readonly breaking: boolean;
    readonly health: number | null;
    readonly durability: number;
  }[];
}

/** How many ticks of shots and deaths a battle remembers: two seconds. */
export const VISUAL_MEMORY_TICKS = 160;

/** The running battle. */
export interface Battle {
  /** Ticks elapsed since the attack started. */
  readonly tick: number;
  /** Borrowed read-only facts, current after a complete step or event; no allocation. */
  endFacts(): EndFacts;
  /** Apply one event; its `t` must not be in the past. */
  apply(event: AttackEvent): void;
  /** Advance one tick. */
  step(): void;
  /** Advance to a tick, applying nothing. */
  runTo(tick: number): void;
  /** Whether the countdown, the retreat or an empty field has ended it. */
  over(): boolean;
  state(): BattleState;
  /** The values a checkpoint digest folds in, in a fixed order. */
  checkpoint(): number[];
  /**
   * Every creep on the field, attackers and defenders, ascending id. A fresh
   * copy per call; the renderer reads it once a frame (§F5, Q8).
   */
  creeps(): readonly CreepSnapshot[];
  /**
   * The shots, hits, hurts and deaths after `sinceTick`, oldest first. Only the last
   * {@link VISUAL_MEMORY_TICKS} ticks are kept, so a caller that reads every
   * frame sees everything and one that does not sees the recent past.
   */
  recentEvents(sinceTick: number): readonly BattleVisualEvent[];
  /** The siege weapon on the field right now (Inferno WP 6.8); a fresh copy per call. */
  siege(): SiegeSnapshot;
  /**
   * What each standing Housing Bunker still holds right now, by building id
   * and monster id: its pool, without the defenders it has out. The yard draws
   * these pacing in its pen (`HOUSINGBUNKER.as`, whose dispatched creatures
   * are the penned ones walking out). A fallen bunker is absent. Drawing
   * only: not in the state or the checkpoint. A fresh copy per call.
   */
  bunkerPools(): Readonly<Record<number, Readonly<Record<string, number>>>>;
  /**
   * The towers an Octo-ooze's ooze is weakening right now (Lab "Weakening
   * Ooze"), by building id, ascending. Drawing only. A fresh copy per call.
   */
  weakenedTowers(): readonly number[];
  /**
   * The towers Gorgo's Ground Slam holds, the buildings a Fomor's Acid Spit
   * marks and the towers and bunkers stuck in a Goo Jam right now, ascending
   * building id (`championAbilities.ts`, `tickJams`). Drawing only.
   */
  abilityMarks?(): {
    readonly stunned: readonly number[];
    readonly marked: readonly number[];
    readonly jammed?: readonly number[];
    /** Towers a Chest Pound holds: the tower's building id, its Gorgo's creep id. */
    readonly taunted?: readonly { readonly tower: number; readonly by: number }[];
  };
  /**
   * Every shot of Brukkarg's catapult so far, oldest first (`RaidEvent.shot`):
   * from the red ring to the shot and on. Drawing only. A fresh copy per call.
   */
  catapultShots?(): readonly CatapultAim[];
  /**
   * `state().health` with what Brukkarg's catapult took given back: the damage
   * the raiders themselves did. A yard is left with this after a wave.
   */
  healthWithoutCatapult?(): Record<string, number>;
  /**
   * Ids of the towers frost is slowing now, ascending (beta 10): a frost
   * Eye-ra's area, a frostball, Krampus's Blizzard Stomp.
   */
  chilledTowers(): readonly number[];
  /** Ids of the towers Krampus's blows froze solid, ascending (beta 10). */
  frozenTowers(): readonly number[];
  /** Ids of the towers Krampus's aura holds, seeing less far, ascending (beta 10). */
  blindedTowers(): readonly number[];
  /**
   * Every standing tower's reach and how far it sees now (shorter inside
   * Krampus's aura), yard units, round its scan point. Drawing only, for the
   * dev sight rings (`?sightRings=1`). A fresh copy per call.
   */
  towerSights(): readonly TowerSight[];
  /**
   * The frost areas frost Eye-ras left where they burst (`frost.ts`), still
   * on the ground: yard point, radius in yard units, the tick they melt on.
   * Drawing only; the towers inside were slowed when it burst. A fresh copy.
   */
  frostAreas(): readonly FrostArea[];
  /**
   * The defender's champions in their cage right now (issues #260, #310), in
   * the order {@link BattleOptions.defenderChampions} gave them: before they
   * first come out and again once they have walked back in. One that is out
   * on the field is one of {@link creeps} instead, and one that fell is in
   * neither. Flash drew the caged champion pacing its cage through the attack
   * (`CHAMPIONCAGE.as:589-660`); the yard draws it standing on this point
   * (bug report #47). Drawing only: not in the state or the checkpoint. A
   * fresh copy per call.
   */
  cagedChampions(): readonly CagedChampionSnapshot[];
}

/* ── Internals ────────────────────────────────────────────────────────────── */

/**
 * What kind of blow lands, for the Lab's abilities (owner, 2 Nov 2026): a
 * plain `hit`; a Crabatron's `crit`, its double already in the damage; a
 * damage-over-time tick (`dot`, venom or flame), which neither an Octo-ooze's
 * ooze cuts nor an Ichi reflects; and an Ichi's `thorns`, never reflected again.
 */
type Blow = "hit" | "crit" | "dot" | "thorns";

/** A blow an Octo-ooze's ooze can weaken and an Ichi can reflect: one struck, not a tick. */
const struck = (blow: Blow): boolean => blow === "hit" || blow === "crit";

/** `decoy`: a defender the Decoy holds ({@link BattleOptions.siege}). */
type Behaviour = "attack" | "defend" | "bunker" | "heal" | "retreat" | "decoy";

/** A building an Eye-ra's blast reached, and the health it took. */
type BlastHit = readonly [EngineBuilding, number];

interface Creep {
  id: number;
  monsterId: string;
  level: number;
  champion: boolean;
  friendly: boolean;
  /** Yard units: the exact yard point of the creep's `_tmpPoint`. */
  ix: number;
  iy: number;
  /** {@link rangePointOf} the above, the truncated point range tests use. */
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  baseSpeed: number;
  damage: number;
  range: number;
  attackDelay: number;
  targetGroup: number;
  flying: boolean;
  ignoreWalls: boolean;
  /**
   * `_movement == "burrow"` (Wormzer): it tunnels while it is not swinging
   * ({@link tickBurrow}), and underground it is `invisible`.
   */
  burrows: boolean;
  explode: boolean;
  /** `MonsterBase.lootingMultiplier`: resource drawn per point of damage. */
  lootMultiplier: number;
  flags: number;
  targetable: boolean;
  behaviour: Behaviour;
  attackCooldown: number;
  /**
   * The flyer shots' own timer: Krampus's Ice Shards (owner, 2 Dec 2026) and
   * Korath's Breath of Fire (owner, 5 Dec 2026). Ticks till the next shot,
   * counting down every tick he is on the field; 0 for everyone else.
   */
  shotCooldown: number;
  atTarget: boolean;
  attacking: boolean;
  targetBuilding: number;
  targetCreep: number;
  waypoints: Cart[];
  waypointIndex: number;
  phase: number;
  gone: boolean;
  /** The bunker that sent it out, by building id; -1 for any other creep. */
  homeBunker: number;
  /** The tick it joined the field; its own `_frameNumber` counts from here. */
  born: number;
  /** A healer's `_healerGiveUpTimer`: looks left before it gives up (`CreepBase.as:41`). */
  giveUp: number;
  /**
   * Spawned mid-battle rather than flung or sent out: a Slimeattikus Mini or a
   * zombie. It leaves no corpse (`MonsterBase.as:1214-1216`), so nothing
   * raises it again.
   */
  disposable: boolean;
  /**
   * The Spurtz Cannon that hatched it (issue #313), by building id, or -1.
   * Such a Spurtz fights as Flash's does rather than by the bunker rules.
   */
  hatchedBy: number;
  /**
   * Rezghul: the battle second its raise is ready again
   * (`RangedAttack.as:45-51`, `GLOBAL.Timestamp()`, whole seconds).
   */
  rechargeAt: number;
  /** Raised by a Rezghul (`Zombiefy`): drawn grey, with green sparks. */
  zombie: boolean;
  /** The flags of the creeps it can fight: its foes' side, and whether it reaches the air. */
  hitFlags: number;
  /**
   * Where a defender belongs (issue #195): the point it walks back to, and the
   * circle, around the cartesian `centre`, it will not chase outside. Null for
   * an attacker and for a defender with nowhere to go back to.
   */
  home: DefenderHome | null;
  /** The defender that last hit this attacker, or -1 (issue #195). */
  provokedBy: number;
  /* What issue #222's champion abilities need; every other creep keeps the defaults. */
  /** A champion's power level as its class reads it (`championPower`), else 0. */
  power: number;
  /** A champion's `_frameNumber`: drawn at spawn, one up per tick, 0 again when Korath quakes. */
  frame: number;
  /** Korath's `_attackNum`: swings since his last quake. */
  hits: number;
  /** Its Monster Lab rank, 0 to 3 (issue #352); 0 is the plain monster. */
  rank: number;
  /** Wormzer's `m_lastTarget`: its last splash's target ({@link splashKey}); -1 for none. */
  lastSplash: number;
  /**
   * A Brain that is cloaked or a Wormzer underground: it carries
   * `TARGETS_INVISIBLE` in `flags` (issue #352).
   */
  invisible: boolean;
  /** The tick a cloaked, arrived Brain shows itself; -1 until it has arrived. */
  cloakEnds: number;
  /** Hops a Bolt's blink has left; 0 when it is not blinking. */
  blinkHops: number;
  /** The screen px each hop covers. */
  blinkStep: number;
  /** Fang's venom: stacks on this creep, 0 when it is not poisoned. */
  venomStacks: number;
  /** Damage one stack does a bite (the first Fang's, as `DOTEffect` keeps `_initialDPS`). */
  venomDps: number;
  /** Ticks since the last bite of the venom. */
  venomTick: number;
  /** The Fang that poisoned it, or null; credits the venom's kills. */
  venomBy: Creep | null;
  /** Korath standing in his quake. */
  quaking: boolean;
  /** The flame on this creep, per {@link FLAME_INTERVAL} ticks; 0 when it is not burning. */
  burnDps: number;
  /** The flame's `_curTick`. */
  burnTick: number;
  /** The creep that lit the flame, or null; read only by the report (issue #22). */
  burnBy: Creep | null;
  /** A ranked Sabnox's burn on it (Lab "Burn"): damage a second, 0 when it is not burning. */
  sabnoxDps: number;
  /** The burn's seconds left. */
  sabnoxLeft: number;
  /** Ticks since the burn's last second. */
  sabnoxTick: number;
  /** The Sabnox that lit it, or null; read only by the report. */
  sabnoxBy: Creep | null;
  /** One of the frost tribe's (`frost.ts`); only its Eye-ra, Teratorn and Fang fight otherwise. */
  frost: boolean;
  /** A frostball's chill (`frost.ts`): speed and swing multiplier until {@link frostSlowUntil}. */
  frostSlow: number;
  /** The tick a frostball's chill melts on; 0 when there is none. */
  frostSlowUntil: number;
  /**
   * Frozen solid by a Frost Spire's freeze pulse till this tick (drawing;
   * the hold is {@link stunUntil}).
   */
  iceUntil: number;
  /** A frost Fang's frostbite on it: damage a second, 0 when there is none. */
  frostbiteDps: number;
  /** Its seconds left. */
  frostbiteLeft: number;
  /** Ticks into its current second. */
  frostbiteTick: number;
  /** The Fang that bit last. */
  frostbiteBy: Creep | null;
  /** An enraged creep's speed and swing-rate multiplier; 1 when it is not enraged. */
  enrage: number;
  /** Its armour: what share of each hit it shrugs off; 0 for all but the enraged. */
  armour: number;
  /** The Fomor whose aura enraged it, by creep id, or -1. */
  enragedBy: number;
  /** Putty boost: speed and swing-rate multiplier, 1 without one; apart from `enrage`. */
  puttySpeed: number;
  /** A putty bomb's armour share; 0 without one. */
  puttyArmour: number;
  /** The tick the putty boost ends on; 0 when there is none. */
  puttyUntil: number;
  /** Krampus's frost aura: speed and swing-rate multiplier, 1 when it is not in it (beta 10). */
  chill: number;
  /** The Krampus whose aura chills it, by creep id, or -1. */
  chilledBy: number;
  /** What Krallen's aura adds to its looting property; 0 when it is not in it. */
  lootBonus: number;
  /** The Krallen whose aura it is in, by creep id, or -1. */
  lootBuffedBy: number;
  /** A Fomor's or a Krallen's aura, with the creeps it is holding; null for the rest. */
  aura: Aura | null;
  /** Fomor following a wounded ally (`k_sBHVR_BUFF`) rather than attacking. */
  support: boolean;
  /** The ally it follows (`_helpCreep`), by creep id, or -1. */
  helpCreep: number;
  /** `_hasTarget` while it follows one. */
  hasHelpTarget: boolean;
  /** A flying Fomor's waypoint is its ally's own point, which moves with it. */
  followHelper: boolean;
  /**
   * An attacking Fomor in Defensive: with nobody hurt he stays with the
   * biggest group ({@link BattleOptions.fomorStays}).
   */
  staysWithGroup: boolean;
  /**
   * The standing wall a walking Fomor's route to its ally, or to its ally's
   * building, ran into, by building id, or -1. It shoots that wall when it
   * cannot shoot the building itself.
   */
  wallInWay: number;
  /** Where a champion walks back to when it leaves (`_spawnPoint`, `ChampionBase.as:115`). */
  spawnX: number;
  spawnY: number;
  /** A defender with nobody to fight, walking home or waiting there (Flash's `cage`). */
  homing: boolean;
  /**
   * A flying champion's `_looking`: `findTarget` sets it and, for a flyer,
   * nothing but a defender's aggro clears it (`ChampionBase.as:569`, `:903`),
   * so its own 100-frame look never runs (`:804`).
   */
  looking: boolean;
  /**
   * A defending burrower walking up to a foe it took within
   * {@link DEFEND_SURFACE_SQUARED}: Flash's `_doDefenseBurrow` false
   * (`CreepBase.as:580-585`), so it stays above ground on that chase.
   */
  surfaceChase: boolean;
  /**
   * An attacking champion's Mode as weights (issue #220, `stance.ts`); null
   * for every other creep and for a Hybrid champion, which picks as Flash's.
   */
  weights: StanceWeights | null;
  /**
   * A champion flung with habits (champion modes round 2, `habits.ts`): its
   * Mode's instincts alone, which every {@link CURIOUS_EVERY}th look picks
   * by. Null for every other creep, and for a champion with no habit, whose
   * looks are all alike.
   */
  instinctWeights: StanceWeights | null;
  /** Whether {@link instinctWeights} is in use: a champion flung with habits. */
  habitsOn: boolean;
  /** Looks a champion with habits has taken, which times its curious looks. */
  looks: number;
  /**
   * `k_sBHVR_HUNT` (`CreepBase.as:398-402`): an attacker whose target group
   * was 6, Balthazar. It keeps the behaviour after its group falls through
   * to 1, so its blows at a creep stay triple (`:884-886`).
   */
  hunts: boolean;
  /**
   * The cage slot of the penned champion a hunter is after (`findHuntingTargets`
   * lists `CREATURES._guardian` in its cage too, `MonsterBase.as:960-965`), or -1.
   */
  huntPen: number;
  /** Malphus: the tick its hop over a wall began (`CreepBase.as:1503-1528`), or -1. */
  hopStart: number;
  /** A ranked Pokey with 4 more Pokeys of its side on its target this tick (Lab "Swarm"). */
  swarming: boolean;
  /** Octo-ooze's ooze on the creep that killed one: the tick it wears off; 0 for none. */
  weakUntil: number;
  /** The share of its damage the ooze takes off while it lasts. */
  weakShare: number;
  /** A copy a ranked Slimeattikus left as it died (Lab "Split"); it never splits again. */
  splitCopy: boolean;
  /** A raid's giant ({@link RaidEvent.giant}); null for every other creep. */
  giant: RaidGiant | null;
  /**
   * An attacking champion: the defending champion on the ground that has been
   * at it, or -1. It fights that one, from where it stands, until it falls or
   * goes back in its cage ({@link holdChampion}).
   */
  heldBy: number;
  /* Gorgo's, Drull's and Fomor's abilities (`championAbilities.ts`). */
  /** How many of its champion's abilities it has unlocked, 0 to 3; 0 for every other creep. */
  abilities: number;
  /** Gorgo's and Drull's blows since the battle began, which time Ground Slam and Twin Bite. */
  blows: number;
  /** Gorgo's Stone Skin: the tick it wears off, and the tick it is ready again. */
  stoneUntil: number;
  stoneReady: number;
  /** The tick of a champion's next Chest Pound, Healing Mist, Bubble or Acid Spit. */
  nextPound: number;
  /**
   * An attacker a defending Gorgo's Chest Pound turned on him: that Gorgo, or
   * -1; the tick the hold ends; and the creep and building it was on before,
   * which it goes back to then ({@link releasePound}).
   */
  poundBy: number;
  poundUntil: number;
  poundCreep: number;
  poundBuilding: number;
  nextMist: number;
  nextBubble: number;
  nextSpit: number;
  /** Drull's Obsidian Hide: the scale layers he wears, and the tick they fall away. */
  scales: number;
  scalesUntil: number;
  /** Stunned by Gorgo's Ground Slam until this tick: it neither moves nor swings. */
  stunUntil: number;
  /** Held by the roots of Root Tower `rootBy` until this tick: it does not walk (`rooted`). */
  rootUntil: number;
  rootBy: number;
  /** A Fomor's Bubble on it: the damage it still soaks up, and the tick it pops. */
  shield: number;
  shieldUntil: number;
  /** A Fomor's Acid Spit on it: the tick it wears off, and the share every blow adds. */
  markedUntil: number;
  markShare: number;
}

/** What a lesson credits: the old brain's features and the habits' own. */
type LearnKey = BrainKey | HabitKey;

/** The {@link LearnKey}s a building's features give, in one fixed order, each once. */
const LEARN_KEYS: readonly (BrainKey | HabitFeatureKey)[] = [
  "tower",
  "loot",
  "finish",
  "focus",
  "threat",
  ...HABIT_FEATURE_KEYS,
];

const zeroCredit = (): Record<LearnKey, number> => {
  const out = {} as Record<LearnKey, number>;
  for (const key of LEARN_KEYS) out[key] = 0;
  for (const key of MONSTER_HABIT_KEYS) out[key] = 0;
  return out;
};

/** A {@link ChampionLesson} as the battle builds it (issue #219). */
interface LessonRecord {
  readonly t: number;
  readonly monsterId: string;
  picks: number;
  readonly credit: Record<LearnKey, number>;
  dealt: number;
  /** Its damage per tick at full swing, as flung. */
  readonly perTick: number;
  readonly flungAt: number;
  /** When it left the field alive (called back, walked home), or null. */
  leftAt: number | null;
  readonly startHp: number;
  /**
   * Fomor's own record, null for any other champion: its looks at hurt
   * monsters, the other attackers' damage to buildings while it fought and
   * the part of it from inside its rage ring, and the monsters it backed
   * ({@link ChampionLesson.allyPicks} and on).
   */
  readonly fomor: FomorRecord | null;
}

/** {@link LessonRecord.fomor}. */
interface FomorRecord {
  allyPicks: number;
  army: number;
  ring: number;
  readonly backed: Set<Creep>;
}

/** An aura's own state: `AOEEnrage`'s counter and list, or `ProximityLootBuff`'s list. */
interface Aura {
  /** `m_rangeCheckCounter`; Krallen's aura goes by her frame instead. */
  counter: number;
  /** The creeps it holds, in the order it took them. */
  members: Creep[];
  /** The towers Krampus's frost aura holds (beta 10); absent for every other aura. */
  towers?: Tower[];
}

/** What every creep starts with for issue #222's abilities. */
const NO_ABILITIES = {
  power: 0,
  frame: 0,
  hits: 0,
  rank: 0,
  lastSplash: -1,
  invisible: false,
  cloakEnds: -1,
  blinkHops: 0,
  blinkStep: 0,
  venomStacks: 0,
  venomDps: 0,
  venomTick: 0,
  venomBy: null,
  quaking: false,
  burnDps: 0,
  burnTick: 0,
  burnBy: null,
  sabnoxDps: 0,
  sabnoxLeft: 0,
  sabnoxTick: 0,
  sabnoxBy: null,
  frost: false,
  frostSlow: 1,
  frostSlowUntil: 0,
  iceUntil: 0,
  frostbiteDps: 0,
  frostbiteLeft: 0,
  frostbiteTick: 0,
  frostbiteBy: null,
  enrage: 1,
  armour: 0,
  enragedBy: -1,
  puttySpeed: 1,
  puttyArmour: 0,
  puttyUntil: 0,
  chill: 1,
  chilledBy: -1,
  lootBonus: 0,
  lootBuffedBy: -1,
  aura: null,
  support: false,
  helpCreep: -1,
  hasHelpTarget: false,
  followHelper: false,
  staysWithGroup: false,
  wallInWay: -1,
  spawnX: 0,
  spawnY: 0,
  homing: false,
  looking: false,
  surfaceChase: false,
  weights: null,
  instinctWeights: null,
  habitsOn: false,
  looks: 0,
  hunts: false,
  huntPen: -1,
  hopStart: -1,
  swarming: false,
  weakUntil: 0,
  weakShare: 0,
  splitCopy: false,
  giant: null,
  heldBy: -1,
  abilities: 0,
  blows: 0,
  stoneUntil: 0,
  stoneReady: 0,
  nextPound: 0,
  poundBy: -1,
  poundUntil: 0,
  poundCreep: -1,
  poundBuilding: -1,
  nextMist: 0,
  nextBubble: 0,
  nextSpit: 0,
  scales: 0,
  scalesUntil: 0,
  stunUntil: 0,
  rootUntil: 0,
  rootBy: -1,
  shield: 0,
  shieldUntil: 0,
  markedUntil: 0,
  markShare: 0,
} as const;

interface DefenderHome {
  readonly ix: number;
  readonly iy: number;
  readonly centreX: number;
  readonly centreY: number;
  readonly leash: number;
}

/** The caged champion in its cage (issue #260): where it stands, and what it looks for. */
interface CagePen {
  readonly ix: number;
  readonly iy: number;
  /** {@link rangePointOf} the above, which it looks from. */
  readonly x: number;
  readonly y: number;
  /** Its `_frameNumber`, which goes on counting in there. */
  frame: number;
  readonly flying: boolean;
  readonly hitFlags: number;
}

/** One champion the cage holds (issue #310), from its supply to the end of the battle. */
interface CageSlot {
  readonly caged: DefenderChampion;
  /** The champion once it has first come out, whether in its cage or not. */
  champion: Creep | null;
  /** Where it waits while it is in its cage; null while it is out (issue #260). */
  pen: CagePen | null;
  /** Its health and report tally (issue #22). */
  readonly report: DefenderChampionReport;
  /** The hunter that struck it in its cage, by creep id, or -1: it comes out at it. */
  provokedBy: number;
}

interface Tower {
  readonly building: EngineBuilding;
  readonly report: TowerReport;
  /** What it reaches, in yard units, the cell's height applied (`towerRange`). */
  readonly range: number;
  fireTick: number;
  targets: number[];
  /** Its `_frameNumber`, counted every tick from the start of the battle. */
  frame: number;
  /**
   * Krampus's frost aura: how much shorter it sees, whole percent of
   * {@link range}; 0 when no aura holds it (`krampusSightCut`).
   */
  sightCut: number;
  /** Frozen solid by Krampus's blow: the tick it thaws on; 0 when it is not frozen. */
  frozenUntil: number;
  /** Its chilled ticks' count, in percent: it acts once this reaches 100. */
  chillCount: number;
  /** A frost Eye-ra's area or a frostball (`frost.ts`): whole percent until {@link frostUntil}. */
  frostChill: number;
  /** The tick that chill melts on; 0 when there is none. */
  frostUntil: number;
  /** The Krampus whose aura chills it, by creep id, or -1. */
  chilledBy: number;
  /**
   * Its `_fireStage`. The Aerial Defense's: 1 while it reloads, 2 while it
   * fires a salvo. The Tesla's: 0 idle, 1 charging, 2 zapping, 3 winding down.
   * The Quake Tower's: 0 idle, 1 winding up.
   */
  stage: number;
  /** Shots fired in the salvo under way, or zaps in the charge. */
  shotsFired: number;
  /** The creep the Tesla's zaps go at, its `_laserTarget`; -1 for none. */
  zapTarget: number;
  /** The Tesla's strip cell, `_animTick`, which times its charge and wind-down. */
  charge: number;
  /** A Spurtz Cannon's gun (issue #313); null for every other tower. */
  gun: SpurtzGun | null;
  /**
   * A Quake Tower's own `_frameNumber`, counted only while it winds up
   * ({@link QUAKE_TOWER_TYPE}); its wind-up is `stage` 1 and its strip cell
   * `charge`.
   */
  quakeFrame: number;
  /** `_targetVacuum`: it fires at the Vacuum's hose (Inferno WP 6.6). */
  onHose: boolean;
  /** Octo-ooze's ooze on a tower that killed one: the tick it wears off; 0 for none. */
  weakUntil: number;
  /** The share of its damage the ooze takes off while it lasts. */
  weakShare: number;
  /** Stunned by Gorgo's Ground Slam until this tick: it holds its fire. */
  stunUntil: number;
  /** Stuck in a Goo Jam until this tick: it holds its fire (`tickJams`). */
  jamUntil: number;
  /** Gorgo's Chest Pound on it: the Gorgo it shoots only, by creep id, or -1, and till when. */
  tauntBy: number;
  tauntUntil: number;
  /** What it shot when the pound caught it, to go back to after ({@link tauntTarget}). */
  tauntPrev: number[];
}

/** A tower's reach and sight round its scan point, yard units (`Battle.towerSights`). */
export interface TowerSight {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly range: number;
  readonly sight: number;
}

/**
 * One tower's Candy Jar (Inferno WP 6.7, `BTOWER._jarHealth`,
 * `_jarAnimation`). `health` is null while it falls and once it is broken;
 * `breaking` is its strip playing on from `frame` (`KillJar`).
 */
interface Jar {
  readonly building: EngineBuilding;
  readonly landsAt: number;
  readonly durability: number;
  health: number | null;
  frame: number;
  breaking: boolean;
}

/** A Spurtz Cannon's barrel, aim and brood (issue #313, `SpurtzCannon.as`). */
interface SpurtzGun {
  /** `_barrelRotation`, degrees. */
  barrel: number;
  /** `_angleToTarget`, degrees. */
  aim: number;
  /** `_targetCreeps`, nearest first; a creep stays in it after it dies. */
  targets: Creep[];
  /** `_targetCreepIndex`. */
  index: number;
  /** `_target`, or null. */
  target: Creep | null;
  /** `_spurts`: the Spurtz it hatched, while they live. */
  readonly hatched: Creep[];
}

/** A Spurtz Cannon's shell in the air (issue #313), a `FIREBALL` at a point. */
interface SpurtzShell {
  readonly tower: Tower;
  /** Where it is, on screen. */
  x: number;
  y: number;
  /** The point it was fired at, on screen. */
  readonly toX: number;
  readonly toY: number;
  /** Its move a loop, on screen: half its `speed` along its heading. */
  readonly stepX: number;
  readonly stepY: number;
  /** That move's length, `_maxSpeed * _acceleration`. */
  readonly step: number;
  /** Its `_maxSpeed`: it lands once what is left is within this. */
  readonly speed: number;
  /** `int(damage * scale)`, fixed when it was fired. */
  readonly damage: number;
  /** Its graphic's scale, which sizes the blast. */
  readonly scale: number;
}

/**
 * A tower's shell in the air (fidelity note 1): the Cannon's, Sniper's,
 * Aerial Defense's and Inferno Cannon's `PROJECTILE` (`PROJECTILE.as`), or the
 * Magma Tower's `FIREBALL` (`FIREBALL.as:92-162`). It homes on its target and
 * does its damage once it is within its `speed` of it.
 */
interface TowerShell {
  readonly tower: Tower;
  readonly target: Creep;
  /** `_tmpX`, `_tmpY`: where it is, on screen. */
  x: number;
  y: number;
  /** `_xChange`, `_yChange`: its move a loop, re-aimed every fifth frame. */
  stepX: number;
  stepY: number;
  /** `_frameNumber`, which starts at 4 (`ProjectileBase.as:59`). */
  frame: number;
  /** Its `_maxSpeed`: it moves half of this a loop and lands within all of it. */
  readonly speed: number;
  /** `int(damage * scale)`, fixed when it was fired. */
  readonly damage: number;
  readonly splash: number;
  /** What its blast may hurt. */
  readonly flags: number;
  /**
   * A `FIREBALL` aims at the target's `_tmpPoint` itself; a `PROJECTILE` at
   * where it is drawn, `_mc.x`, `_mc.y`, which are whole.
   */
  readonly exact: boolean;
}

/**
 * The towers whose shot flies (fidelity note 1), with `_top`, how far above
 * the anchor it leaves from. The Sniper's sits higher on an Inferno yard
 * (`BUILDING21.as:15`). Every other tower hurts at once.
 */
const SHELL_TOP: Readonly<Record<number, number>> = {
  20: -4, // BUILDING20.as:17
  21: -30, // BUILDING21.as:15
  115: -5, // BUILDING115.as:31
  130: -25, // INFERNO_CANNON_TOWER.as:14
  132: -30, // INFERNO_MAGMA_TOWER.as:34
  // The Frostmaw Snowball Mortar's snowball (`frostmaw.ts`): from its bucket,
  // about the Sniper's height.
  163: -30,
};
/** Whether a tower's shot is a shell that hurts when it lands, not when fired. */
export const towerShellFlies = (type: number): boolean => SHELL_TOP[type] !== undefined;
/** The Sniper's `_top` on an Inferno yard. */
const SNIPER_INFERNO_TOP = -60;
/** The Magma Tower, whose shell is a `FIREBALL` (`INFERNO_MAGMA_TOWER.as:77`). */
const MAGMA_TOWER_TYPE = 132;
/**
 * How high a flyer is drawn, which a shell aims at: `m_altitudeMax`, 108, or
 * 40 for IC5 (`CreepBase.as:144-150`). The five-pixel bob is left out.
 */
const FLYER_ALTITUDE = 108;
const FLYER_ALTITUDES: Readonly<Record<string, number>> = { IC5: 40 };
/**
 * Flash's splash-altitude quirk (fidelity note 1), on as in Flash: a splash
 * shell blasts round the point it lands at, up to its `speed` short of its
 * target and, at a flyer, up at the height the flyer is drawn, so its target
 * takes only a share, a small one in the air. Off, it still flies, but blasts
 * on its target as an instant shot does: the whole shot to the target, the
 * blast round it. The owner has yet to choose; a battle may override it with
 * {@link BattleOptions.shellBlastsWhereItLands}.
 */
export const SHELL_BLASTS_WHERE_IT_LANDS = true;
/** A shell re-aims on every fifth frame (`PROJECTILE.as:36`, `FIREBALL.as:128`). */
const SHELL_AIM_FRAMES = 5;

/**
 * A Monster Bunker picks among this many of the nearest (`FindTargets(3)`,
 * `BUILDING22.as:341`).
 */
const BUNKER_TARGETS = 3;
/**
 * The monsters a Monster Bunker sends after a flyer, in the order it tries
 * them (`BUILDING22.as:348-359`): DAVE, Eye-ra, Balthazar, IC7.
 */
const BUNKER_INTERCEPTORS: readonly string[] = ["C12", "C5", "IC5", "IC7"];
/** Of those, the ones that go only with their Monster Lab power-up. */
const BUNKER_POWERED_INTERCEPTORS: ReadonlySet<string> = new Set(["C12", "C5"]);

/**
 * A bunker's kinds in the order it walks them to pick one for a walker, the
 * monster list's: C1 up, then the Inferno's IC1 up. Flash walks its
 * `_monsters` Dictionary and keeps the last kind with one to release
 * (`BUILDING22.as:360-365`); that Dictionary's order is the Flash player's
 * own, which no save keeps, so the engine takes the list it was filled from
 * in Map Room 3 (`GLOBAL.player.monsterList`, `:653-661`).
 */
const byMonsterList = (
  [one]: readonly [string, number],
  [other]: readonly [string, number],
): number => {
  const oneInferno = one.startsWith("I");
  if (oneInferno !== other.startsWith("I")) return oneInferno ? 1 : -1;
  const oneNumber = Number(one.replace(/^\D+/, ""));
  const otherNumber = Number(other.replace(/^\D+/, ""));
  if (oneNumber !== otherNumber) return oneNumber - otherNumber;
  return one < other ? -1 : one > other ? 1 : 0;
};

/** A Laser Tower's beam still sweeping (issue #267), `LASER` in Flash. */
interface LaserBeam {
  readonly tower: Tower;
  readonly sweep: LaserSweep;
  /** `int(damage * scale)`, fixed when it was fired. */
  readonly damage: number;
  readonly splash: number;
  /** `_duration`, loops it has swept. */
  duration: number;
  /** `_frameNumber`, which times its pulses. */
  frame: number;
  /** What a Burning Laser's beam has done so far, by creep id (`scorch`). */
  readonly scorched: Map<number, number>;
}

interface Trap {
  readonly building: EngineBuilding;
  retarget: number;
}

interface Bunker {
  readonly building: EngineBuilding;
  /** What is left to send out. */
  pool: Map<string, number>;
  /**
   * The health of each hurt monster in {@link pool}, by id, in the order they
   * went back in (`BattleOptions.housedWounds`); the rest of the pool is whole.
   */
  wounded: Map<string, number[]>;
  dispatched: number;
  tickNumber: number;
  /** Whether its door is open, for the drawing ({@link BattleVisualEvent} `bunkerDoor`). */
  doorOpen: boolean;
  /**
   * `_animTick`, how far up a Monster Bunker's door is, in frames: 0 shut,
   * {@link BUNKER_DOOR_FRAMES} fully open. It sends nothing out until then.
   */
  door: number;
  /** Stuck in a Goo Jam until this tick: its door shuts and nobody comes out (`tickJams`). */
  jamUntil: number;
}

/**
 * Frames a Monster Bunker's door takes to open; it sends a monster out only once
 * it is fully up (`_animTick >= 15`, `BUILDING22.as:204`, `:344`).
 */
export const BUNKER_DOOR_FRAMES = 15;

/**
 * Whether a standing Monster Bunker's door is stuck where it is: below half
 * health, on every yard. Flash moves the door only in `TickFast`
 * (`BUILDING22.as:433-455`), an ENTER_FRAME listener the building drops each
 * time it loads a new look (`BFOUNDATION.as:1096-1098`) and takes back only
 * for a look with an `anim` strip (`:1129-1149`). The bunker's damaged look,
 * which it wears below half health (`isCriticallyDamaged`, `:495-497`, drawn
 * in `Update`, `:2876-2884`), has none in any props table (`YARD_PROPS.as:2460-2470`,
 * `OUTPOST_YARD_PROPS.as:1869-1878`, `INFERNOYARDPROPS.as:1929-1938`). So a
 * bunker that starts the battle below half never opens and sends no one out,
 * and one that falls below half keeps its door as it was: shut stays shut,
 * fully up stays up. At exactly half it is not damaged and works as before. A
 * fallen bunker sends no one out anyway, and its door shuts as before.
 */
const doorStuck = (building: EngineBuilding): boolean =>
  building.hp > 0 && building.hp < building.maxHp * 0.5;

/** The drop radius a payload earns: `max(200, bucket / 4) / 2` (`ATTACK.as:667-671`). */
export const dropRadius = (bucketTotal: number): number =>
  Math.max(200, bucketTotal / 4) / 2;

/**
 * How far from the drop point a fling's creeps land, in screen pixels.
 *
 * `DROPZONE.Drop` hands `ATTACK.Spawn` half the zone's size, which is
 * {@link dropRadius}, and `Spawn` puts each creep up to half of that away on
 * screen (`DROPZONE.as:160`, `ATTACK.as:546-547`): a quarter of the size. The
 * zone's ring is `1.2 x 0.6` of the size (`DROPZONE.as:48-49`), so its short
 * half-axis, `0.3` of the size, still clears the scatter.
 */
export const scatterRadius = (bucketTotal: number): number => dropRadius(bucketTotal) / 2;

/** The bucket units one fling costs, which the flinger's payload caps. */
export const bucketCost = (roster: Roster, levels: MonsterLevels | undefined): number => {
  let total = 0;
  for (const id of Object.keys(roster).sort()) {
    const count = roster[id] ?? 0;
    const level = levels?.[id] ?? 1;
    total += monsterStat(id, "bucket", level) * count;
  }
  return total;
};

/**
 * The bucket units a fling fills for sizing its drop zone, champion included.
 *
 * `ATTACK.BucketUpdate` sums every entry in the flinger bucket, and a champion's
 * entry adds its own `bucket` at its level (`ATTACK.as:645-653`), before the
 * total is quartered and floored at 200 ({@link dropRadius}). Alone a champion
 * never passes that floor (the largest `bucket` is Gorgo's 240); with monsters
 * it widens the scatter (issue #143).
 */
export const flingCost = (
  drop: Pick<FlingDrop, "monsters" | "champion">,
  levels: MonsterLevels | undefined,
): number => {
  const monsters = bucketCost(drop.monsters, levels);
  if (!drop.champion) return monsters;
  const id = championByType(drop.champion.t);
  return id ? monsters + championStat(id, "bucket", drop.champion.l) : monsters;
};

/**
 * The most one fling of a normal attack carries: the Flinger's payload at
 * level 4 (`GLOBAL.as:863`), 2,250. Every normal attack was pinned to it until
 * patch 10.1; now it is the top of {@link flingRoomAt}, and still the room of
 * an attack whose start set none (a page or session from before 10.1, the
 * Wild Monster Baiter, Watch).
 */
export const flingerPayload = (): number => capacity(5, MR2_FLINGER_LEVEL);

/**
 * What one fling of a normal attack carries with the attacker's Flinger at
 * `level` (owner, 4 Dec 2026, patch 10.1): 500, 1,000, 1,750 and 2,250 for
 * levels 1 to 4, the Map Room 2 ladder (`MR2_CAPACITY[5]`, the outposts' is
 * the same), never more than {@link flingerPayload}. 0 for level 0, a Flinger
 * on its first build, which flings nothing.
 *
 * The server works it out from the highest Flinger among the attacker's
 * yards that reach the target when it mints the attack (`flingRoomAtStart`)
 * and sends it with the attack load as `flingroom`; the Inferno keeps its
 * own Flinger.
 */
export const flingRoomAt = (level: number): number => {
  const whole = Math.floor(Number(level));
  if (!(whole >= 1)) return 0;
  return capacity(5, Math.min(whole, MR2_FLINGER_LEVEL));
};

/** A creep that died where Rezghul can find it (`Targeting.CreepCellAdd`). */
interface Corpse {
  readonly creepId: number;
  readonly monsterId: string;
  readonly friendly: boolean;
  /** The flags it was hit by while it lived: its side and whether it flew. */
  readonly flags: number;
  /**
   * `isTargetable` when it fell (`Targeting.as:294`): a Bolt that died
   * mid-blink, untargetable, lies where no raise finds it.
   */
  readonly targetable: boolean;
  readonly ix: number;
  readonly iy: number;
  readonly x: number;
  readonly y: number;
}

/**
 * A raise in the air: Rezghul's `ResurrectProjectile` (`ResurrectProjectile.as`),
 * a `Projectilev2` at 2 px a loop that homes on the point it was thrown at
 * (`Projectilev2.as:107-135`). The corpse it was thrown at never moves, so its
 * whole flight is known when it is thrown: `landTick` and the screen point it
 * lands at.
 */
interface RaiseOrb {
  readonly raiser: Creep;
  readonly landTick: number;
  /** `m_x`, `m_y` when it lands: a screen point. */
  readonly landX: number;
  readonly landY: number;
}

/**
 * A champion's shot at a flyer on its way: one of Krampus's Ice Shards
 * (owner, 2 Dec 2026, `champions.ts` {@link KRAMPUS_SHARD_HIT_TICKS}) or
 * Korath's Breath of Fire (owner, 5 Dec 2026, {@link KORATH_BREATH_HIT_TICKS}).
 * What it deals is fixed on the shot.
 */
interface FlyerShotHit {
  /** Krampus or Korath, alive or not when it lands. */
  readonly shooter: Creep;
  /** The flyer it was fired at: it lands on that one, wherever it is. */
  readonly foe: Creep;
  /** Who the hit turns ({@link strikeCreep}'s `by`), while he still stands. */
  readonly by: Creep | null;
  readonly landTick: number;
  readonly damage: number;
  /** The frostbite an Ice Shard leaves, a second; 0 for a breath. */
  readonly frostbite: number;
}

/** How far Rezghul throws its raise, and how wide it lands (`creeps/Rezghul.as:49`). */
const RAISE_RANGE = 300;
const RAISE_AREA = 50;
/** The raise's speed, a loop, whatever it is set up with (`ResurrectProjectile.as:20`, `:35`). */
const RAISE_ORB_SPEED = 2;
/**
 * Half the raise's 20 x 20 sprite (`SPRITES.as:95`): it starts with its
 * corner, not its middle, on the Rezghul (`Projectilev2.as:67-68`).
 */
const RAISE_ORB_HALF = 10;
/**
 * The spread of the point a raise aims at round its corpse: a quarter of the
 * corpse's 52 x 50 graphic either way (`Projectilev2.as:75-77`,
 * `GameObject.as:66-73`, `CreepBase.as:132`).
 */
const RAISE_AIM_SPREAD_X = 52 * 0.25;
const RAISE_AIM_SPREAD_Y = 50 * 0.25;

/**
 * Where a raise flies, loop by loop, as `Projectilev2.tick` moves it
 * (`Projectilev2.as:107-135`): the distance first, then a 2 px step towards
 * the aim (the unit vector, note 2; `atan2(0, 0)` is 0, a step along x), and
 * it lands on the loop that distance less the step is 0 or under, where the
 * step took it. `loops` counts the loops after the first; the first is the
 * loop it is thrown on, since `GLOBAL.TickFast` ticks it after the creeps
 * (`GLOBAL.as:1266-1271`).
 */
export const raiseOrbFlight = (
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
): { readonly loops: number; readonly x: number; readonly y: number } => {
  let x = fromX;
  let y = fromY;
  for (let loops = 0; ; loops += 1) {
    const dx = toX - x;
    const dy = toY - y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    x += distance > 0 ? (dx / distance) * RAISE_ORB_SPEED : RAISE_ORB_SPEED;
    y += distance > 0 ? (dy / distance) * RAISE_ORB_SPEED : 0;
    if (distance - RAISE_ORB_SPEED <= 0) return { loops, x, y };
  }
};

/**
 * Nobody raises these (`RezghulResurrectAttack.as:12`): Zafreeti, Vorg,
 * Slimeattikus Mini and Rezghul.
 */
const UNRAISABLE: ReadonlySet<string> = new Set(["C16", "C15", "C19", "C18"]);

/** Its own side, on the ground: `getFriendlyFlag | k_TARGETS_GROUND` (`Rezghul.as:52`). */
const raiseTargets = (creep: { friendly: boolean }): number =>
  (creep.friendly ? TARGETS_DEFENDERS : TARGETS_ATTACKERS) | TARGETS_GROUND;

/**
 * How far around itself the caged champion looks for an attacker, in cartesian
 * units: `getTargetCreeps` (`ChampionBase.as:500-502`, `Korath.as:117-124`).
 */
export const CHAMPION_DEFEND_SCAN = 800;

/** Its frames between looks in its cage or on the way back (`ChampionBase.as:1055`, `:1134`). */
export const CAGE_LOOK_FRAMES = 200;

/** Its frames between looks while it chases a foe it is not yet hitting (`ChampionBase.as:879`). */
export const CHASE_LOOK_FRAMES = 60;

/** The Champion Cage's building type (`CHAMPIONCAGE`, `YARD_PROPS.as:5993`). */
const CHAMPION_CAGE_TYPE = 114;
/** The Town Hall, a Frostmaw yard's Throne, where its champion defends from with no cage. */
const TOWN_HALL_TYPE = 14;

/** How far a defender looks for an attacker to chase (`CreepBase.as:1531-1556`). */
const DEFEND_SEARCH = 400;

/**
 * A defending burrower that takes a fresh foe closer than this (120 screen
 * px, squared) walks up to it instead of tunnelling (`CreepBase.as:580-585`).
 */
const DEFEND_SURFACE_SQUARED = 14400;

/** The reach a creep fights another at: its range, and never under 2,500 (owner, 29 Sep). */
const creepReach = (range: number): number => Math.max(range * range, 2500);

/**
 * Two creeps this close, 50 screen px squared, fight with walls between them:
 * a defender that reaches an attacker sets it on (`CreepBase.as:1111`).
 */
const CLOSE_FIGHT_SQUARED = 2500;

/**
 * An Eye-ra's blast hits the defender it fights within 30 screen px:
 * `DEFENSE_RANGE_SQUARED`, 900 (`CreepBase.as:37`, `:808`). Until beta 9 it
 * was the defenders' close-fight 2,500 (50 px).
 */
export const EYE_RA_FOE_SQUARED = 900;

/**
 * A defender's blow turns the attackers within this many yard units of it
 * (`getCreepsInRange(50, ...)`, `CreepBase.as:1196`, `ChampionBase.as:939`):
 * under Flash's rules only Krallen ({@link BattleOptions.flashKrallen}).
 */
export const KRALLEN_AGGRO_RADIUS = 50;

/** How many of those, nearest first, the blow turns (`while (i < 5 ...)`). */
const KRALLEN_AGGRO_COUNT = 5;

/**
 * An Eye-ra's blast on monsters reaches 90: on screen for an attacker's
 * (`CreepBase.as:816`, 8,100 squared), in cartesian for a defender's
 * (`Targeting.getCreepsInRange(90, ...)`, `:1133`).
 */
const EYE_RA_DEFENDER_RADIUS = 90;
/** An attacking Eye-ra's blast reaches the yard's champion within 60 on screen (`:822`). */
const EYE_RA_GUARDIAN_RADIUS = 60;

/**
 * Balthazar is at a building under 50 screen px from its `_position`, and
 * otherwise flies to a point `30 + Math.random() * 10` px out from it
 * (`MonsterBase.as:1130-1141`); the engine takes that radius's middle.
 */
const BALTHAZAR_REACH = 50;
const BALTHAZAR_STOP = 35;

/**
 * Malphus's hop (`CreepBase.as:1508-1526`): a 0.4 s tween 60 px up, then a
 * 0.4 s bounce back down. `_jumpingUp` holds for the first, `_jumping` for
 * both, and `move()` speeds it up by three, then by two (`:1471-1478`).
 */
export const HOP_UP_TICKS = ticks(0.4);
export const HOP_TICKS = ticks(0.8);
const HOP_UP_SPEED = 3;
const HOP_DOWN_SPEED = 2;

/**
 * The creeps one can fight (issue #195): the other side, on the ground, and in
 * the air too unless it is a ground creep that swings in melee.
 */
const fightFlags = (friendly: boolean, flying: boolean, range: number): number =>
  (friendly ? TARGETS_ATTACKERS : TARGETS_DEFENDERS) |
  TARGETS_GROUND |
  (flying || range > 1 ? TARGETS_FLYING : 0);

/**
 * A champion's {@link fightFlags}, narrowed: only a ranged champion can hit a
 * flyer (`ChampionBase.canShootCreep`, `:404-409`; `Fomor.as:19`), and Korath
 * once he has his fireball (`Korath.as:117-133`). `power` is as its class reads it.
 */
const championReach = (id: string, level: number, power: number, flags: number): number => {
  let reach = flags;
  if (championMode(id, "attack", level) !== "ranged") reach &= ~TARGETS_FLYING;
  if (hasFireball(id, level, power)) reach |= TARGETS_FLYING;
  return reach;
};

/** How far a healer looks for someone to heal (`CreepBase.as:612`). */
const HEAL_SEARCH = 600;

/** A healer's `_healerGiveUpTimer` at spawn (`CreepBase.as:41`). */
const HEALER_GIVE_UP = 800;

/** Monsters no healer will touch: the two healers (`CREATURELOCKER.as:469`, `:500`). */
const ANTI_HEAL: ReadonlySet<string> = new Set(["C15", "C16"]);

const isAntiHeal = (id: string): boolean => ANTI_HEAL.has(id);

/** What a caged champion comes out with: its stored health, whole and not negative. */
const cagedHealth = (caged: DefenderChampion): number => Math.max(0, Math.floor(caged.hp));

const clampLevel = (levels: MonsterLevels | undefined, id: string): number => {
  const level = levels?.[id];
  return level && level > 0 ? Math.floor(level) : 1;
};

/** Monster ids in reading order: by prefix, then by number, so `C2` comes before `C10`. */
const compareIds = (one: string, other: string): number => {
  const prefixOne = one.replace(/\d+$/, "");
  const prefixOther = other.replace(/\d+$/, "");
  if (prefixOne !== prefixOther) return prefixOne < prefixOther ? -1 : 1;
  return Number(one.slice(prefixOne.length)) - Number(other.slice(prefixOther.length));
};

/**
 * Start a battle over a yard.
 *
 * The yard is mutated in place: health falls, traps fire, harvesters empty.
 * Callers that need the original keep their own copy, which is what
 * `replay.ts` does.
 */
export const createBattle = (yard: EngineYard, options: BattleOptions): Battle => {
  const rng: Rng = mulberry32(options.seed);
  /**
   * A building holds the grid cells whose corner lies in its footprint, and a
   * creep on foot cuts no wall's corner (`BattleOptions.footprintCells`).
   */
  const footprintCellsRules = options.footprintCells !== false;
  const grid: PathGrid = buildPathGrid(yard, { footprintCells: footprintCellsRules });
  const index: CreepIndex<Creep> = createCreepIndex<Creep>();

  const end = createEndFacts(yard);
  const creeps: Creep[] = [];
  const byCreepId = new Map<number, Creep>();
  const towers: Tower[] = [];
  /**
   * The yard's Brimstone runes (beta 12; `runeSlowPercent`): each runed
   * building with its aura's middle, reach squared and speed multiplier,
   * strongest first. Empty off the Inferno, so nothing below changes there.
   */
  const runeAuras = yard.buildings
    .filter((building) => building.rune > 0)
    .map((building) => {
      const at = towerScanPoint(building);
      const radius = runeAuraRadius(building.rune);
      return {
        building,
        x: at.x,
        y: at.y,
        reach: radius * radius,
        speed: (100 - runeSlowPercent(building.rune)) / 100,
      };
    })
    .sort((one, other) => one.speed - other.speed || one.building.id - other.building.id);
  const traps: Trap[] = [];
  const bunkers: Bunker[] = [];
  const bunkerLosses: BunkerLossTally = new Map();
  /**
   * Dead Slimeattikus whose Minis (issue #129) and, for a ranked one, copies
   * (Lab "Split") are born at the end of the step, and a dead giant's crowd
   * ({@link RaidEvent.giant}).
   */
  const pendingSplits: Array<{
    readonly parent: Creep;
    readonly count: number;
    readonly copies: number;
    readonly burst: number;
  }> = [];
  /** Where the dead lie, for Rezghul to raise (`Targeting._deadCreepCells`). */
  const corpses: Corpse[] = [];
  /** Corpses Rezghul raised this step, back on their feet at its end. */
  const pendingZombies: Array<{ readonly corpse: Corpse; readonly raiser: Creep }> = [];
  /** Rezghul's raises in the air, in the order thrown (`GLOBAL.fastTickables`). */
  const raiseOrbs: RaiseOrb[] = [];
  /** Krampus's Ice Shards and Korath's breaths on their way, in the order fired. */
  const flyerShots: FlyerShotHit[] = [];
  /** Spurtz Cannon shells in the air, in the order fired (issue #313, `FIREBALLS`). */
  const spurtzShells: SpurtzShell[] = [];
  /** The other towers' shells in the air, in the order fired (fidelity note 1). */
  const towerShells: TowerShell[] = [];
  const blastWhereItLands = options.shellBlastsWhereItLands ?? SHELL_BLASTS_WHERE_IT_LANDS;
  // How the Spurtz Cannons hatch here: Flash's on every yard, unless a test or
  // balance run hands a player's main yard another rule.
  const spurtzHatch: SpurtzHatchRule =
    yard.kind === "main" ? (options.spurtzHatch ?? FLASH_SPURTZ_HATCH) : FLASH_SPURTZ_HATCH;
  const spurtzReload = options.spurtzReload ?? MAIN_YARD_SPURTZ_RELOAD;
  /**
   * A tower's `rate` as it fights here: a Spurtz Cannon on a player's main
   * yard loads and reloads slower (beta 10, {@link MAIN_YARD_SPURTZ_RELOAD});
   * every other tower as Flash's.
   */
  const rateOf = (type: number, rate: number | undefined): number =>
    (rate ?? 0) * towerRateScale(type, yard.kind, spurtzReload);
  /** Spurtz hatched this step, on their feet at its end: screen points, whole. */
  const pendingSpurtz: Array<{ readonly tower: Tower; readonly x: number; readonly y: number }> =
    [];
  const firedTraps: number[] = [];
  const destroyedIds: number[] = [];
  /*
   * The report's tallies (issue #22). Outputs only: nothing the battle decides
   * reads them, and they are in neither a checkpoint nor the digest.
   */
  const trapReports: TrapReport[] = [];
  const bunkerReports = new Map<number, BunkerReport>();
  const towerReports = new Map<number, TowerReport>();
  /** Monster rows by monster id, champion rows in the order flung. */
  const monsterRows = new Map<string, AttackerReport>();
  const championRows: AttackerReport[] = [];
  /** Each attacker's row, by creep id. */
  const attackerRowOf = new Map<number, AttackerReport>();
  /** Shots, hits, hurts and deaths for the renderer, pruned each step; not simulation state. */
  const visual: BattleVisualEvent[] = [];

  const loot: ResourceAmounts = { r1: 0, r2: 0, r3: 0, r4: 0 };
  const defenderLoss: ResourceAmounts = { r1: 0, r2: 0, r3: 0, r4: 0 };

  let tick = 0;
  /** How many creeps carry a putty boost; lets the tick skip the scan. */
  let puttied = 0;
  /*
   * Each side's shop boosts (fidelity note 19). A creep is the defender's when
   * it is friendly; a wild raid's raiders have none of the player's. A
   * monster gets the ones on when it joins the field and keeps them: Flash's
   * `updateBuffs` adds a boost's modifier and never takes it off
   * (`MonsterBase.as:799-845`), so one that runs out mid-battle only misses
   * the monsters that come later.
   */
  /*
   * Map Room 2's neighbour bonus (`DefenceBonus`): 1 and 1 without one, which
   * every multiplication and test below leaves exactly as it was.
   */
  const bonusDamage = 1 + bonusShare(options.defenceBonus?.damage);
  const bonusToughness = 1 + bonusShare(options.defenceBonus?.hp);
  /** The land feature's tower range change, whole percent (`landFeatures.ts`). */
  const bonusRangePct = Math.round(100 * bonusShare(options.defenceBonus?.range));
  /** The alliance's trap damage (beta 7): 1 without one, every blast exactly as it was. */
  const bonusTrap = 1 + bonusShare(options.defenceBonus?.trap);
  const trapBlast = (raw: number): number => (bonusTrap === 1 ? raw : raw * bonusTrap);
  /**
   * What a building takes from `raw`: fortification, its Brimstone rune
   * (beta 12; 0 off the Inferno, which leaves the figure as it was), then
   * the neighbour bonus.
   */
  const buildingTakes = (raw: number, building: EngineBuilding): number => {
    let dealt = fortifiedDamage(raw, building.fortification, 0);
    if (building.rune > 0) dealt = runedDamage(dealt, building.rune);
    return bonusToughness === 1 ? dealt : dealt / bonusToughness;
  };
  const attackerBuffs: SideBuffs = (options.raid ? undefined : options.buffs?.attacker) ?? {};
  const defenderBuffs: SideBuffs = options.buffs?.defender ?? {};
  const boosted = (creep: Creep, buff: keyof SideBuffs): boolean =>
    buffOn((creep.friendly ? defenderBuffs : attackerBuffs)[buff], creep.born);
  /**
   * Tower Overdrive on the defender's towers' damage, 1 without it: looked at
   * on every shot, so it stops the moment it runs out (`BUILDING20.as:29`).
   */
  const towerBoost = (): number =>
    (buffOn(defenderBuffs.towerDamage, tick) ? TOWER_OVERDRIVE : 1) * bonusDamage;
  /** Monster Overdrive (`MonsterDust.as`), on a creep as it joins the field. */
  const boostDamage = (creep: Creep): void => {
    if (boosted(creep, "monsterDamage")) creep.damage *= MONSTER_OVERDRIVE;
  };
  let nextCreepId = 1;
  let creepsFlung = 0;
  let creepsKilled = 0;
  let championHp: number | null = null;
  const championsHp: Record<string, number> = {};
  /** Each attacking champion's lesson as it builds, by creep id; empty unless `learn`. */
  const lessons = new Map<number, LessonRecord>();
  /**
   * Whether this battle has a defence at all; without one no fight-back code
   * runs (issue #195). A Spurtz Cannon is one, for the Spurtz it hatches (#313).
   */
  const defended =
    (options.defenderChampions?.length ?? 0) > 0 ||
    Object.keys(options.bunkers ?? {}).length > 0 ||
    yard.buildings.some((building) => isSpurtzCannon(building.type));
  const flashKrallenRules = options.flashKrallen !== false;
  /**
   * Health after a change (a creep's, a building's, a caged champion's),
   * whole by Flash's rule (`BattleOptions.wholeHealth`).
   */
  const wholeHealthRules = options.wholeHealth !== false;
  const healthAfter = (hp: number): number =>
    wholeHealthRules ? Math.sign(hp) * Math.round(Math.abs(hp)) : hp;
  /** A Rezghul's zombie rises on a whole full health (`BattleOptions.wholeZombieHealth`). */
  const wholeZombieRules = options.wholeZombieHealth !== false;
  /** An attacker on foot keeps out of walls on a chase (`BattleOptions.wallStopsChase`). */
  const wallStopsChaseRules = options.wallStopsChase !== false;
  /** Fomor's "Aerial Defense first" habit is real (`BattleOptions.fomorAerialFirst`). */
  const fomorAerialFirstRules = options.fomorAerialFirst !== false;
  /** An attacking Fomor in Defensive stays with the biggest group (`BattleOptions.fomorStays`). */
  const fomorStaysRules = options.fomorStays !== false;
  /** A player's own Krampus fights with his crystal abilities (`BattleOptions.krampusCrystals`). */
  const krampusCrystalsRules = options.krampusCrystals !== false;
  /** A Housing Bunker's defender keeps its wounds at home (`BattleOptions.housedWounds`). */
  const housedWoundsRules = options.housedWounds !== false;
  /** An outpost gives only what its owner's bank holds (`BattleOptions.outpostBank`). */
  const outpostBankRules = options.outpostBank !== false && yard.kind === "outpost";
  /**
   * A champion's reach to `foe` when `foe` is a flyer it shoots (Breath of
   * Fire, Ice Shards; `champions.ts` {@link flyerReachOf}, owner 1 Dec 2026),
   * else null: its stat range stays its reach to everything else.
   */
  const flyerShotReach = (creep: Creep, foe: Creep): number | null =>
    creep.champion && foe.flying && hasFireball(creep.monsterId, creep.level, creep.power)
      ? flyerReachOf(creep.level, creep.range)
      : null;
  /**
   * A champion's power level as the fight reads it: its class's
   * (`championPower`), but none for Korath under patch 9.6's rule
   * (`BattleOptions.powerlessKorath`), which only a replay of a 9.6 attack
   * turns on.
   */
  const powerlessKorathRules = options.powerlessKorath === true;
  const fightPower = (id: string, power: number | undefined): number =>
    powerlessKorathRules && id === KORATH_ID ? 0 : championPower(id, power);
  /**
   * An attacking Krallen fought by Flash's rules of patch 8.6
   * ({@link BattleOptions.flashKrallen}). She has no Mode under them
   * (`hasMode`), so this is Flash's Krallen; every other champion, and her
   * under older rules, keeps the owner's rule of issue #195 and its walking look.
   */
  const fightsAsFlashKrallen = (creep: Creep): boolean =>
    flashKrallenRules && creep.champion && !creep.friendly && creep.monsterId === KRALLEN_ID;
  let finished = false;
  let retreated = false;
  const raid = options.raid === true;

  // A raid has no countdown, only its cap (fidelity note 17).
  const countdown = raid
    ? Number.POSITIVE_INFINITY
    : ticks(options.declareWar === true ? DECLARE_WAR_COUNTDOWN_SECONDS : ATTACK_COUNTDOWN_SECONDS);
  const retreatAt = raid ? ticks(RAID_MAX_SECONDS) : countdown + ticks(RETREAT_GRACE_SECONDS);
  // Every wave must have landed, not only the field be empty (fidelity note 17).
  const raidSpawnsUntil = options.raidSpawnsUntil ?? 0;
  /**
   * The raid timer (fidelity note 17, owner's pick A, 20 Dec 2026): the last
   * tick anything happened (a building or a monster lost health, a monster
   * fell, a wave landed) and the last tick a wave landed anyone. Only a raid
   * reads them.
   */
  let raidStirredAt = 0;
  let raidLastWaveAt = 0;
  const raidQuietTicks = ticks(RAID_QUIET_SECONDS);
  const raidAfterLastWaveTicks = ticks(RAID_AFTER_LAST_WAVE_SECONDS);
  /** Something happened this tick: the raid timer's quiet spell starts again. */
  const stir = (): void => {
    raidStirredAt = tick;
  };
  /**
   * Whether the raid timer ends the raid on this tick: every wave has landed
   * and either nothing has happened for {@link RAID_QUIET_SECONDS} or the
   * last wave landed {@link RAID_AFTER_LAST_WAVE_SECONDS} ago.
   */
  const raidTimeUp = (): boolean => {
    if (!raid || tick <= raidSpawnsUntil) return false;
    if (tick - Math.max(raidLastWaveAt, raidSpawnsUntil) >= raidAfterLastWaveTicks) return true;
    return creepsFlung > 0 && tick - raidStirredAt >= raidQuietTicks;
  };
  const playerLevel = options.playerLevel ?? 20;
  const storageHitScalar = storageScalar(yard.kind);
  const wildMonsterAttack = isWildMonsterAttack(yard.kind);
  // The Descent burn's share of full health a burn (Inferno WP 1.21); 0 burns nothing.
  const descentBurn = descentBurnShare(options.descentYard);
  // A Frostmaw yard's own rules (`frostmaw.ts`): the warm bonus, the Throne's champion.
  const frostmawYard = options.frostmaw === true;
  /** Each Rime Wall's last hit, by building id: it refreezes once it has rested. */
  const rimeHitAt = new Map<number, number>();
  /** The Rime Walls, which refreeze each second (`tickRimeWalls`). */
  const rimeWalls = yard.buildings.filter((building) => building.type === RIME_WALL_TYPE);
  /**
   * Each building's health as the battle began, by id: an Aurora Beacon heals
   * only what this fight took off, never the damage an earlier attack left.
   */
  const healthAtStart = new Map<number, number>();
  for (const building of yard.buildings) healthAtStart.set(building.id, building.hp);

  for (const building of yard.buildings) {
    if (building.hp <= 0) continue;
    if (building.trap) {
      traps.push({ building, retarget: 0 });
      continue;
    }
    if (building.kind !== "tower") continue;
    if (isBunker(building.type)) {
      const held = options.bunkers?.[building.id];
      const pool = new Map<string, number>();
      if (held) {
        for (const id of Object.keys(held).sort()) {
          const count = held[id] ?? 0;
          if (count > 0) pool.set(id, count);
        }
      }
      bunkers.push({
        building,
        pool,
        wounded: new Map(),
        dispatched: 0,
        tickNumber: 0,
        doorOpen: false,
        door: 0,
        jamUntil: 0,
      });
      bunkerReports.set(building.id, {
        id: building.id,
        level: building.level,
        sent: 0,
        damageDealt: 0,
        kills: 0,
        destroyedTick: null,
      });
      continue;
    }
    // `BTOWER.canAttack` (`:159-161`): a tower being built, upgraded or fortified is silent.
    if (building.busy) continue;
    const stats = towerStats(building.type, building.level, yard.kind);
    if (!stats || stats.damage === undefined) continue;
    towers.push({
      building,
      range: towerRange(building.type, building.level, yard.kind, yard.height, bonusRangePct) ?? 0,
      report: {
        id: building.id,
        type: building.type,
        level: building.level,
        damageDealt: 0,
        shots: 0,
        kills: 0,
        firstShotTick: null,
        destroyedTick: null,
      },
      // `Props()` seeds the fire tick with `rate`, not `rate * 2` (`BTOWER.as:112`);
      // a main yard's Spurtz Cannon with its slower rate (beta 10).
      fireTick: rateOf(building.type, stats.rate),
      targets: [],
      frame: 0,
      sightCut: 0,
      frozenUntil: 0,
      chillCount: 0,
      chilledBy: -1,
      frostChill: 0,
      frostUntil: 0,
      // `BUILDING115.as:34`, `BUILDING25.as:32`.
      stage: building.type === AERIAL_DEFENSE_TYPE ? 1 : 0,
      shotsFired: 0,
      zapTarget: -1,
      charge: 0,
      gun: isSpurtzCannon(building.type)
        ? { barrel: 0, aim: 0, targets: [], index: 0, target: null, hatched: [] }
        : null,
      quakeFrame: 0,
      onHose: false,
      weakUntil: 0,
      weakShare: 0,
      stunUntil: 0,
      jamUntil: 0,
      tauntBy: -1,
      tauntUntil: 0,
      tauntPrev: [],
    });
  }

  for (const tower of towers) towerReports.set(tower.building.id, tower.report);
  /** The Hush Totems (`frostmaw.ts`): an attacker in reach of a standing one cannot be healed. */
  const hushTotems = towers.filter((tower) => tower.building.type === HUSH_TOTEM_TYPE);
  /** Each tower by its report, for the blows that reach a creep with only the report in hand. */
  const towerOfReport = new Map<TowerReport, Tower>();
  for (const tower of towers) towerOfReport.set(tower.report, tower);
  const towerOfBuilding = new Map<number, Tower>();
  for (const tower of towers) towerOfBuilding.set(tower.building.id, tower);

  /** Laser beams still sweeping, oldest first; each outlives its tower (`LASERS.as`). */
  const laserBeams: LaserBeam[] = [];

  const bunkerById = new Map<number, Bunker>();
  for (const bunker of bunkers) bunkerById.set(bunker.building.id, bunker);

  /**
   * A bunker is a target only once it has something to send or has sent it.
   *
   * `_used > 0 || _monstersDispatchedTotal > 0` (`MonsterBase.as:1031`,
   * `:1056`); an empty bunker is scenery to a tower specialist.
   */
  const bunkerInUse = (building: EngineBuilding): boolean => {
    const bunker = bunkerById.get(building.id);
    if (!bunker) return false;
    if (bunker.dispatched > 0) return true;
    for (const count of bunker.pool.values()) {
      if (count > 0) return true;
    }
    return false;
  };

  /** The supplied caged champions with health to come out with (issue #310). */
  const cagedWithHealth = (options.defenderChampions ?? []).filter((caged) => caged.hp > 0);
  /**
   * The Champion Cage and the champions it holds (issues #195, #310): the
   * first cage by id, and only when a champion was supplied for it.
   */
  const cage =
    cagedWithHealth.length > 0
      ? (yard.buildings
          .filter((building) => building.type === CHAMPION_CAGE_TYPE)
          .sort((one, other) => one.id - other.id)[0] ??
        // A Frostmaw yard with no cage: its champion (the Ice Throne's Krampus)
        // defends from the Town Hall, the Throne (`frostmaw.ts`, THRONE_KRAMPUS).
        (options.frostmaw === true
          ? (yard.buildings
              .filter((building) => building.type === TOWN_HALL_TYPE)
              .sort((one, other) => one.id - other.id)[0] ?? null)
          : null))
      : null;
  /** One slot per caged champion, in the order supplied; their pens are set below. */
  const cageSlots: CageSlot[] = cage
    ? cagedWithHealth.map((caged) => ({
        caged,
        champion: null,
        pen: null,
        report: { t: caged.t, hp: cagedHealth(caged), damageDealt: 0, kills: 0 },
        provokedBy: -1,
      }))
    : [];
  /** The slot of a caged champion's creep, or undefined for any other creep. */
  const cageSlotOf = (creep: Creep): CageSlot | undefined => {
    for (const slot of cageSlots) if (slot.champion === creep) return slot;
    return undefined;
  };
  /**
   * Where it walks back to: `changeModeCage` paths to the cage's anchor plus
   * (50, 60) on screen (`ChampionBase.as:299-301`), in yard units.
   */
  const cageDoor: Cart | null = cage
    ? { x: cage.sy + 60 + (cage.sx + 50) / 2, y: cage.sy + 60 - (cage.sx + 50) / 2 }
    : null;
  /** Defenders on the field as this step's creeps move; attackers skip the scan when none is. */
  let defendersOut = 0;

  /* ── Damage and loot ───────────────────────────────────────────────────── */

  /** `ATTACK.Loot`: the low-level bonus, one whole gain at a time. */
  const creditLoot = (resource: number, amount: number): number => {
    if (amount <= 0) return 0;
    const key = `r${resource}` as keyof ResourceAmounts;
    const credited = withLowLevelBonus(amount, playerLevel);
    loot[key] += credited;
    return credited;
  };

  /** The orb and number of a building's loot, when there was some to show. */
  const showLoot = (buildingId: number, resource: number, amount: number, vacuum = false): void => {
    if (amount > 0) visual.push({ kind: "loot", tick, buildingId, resource, amount, vacuum });
  };

  /**
   * `BRESOURCE.Loot` and `BSTORAGE.Loot`: a point of damage is a unit of
   * resource (`docs/specs/combat.md:1410-1416`).
   *
   * A harvester hands over its own buffer of its own resource
   * (`BRESOURCE.as:93-134`). A storage building draws from the yard's pool, a
   * resource picked at random from the ones that are not empty, scaled by where
   * the yard is (`BSTORAGE.as:56-88`). `Loot(param1:int)` truncates the damage
   * times the looting multiplier, and every scalar after it lands on an `int`,
   * so each step truncates.
   */
  /** The resource a storage hit draws: one of the pool's non-empty ones, at random. */
  const pickStored = (): number | null => {
    const available: number[] = [];
    for (let resource = 1; resource <= 4; resource += 1) {
      const key = `r${resource}` as keyof ResourceAmounts;
      if (yard.resources[key] > 0) available.push(resource);
    }
    if (available.length === 0) return null;
    return available[rng.int(available.length)] as number;
  };

  /**
   * `MonsterBase.lootingMultiplier`: the looting property with Krallen's aura
   * on it (`LootingMultiplier`, issue #222), which adds rather than multiplies.
   */
  const lootOf = (creep: Creep): number =>
    creep.lootBonus > 0 ? creep.lootMultiplier + creep.lootBonus : creep.lootMultiplier;

  /**
   * `multiplier` is the hitter's looting property, or 1 when the hit came from
   * something that is not a monster: a fallen building's own fall, and a
   * projectile or a blast that lands as a `DummyTarget` (issue #222).
   */
  const takeLoot = (building: EngineBuilding, amount: number, multiplier: number): void => {
    if (amount <= 0 || !isLootable(building.type)) return;
    if (STORAGE_TYPES.includes(building.type)) {
      const picked = pickStored();
      if (picked === null) return;
      const key = `r${picked}` as keyof ResourceAmounts;
      const drawn = Math.trunc(amount * multiplier);
      // An outpost's owner loses what the attacker gets, so the scalar comes first.
      const wanted = outpostBankRules ? Math.trunc(drawn * storageHitScalar) : drawn;
      const taken = Math.trunc(Math.min(yard.resources[key], wanted));
      if (taken <= 0) return;
      yard.resources[key] -= taken;
      defenderLoss[key] += taken;
      let credited = outpostBankRules ? taken : Math.trunc(taken * storageHitScalar);
      if (wildMonsterAttack) credited = Math.trunc(credited / WILD_MONSTER_LOOT_DIVISOR);
      showLoot(building.id, picked, creditLoot(picked, credited));
      return;
    }
    // A harvester: its own buffer, its own resource, no scalar.
    const wanted = Math.trunc(amount * multiplier);
    const given = Math.min(building.stored, wanted);
    if (given <= 0) return;
    building.stored -= given;
    if (building.stored <= 0) building.looted = true;
    const key = `r${building.type}` as keyof ResourceAmounts;
    // The buffer runs down either way, so the attackers' targets do not turn
    // on what the owner's bank holds.
    const taken = outpostBankRules ? Math.trunc(Math.min(given, yard.resources[key])) : given;
    if (taken <= 0) return;
    // An outpost's buffer is given, not banked, so what it hands over comes
    // out of the owner's pool too (`BRESOURCE.as:104-118`), before any later
    // storage hit or fall reads it.
    if (yard.kind === "outpost") yard.resources[key] = Math.max(0, yard.resources[key] - taken);
    defenderLoss[key] += taken;
    showLoot(building.id, building.type, creditLoot(building.type, taken));
  };

  /**
   * `BSTORAGE.Destroyed` (`BSTORAGE.as:91-155`): a fallen storage building
   * hands over a share of the whole pool, each resource in turn, each share
   * taken from what the pool holds by then ({@link storageFallLoot}).
   */
  const storageFall = (building: EngineBuilding): void => {
    const onWildCamp = yard.kind === "wild";
    for (let resource = 1; resource <= 4; resource += 1) {
      const key = `r${resource}` as keyof ResourceAmounts;
      const taken = storageFallLoot(building.type, resource, yard.resources[key], onWildCamp);
      if (taken <= 0) continue;
      yard.resources[key] -= taken;
      defenderLoss[key] += taken;
      creditLoot(resource, taken);
    }
  };

  /**
   * `BFOUNDATION.Destroyed(param2 != null)`: only a building an attacker
   * brought down gives anything up. A resource bomb's `modifyHealth` names no
   * attacker (`effects/ResourceBomb.as:172`), so a building it fells keeps
   * what it held.
   */
  const destroy = (building: EngineBuilding, byAttacker: boolean): void => {
    stir();
    building.hp = 0;
    end.changed(building);
    destroyedIds.push(building.id);
    const fallen = towerReports.get(building.id) ?? bunkerReports.get(building.id);
    if (fallen) fallen.destroyedTick = tick;
    if (building.type === HOUSING_BUNKER_TYPE) housingBunkerFalls(building.id);
    if (byAttacker) {
      // The client empties a harvester when it falls (`BRESOURCE.as:129-134`).
      if (building.stored > 0) takeLoot(building, building.stored, 1);
      if (STORAGE_TYPES.includes(building.type)) storageFall(building);
    }
    grid.removeBuilding(building);
  };

  /*
   * The Lab's revamp abilities (owner, 2 Nov 2026). `towerSource` is the tower
   * whose shot {@link towerHurt} is landing, taken (and cleared) by the
   * {@link damageCreep} it calls, so a blow that one sets off (a death blast,
   * thorns) is not the tower's. `lastBlowMods` is what the last
   * {@link damageBuilding} added (a crit) or took off (an ooze), for the
   * swing's number.
   */
  let towerSource: Tower | null = null;
  let lastBlowMods: { readonly bonus: number; readonly reduced: number } | null = null;
  /** Buildings a Fomor's Acid Spit marked, by id: till when, and the share every blow adds. */
  const buildingMarks = new Map<number, { until: number; share: number }>();
  /** The share an Octo-ooze's ooze takes off a creep's blows now; 0 when it is not oozed. */
  const weakShareOf = (creep: Creep): number => (creep.weakUntil > tick ? creep.weakShare : 0);
  /** The same for a tower's shots. */
  const towerWeakShare = (tower: Tower): number =>
    tower.weakUntil > tick ? tower.weakShare : 0;
  /** Whether a Crabatron's blow is a critical hit: one draw, for a ranked Crabatron only. */
  /**
   * Krampus's blow may freeze the tower it hit solid (beta 10, owner 28 Nov
   * 2026, `krampusFreezeChance`): one draw per blow on a standing tower, and
   * none on anything else, so no other battle's draws move. A frozen tower
   * stays frozen to the later of its two thaws.
   */
  const freezeRoll = (krampus: Creep, building: EngineBuilding): void => {
    if (krampus.friendly || building.hp <= 0 || building.kind !== "tower") return;
    if (!hasFrostbite(krampus.monsterId, krampus.level, krampus.power)) return;
    const tower = towerOfBuilding.get(building.id);
    if (!tower) return;
    if (rng.int(100) >= krampusFreezeChance(krampus.level)) return;
    tower.frozenUntil = Math.max(tower.frozenUntil, tick + krampusFreezeTicks(krampus.level));
  };

  const critRoll = (creep: Creep): boolean =>
    creep.rank > 0 && creep.monsterId === CRABATRON_ID && rng.float() < critChance(creep.rank);
  /** Whether Pokeys can swarm at all this battle: a side has them ranked. */
  const swarmsPossible =
    rankOf(options.ranks, POKEY_ID) > 0 || rankOf(options.defenderRanks, POKEY_ID) > 0;

  /**
   * A ranked Spurtz's fury (Lab "Fury", beta 9): what its speed, swing rate
   * and blow are multiplied by, growing each whole second since it came onto
   * the field. 1 for every other creep, and for a Spurtz Cannon's hatchlings,
   * which are rank 0.
   */
  const furyOf = (creep: Creep): number =>
    creep.rank > 0 && creep.monsterId === SPURTZ_ID && !creep.champion
      ? spurtzFury(creep.rank, Math.trunc((tick - creep.born) / TICKS_PER_SECOND))
      : 1;

  /**
   * `BFOUNDATION.modifyHealth` (`:499-541`): fortification, then loot.
   *
   * The hit that brings a building down loots nothing of its own: the client
   * calls `Destroyed` first and loots only `if (!this._destroyed)`, so the
   * fall's own rule is all that hit takes.
   *
   * `byAttacker` is a blow with an attacker behind it: one by a creep, or the
   * Decoy's from a `DummyTarget`, which loots and fells like a creep's.
   */
  const damageBuilding = (
    building: EngineBuilding,
    raw: number,
    creep: Creep | null,
    lootMultiplier = creep ? lootOf(creep) : 1,
    byAttacker = creep !== null,
    blow: Blow = "hit",
  ): number => {
    lastBlowMods = null;
    if (building.hp <= 0 || raw <= 0) return 0;
    // A warm attacker in a Frostmaw yard hits harder (`frostmaw.ts`, the warm bonus).
    if (frostmawYard && creep && !creep.friendly) raw *= warmMultiplier(creep.monsterId);
    if (building.type === RIME_WALL_TYPE) rimeHitAt.set(building.id, tick);
    // A Fomor's Acid Spit on it: every attacker's blow does more (`championAbilities.ts`).
    if (creep && !creep.friendly && buildingMarks.size > 0 && struck(blow)) {
      const mark = buildingMarks.get(building.id);
      if (mark && mark.until > tick) raw *= 1 + mark.share;
    }
    // An Octo-ooze's ooze on the striker takes its share off (Lab "Weakening Ooze").
    const weak = creep && struck(blow) ? weakShareOf(creep) : 0;
    const reduced = raw * weak;
    if (weak > 0) raw -= reduced;
    const dealt = buildingTakes(raw, building);
    const applied = Math.min(dealt, building.hp);
    if (weak > 0 || blow === "crit") {
      // The number's modifiers, after fortification as the number itself is.
      const scale = raw > 0 ? dealt / raw : 0;
      lastBlowMods = {
        bonus: blow === "crit" ? Math.min(applied, (raw - raw / CRIT_MULTIPLIER) * scale) : 0,
        reduced: reduced * scale,
      };
    }
    if (creep) {
      const row = attackerRowOf.get(creep.id);
      if (row) row.buildingDamage += applied;
    }
    if (creep && lessons.size > 0) {
      const lesson = lessons.get(creep.id);
      if (lesson) lesson.dealt += applied;
      if (!creep.friendly) judgeForFomor(creep, applied);
    }
    // Whole health, as Flash's `SecNum` keeps it (`BattleOptions.wholeHealth`):
    // a building left on 0.4 falls, one left on 0.5 stands on 1.
    building.hp = healthAfter(building.hp - dealt);
    end.changed(building);
    if (dealt > 0) stir();
    if (building.hp > 0) {
      if (byAttacker) {
        // Flash's `Loot` runs on the hit and marks an empty harvester looted
        // (`BRESOURCE.as:121-125`): it is no longer unlooted to Krallen.
        building.emptyUnhit = false;
        takeLoot(building, dealt, lootMultiplier);
      }
      return applied;
    }
    // The killing hit on storage still makes the pick it made before issue
    // #167 and throws it away, so the random stream every later bunker pick
    // reads is the one it was, and the fall changes the loot and nothing else.
    if (byAttacker && STORAGE_TYPES.includes(building.type)) pickStored();
    destroy(building, byAttacker);
    return applied;
  };

  const recordDeath = (creep: Creep): void => {
    stir();
    visual.push({
      kind: "death",
      tick,
      creepId: creep.id,
      monsterId: creep.monsterId,
      champion: creep.champion,
      friendly: creep.friendly,
      flying: creep.flying,
      ix: creep.ix,
      iy: creep.iy,
    });
  };

  /**
   * The report's credit for a defender's blow (issue #22): to the bunker that
   * sent it or to the caged champion. Nobody else's blows are tallied here;
   * towers and traps keep their own.
   */
  const creditDefender = (striker: Creep, applied: number, killed: boolean): void => {
    let tally: { damageDealt: number; kills: number } | null | undefined = null;
    if (striker.homeBunker >= 0) tally = bunkerReports.get(striker.homeBunker);
    else if (striker.champion) tally = cageSlotOf(striker)?.report;
    // A hatched Spurtz's work goes on its cannon's row (issue #313).
    else if (striker.hatchedBy >= 0) tally = towerReports.get(striker.hatchedBy);
    if (!tally) return;
    tally.damageDealt += applied;
    if (killed) tally.kills += 1;
  };

  /**
   * An attacker joins its report row (issue #22): its monster id's, or a row
   * of its own for a champion. `flung` says whether the attacker flung it.
   */
  const joinRow = (creep: Creep, flung: boolean): void => {
    if (creep.friendly) return;
    let row = creep.champion ? undefined : monsterRows.get(creep.monsterId);
    if (!row) {
      row = {
        monsterId: creep.monsterId,
        champion: creep.champion,
        level: creep.level,
        sent: 0,
        spawned: 0,
        lost: 0,
        buildingDamage: 0,
      };
      if (creep.champion) championRows.push(row);
      else monsterRows.set(creep.monsterId, row);
    }
    if (flung) row.sent += 1;
    else row.spawned += 1;
    attackerRowOf.set(creep.id, row);
  };

  /** An attacker's death on its report row (issue #22). */
  const countLost = (creep: Creep): void => {
    const row = attackerRowOf.get(creep.id);
    if (row) row.lost += 1;
  };

  /**
   * `by` is who the blow turns (issue #195); `striker` is who dealt it, for
   * the report (issue #22), and is the same creep wherever a creep strikes.
   */
  const damageCreep = (
    creep: Creep,
    raw: number,
    by: Creep | null = null,
    striker: Creep | null = null,
    blow: Blow = "hit",
  ): number => {
    const tower = towerSource;
    towerSource = null;
    if (creep.hp <= 0) return 0;
    // A defender's blow turns the attacker on it (issue #195), and its aggro
    // ends a flying champion's look (`ChampionBase.as:903`, issue #222).
    if (by && by.friendly && !creep.friendly) {
      creep.provokedBy = by.id;
      creep.looking = false;
    }
    // A ranked Malphus dodges any hit at its rank's chance (Lab "Dodge",
    // beta 9); a burn's, venom's or the Descent's tick is no hit and lands.
    if (
      raw > 0 &&
      blow !== "dot" &&
      creep.rank > 0 &&
      creep.monsterId === MALPHUS_ID &&
      rng.float() < malphusDodgeChance(creep.rank)
    ) {
      visual.push({ kind: "dodge", tick, creepId: creep.id, ix: creep.ix, iy: creep.iy });
      return 0;
    }
    // A Fomor's Acid Spit on it adds to every blow; Gorgo's Stone Skin takes
    // its share off, and a Fomor's Bubble soaks up what is left, before any
    // armour (`championAbilities.ts`). Both cuts show as "(-X)".
    let abilityCut = 0;
    // A warm attacker in a Frostmaw yard hits the defenders harder too (`frostmaw.ts`).
    if (frostmawYard && by && !by.friendly && creep.friendly && raw > 0) {
      raw *= warmMultiplier(by.monsterId);
    }
    if (creep.markedUntil > tick && struck(blow)) raw *= 1 + creep.markShare;
    if (creep.stoneUntil > tick && raw > 0) {
      const cut = raw * stoneSkinCut(creep.level);
      abilityCut += cut;
      raw -= cut;
    }
    // Drull's Obsidian Hide: a fifth of its cut for each scale layer he wears.
    if (creep.scales > 0 && creep.scalesUntil > tick && raw > 0) {
      const cut = raw * obsidianHideShare(creep.level, creep.scales);
      abilityCut += cut;
      raw -= cut;
    }
    if (creep.shield > 0) {
      if (creep.shieldUntil > tick) {
        const soak = Math.min(creep.shield, raw);
        creep.shield -= soak;
        abilityCut += soak;
        raw -= soak;
      } else {
        creep.shield = 0;
      }
    }
    // An enraged creep's armour, `1 - armor` off every hit (issue #222).
    // A putty boost is its own armour; the two combine as 1-(1-a)(1-b).
    // Only Fomor's enrage sets `armour`: its cut shows as "(-X)" too (owner).
    const fomorCut = raw * creep.armour + abilityCut;
    if (creep.armour > 0) raw *= 1 - creep.armour;
    if (creep.puttyArmour > 0) raw *= 1 - creep.puttyArmour;
    // The Monster Defensive Buff is armour of its own too (`BeastMode.as`).
    if (boosted(creep, "monsterArmour")) raw *= 1 - MONSTER_ARMOUR_BUFF;
    // An Octo-ooze's ooze on the tower or monster striking (Lab "Weakening Ooze").
    let weak = 0;
    if (struck(blow)) weak = tower ? towerWeakShare(tower) : striker ? weakShareOf(striker) : 0;
    const reduced = raw * weak;
    if (weak > 0) raw -= reduced;
    const applied = Math.min(raw, creep.hp);
    if (applied > 0) {
      visual.push({
        kind: "hurt",
        tick,
        creepId: creep.id,
        friendly: creep.friendly,
        ix: creep.ix,
        iy: creep.iy,
        amount: applied,
        ...(blow === "crit" ? { bonus: Math.min(applied, raw - raw / CRIT_MULTIPLIER) } : {}),
        ...(weak > 0 || fomorCut > 0 ? { reduced: reduced + fomorCut } : {}),
        ...(blow === "thorns" ? { thorns: true } : {}),
      });
    }
    creep.hp = healthAfter(creep.hp - raw);
    if (applied > 0) stir();
    const killed = creep.hp <= 0;
    if (killed) {
      creep.hp = 0;
      creep.gone = true;
      if (!creep.friendly) {
        creepsKilled += 1;
        countLost(creep);
      }
      recordDeath(creep);
      if (creep.rank > 0 && creep.monsterId === OCTO_ID) ooze(creep, tower, striker);
      onDeath(creep);
      if (creep.friendly && creep.explode && !creep.champion) deathBlast(creep);
    }
    if (striker && striker.friendly && !creep.friendly) creditDefender(striker, applied, killed);
    if (!killed && applied > 0 && creep.abilities > 0) stoneSkin(creep);
    // Ichi's thorns: a share of the health it actually lost, back at the striker.
    if (applied > 0 && creep.rank > 0 && creep.monsterId === ICHI_ID && struck(blow)) {
      thorns(creep, applied * thornsShare(creep.rank), tower, striker);
    }
    return applied;
  };

  /** A tower's blow at a creep: {@link damageCreep}, knowing whose shot it is. */
  const towerHurt = (report: TowerReport, creep: Creep, raw: number): number => {
    towerSource = towerOfReport.get(report) ?? null;
    return damageCreep(creep, raw);
  };

  /**
   * Octo-ooze's "Weakening Ooze" (owner, 2 Nov 2026): the tower or the other
   * side's monster that killed it deals its share less for
   * {@link WEAKEN_SECONDS}. A new kill starts the time again and sets the
   * share; it never stacks.
   */
  const ooze = (octo: Creep, tower: Tower | null, striker: Creep | null): void => {
    const until = tick + ticks(WEAKEN_SECONDS);
    const share = weakenShare(octo.rank);
    if (tower) {
      tower.weakUntil = until;
      tower.weakShare = share;
    } else if (striker && striker.hp > 0 && !striker.gone && striker.friendly !== octo.friendly) {
      striker.weakUntil = until;
      striker.weakShare = share;
    }
  };

  /**
   * Ichi's "Thorns" (owner, 2 Nov 2026): `amount` back at whoever struck it, a
   * tower, a monster or a champion. Only what it actually lost counts (the
   * caller's `applied`, never overkill), and a splash only its own share.
   */
  const thorns = (
    ichi: Creep,
    amount: number,
    tower: Tower | null,
    striker: Creep | null,
  ): void => {
    if (amount <= 0) return;
    if (tower) {
      const building = tower.building;
      if (building.hp <= 0 || ichi.friendly) return;
      const dealt = damageBuilding(building, amount, ichi, lootOf(ichi), true, "thorns");
      if (dealt <= 0) return;
      visual.push({
        kind: "thorns",
        tick,
        creepId: ichi.id,
        buildingId: building.id,
        ix: building.x,
        iy: building.y,
        amount: dealt,
      });
      return;
    }
    if (!striker || striker.hp <= 0 || striker.gone || striker.friendly === ichi.friendly) return;
    damageCreep(striker, amount, null, ichi, "thorns");
  };

  /**
   * What a creep's death sets off. A Slimeattikus splits into Slimeattikus
   * Minis (issue #129, {@link splitOnDeath}), and a ranked one into copies of
   * itself as well (Lab "Split", {@link copyOnDeath}); they are born when the
   * step is done, so none of them acts on the tick its parent fell. A copy
   * splits into nothing.
   */
  const onDeath = (creep: Creep): void => {
    // Krampus's frost thaws the moment it falls (beta 10).
    if (isKrampus(creep.monsterId) && creep.aura) releaseFrost(creep, creep.aura);
    // `dieFinish` files every dead creep but a champion or a disposable one as
    // a corpse where it fell (`MonsterBase.as:1206-1217`).
    if (!creep.champion && !creep.disposable) {
      corpses.push({
        creepId: creep.id,
        monsterId: creep.monsterId,
        friendly: creep.friendly,
        flags: creep.flags,
        targetable: creep.targetable,
        ix: creep.ix,
        iy: creep.iy,
        x: creep.x,
        y: creep.y,
      });
    }
    const splits = creep.splitCopy
      ? 0
      : Math.floor(monsterStat(creep.monsterId, "splits", creep.level));
    const copies =
      creep.monsterId === SLIMEATTIKUS_ID && !creep.splitCopy ? splitCopyCount(creep.rank) : 0;
    const burst = creep.giant ? Math.max(0, Math.floor(creep.giant.burst)) : 0;
    if ((splits > 0 || copies > 0 || burst > 0) && !creep.champion) {
      pendingSplits.push({ parent: creep, count: splits, copies, burst });
    }
    if (creep.rank > 0 && creep.monsterId === PROJECT_X_ID) projectXBlast(creep);
  };

  /**
   * `DeathSplit.split` (`creeps/Slimeattikus.as:11-13`,
   * `components/abilities/DeathSplit.as:23-51`): a dead Slimeattikus leaves
   * `splits` Slimeattikus Minis, `C18`, each at its own random point up to 60
   * screen pixels either way of where it fell (`:30`, `:46`). An attacker's
   * children attack and a defender's defend (`:35-38`, `:47-49`). They are
   * spawned, not flung, so the fling count does not move (`CREEPS.as:246-248`),
   * and a Mini fights at its parent's level, because `C18` is `dependent` on
   * `C17` and takes that monster's upgrade (`CREATURES.as:53-55`).
   */
  const splitOnDeath = (parent: Creep, count: number): void => {
    for (let child = 0; child < count; child += 1) {
      const screenX = rng.float() * 120 - 60;
      const screenY = rng.float() * 120 - 60;
      // `screenPointOf` undone, as in {@link dropPoint}.
      const at = { x: parent.ix + screenY + screenX / 2, y: parent.iy + screenY - screenX / 2 };
      const mini = spawnCreep(
        SPLIT_CHILD_ID,
        parent.level,
        at,
        parent.friendly,
        parent.friendly ? "defend" : "attack",
      );
      // `CREEPS.Spawn(…, true)`, and `isDisposable` for a defender's (`:40-44`).
      mini.disposable = true;
      joinRow(mini, false);
    }
  };

  /**
   * Lab "Split" (owner, beta 7 grill item 31, 6 Nov 2026): a ranked
   * Slimeattikus leaves {@link splitCopyCount} copies of itself, each placed
   * as a Mini is, at its level, with {@link splitCopyHealthShare} of its full
   * health and {@link SPLIT_COPY_DAMAGE_SHARE} of its damage. A copy is
   * rank 0 and marked, so it leaves neither copies nor Minis; like a Mini it is
   * spawned, not flung, and disposable. An attacker's attack, a defender's
   * defend.
   */
  const copyOnDeath = (parent: Creep, count: number): void => {
    const health = splitCopyHealthShare(parent.rank);
    for (let child = 0; child < count; child += 1) {
      const screenX = rng.float() * 120 - 60;
      const screenY = rng.float() * 120 - 60;
      const at = { x: parent.ix + screenY + screenX / 2, y: parent.iy + screenY - screenX / 2 };
      const copy = spawnCreep(
        parent.monsterId,
        parent.level,
        at,
        parent.friendly,
        parent.friendly ? "defend" : "attack",
      );
      copy.maxHp = Math.max(1, Math.round(copy.maxHp * health));
      copy.hp = copy.maxHp;
      copy.damage = Math.trunc(copy.damage * SPLIT_COPY_DAMAGE_SHARE);
      copy.splitCopy = true;
      copy.disposable = true;
      joinRow(copy, false);
    }
  };

  /**
   * A raid's giant bursts (Beta 13, {@link RaidEvent.giant}): ordinary
   * monsters of its kind at its level, each at its own random point within
   * the body that fell ({@link GIANT_BURST_SPREAD} screen pixels a size,
   * either way), which attack at once. Spawned, not flung, and disposable, as
   * a Mini is. The only draws a giant adds, so a battle without one draws as
   * before.
   */
  const burstOnDeath = (parent: Creep, count: number): void => {
    const giant = parent.giant;
    if (!giant || count <= 0) return;
    const reach = GIANT_BURST_SPREAD * Math.max(1, giant.size);
    for (let child = 0; child < count; child += 1) {
      const screenX = (rng.float() * 2 - 1) * reach;
      const screenY = ((rng.float() * 2 - 1) * reach) / 2;
      const at = { x: parent.ix + screenY + screenX / 2, y: parent.iy + screenY - screenX / 2 };
      const small = spawnCreep(
        parent.monsterId,
        parent.level,
        at,
        parent.friendly,
        parent.friendly ? "defend" : "attack",
        -1,
        giant.burstStrength ?? 1,
      );
      small.disposable = true;
      joinRow(small, false);
    }
  };

  /** Splits waiting for the end of the step (issue #129, Lab "Split"), and giants' bursts. */
  const bornAtStepEnd = (): void => {
    const waiting = pendingSplits.splice(0);
    for (const { parent, count, copies, burst } of waiting) {
      splitOnDeath(parent, count);
      copyOnDeath(parent, copies);
      burstOnDeath(parent, burst);
    }
    const risen = pendingZombies.splice(0);
    for (const { corpse, raiser } of risen) raise(corpse, raiser);
    const hatching = pendingSpurtz.splice(0);
    for (const { tower, x, y } of hatching) hatchSpurtz(tower, x, y);
  };

  /**
   * `spawnSpurtzAt` (`SpurtzCannon.as:246-253`, issue #313): a Spurtz where a
   * shell landed, a disposable defender at the defender's level for it, that
   * looks for its foe at once. `CREATURES.Spawn` files no report row for it.
   */
  const hatchSpurtz = (tower: Tower, screenX: number, screenY: number): void => {
    const gun = tower.gun;
    if (!gun) return;
    const spurtz = spawnCreep(
      SPURTZ_ID,
      clampLevel(options.defenderLevels, SPURTZ_ID),
      { x: screenX / 2 + screenY, y: screenY - screenX / 2 },
      true,
      "defend",
      -1,
      spurtzHatch.strength,
    );
    spurtz.disposable = true;
    spurtz.hatchedBy = tower.building.id;
    // `targetMode` 0: it fights ground attackers only (`CreepBase.as:663`).
    spurtz.hitFlags = oldStyleTargets(0);
    gun.hatched.push(spurtz);
    lookForSpurtzFoe(spurtz);
  };

  /** A battle second of `GLOBAL.Timestamp()`, which counts whole seconds. */
  const clockSecond = (): number => Math.trunc(tick / TICKS_PER_SECOND);

  /**
   * Whether a Rezghul's raise works now: `inBattleState` (`MonsterBase.as:
   * 349-351`), which `getValidTargetsInRange` asks first
   * (`RezghulResurrectAttack.as:25-27`). An attacker attacking, healing,
   * hunting or bouncing in and a defender defending or making for its bunker
   * are; one decoyed or retreating is not.
   */
  const raisesNow = (creep: Creep): boolean =>
    creep.hp > 0 && !creep.gone && creep.behaviour !== "decoy" && creep.behaviour !== "retreat";

  /**
   * `Targeting.getDeadCreeps` filtered as `getValidTargetsInRange` does
   * (`Targeting.as:258-320`, `RezghulResurrectAttack.as:24-42`): the corpses
   * within `radius` of a point, in yard units, that this Rezghul may raise:
   * targetable when they fell, of its own side and on the ground, every hit
   * flag of theirs in its `getFriendlyFlag | k_TARGETS_GROUND`
   * (`Rezghul.as:49`, `canHitCreep`), so never a flyer or a cloaked Brain or a
   * Wormzer that died underground; and not one of {@link UNRAISABLE}. In the
   * order the scan finds them: cell column by cell column, west to east, and
   * down each column (`:280-285`), the cells being `GRID.FromISO`'s rounded-up
   * point over 100 (`Targeting.as:41-52`); within one cell, the order they
   * died in (Flash's is the `for in` order of the cell's keys).
   */
  const raisableNear = (creep: Creep, x: number, y: number, radius: number): Corpse[] => {
    const flags = raiseTargets(creep);
    const limit = radius * radius;
    const cell = (value: number): number => Math.trunc(Math.ceil(value) / CREEP_CELL_SIZE);
    return corpses
      .filter(
        (corpse) =>
          corpse.targetable &&
          !UNRAISABLE.has(corpse.monsterId) &&
          canHit(flags, corpse.flags) &&
          Math.trunc(distanceSquared(x, y, corpse.x, corpse.y)) < limit,
      )
      .sort(
        (one, other) =>
          cell(one.ix) - cell(other.ix) ||
          cell(one.iy) - cell(other.iy) ||
          one.creepId - other.creepId,
      );
  };

  /**
   * `RezghulResurrectAttack` through `RangedAttack.tick` (`creeps/Rezghul.as:
   * 47-50`, `RangedAttack.as:43-52`), every loop, before the creep's own
   * behaviour (`MonsterBase.as:525-536`), so also while it fights a defender:
   * once the clock's whole second has reached its recharge, a Rezghul in
   * battle throws its raise at the first corpse {@link raisableNear} finds
   * within 300 of it, and its raise is then `resurrectCooldown` seconds of the
   * clock away. The raise flies ({@link raiseOrbFlight}) to a point jittered
   * about the corpse and raises where it lands ({@link landRaiseOrbs}).
   */
  const tickRaise = (creep: Creep): void => {
    if (!raisesNow(creep) || clockSecond() < creep.rechargeAt) return;
    const aim = raisableNear(creep, creep.x, creep.y, RAISE_RANGE)[0];
    if (!aim) return;
    const from = screenPointOf(creep.ix, creep.iy);
    const at = screenPointOf(aim.ix, aim.iy);
    const fromX = from.x - RAISE_ORB_HALF;
    const fromY = from.y - RAISE_ORB_HALF;
    // `getRandomPointOnGraphic`: x first, then y.
    const toX = at.x + rng.float() * (RAISE_AIM_SPREAD_X * 2) - RAISE_AIM_SPREAD_X;
    const toY = at.y + rng.float() * (RAISE_AIM_SPREAD_Y * 2) - RAISE_AIM_SPREAD_Y;
    const flight = raiseOrbFlight(fromX, fromY, toX, toY);
    raiseOrbs.push({
      raiser: creep,
      landTick: tick + flight.loops,
      landX: flight.x,
      landY: flight.y,
    });
    visual.push({
      kind: "raiseOrb",
      tick,
      creepId: creep.id,
      fromIx: fromX * 0.5 + fromY,
      fromIy: fromY - fromX * 0.5,
      toIx: flight.x * 0.5 + flight.y,
      toIy: flight.y - flight.x * 0.5,
      landTick: tick + flight.loops,
    });
    creep.rechargeAt =
      clockSecond() + monsterStat(creep.monsterId, "resurrectCooldown", creep.level);
  };

  /**
   * The raises that land this loop, newest first as `GLOBAL.TickFast` ticks
   * its fast tickables (`GLOBAL.as:1268-1271`), after every creep. Each
   * raises every corpse {@link raisableNear} finds within 50 of where it
   * landed (`RezghulResurrectAttack.as:56-69`), and that corpse is gone
   * (`corpseDeath`). It asks the Rezghul again: one that has died since it
   * threw, or left the fight, raises nothing (its component is gone, or
   * `inBattleState` is false).
   */
  const landRaiseOrbs = (): void => {
    if (raiseOrbs.length === 0) return;
    for (let at = raiseOrbs.length - 1; at >= 0; at -= 1) {
      const orb = raiseOrbs[at] as RaiseOrb;
      if (orb.landTick > tick) continue;
      raiseOrbs.splice(at, 1);
      if (!raisesNow(orb.raiser)) continue;
      const centre = fromIso(orb.landX, orb.landY);
      for (const corpse of raisableNear(orb.raiser, centre.x, centre.y, RAISE_AREA)) {
        corpses.splice(corpses.indexOf(corpse), 1);
        pendingZombies.push({ corpse, raiser: orb.raiser });
      }
    }
  };

  /**
   * `resurrect` and `Zombiefy` (`RezghulResurrectAttack.as:71-89`,
   * `Zombiefy.as:18-35`): the dead creep again, where it fell, at its side's
   * level for it, as a zombie: slower by the Rezghul's speed multiplier, which
   * also stretches its swing; harder and stronger by its health and damage
   * multipliers; on full health (`MaxHealthProperty.as:19-29` scales a fresh
   * spawn's full health to the new maximum); and disposable, so it does not
   * rise twice. A defender's comes back with no bunker of its own
   * (`CreepBase.as:80`).
   */
  const raise = (corpse: Corpse, raiser: Creep): void => {
    const levels = corpse.friendly
      ? (options.defenderLevels ?? options.levels)
      : options.levels;
    const level = clampLevel(levels, corpse.monsterId);
    const zombie = spawnCreep(
      corpse.monsterId,
      level,
      { x: corpse.ix, y: corpse.iy },
      corpse.friendly,
      corpse.friendly ? "defend" : "attack",
      -1,
      1,
      rankOf(corpse.friendly ? options.defenderRanks : options.ranks, corpse.monsterId),
    );
    const speed = monsterStat(raiser.monsterId, "zombieSpeedMultiplier", raiser.level) || 1;
    const health = monsterStat(raiser.monsterId, "zombieHealthMultiplier", raiser.level) || 1;
    const damage = monsterStat(raiser.monsterId, "zombieDamageMultiplier", raiser.level) || 1;
    zombie.baseSpeed *= speed;
    zombie.attackDelay /= speed;
    zombie.damage *= damage;
    // A whole full health (`BattleOptions.wholeZombieHealth`): 2800 x 1.1 is
    // 3080.0000000000005, which left the zombie a sliver short of full.
    zombie.maxHp = wholeZombieRules ? healthAfter(zombie.maxHp * health) : zombie.maxHp * health;
    zombie.hp = healthAfter(zombie.maxHp);
    zombie.disposable = true;
    zombie.zombie = true;
    visual.push({ kind: "rise", tick, creepId: zombie.id, ix: zombie.ix, iy: zombie.iy });
    joinRow(zombie, false);
  };

  /* ── Flinging ──────────────────────────────────────────────────────────── */

  /**
   * Where one creep of a fling lands: a random bearing and a random distance
   * up to `radius` from the drop point, on screen, as `ATTACK.Spawn` places it
   * (fidelity note 3), brought back into yard units.
   *
   * The bearing takes two draws per attempt, and the expected number of
   * attempts is 4/pi, so the stream position after a fling depends on the
   * seed. That is fine: the digest is generated from this engine, not from
   * Flash. A bearing too near the middle to have a direction is redrawn.
   */
  const dropPoint = (centreX: number, centreY: number, radius: number): Cart => {
    for (let attempt = 0; attempt < 32; attempt += 1) {
      const across = rng.float() * 2 - 1;
      const down = rng.float() * 2 - 1;
      const squared = across * across + down * down;
      if (squared > 1 || squared < 1e-6) continue;
      const scale = (rng.float() * radius) / Math.sqrt(squared);
      const screenX = across * scale;
      const screenY = down * scale;
      // `screenPointOf` undone: a screen step (sx, sy) is the yard step
      // (sy + sx / 2, sy - sx / 2).
      return { x: centreX + screenY + screenX / 2, y: centreY + screenY - screenX / 2 };
    }
    return { x: centreX, y: centreY };
  };

  const spawnCreep = (
    monsterId: string,
    level: number,
    at: Cart,
    friendly: boolean,
    behaviour: Behaviour,
    homeBunker = -1,
    /** The Trojan Horse's strength figure (`BUILDING27.as:54-64`); 1 for every other spawn. */
    strength = 1,
    /** Its Monster Lab rank (issue #352); 0 for a raider and for every spawned helper. */
    rank = 0,
  ): Creep => {
    const movement = monsterMovement(monsterId);
    const flying = isFlyingMovement(movement);
    const health = Math.trunc(monsterStat(monsterId, "health", level) * strength);
    const targetGroup = monsterStat(monsterId, "targetGroup", level) || TARGET_GROUP.ALL;
    const cart = rangePointOf(at.x, at.y);
    // D.A.V.E.'s rockets are a rank's gift: it reaches 140, 180 or 220 and is
    // ranged, which lets it hit the air (`DAVERockets.as:6-17`).
    const range =
      rank > 0 && monsterId === DAVE_ID ? daveRange(rank) : monsterRange(monsterId, level);
    // An attacker whose target group is monsters is a healer: it goes straight
    // into `heal` (`CreepBase.as:195-196`, issue #129).
    const mode =
      behaviour === "attack" && targetGroup === TARGET_GROUP.MONSTERS ? "heal" : behaviour;
    const creep: Creep = {
      id: nextCreepId,
      monsterId,
      level,
      champion: false,
      friendly,
      ix: at.x,
      iy: at.y,
      x: cart.x,
      y: cart.y,
      hp: health,
      maxHp: health,
      baseSpeed: monsterTickSpeed(monsterId, level),
      damage: Math.trunc(monsterStat(monsterId, "damage", level) * strength),
      range,
      attackDelay: monsterAttackDelay(monsterId, level),
      targetGroup,
      flying,
      ignoreWalls: movement === "burrow" || movement === "jump",
      burrows: movement === "burrow",
      explode: monsterStat(monsterId, "explode", level) > 0,
      lootMultiplier: lootingMultiplier(targetGroup, false),
      // Balthazar sheds both its flying and its ground flag (`Balthazar.as:10-15`).
      flags:
        monsterId === BALTHAZAR_ID
          ? defenseFlags(friendly, flying, false) & ~(TARGETS_FLYING | TARGETS_GROUND)
          : defenseFlags(friendly, flying, false),
      targetable: true,
      behaviour: mode,
      attackCooldown: 0,
      shotCooldown: 0,
      atTarget: false,
      attacking: false,
      targetBuilding: -1,
      targetCreep: -1,
      waypoints: [],
      waypointIndex: 0,
      phase: nextCreepId % RETARGET_TICKS,
      gone: false,
      homeBunker,
      born: tick,
      giveUp: HEALER_GIVE_UP,
      disposable: false,
      hatchedBy: -1,
      rechargeAt: 0,
      zombie: false,
      // A bunker's defender chases anything attacking, air or ground (`HOUSINGBUNKER.as:269-300`).
      hitFlags: friendly
        ? oldStyleTargets(1)
        : fightFlags(false, flying, range),
      home: null,
      provokedBy: -1,
      ...NO_ABILITIES,
      rank,
      // Target group 6 hunts (`CreepBase.as:198-199`); a defender never does.
      hunts: mode === "attack" && targetGroup === TARGET_GROUP.CHAMPIONS,
    };
    nextCreepId += 1;
    creeps.push(creep);
    byCreepId.set(creep.id, creep);
    boostDamage(creep);
    // The frost tribe's side (`frost.ts`); a frost raid wave marks its own, and a
    // Frozen Wasteland yard's bunkers theirs ({@link BattleOptions.frostBunkers}).
    const frostSide = friendly
      ? options.frostDefenders === true || (options.frostBunkers === true && homeBunker >= 0)
      : options.frostAttackers === true;
    if (frostSide) {
      creep.frost = true;
    }
    return creep;
  };

  /**
   * What a champion brings onto the field beyond its stats (issue #222): its
   * power level as its class reads it, its `_frameNumber` drawn from the
   * battle's stream (one draw below 7, and a flying champion's second below
   * 1,000, `ChampionBase.as:228`, `:237`), the point it walks back to when it
   * leaves (`_spawnPoint`, the landing point rounded down to hundreds on
   * screen, `ChampionBase.as:115`), its aura (Krallen's only when the log
   * says it was earned, `lootAura`), and Korath's reach into the air.
   * The caged champion brings the frame it drew in its cage instead.
   */
  const equipChampion = (
    creep: Creep,
    power: number,
    at: Cart,
    frame?: number,
    lootAura = false,
  ): void => {
    const id = creep.monsterId;
    creep.power = fightPower(id, power);
    // A player's own Krampus under the rules before his crystals
    // (`BattleOptions.krampusCrystals`): his abilities by his level, as the
    // raid Krampus's, which his power level then holds.
    if (!krampusCrystalsRules && id === OWNED_KRAMPUS_ID) {
      creep.power = krampusLevelAbilities(creep.level);
    }
    // Gorgo's, Drull's and Fomor's abilities, each ready from the start.
    if (id !== KORATH_ID) creep.abilities = championAbilities(id, creep.power);
    creep.frame = frame ?? startFrame(creep.flying);
    const screen = screenPointOf(at.x, at.y);
    const spawnSx = Math.trunc(screen.x / 100) * 100;
    const spawnSy = Math.trunc(screen.y / 100) * 100;
    // `screenPointOf` undone, as in {@link dropPoint}.
    creep.spawnX = spawnSy + spawnSx / 2;
    creep.spawnY = spawnSy - spawnSx / 2;
    if (id === FOMOR_ID || hasLootAura(id, creep.level, creep.friendly, lootAura)) {
      creep.aura = { counter: 0, members: [] };
    }
    if (isKrampus(id)) creep.aura = { counter: 0, members: [], towers: [] };
    creep.hitFlags = championReach(id, creep.level, creep.power, creep.hitFlags);
  };

  /** A champion's `_frameNumber` at spawn (`ChampionBase.as:228`, `:237`). */
  const startFrame = (flying: boolean): number => {
    const frame = Math.trunc(rng.float() * START_FRAME_SPREAD);
    return flying ? Math.trunc(rng.float() * FLYING_START_FRAME_SPREAD) : frame;
  };

  const spawnChampion = (
    type: number,
    level: number,
    at: Cart,
    power = 0,
    foodBonus = 0,
    stance?: ChampionStance,
    brain?: Partial<BrainWeights>,
    startHealth?: number,
    habits?: { readonly hv?: number; readonly h?: unknown },
    lootAura = false,
  ): Creep | null => {
    const id = championByType(type);
    if (!id) return null;
    // At its level plus its food bonus, as the cage card shows it
    // (`ChampionBase.as:123-155`); a log with no `fb` gives 0, which adds
    // nothing. Its power level gates its abilities alone (issue #202).
    const health = championStatWithFood(id, "health", level, foodBonus);
    // It comes out at the health it has, never above full: Flash spawned it
    // at its stored `hp` (`ATTACK.as:532`), so a champion hurt in one attack
    // is still hurt in the next. A log with none sends it at full health.
    const hp =
      startHealth !== undefined && Number.isFinite(startHealth) && startHealth >= 1
        ? Math.min(Math.floor(startHealth), health)
        : healthAfter(health);
    // A `fly` rung puts the champion in the air exactly as it does a monster:
    // altitude 108 and the flying defence flag (`ChampionBase.as:181-188`), so
    // walls never stop it and only air-capable towers can shoot it.
    const flying = isFlyingMovement(championMode(id, "movement", level));
    const cart = rangePointOf(at.x, at.y);
    const creep: Creep = {
      id: nextCreepId,
      monsterId: id,
      level,
      champion: true,
      friendly: false,
      ix: at.x,
      iy: at.y,
      x: cart.x,
      y: cart.y,
      hp,
      maxHp: health,
      baseSpeed: championStatWithFood(id, "speed", level, foodBonus) / 4,
      damage: championStatWithFood(id, "damage", level, foodBonus),
      range: championStatWithFood(id, "range", level, foodBonus) || 1,
      attackDelay: championAttackDelay(id, level),
      targetGroup: championStat(id, "targetGroup", level) || TARGET_GROUP.ALL,
      flying,
      ignoreWalls: false,
      burrows: false,
      explode: false,
      // Every champion, Krallen included, loots at 2 (`ChampionBase.as:221`).
      lootMultiplier: lootingMultiplier(TARGET_GROUP.RESOURCES, true),
      flags: defenseFlags(false, flying, false),
      targetable: true,
      behaviour: "attack",
      attackCooldown: 0,
      shotCooldown: 0,
      atTarget: false,
      attacking: false,
      targetBuilding: -1,
      targetCreep: -1,
      waypoints: [],
      waypointIndex: 0,
      phase: nextCreepId % RETARGET_TICKS,
      gone: false,
      homeBunker: -1,
      born: tick,
      giveUp: HEALER_GIVE_UP,
      disposable: false,
      hatchedBy: -1,
      rechargeAt: 0,
      zombie: false,
      hitFlags: fightFlags(false, flying, championStatWithFood(id, "range", level, foodBonus) || 1),
      home: null,
      provokedBy: -1,
      ...NO_ABILITIES,
    };
    nextCreepId += 1;
    creeps.push(creep);
    byCreepId.set(creep.id, creep);
    boostDamage(creep);
    equipChampion(creep, power, at, undefined, lootAura);
    creep.staysWithGroup = fomorStaysRules && id === FOMOR_ID && stance === "defensive";
    if (habits?.hv !== undefined && hasHabits(id)) {
      // Its Mode's instincts plus that Mode's habits, as the log froze them
      // (champion modes round 2, `habits.ts`), by the row of the log's `hv`;
      // the old brain is not read.
      const mind = habitMind(id, stance, habits.h, habits.hv);
      creep.weights = mind.weights;
      creep.instinctWeights = mind.instinct;
      creep.habitsOn = mind.habits;
    } else {
      // Its Mode's tilt on its learned brain, as the log froze it (issues #220, #219).
      creep.weights = stanceWeights(stance, brainBase(brain));
    }
    if (options.learn) {
      lessons.set(creep.id, {
        t: type,
        monsterId: id,
        picks: 0,
        credit: zeroCredit(),
        dealt: 0,
        perTick: creep.damage / Math.max(1, swingDelay(creep)),
        flungAt: tick,
        leftAt: null,
        startHp: creep.hp,
        fomor: id === FOMOR_ID ? { allyPicks: 0, army: 0, ring: 0, backed: new Set() } : null,
      });
    }
    championHp = creep.hp;
    championsHp[id] = creep.hp;
    joinRow(creep, true);
    return creep;
  };

  /**
   * The caged champion comes out for the first time (issues #195, #260): from
   * where it stood in its cage, at its health (the stored one, less any
   * Decoy blast it took in there), its stats at its level plus its food
   * bonus, with the frame it counted in there.
   */
  const releaseChampion = (
    caged: DefenderChampion,
    at: CagePen,
    health: number,
  ): Creep | null => {
    const id = championByType(caged.t);
    if (!id) return null;
    const level = Math.max(1, Math.floor(caged.l));
    const power = caged.pl ?? 0;
    const food = caged.fb ?? 0;
    const maxHp = championStatWithFood(id, "health", level, food);
    const flying = isFlyingMovement(championMode(id, "movement", level));
    const range = championStatWithFood(id, "range", level, food) || 1;
    const creep: Creep = {
      id: nextCreepId,
      monsterId: id,
      level,
      champion: true,
      friendly: true,
      ix: at.ix,
      iy: at.iy,
      x: at.x,
      y: at.y,
      hp: Math.min(health, maxHp),
      maxHp,
      baseSpeed: championStatWithFood(id, "speed", level, food) / 4,
      damage: championStatWithFood(id, "damage", level, food),
      range,
      attackDelay: championAttackDelay(id, level),
      targetGroup: TARGET_GROUP.ALL,
      flying,
      ignoreWalls: false,
      burrows: false,
      explode: false,
      lootMultiplier: 0,
      flags: defenseFlags(true, flying, false),
      targetable: true,
      behaviour: "defend",
      attackCooldown: 0,
      shotCooldown: 0,
      atTarget: false,
      attacking: false,
      targetBuilding: -1,
      targetCreep: -1,
      waypoints: [],
      waypointIndex: 0,
      phase: nextCreepId % RETARGET_TICKS,
      gone: false,
      homeBunker: -1,
      born: tick,
      giveUp: HEALER_GIVE_UP,
      disposable: false,
      hatchedBy: -1,
      rechargeAt: 0,
      zombie: false,
      hitFlags: fightFlags(true, flying, range),
      home: null,
      provokedBy: -1,
      ...NO_ABILITIES,
    };
    nextCreepId += 1;
    creeps.push(creep);
    byCreepId.set(creep.id, creep);
    boostDamage(creep);
    equipChampion(creep, power, { x: at.ix, y: at.iy }, at.frame);
    return creep;
  };

  /**
   * Where the caged champion stands in its cage before it first comes out
   * (issue #260), and what it looks with. `SpawnGuardian` jitters the cage's
   * anchor 20 either way on screen and `PointInCage` steps 40 to 80 into the
   * cage on both yard axes, through `GRID`'s rounding (`CHAMPIONCAGE.as:623`,
   * `:630`, `:280-283`; `GRID.as:135-145`); the champion then draws its frame.
   */
  const penOf = (building: EngineBuilding, caged: DefenderChampion): CagePen | null => {
    const id = championByType(caged.t);
    if (!id) return null;
    const level = Math.max(1, Math.floor(caged.l));
    const jitterX = building.sx - 20 + rng.float() * 40;
    const jitterY = building.sy - 20 + rng.float() * 40;
    const gridX = Math.ceil(jitterX * 0.5 + jitterY);
    const gridY = Math.ceil(jitterY - jitterX * 0.5);
    const inX = gridX + 40 + rng.float() * 40;
    const inY = gridY + 40 + rng.float() * 40;
    const screenX = Math.floor(inX - inY);
    const screenY = Math.floor((inX + inY) * 0.5);
    // `screenPointOf` undone, as in {@link dropPoint}.
    const ix = screenY + screenX / 2;
    const iy = screenY - screenX / 2;
    const flying = isFlyingMovement(championMode(id, "movement", level));
    const range = championStatWithFood(id, "range", level, caged.fb ?? 0) || 1;
    return {
      ix,
      iy,
      ...rangePointOf(ix, iy),
      frame: startFrame(flying),
      flying,
      hitFlags: championReach(
        id,
        level,
        fightPower(id, caged.pl ?? 0),
        fightFlags(true, flying, range),
      ),
    };
  };
  // Each in turn, as `SpawnGuardian` pens each with its own draws (issue #310).
  if (cage) for (const slot of cageSlots) slot.pen = penOf(cage, slot.caged);

  const fling = (event: FlingDrop): void => {
    const ids = Object.keys(event.monsters).sort();
    // The log's own `r` is ignored: §3.10 makes the radius a function of the
    // payload, so the server recomputes it and a mismatch is the client's bug.
    const radius = scatterRadius(flingCost(event, options.levels));
    for (const monsterId of ids) {
      const count = Math.max(0, Math.floor(event.monsters[monsterId] ?? 0));
      const level = clampLevel(options.levels, monsterId);
      const rank = rankOf(options.ranks, monsterId);
      for (let spawned = 0; spawned < count; spawned += 1) {
        joinRow(
          spawnCreep(
            monsterId,
            level,
            dropPoint(event.x, event.y, radius),
            false,
            "attack",
            -1,
            1,
            rank,
          ),
          true,
        );
        creepsFlung += 1;
      }
    }
    // A wild champion (Krampus) is never a player's: a fling log naming one is not obeyed.
    if (
      event.champion &&
      (options.wildChampions === true || !isWildChampion(championByType(event.champion.t)))
    ) {
      // Its level plus its food bonus's `bonus*` ladders; its power level
      // gates its abilities (issue #202).
      spawnChampion(
        event.champion.t,
        event.champion.l,
        dropPoint(event.x, event.y, radius),
        event.champion.pl ?? 0,
        event.champion.fb ?? 0,
        event.champion.s,
        event.champion.b,
        event.champion.hp,
        event.champion.hv === undefined
          ? undefined
          : { hv: event.champion.hv, h: event.champion.h },
        event.champion.aura === true,
      );
    }
  };

  /**
   * A raid wave (fidelity note 17): each raider at the defender's own academy
   * level for its type ({@link BattleOptions.defenderLevels}, an absent one
   * level 1), scattered in the disc the planner chose, in monster id order as
   * a fling lands its creeps, at the wave's own strength
   * ({@link RaidEvent.strength}, absent 1).
   */
  const raidWave = (event: RaidEvent): void => {
    if (event.retreat === true) {
      // The raid's time is up (beta 10): every raider still here leaves.
      retreated = true;
      for (const creep of creeps) {
        if (!creep.friendly) creep.gone = true;
      }
    }
    // The raid timer counts from here (fidelity note 17): a landing is news,
    // and the cap runs from the last wave that brings anyone (`raidSpawnsUntilOf`).
    stir();
    if (event.champion !== undefined || Object.values(event.monsters).some((count) => count > 0)) {
      raidLastWaveAt = tick;
    }
    if (event.shot !== undefined) aimCatapult(event.shot);
    const radius = Math.max(0, event.r);
    const strength = event.strength ?? 1;
    const rage = Math.max(0, Math.round((event.rage ?? 0) * TICKS_PER_SECOND));
    for (const monsterId of Object.keys(event.monsters).sort()) {
      const count = Math.max(0, Math.floor(event.monsters[monsterId] ?? 0));
      const level =
        event.level !== undefined && event.level > 0
          ? Math.floor(event.level)
          : clampLevel(options.defenderLevels, monsterId);
      const at = (): Cart => dropPoint(event.x, event.y, radius);
      // Moloch's raiders keep the strength they had before the Infernal Lab
      // (owner, 21 Nov 2026): Balthazar at rank 2, King Wormzer at rank 3.
      const rank =
        event.rank !== undefined
          ? Math.max(0, Math.min(3, Math.floor(event.rank)))
          : rankOf(MOLOCH_RAID_RANKS, monsterId);
      for (let spawned = 0; spawned < count; spawned += 1) {
        const creep = spawnCreep(monsterId, level, at(), false, "attack", -1, strength, rank);
        if (event.frost === true) creep.frost = true;
        if (event.giant) {
          creep.giant = event.giant;
          creep.maxHp = Math.max(1, Math.trunc(creep.maxHp * event.giant.health));
          creep.hp = creep.maxHp;
          creep.damage = Math.trunc(creep.damage * event.giant.damage);
          const { fuse } = event.giant;
          if (fuse !== undefined && fuse > 0) giantFuses.push({ creep, at: tick + ticks(fuse) });
        }
        creepsFlung += 1;
        if (rage > 0) {
          // Flash's `Enrage(2, 0)` on a timer, as a putty boost lands one.
          creep.puttySpeed = 2;
          creep.puttyArmour = 0;
          creep.puttyUntil = tick + rage;
          puttied += 1;
        }
      }
    }
    // A wild champion (beta 10): after the monsters, so a wave without one
    // draws as before; Hybrid with no brain, full health unless `hp`. It counts
    // as flung, so a wave of only a champion still ends the raid when it goes.
    if (event.champion) {
      const champion = spawnChampion(
        event.champion.t,
        Math.max(1, Math.min(6, Math.floor(event.champion.l) || 1)),
        dropPoint(event.x, event.y, radius),
        Math.max(0, Math.min(3, Math.floor(event.champion.pl ?? 0))),
        Math.max(0, Math.min(3, Math.floor(event.champion.fb ?? 0))),
        undefined,
        undefined,
        event.champion.hp,
      );
      if (champion) {
        creepsFlung += 1;
        const leave = event.champion.leave;
        if (leave !== undefined && Number.isFinite(leave) && leave >= 0) {
          wildChampionsLeave.push({ creep: champion, at: tick + Math.floor(leave) });
        }
      }
    }
  };

  /** Giants that burst by themselves at a tick (`RaidGiant.fuse`). */
  const giantFuses: { readonly creep: Creep; readonly at: number }[] = [];

  /** A giant whose fuse has run out bursts, as a killed one does. */
  const tickGiantFuses = (): void => {
    for (const { creep, at } of giantFuses) {
      if (tick < at || creep.gone || creep.hp <= 0) continue;
      stir();
      creep.hp = 0;
      creep.gone = true;
      creepsKilled += 1;
      countLost(creep);
      recordDeath(creep);
      onDeath(creep);
    }
  };

  /** Wild champions that leave at a tick (`RaidChampion.leave`). */
  const wildChampionsLeave: { readonly creep: Creep; readonly at: number }[] = [];

  /** A wild champion whose time is up leaves, as one called back does. */
  const tickWildChampions = (): void => {
    for (const leaving of wildChampionsLeave) {
      const creep = leaving.creep;
      if (tick >= leaving.at && !creep.gone && creep.hp > 0) creep.gone = true;
    }
  };

  /**
   * A resource bomb, as `ResourceBomb` applies one
   * (`client/scripts/com/monsters/effects/ResourceBomb.as`).
   *
   * The client decides what the blast reached once, when it lands, and in
   * screen space: the drop and each building's middle (`_mc.y + _middle`) go
   * through `GRID.ToISO`, and {@link bombReaches} is its ellipse test. Traps,
   * decorations, the enemy and immovable classes and anything already down are
   * skipped. Each of the bomb's particles then deals {@link bombParticleDamage}
   * to every building on the list, with no falloff. The particles land over a
   * second or so in the client; here they land together, on this tick, which
   * changes when a building falls but not how much it takes.
   *
   * Putty bombs carry no damage; they enrage the attacker's own creeps (see
   * {@link puttyBomb}). A Goo Jam carries none either; it stops towers and
   * bunkers for a while (see {@link tickJams}).
   */
  /** Ticks from drop to the first blob landing: 1 s fall delay plus the shortest flight. */
  const PUTTY_LAND_TICKS = Math.round(1.3 * TICKS_PER_SECOND);
  const puttyPending: { at: number; spec: BombStats; targets: Creep[] }[] = [];

  /**
   * A putty bomb (`ResourceBomb.as:126-139`, `:170-185`; `Enrage.as`). Whom it
   * reaches is fixed now: the attacker's live creeps within `radius / 2` of the
   * drop, the ring the player aims with. Flash lists every creep there; the
   * remake keeps it to the attacker's side. The boost itself lands with the
   * first blob.
   */
  const puttyBomb = (event: BombDrop, spec: BombStats): void => {
    const reach = puttyReach(spec);
    const targets: Creep[] = [];
    for (const creep of creeps) {
      if (creep.friendly || creep.gone || creep.hp <= 0) continue;
      if (Math.hypot(creep.ix - event.x, creep.iy - event.y) <= reach) targets.push(creep);
    }
    puttyPending.push({ at: tick + PUTTY_LAND_TICKS, spec, targets });
  };

  /** Lands due putty bombs and ends boosts that have run out. */
  const tickPutty = (): void => {
    for (let at = 0; at < puttyPending.length; at += 1) {
      const pending = puttyPending[at] as (typeof puttyPending)[number];
      if (pending.at > tick) continue;
      puttyPending.splice(at, 1);
      at -= 1;
      for (const creep of pending.targets) {
        // One putty boost at a time: no stacking.
        if (creep.gone || creep.hp <= 0 || creep.puttyUntil > 0) continue;
        creep.puttySpeed = pending.spec.speed ?? 1;
        creep.puttyArmour = pending.spec.damageMult ?? 0;
        creep.puttyUntil = tick + Math.round((pending.spec.speedlength ?? 0) * TICKS_PER_SECOND);
        puttied += 1;
      }
    }
    if (puttied === 0) return;
    for (const creep of creeps) {
      if (creep.puttyUntil > 0 && tick >= creep.puttyUntil) {
        creep.puttySpeed = 1;
        creep.puttyArmour = 0;
        creep.puttyUntil = 0;
        puttied -= 1;
      }
    }
  };

  /** Goo Jams on their way down: they land with the first blob, as putty does. */
  const jamPending: { at: number; spec: BombStats; drop: Cart }[] = [];

  /**
   * Lands the Goo Jams that are due (owner, 22 Dec 2026, beta 13): every
   * standing tower and bunker the ring reaches ({@link canJam}, the same reach
   * test as a damage bomb's) is stuck for {@link jamSecondsOn}, half as long in
   * another player's yard. It takes the later end, so jams never add up, and
   * it runs beside a slam's stun and a Candy Jar rather than after them.
   */
  const tickJams = (): void => {
    for (let at = 0; at < jamPending.length; at += 1) {
      const { at: landsAt, spec, drop } = jamPending[at] as (typeof jamPending)[number];
      if (landsAt > tick) continue;
      jamPending.splice(at, 1);
      at -= 1;
      const until = tick + Math.round(jamSecondsOn(spec, yard.kind) * TICKS_PER_SECOND);
      for (const stopped of [...towers, ...bunkers]) {
        const building = stopped.building;
        if (building.hp <= 0 || !canJam(building, yard.kind)) continue;
        const spot = screenOf(building.x, building.y);
        const dx = spot.x - drop.x;
        const dy = spot.y + building.middle - drop.y;
        if (!bombReaches(spec, dx, dy, propsSizeOf(building.type))) continue;
        stopped.jamUntil = Math.max(stopped.jamUntil, until);
      }
    }
  };

  /**
   * Whether a Goo Jam stops this tower's turn. Under a landed Candy Jar its
   * shots only wear the jar down, so it goes on: were it to stop, the jar would
   * last the jam longer and the two would add up.
   */
  const jamHolds = (tower: Tower): boolean =>
    tower.jamUntil > tick &&
    !(JAR_SHOT_MULTIPLIER[tower.building.type] !== undefined && jarOn(tower.building));

  const bomb = (event: BombDrop): void => {
    const spec = BOMBS.find((one) => one.id === event.id);
    if (!spec) return;
    if (spec.jam !== undefined) {
      jamPending.push({ at: tick + PUTTY_LAND_TICKS, spec, drop: screenOf(event.x, event.y) });
      return;
    }
    if (spec.damage <= 0) {
      puttyBomb(event, spec);
      return;
    }
    const centre = screenOf(event.x, event.y);
    for (const building of yard.buildings) {
      if (building.hp <= 0) continue;
      const kind = building.kind;
      if (kind === "trap" || kind === "decoration" || kind === "enemy" || kind === "immovable") {
        continue;
      }
      const at = screenOf(building.x, building.y);
      const dx = at.x - centre.x;
      const dy = at.y + building.middle - centre.y;
      if (!bombReaches(spec, dx, dy, propsSizeOf(building.type))) continue;
      const share = bombParticleDamage(spec, building);
      if (share > 0) damageBuilding(building, share * spec.particles, null);
    }
  };

  /* ── Brukkarg's catapult (`brukkarg.ts`) ───────────────────────────────── */

  const catapultAims: CatapultAim[] = [];
  /** How many of {@link catapultAims}, from the first, have been fired. */
  let catapultFired = 0;
  /** The health its shots took off each building. */
  const catapultTook = new Map<EngineBuilding, number>();

  /**
   * The spot a shot does most from: the biggest group of standing towers
   * (bunkers too) its blast reaches, or that it can jam for a Goo Jam. It
   * tries each tower's middle and the middle of the group round it, in
   * building id order, and keeps the first of equals. Null with no tower left.
   */
  const biggestTowerGroup = (spec: BombStats): Cart | null => {
    const marks = yard.buildings
      .filter((building) => building.kind === "tower" && building.hp > 0)
      .filter((building) => spec.jam === undefined || canJam(building, yard.kind))
      .sort((one, other) => one.id - other.id)
      .map((building) => {
        const at = screenOf(building.x, building.y);
        return { x: at.x, y: at.y + building.middle, size: propsSizeOf(building.type) };
      });
    const reachedFrom = (spot: Cart): typeof marks =>
      marks.filter((mark) => bombReaches(spec, mark.x - spot.x, mark.y - spot.y, mark.size));
    let best: Cart | null = null;
    let most = 0;
    for (const mark of marks) {
      const group = reachedFrom(mark);
      const centre = {
        x: group.reduce((sum, at) => sum + at.x, 0) / group.length,
        y: group.reduce((sum, at) => sum + at.y, 0) / group.length,
      };
      for (const spot of [mark, centre]) {
        const size = reachedFrom(spot).length;
        if (size <= most) continue;
        most = size;
        best = spot;
      }
    }
    return best;
  };

  /** The red ring goes down (`RaidEvent.shot`); the spot is fixed from here on. */
  const aimCatapult = (id: string): void => {
    const spec = BOMBS.find((one) => one.id === id);
    const spot = spec && biggestTowerGroup(spec);
    if (!spot) return;
    const { x, y } = fromIso(spot.x, spot.y);
    catapultAims.push({ id, x, y, aimedAt: tick, firesAt: tick + CATAPULT_WARN_TICKS });
  };

  /** Fires every shot whose warning is over, as an attacker's Catapult does ({@link bomb}). */
  const tickCatapult = (): void => {
    for (; catapultFired < catapultAims.length; catapultFired += 1) {
      const shot = catapultAims[catapultFired] as CatapultAim;
      if (shot.firesAt > tick) return;
      const before = yard.buildings.map((building) => building.hp);
      bomb({ kind: "bomb", t: tick, x: shot.x, y: shot.y, id: shot.id });
      yard.buildings.forEach((building, at) => {
        const took = (before[at] as number) - building.hp;
        if (took > 0) catapultTook.set(building, (catapultTook.get(building) ?? 0) + took);
      });
    }
  };

  /* ── The Decoy (Inferno WP 6.5, `decoy.ts`) ────────────────────────────── */

  /**
   * The Decoy on the field, or null. `pulled` is Flash's `_attractedCreeps`;
   * `before` is what each creep it holds was doing, to go back to.
   */
  let decoy: {
    readonly plan: DecoyPlan;
    /** The drop point in yard units, as the event gave it. */
    readonly at: { readonly x: number; readonly y: number };
    readonly droppedAt: number;
    /** The drop point on screen. */
    readonly drop: Cart;
    readonly pulled: Set<number>;
    readonly before: Map<number, Behaviour>;
  } | null = null;

  /**
   * A `siege` event: the Decoy, the Vacuum or the Jars at the attacker's
   * level drops now. Flash keeps one siege weapon live at a time
   * (`SiegeWeapons.activeWeaponID`), so one dropped while another is still
   * out is ignored, as is any other weapon.
   */
  const siege = (event: Extract<AttackEvent, { kind: "siege" }>): void => {
    if (decoy || vacuum || jarDrop) return;
    if (event.weapon === VACUUM.id) {
      startVacuum();
      return;
    }
    if (event.weapon === JARS.id) {
      startJars(screenOf(event.x, event.y));
      return;
    }
    if (event.weapon !== DECOY.id) return;
    const plan = decoyPlan(options.siege?.decoy ?? 0, tick);
    if (!plan) return;
    decoy = {
      plan,
      at: { x: event.x, y: event.y },
      droppedAt: tick,
      drop: screenOf(event.x, event.y),
      pulled: new Set(),
      before: new Map(),
    };
  };

  /**
   * `getDefendingCreepsInRange` (`Decoy.as:332-357`): a defender on the field
   * within the range of the drop, on screen. Flash looks only in `CREATURES`,
   * the defending side, so the attacker's own champion is never in it; of the
   * caged champions it looks only at the basic one (`CREATURES._guardian`,
   * `:341-345`), so the Krallen is not either. This is what the blast hits.
   */
  const decoyReaches = (creep: Creep, drop: Cart, range: number): boolean => {
    if (!creep.friendly || creep.hp <= 0 || creep.gone || creep.monsterId === KRALLEN_ID) {
      return false;
    }
    const at = screenPointOf(creep.ix, creep.iy);
    const dx = at.x - drop.x;
    const dy = at.y - drop.y;
    return dx * dx + dy * dy <= range * range;
  };

  /**
   * Who the Decoy pulls (`updateDecoy`, `Decoy.as:241-262`): of that list only
   * a `CreepBase` (`:246`). A champion is a `ChampionBase`, which is not one
   * (`ChampionBase.as:24`), so the basic champion is never pulled, in its cage
   * or out of it; only the blast reaches it (owner, 28 Oct: "refer to flash").
   */
  const decoyPulls = (creep: Creep, drop: Cart, range: number): boolean =>
    !creep.champion && decoyReaches(creep, drop, range);

  /**
   * The basic champion waiting in its cage within the range, measured from
   * where it stands in there: `getDefendingCreepsInRange` lists
   * `CREATURES._guardian` whatever it is doing (`Decoy.as:341-345`), so the
   * blast reaches it there too (`:283-289`). Not the Krallen.
   */
  const cagedInReach = (drop: Cart, range: number): { slot: CageSlot; away: number }[] => {
    const found: { slot: CageSlot; away: number }[] = [];
    for (const slot of cageSlots) {
      const pen = slot.pen;
      if (!pen || championByType(slot.caged.t) === KRALLEN_ID) continue;
      const at = screenPointOf(pen.ix, pen.iy);
      const away = Math.hypot(at.x - drop.x, at.y - drop.y);
      if (away <= range) found.push({ slot, away });
    }
    return found;
  };

  /**
   * The blast on a champion in its cage: off its health where it stands, the
   * Monster Defensive Buff taken off as on the field. It comes out later with
   * what is left, kept whole (`BattleOptions.wholeHealth`). One brought to
   * nothing dies in there: its pen goes, so it never comes out.
   */
  const damageCaged = (slot: CageSlot, raw: number): void => {
    const dealt = buffOn(defenderBuffs.monsterArmour, tick) ? raw * (1 - MONSTER_ARMOUR_BUFF) : raw;
    const hp = Math.max(0, healthAfter(slot.report.hp - dealt));
    if (hp < slot.report.hp) stir();
    slot.report.hp = hp;
    if (slot.champion) slot.champion.hp = hp;
    if (hp <= 0) slot.pen = null;
  };

  /** `changeModeDecoy`: it stops fighting and walks to stand by the Decoy. */
  const pullToDecoy = (creep: Creep, drop: Cart, before: Map<number, Behaviour>): void => {
    if (creep.behaviour !== "decoy") before.set(creep.id, creep.behaviour);
    creep.behaviour = "decoy";
    creep.targetCreep = -1;
    creep.attacking = false;
    creep.atTarget = false;
    creep.homing = false;
    const stand = decoyStandPoint(rng, screenPointOf(creep.ix, creep.iy), drop, creep.flying);
    // `screenPointOf` undone: screen (a, d) is yard (d + a / 2, d - a / 2).
    creep.waypoints = [{ x: stand.y + stand.x / 2, y: stand.y - stand.x / 2 }];
    creep.waypointIndex = 0;
  };

  /** `detractCreep` and `findDefenseTargets`: back to defending, looking afresh. */
  const releaseFromDecoy = (creep: Creep, before: Map<number, Behaviour>): void => {
    creep.behaviour = before.get(creep.id) ?? "defend";
    before.delete(creep.id);
    creep.targetCreep = -1;
    creep.attacking = false;
    creep.atTarget = false;
    creep.waypoints = [];
    creep.waypointIndex = 0;
  };

  /** A defender the Decoy holds (`tickBDecoy`): it walks to its spot and stands. */
  const tickDecoyed = (creep: Creep): void => {
    creep.attacking = false;
    moveCreep(creep);
  };

  /**
   * `ejectDefendersFromBunkers` (`Decoy.as:229-239`, `BUILDING22.EjectCreeps`,
   * `:195-239`): a standing bunker the range touches sends out one of each
   * kind it still holds, each frame, already held by the Decoy. As with the
   * bunker's own sending, a healer stays in (issue #195). Only a Monster
   * Bunker: Flash ejects from a `BUILDING22` alone (`Decoy.as:234`), so a
   * Housing Bunker keeps its monsters in.
   */
  const ejectForDecoy = (drop: Cart, range: number, before: Map<number, Behaviour>): void => {
    for (const bunker of bunkers) {
      const building = bunker.building;
      if (building.hp <= 0 || building.type === HOUSING_BUNKER_TYPE) continue;
      // Only through a door that is fully up (`_animTick >= 15`, `:204`).
      if (bunker.door < BUNKER_DOOR_FRAMES || bunker.jamUntil > tick) continue;
      const at = screenOf(building.x, building.y);
      const dx = at.x - drop.x;
      const dy = at.y + building.middle - drop.y;
      if (!decoyTouchesBuilding(range, dx, dy, propsSizeOf(building.type))) continue;
      const stats = towerStats(building.type, building.level, yard.kind);
      const leash = stats?.range ?? 0;
      const scan = towerScanPoint(building);
      for (const [monsterId, count] of [...bunker.pool.entries()].sort()) {
        if (count <= 0 || monsterStat(monsterId, "damage", 1) <= 0) continue;
        bunker.pool.set(monsterId, count - 1);
        bunker.dispatched += 1;
        const sentBy = bunkerReports.get(building.id);
        if (sentBy) sentBy.sent += 1;
        visual.push({ kind: "release", tick, buildingId: building.id });
        const level = clampLevel(options.defenderLevels ?? options.levels, monsterId);
        const defender = spawnCreep(
          monsterId,
          level,
          { x: building.x, y: building.y },
          true,
          "defend",
          building.id,
          1,
          rankOf(options.defenderRanks, monsterId),
        );
        if (leash > 0) {
          defender.home = {
            ix: building.x,
            iy: building.y,
            centreX: scan.x,
            centreY: scan.y,
            leash,
          };
        }
        pullToDecoy(defender, drop, before);
      }
    }
  };

  /**
   * `onDeactivation` (`Decoy.as:278-305`): `DealLinearAEDamage` over the range
   * (`Targeting.as:340-389`) at the defenders it reaches and at every building
   * but a mushroom, or one nothing can target, closer than
   * {@link DECOY_BUILDING_REACH} of the range, each measured on screen to its
   * anchor. A building takes it from a `DummyTarget`: it loots at 1, and a fall
   * is the attacker's. Then everyone it held goes back to defending.
   */
  const explodeDecoy = (): void => {
    const live = decoy;
    if (!live) return;
    decoy = null;
    const { drop, before } = live;
    const { range, damage } = live.plan;
    const hit = creeps.filter((creep) => decoyReaches(creep, drop, range));
    const reach = range * DECOY_BUILDING_REACH;
    for (const creep of hit) {
      const at = screenPointOf(creep.ix, creep.iy);
      const dealt = linearAreaDamage(damage, range, 0, Math.hypot(at.x - drop.x, at.y - drop.y));
      if (dealt !== undefined && !creep.gone) damageCreep(creep, dealt);
    }
    for (const { slot, away } of cagedInReach(drop, range)) {
      const dealt = linearAreaDamage(damage, range, 0, away);
      if (dealt !== undefined) damageCaged(slot, dealt);
    }
    for (const building of yard.buildings) {
      if (building.hp <= 0 || building.kind === "mushroom") continue;
      if (UNTARGETABLE_TYPES.includes(building.type)) continue;
      const at = screenOf(building.x, building.y);
      const away = Math.hypot(at.x - drop.x, at.y - drop.y);
      if (away >= reach) continue;
      const dealt = linearAreaDamage(damage, range, 0, away);
      if (dealt !== undefined) damageBuilding(building, dealt, null, 1, true);
    }
    for (const creep of creeps) {
      if (creep.friendly && creep.behaviour === "decoy") releaseFromDecoy(creep, before);
    }
  };

  /**
   * The Decoy's frame (`Decoy.onEnterFrame`, `updateDecoy`): from the tick it
   * lands, every {@link DECOY_FRAME_TICKS}, it pulls the defenders newly in
   * range, lets go of the ones no longer in it, and empties the bunkers it
   * touches. It blows up on its tick whatever the frame.
   */
  const tickDecoy = (): void => {
    const live = decoy;
    if (!live || tick < live.plan.landsAt) return;
    if (tick >= live.plan.explodesAt) {
      explodeDecoy();
      return;
    }
    if ((tick - live.plan.landsAt) % DECOY_FRAME_TICKS !== 0) return;
    const { drop, pulled, before } = live;
    const range = live.plan.range;
    const held = new Set<number>();
    for (const creep of creeps) {
      if (!decoyPulls(creep, drop, range)) continue;
      held.add(creep.id);
      if (!pulled.has(creep.id)) {
        pulled.add(creep.id);
        pullToDecoy(creep, drop, before);
      }
    }
    for (const id of pulled) {
      if (held.has(id)) continue;
      pulled.delete(id);
      const creep = byCreepId.get(id);
      if (creep) releaseFromDecoy(creep, before);
    }
    ejectForDecoy(drop, range, before);
  };

  /** Whether a landed Decoy reaches `building` (`BUILDING22.DecoyInRange`, `:241-254`). */
  const decoyOver = (building: EngineBuilding): boolean => {
    const live = decoy;
    if (!live || tick < live.plan.landsAt || tick >= live.plan.explodesAt) return false;
    const at = screenOf(building.x, building.y);
    const dx = at.x - live.drop.x;
    const dy = at.y + building.middle - live.drop.y;
    return decoyTouchesBuilding(live.plan.range, dx, dy, propsSizeOf(building.type));
  };

  /**
   * The Monster Bunkers' doors, once a frame: as `BUILDING22.TickFast`
   * (`:433-455`), a door opens while its bunker has monsters, in or out, and
   * has attackers in its range, monsters out, or a Decoy over it, and shuts
   * otherwise, a frame of {@link BUNKER_DOOR_FRAMES} at a time. The bunker
   * sends monsters out only through a door that is fully up. Only a change of
   * way is told ({@link BattleVisualEvent} `bunkerDoor`).
   *
   * A bunker standing below half health has a stuck door ({@link doorStuck}).
   */
  const tickBunkerDoors = (): void => {
    if (tick % 2 !== 0) return;
    let out: Map<number, number> | null = null;
    for (const bunker of bunkers) {
      const building = bunker.building;
      if (building.type === HOUSING_BUNKER_TYPE) continue;
      if (doorStuck(building)) continue;
      let open = false;
      // A Goo Jam shuts it, whoever is in range or outside.
      if (building.hp > 0 && bunker.jamUntil <= tick) {
        if (!out) {
          out = new Map();
          for (const creep of creeps) {
            if (creep.homeBunker < 0 || creep.gone || creep.hp <= 0) continue;
            out.set(creep.homeBunker, (out.get(creep.homeBunker) ?? 0) + 1);
          }
        }
        const outside = out.get(building.id) ?? 0;
        let inside = 0;
        for (const count of bunker.pool.values()) inside += count;
        if (outside > 0) open = true;
        else if (inside > 0) {
          const range = towerStats(building.type, building.level, yard.kind)?.range ?? 0;
          const scan = towerScanPoint(building);
          // Flyers count only for a bunker that would send at them (`BUILDING22.as:123`).
          const flags = oldStyleTargets(bunkerInterceptor(bunker) ? 1 : 0);
          open =
            (range > 0 && index.inRange(range, scan.x, scan.y, flags).length > 0) ||
            decoyOver(building);
        }
      }
      bunker.door = open
        ? Math.min(BUNKER_DOOR_FRAMES, bunker.door + 1)
        : Math.max(0, bunker.door - 1);
      if (open === bunker.doorOpen) continue;
      bunker.doorOpen = open;
      visual.push({ kind: "bunkerDoor", tick, buildingId: building.id, open });
    }
  };

  /* ── The Vacuum (Inferno WP 6.6, `vacuum.ts`) ──────────────────────────── */

  /**
   * The Vacuum's hose on the field, or null: `Vacuum.hose` while the Vacuum
   * is the active weapon. `health` is `_vacuumHealth`; `sucked` is
   * `_vacuumCurrTime - _vacuumStartTime` in ticks; `looted` and `cap` are
   * `_amountLooted` and `_totalPossibleLoot`.
   */
  let vacuum: {
    readonly plan: VacuumPlan;
    readonly target: EngineBuilding;
    readonly droppedAt: number;
    readonly cap: number;
    health: number;
    sucked: number;
    looted: number;
    /** The resource its last frame took (1-4), null when it took nothing. */
    took: number | null;
  } | null = null;

  /**
   * `Vacuum.activate` and `ApplyVacuum`: it latches onto the Town Hall (or the
   * Resource Outpost) wherever it was dropped. With no such building, or a
   * fallen one, Flash's activation never gets going, so nothing happens.
   */
  const startVacuum = (): void => {
    const plan = vacuumPlan(options.siege?.vacuum ?? 0, tick);
    const target = yard.buildings.find((building) => VACUUM_TARGET_TYPES.includes(building.type));
    if (!plan || !target || target.hp <= 0) return;
    const cap = vacuumLootCap(target.type, yard.resources);
    vacuum = {
      plan,
      target,
      droppedAt: tick,
      cap,
      health: plan.durability,
      sucked: 0,
      looted: 0,
      took: null,
    };
  };

  /**
   * `BTOWER.canShootVacuumHose` (`BTOWER.as:163-169`): a hose is out, this
   * tower is one that can shoot it, and the hose is within its range of the
   * tower's `_position`, a plain distance on screen. The hose is where its
   * 2 s tween has it now ({@link vacuumHoseY}).
   */
  const hoseInReach = (tower: Tower): boolean => {
    const hose = vacuum;
    const building = tower.building;
    if (!hose || !shootsHose(building.type)) return false;
    const x = hose.target.sx - building.sx;
    const y = vacuumHoseY(hose.target.sy, tick - hose.droppedAt) - building.sy;
    return Math.sqrt(x * x + y * y) <= sightOf(tower);
  };

  /**
   * A tower's `Fire` at the hose. A Tesla names no creep and starts to charge
   * ({@link armCoil}); its zaps then hit the hose. A shell with no blast hits
   * it for `int(damage * scale)` (`PROJECTILE.as:44-50`, `FIREBALL.as:168-174`).
   * A shell with a blast, the Aerial Defense's, bursts where the hose is and
   * hits the creeps round it, and the hose for 0 (`PROJECTILE.Splash`, `:64-69`).
   */
  const shootHose = (tower: Tower, damage: number, splash: number, flags: number): void => {
    const hose = vacuum;
    const building = tower.building;
    if (!hose) return;
    if (building.type === TESLA_TYPE) {
      armCoil(tower, -1);
      return;
    }
    countShot(tower.report);
    const shot = towerShotDamage(damage, building.hp, building.maxHp);
    if (splash <= 0) {
      hose.health -= shot;
      return;
    }
    const at = fromIso(hose.target.sx, vacuumHoseY(hose.target.sy, tick - hose.droppedAt));
    for (const hit of index.inRange(splash, at.x, at.y, flags)) {
      const dealt = Math.max((shot / splash) * (splash - hit.dist), shot / 5);
      const health = hit.creep.hp;
      tower.report.damageDealt += towerHurt(tower.report, hit.creep, dealt);
      if (health > 0 && hit.creep.hp <= 0) tower.report.kills += 1;
    }
  };

  /**
   * `VacuumLoot` (`VacuumHose.as:81-142`): unless it has taken its cap, it
   * picks one of the pool's non-empty resources at random and takes `amount`
   * of it, or what is left, to the attacker whole, no storage scalar. Against
   * a wild monster attack the attacker gets a fifth.
   */
  const suck = (hose: NonNullable<typeof vacuum>, amount: number): void => {
    hose.took = null;
    if (hose.looted > hose.cap) return;
    const picked = pickStored();
    if (picked === null) return;
    const key = `r${picked}` as keyof ResourceAmounts;
    const taken = vacuumTake(yard.resources[key], amount);
    if (taken > 0) hose.took = picked;
    yard.resources[key] -= taken;
    defenderLoss[key] += taken;
    const credited = wildMonsterAttack ? Math.trunc(taken / WILD_MONSTER_LOOT_DIVISOR) : taken;
    showLoot(hose.target.id, picked, creditLoot(picked, credited), true);
    hose.looted += credited;
  };

  /**
   * The hose's frame (`Vacuum.onEnterFrame`, `VacuumHose.tick`, `:266-289`):
   * every {@link VACUUM_FRAME_TICKS} after the drop it sucks what is due since
   * the last. It lets go when its timer runs out, whatever the frame, and on
   * a frame once the building under it has fallen or its health is gone.
   */
  const tickVacuum = (): void => {
    const hose = vacuum;
    if (!hose) return;
    if (tick >= hose.plan.endsAt) {
      vacuum = null;
      return;
    }
    const elapsed = tick - hose.droppedAt;
    if (elapsed <= 0 || elapsed % VACUUM_FRAME_TICKS !== 0) return;
    if (hose.target.hp <= 0 || hose.health <= 0) {
      vacuum = null;
      return;
    }
    const amount = vacuumGain(hose.plan.rate, hose.sucked, elapsed);
    hose.sucked = elapsed;
    suck(hose, amount);
  };

  /* ── The Jars (Inferno WP 6.7, `jars.ts`) ──────────────────────────────── */

  /** Each jarred tower's jar by building id, until its strip ends (`RemoveJar`). */
  const jars = new Map<number, Jar>();

  /** The Jars while they are the active weapon (`Jars._targets`), or null. */
  let jarDrop: { readonly droppedAt: number; readonly jars: readonly Jar[] } | null = null;

  /**
   * `Jars.onActivation` (`Jars.as:190-200`, `:219-230`): a jar on every tower
   * the drop's range touches (`BASE.GetBuildingOverlap`, the Decoy's test),
   * fallen or busy ones too, each untargetable from now (`ApplyJar`). Only
   * `JAR_TOWER_TYPES` (owner): the Stronghold fights on.
   */
  const startJars = (drop: Cart): void => {
    const plan = jarsPlan(options.siege?.jars ?? 0, tick);
    if (!plan) return;
    const held: Jar[] = [];
    for (const building of yard.buildings) {
      if (!JAR_TOWER_TYPES.includes(building.type) || isBunker(building.type)) continue;
      const at = screenOf(building.x, building.y);
      const dx = at.x - drop.x;
      const dy = at.y + building.middle - drop.y;
      if (!decoyTouchesBuilding(plan.range, dx, dy, propsSizeOf(building.type))) continue;
      const jar: Jar = {
        building,
        landsAt: plan.landsAt,
        durability: plan.durability,
        health: null,
        frame: 0,
        breaking: false,
      };
      building.jarred = true;
      jars.set(building.id, jar);
      held.push(jar);
    }
    jarDrop = { droppedAt: tick, jars: held };
  };

  /** A tower's jar while it is landed and whole (`isJard`), or null. */
  const jarOn = (building: EngineBuilding): Jar | null => {
    const jar = jars.size > 0 ? jars.get(building.id) : undefined;
    return jar && jar.health !== null ? jar : null;
  };

  /** `KillJar` (`BTOWER.as:316-322`): it breaks, and its strip plays on. */
  const killJar = (jar: Jar): void => {
    jar.health = null;
    if (jars.get(jar.building.id) === jar) jar.breaking = true;
  };

  /**
   * `UpdateJar` (`BTOWER.as:284-298`), where every `BTOWER.Fire` begins: a
   * landed jar's strip cell from its health. Returns the jar, or null.
   */
  const crackJar = (building: EngineBuilding): Jar | null => {
    const jar = jarOn(building);
    if (jar && jar.health !== null) jar.frame = jarFrame(jar.health, jar.durability);
    return jar;
  };

  /**
   * A shot the tower fires while its jar is on hits the jar instead, which
   * breaks at 0 (each tower's `Fire`, `isJard`). False for a tower whose shots
   * never touch its jar; it fires as ever. A Spurtz Cannon's jar breaks at its
   * next {@link tickJar}, not here (`SpurtzCannon.shootJar`).
   */
  const hitJar = (tower: Tower, jar: Jar, damage: number): boolean => {
    const building = tower.building;
    if (jar.health === null) return false;
    const dealt = jarShot(building.type, damage, building.hp, building.maxHp);
    if (dealt === null) return false;
    countShot(tower.report);
    jar.health -= dealt;
    if (jar.health <= 0 && !isSpurtzCannon(building.type)) killJar(jar);
    return true;
  };

  /**
   * `TickJar` (`BTOWER.as:300-308`), at the end of every tower's
   * `TickAttack`, standing or not: a jar at 0 breaks, a breaking one moves on
   * a cell, and at the strip's end it is gone and the tower can be attacked
   * again (`RemoveJar`).
   */
  const tickJar = (jar: Jar): void => {
    if (jar.health !== null && jar.health <= 0) killJar(jar);
    if (jar.breaking) jar.frame += 1;
    if (jar.frame < JAR_FRAMES) return;
    jar.building.jarred = false;
    jars.delete(jar.building.id);
  };

  /**
   * The jars before the towers fire: the last tick's `TickJar` for each but a
   * Spurtz Cannon's (its own loop runs it, {@link tickSpurtzCannon}), then
   * the landing a second after the drop (`JarLanded`, which comes before the
   * check on the same tick), then `Jars.update` every second after the drop:
   * once the jars' health adds up to nothing, every one breaks and the Jars
   * stop being the active weapon. With no jar at all the sum is `NaN`, so
   * they never stop.
   */
  const tickJars = (): void => {
    if (jars.size === 0 && !jarDrop) return;
    for (const jar of jars.values()) {
      if (!isSpurtzCannon(jar.building.type)) tickJar(jar);
    }
    const drop = jarDrop;
    if (!drop) return;
    let left = 0;
    for (const jar of drop.jars) {
      if (tick === jar.landsAt && !jar.breaking) jar.health = jar.durability;
      left += jar.health ?? 0;
    }
    const elapsed = tick - drop.droppedAt;
    if (elapsed % JAR_CHECK_TICKS !== 0 || drop.jars.length === 0 || left > 0) return;
    for (const jar of drop.jars) killJar(jar);
    jarDrop = null;
  };

  /* ── Creeps ────────────────────────────────────────────────────────────── */

  const targetContext = { bunkerInUse, flashKrallen: flashKrallenRules };

  const buildingOf = (id: number): EngineBuilding | null => {
    const at = yard.byId.get(id);
    return at === undefined ? null : (yard.buildings[at] as EngineBuilding);
  };

  const loseTarget = (creep: Creep): void => {
    creep.targetBuilding = -1;
    creep.targetCreep = -1;
    creep.atTarget = false;
    creep.attacking = false;
    creep.waypoints = [];
    creep.waypointIndex = 0;
  };

  /**
   * Returns false when the creep found nothing and turned for home.
   *
   * `relook` is the look a monster takes every {@link RETARGET_TICKS} while it
   * still has a target: its new route is only taken under `setWaypoints`'
   * rule ({@link routeTo}).
   *
   * `held` is a champion's look while it still holds its target (Krallen's
   * from a harvester she has drained, {@link swing}): its route, too, is
   * taken only under that rule, and her habits and lesson do not count it as
   * a look, since it nearly always comes to nothing.
   */
  const findTarget = (creep: Creep, relook = false, held = false): boolean => {
    let chosen: EngineBuilding | null;
    if (creep.champion) {
      // A champion's own lists (`ChampionBase.findTarget`, `Krallen.findTarget`, issue #222).
      // Scored by its Mode when it has one (issue #220). A champion with
      // habits takes every CURIOUS_EVERYth look by its instincts alone
      // (`habits.ts`), counted, never drawn.
      let weights = creep.weights;
      if (creep.habitsOn && !held) {
        creep.looks += 1;
        if (creep.looks % CURIOUS_EVERY === 0) weights = creep.instinctWeights;
      }
      let scoring = weights ? stanceScoring(creep, weights) : undefined;
      // Fomor's "Aerial Defense first" (patch 11.4): while it holds him, a
      // standing Aerial Defense outscores every other building and is never
      // left out, so he takes the best of them by his usual score. The rest
      // are still weighed, so his lesson can judge the habit.
      if (fomorAerialFirst(creep)) {
        const base = scoring ?? FLASH_SCORING;
        scoring = {
          bonus: (building) =>
            base.bonus(building) + (aerialStanding(building) ? AERIAL_FIRST_BONUS : 0),
          skip: (building) => !aerialStanding(building) && base.skip(building),
        };
      }
      const lesson = lessons.size > 0 && !held ? lessons.get(creep.id) : undefined;
      chosen = lesson
        ? findAndLearn(creep, lesson, scoring)
        : findChampionTarget(
            yard,
            creep.x,
            creep.y,
            targetContext,
            creep.monsterId === KRALLEN_ID,
            scoring,
          );
    } else {
      // Group 6 hunts first, while it still is group 6 (`MonsterBase.as:1041-1049`).
      if (creep.hunts && creep.targetGroup === TARGET_GROUP.CHAMPIONS) takeHuntTarget(creep);
      const result = findBuildingTarget(yard, creep.x, creep.y, creep.targetGroup, targetContext);
      if (result.fellThrough && creep.targetGroup !== TARGET_GROUP.TOWERS) {
        creep.targetGroup = TARGET_GROUP.ALL;
      }
      chosen = result.closest;
    }
    const quarry = creep.hunts && (creep.targetCreep >= 0 || creep.huntPen >= 0);
    if (!chosen) {
      // `if (!closestBuilding && !this._targetCreep)` (`MonsterBase.as:1087-1089`).
      if (quarry) return true;
      // Nothing left to attack: `changeModeRetreat` (`MonsterBase.as:1089`).
      creep.behaviour = "retreat";
      return false;
    }
    if (quarry) {
      // Balthazar heads for a building only once it has no creep (`MonsterBase.as:1130`).
      creep.targetBuilding = chosen.id;
      return true;
    }
    // A monster, and Krallen under Flash's rules (patch 8.6), keeps its route on
    // the look while walking unless the new one is shorter and not cut by a
    // wall (`ChampionBase.setWaypoints`, `:704-716`). Every other champion
    // takes the new one, for its Mode.
    routeTo(creep, chosen, (relook && (!creep.champion || fightsAsFlashKrallen(creep))) || held);
    return true;
  };

  /** How many defenders `findHuntingTargets` lists at most (`MonsterBase.as:955`). */
  const HUNT_LIST = 10;

  /**
   * `findHuntingTargets` (`MonsterBase.as:943-981`): the nearest, on screen, of
   * the first ten defenders out on the field and the cage's champions, the one
   * still in its cage included (`:960-971`). Flash leaves `_atTarget` as it
   * was, so a Balthazar that was at a building would strike its new quarry
   * from there; here it flies to it first.
   */
  const takeHuntTarget = (creep: Creep): void => {
    let nearest = Infinity;
    let foe: Creep | null = null;
    let pen = -1;
    let listed = 0;
    for (const other of creeps) {
      if (listed >= HUNT_LIST) break;
      if (!other.friendly || other.champion || other.gone || other.hp <= 0) continue;
      if (other.behaviour !== "defend" && other.behaviour !== "bunker") continue;
      listed += 1;
      if (!other.targetable || !canHit(creep.hitFlags, other.flags)) continue;
      const squared = screenPxCreepsSquared(creep, other);
      if (squared < nearest) {
        nearest = squared;
        foe = other;
        pen = -1;
      }
    }
    for (let at = 0; at < cageSlots.length; at += 1) {
      const slot = cageSlots[at] as CageSlot;
      const out = slot.champion;
      const where = slot.pen ?? (out && out.hp > 0 && !out.gone && out.targetable ? out : null);
      if (!where || slot.report.hp <= 0) continue;
      const squared = screenDistanceSquared(creep.ix, creep.iy, where.ix, where.iy);
      if (squared < nearest) {
        nearest = squared;
        foe = slot.pen ? null : out;
        pen = slot.pen ? at : -1;
      }
    }
    if (!foe && pen < 0) return;
    creep.targetCreep = foe ? foe.id : -1;
    creep.huntPen = pen;
    creep.atTarget = false;
    creep.attacking = false;
    creep.waypoints = [];
    creep.waypointIndex = 0;
  };

  /**
   * What a champion's Mode makes of each candidate (issue #220, `stance.ts`),
   * read off the field as it looks. The allies on each building and the
   * towers' fire at it are summed in id order, and only when a weight reads
   * them.
   */
  const stanceScoring = (champion: Creep, weights: StanceWeights): ChampionScoring => {
    const readsFire = weights.threat !== 0 || weights.margin > 0 || weights.careful !== 0;
    const field = fieldFor(champion, weights.focus !== 0, readsFire);
    return {
      bonus: (building) =>
        stanceBonus(weights, field.features(building, weights.threat !== 0, weights)),
      skip: (building) =>
        weights.margin > 0 &&
        field.liveTower(building) &&
        cannotBeat(field.shareAt(building), weights.margin),
    };
  };

  /** The Town Hall and the outpost core: the "Town Hall first" habit's buildings. */
  const HALL_TYPES: readonly number[] = [14, 112];

  /** A champion with no Mode weights picks as Flash's: nothing added, nothing left out. */
  const FLASH_SCORING: ChampionScoring = { bonus: () => 0, skip: () => false };

  /**
   * A champion's pick, as {@link findTarget} makes it, while its lesson
   * watches (issue #219): every candidate the pick weighs is read, and when
   * there were two or more, the chosen one's features less their mean go on
   * the lesson's credit. The pick itself is the one made without the lesson: a
   * champion with no weights is scored at no bonus, which takes the closest as
   * the plain path does, ties in the same order.
   */
  const findAndLearn = (
    creep: Creep,
    lesson: LessonRecord,
    scoring: ChampionScoring | undefined,
  ): EngineBuilding | null => {
    const field = fieldFor(creep, true, true);
    const sums = zeroCredit();
    let count = 0;
    const base = scoring ?? FLASH_SCORING;
    const chosen = findChampionTarget(
      yard,
      creep.x,
      creep.y,
      targetContext,
      creep.monsterId === KRALLEN_ID,
      {
        bonus: base.bonus,
        skip: base.skip,
        seen: (building) => {
          const features = field.features(building, true, null);
          for (const key of LEARN_KEYS) sums[key] += features[key];
          count += 1;
        },
      },
    );
    if (chosen && count >= 2) {
      const features = field.features(chosen, true, null);
      for (const key of LEARN_KEYS) lesson.credit[key] += features[key] - sums[key] / count;
      lesson.picks += 1;
    }
    return chosen;
  };

  /**
   * The field as a champion reads it when it looks: the features of each
   * candidate (`stance.ts`), and the share of its health a building would cost
   * it. The allies on each building and the towers' fire at it are summed in
   * id order, and only when asked for.
   */
  const fieldFor = (champion: Creep, readsAllies: boolean, readsFire: boolean) => {
    const allies = new Map<number, number>();
    if (readsAllies) {
      for (const other of creeps) {
        if (other === champion || other.friendly || other.gone || other.hp <= 0) continue;
        if (other.targetBuilding < 0) continue;
        allies.set(other.targetBuilding, (allies.get(other.targetBuilding) ?? 0) + 1);
      }
    }
    const fire = new Map<number, number>();
    /** The damage per tick of every live tower that covers `building` and can hit the champion. */
    const fireAt = (building: EngineBuilding): number => {
      if (!readsFire) return 0;
      const known = fire.get(building.id);
      if (known !== undefined) return known;
      const at = towerScanPoint(building);
      let perTick = 0;
      for (const tower of towers) {
        const gun = tower.building;
        if (gun.hp <= 0 || gun.jarred) continue;
        if (!canHit(towerTargets(gun.type), champion.flags)) continue;
        const scan = towerScanPoint(gun);
        if (distanceSquared(scan.x, scan.y, at.x, at.y) >= tower.range * tower.range) continue;
        const stats = towerStats(gun.type, gun.level, yard.kind);
        perTick += towerPerTick(
          gun.type,
          gun.level,
          stats?.damage ?? 0,
          rateOf(gun.type, stats?.rate),
          TOWER_REARM_MULTIPLIER,
          gun.hp,
          gun.maxHp,
        );
      }
      fire.set(building.id, perTick);
      return perTick;
    };
    const liveTower = (building: EngineBuilding): boolean =>
      building.hp > 0 &&
      building.kind === "tower" &&
      !isBunker(building.type) &&
      !building.jarred &&
      !building.busy;
    const delay = Math.max(1, swingDelay(champion));
    /** The share of its health taking `building` down would cost it. */
    const shareAt = (building: EngineBuilding): number =>
      exposure(
        fireAt(building),
        building.hp,
        buildingTakes(champion.damage, building) / delay,
        champion.hp,
      );
    /*
     * The habits' features (champion modes round 2, `habits.ts`), each worked
     * out only when a weight reads it, and once per look where it is shared.
     */
    let fliersOut: boolean | null = null;
    /** Whether any of the attacker's monsters that fly is out on the field. */
    const fliers = (): boolean => {
      if (fliersOut === null) {
        fliersOut = false;
        for (const other of creeps) {
          if (other === champion || other.friendly || other.gone || other.hp <= 0) continue;
          if (other.flying) {
            fliersOut = true;
            break;
          }
        }
      }
      return fliersOut;
    };
    let towerOf: Map<number, Tower> | null = null;
    const towerAt = (building: EngineBuilding): Tower | undefined => {
      if (towerOf === null) {
        towerOf = new Map();
        for (const tower of towers) towerOf.set(tower.building.id, tower);
      }
      return towerOf.get(building.id);
    };
    /** 1 for a live tower aimed at one of the attacker's monsters (not the champion itself). */
    const guarding = (building: EngineBuilding): number => {
      if (!liveTower(building)) return 0;
      const tower = towerAt(building);
      if (!tower) return 0;
      for (const id of tower.targets) {
        const target = byCreepId.get(id);
        if (target && target !== champion && !target.friendly && !target.gone && target.hp > 0) {
          return 1;
        }
      }
      return 0;
    };
    const gunPower = (building: EngineBuilding): number => {
      const stats = towerStats(building.type, building.level, yard.kind);
      return towerPerTick(
        building.type,
        building.level,
        stats?.damage ?? 0,
        rateOf(building.type, stats?.rate),
        TOWER_REARM_MULTIPLIER,
        building.hp,
        building.maxHp,
      );
    };
    let strongest: number | null = null;
    /** A live tower's damage per tick over the strongest's; 0 under {@link GUN_TOWERS_MIN} up. */
    const gunShare = (building: EngineBuilding): number => {
      if (!liveTower(building)) return 0;
      if (strongest === null) {
        let up = 0;
        let most = 0;
        for (const tower of towers) {
          if (!liveTower(tower.building)) continue;
          up += 1;
          most = Math.max(most, gunPower(tower.building));
        }
        strongest = up >= GUN_TOWERS_MIN ? most : 0;
      }
      return strongest > 0 ? gunPower(building) / strongest : 0;
    };
    /** 0 to 1: how far inside {@link NEAR_RANGE} the building is, measured as the pick measures. */
    const nearness = (building: EngineBuilding): number => {
      const away = Math.trunc(
        Math.sqrt(
          distanceSquared(
            champion.x,
            champion.y,
            building.cx + building.middle,
            building.cy + building.middle,
          ),
        ) - building.middle,
      );
      return away >= NEAR_RANGE ? 0 : 1 - Math.max(0, away) / NEAR_RANGE;
    };
    const aerialUp = (building: EngineBuilding): number =>
      building.type === AERIAL_DEFENSE_TYPE && liveTower(building) && (champion.flying || fliers())
        ? 1
        : 0;
    const hallUp = (building: EngineBuilding): number =>
      building.hp > 0 && HALL_TYPES.includes(building.type) ? 1 : 0;
    /** 1 for a building no tower that can hit it covers, while it is under half health. */
    const uncovered = (building: EngineBuilding): number =>
      champion.hp * 2 < champion.maxHp && fireAt(building) === 0 ? 1 : 0;
    const quakes = hasQuake(champion.monsterId, champion.level, champion.power);
    const quakeReach = champion.range * QUAKE_RADIUS_RANGES;
    /**
     * Korath's crowd (wave 2): the other buildings his quake would reach from
     * this one, up to {@link QUAKE_CROWD_CAP}, over the cap, in id order; 0
     * until he has his quake.
     */
    const crowded = (building: EngineBuilding): number => {
      if (!quakes) return 0;
      const x = building.cx + building.middle;
      const y = building.cy + building.middle;
      let count = 0;
      for (const other of yard.buildings) {
        if (other === building || other.hp <= 0) continue;
        if (UNTARGETABLE_TYPES.includes(other.type)) continue;
        const squared = distanceSquared(x, y, other.cx + other.middle, other.cy + other.middle);
        if (squared >= quakeReach * quakeReach) continue;
        count += 1;
        if (count >= QUAKE_CROWD_CAP) break;
      }
      return count / QUAKE_CROWD_CAP;
    };
    /**
     * A candidate's features; its threat only when asked, being the costly
     * one, and each habit's only when `weights` reads it (null: every one,
     * for a lesson).
     */
    const features = (
      building: EngineBuilding,
      withThreat: boolean,
      weights: StanceWeights | null,
    ): TargetFeatures => ({
      tower: liveTower(building) ? 1 : 0,
      loot: unlootedForKrallen(building) ? 1 : 0,
      finish: building.maxHp > 0 ? 1 - building.hp / building.maxHp : 0,
      focus: focusFeature(allies.get(building.id) ?? 0),
      threat: withThreat ? threatFeature(shareAt(building)) : 0,
      stay: building.id === champion.targetBuilding ? 1 : 0,
      guard: weights === null || weights.guard !== 0 ? guarding(building) : 0,
      aerial: weights === null || weights.aerial !== 0 ? aerialUp(building) : 0,
      gun: weights === null || weights.gun !== 0 ? gunShare(building) : 0,
      hall: weights === null || weights.hall !== 0 ? hallUp(building) : 0,
      near: weights === null || weights.near !== 0 ? nearness(building) : 0,
      careful: weights === null || weights.careful !== 0 ? uncovered(building) : 0,
      quake: weights === null || weights.quake !== 0 ? crowded(building) : 0,
    });
    return { features, liveTower, shareAt };
  };

  /**
   * The waypoints a creep on foot walks of a route of two or more. The first
   * is its own cell's corner; walking to it is a no-op, so it is dropped.
   * Since the owner's 9 Dec 2026 rule (`BattleOptions.footprintCells`) it is
   * kept when the straight walk from where the creep stands to the second
   * would cut through a standing wall, so it steps onto its corner first.
   */
  const walkedWaypoints = (creep: Creep, waypoints: readonly Cart[]): Cart[] => {
    const second = waypoints[1] as Cart;
    const cuts =
      footprintCellsRules &&
      !creep.ignoreWalls &&
      grid.crossesWall(creep.ix, creep.iy, second.x, second.y);
    return waypoints.slice(cuts ? 0 : 1);
  };

  /**
   * Sets a creep on its way to a building: straight for a flyer, by the grid on foot.
   *
   * With `keep`, a creep on foot that is already walking to a target takes the
   * new route only under `setWaypoints`' rule (`MonsterBase.as:1255-1270`,
   * `ChampionBase.as:704-716`): when it has fewer waypoints than the old one
   * has left, and never when it ends at a wall, unless the creep is a wall
   * specialist. Otherwise it walks on as it was, target and all. A flyer and a
   * burrower are set on their target without a route (`MonsterBase.as:1093-1158`),
   * so the rule never reaches them.
   */
  const routeTo = (creep: Creep, chosen: EngineBuilding, keep = false): void => {
    if (creep.flying) {
      creep.targetBuilding = chosen.id;
      if (creep.champion) creep.looking = true;
      creep.waypointIndex = 0;
      if (!creep.champion && creep.monsterId === BALTHAZAR_ID) {
        flyBalthazarTo(creep, chosen);
        return;
      }
      creep.waypoints = [{ x: chosen.x, y: chosen.y }];
      // Under 170 screen px from `_position` (`ChampionBase.as:662`).
      creep.atTarget = screenPxToCornerSquared(creep.ix, creep.iy, chosen) < 170 * 170;
      return;
    }
    const route = grid.path(
      { fromX: creep.ix, fromY: creep.iy, target: chosen, ignoreWalls: creep.ignoreWalls },
      rng,
    );
    const blocker = route.blockedBy >= 0 ? buildingOf(route.blockedBy) : null;
    const wall = blocker && blocker.hp > 0 ? blocker : null;
    if (keep && !creep.burrows && creep.targetBuilding >= 0) {
      const left = creep.waypoints.length - creep.waypointIndex;
      const shorter = route.waypoints.length < left;
      if (!shorter || (wall && creep.targetGroup !== TARGET_GROUP.WALLS)) return;
    }
    creep.targetBuilding = wall ? wall.id : chosen.id;
    creep.waypointIndex = 0;
    if (route.waypoints.length > 1) {
      creep.waypoints = walkedWaypoints(creep, route.waypoints);
    } else {
      creep.waypoints = [{ x: chosen.x, y: chosen.y }];
      // Beside its target the route is the creep's own corner alone, and it
      // walks at the building's top corner. Since the owner's 9 Dec 2026 rule
      // (`BattleOptions.footprintCells`), when that walk cuts through a
      // standing wall it steps onto its corner and walks to the nearest point
      // of the building instead.
      const own = route.waypoints[0];
      if (
        own &&
        footprintCellsRules &&
        !creep.ignoreWalls &&
        grid.crossesWall(creep.ix, creep.iy, chosen.x, chosen.y)
      ) {
        creep.waypoints = [{ x: own.x, y: own.y }, sightPointOf(own.x, own.y, chosen)];
      }
    }
    creep.atTarget = false;
  };

  /**
   * Balthazar's approach to a building (`MonsterBase.as:1128-1143`): it is at
   * it under 50 screen px from `_position`; farther off it flies to a point 30
   * to 40 px out from there, towards itself, and is at it once that point is
   * reached ({@link moveCreep}). Straight there, by fidelity note 4: the
   * radius is the middle of Flash's 30 to 40, and there is no ±20° swing.
   */
  const flyBalthazarTo = (creep: Creep, chosen: EngineBuilding): void => {
    const at = screenPointOf(creep.ix, creep.iy);
    const across = at.x - chosen.sx;
    const down = at.y - chosen.sy;
    const away = Math.sqrt(across * across + down * down);
    creep.atTarget = away < BALTHAZAR_REACH;
    if (creep.atTarget || away === 0) {
      creep.waypoints = [{ x: chosen.x, y: chosen.y }];
      return;
    }
    const stopX = chosen.sx + (across / away) * BALTHAZAR_STOP;
    const stopY = chosen.sy + (down / away) * BALTHAZAR_STOP;
    // `screenPointOf` undone: screen (a, d) is yard (d + a / 2, d - a / 2).
    creep.waypoints = [{ x: stopY + stopX / 2, y: stopY - stopX / 2 }];
  };

  /**
   * The renderer's note of a swing that connected: a lunge or a projectile at
   * the attacker's end, a flash at the target's. Not simulation state.
   */
  const recordHit = (
    creep: Creep,
    targetIx: number,
    targetIy: number,
    amount: number,
    mods: { readonly bonus: number; readonly reduced: number } | null = null,
  ): void => {
    visual.push({
      kind: "hit",
      tick,
      creepId: creep.id,
      buildingId: creep.targetCreep >= 0 ? -1 : creep.targetBuilding,
      creepTargetId: creep.targetCreep,
      ix: creep.ix,
      iy: creep.iy,
      targetIx,
      targetIy,
      ranged: creep.range > 1,
      flying: creep.flying,
      amount,
      ...(mods && mods.bonus > 0 ? { bonus: mods.bonus } : {}),
      ...(mods && mods.reduced > 0 ? { reduced: mods.reduced } : {}),
    });
  };

  /**
   * The ticks to the next swing: `int(attackDelay)`, with an enraged creep's
   * delay divided by its multiplier (`Enrage.as:23`, `DivisionModifier`).
   */
  const swingDelay = (creep: Creep): number => {
    let boost = creep.enrage * creep.puttySpeed;
    // Krampus's frost aura (beta 10): a chilled creep swings slower; a frostball's too.
    const chill = chillOf(creep);
    if (chill !== 1) boost *= chill;
    // The Monster Speed Buff divides the delay too (`HyperSpeed.as`, `DivisionModifier`).
    if (boosted(creep, "monsterSpeed")) boost *= MONSTER_SPEED_BUFF;
    // A ranked Bandito spins faster: 1, 1.5, 2 x (`BanditoAOEDamageSpin.as:23`, issue #352).
    if (creep.rank > 0 && creep.monsterId === BANDITO_ID) {
      boost *= banditoSpeedPercent(creep.rank) / 100;
    }
    // A swarming Pokey swings 10, 20 or 30% faster (Lab "Swarm", owner 2 Nov 2026).
    if (creep.swarming) boost *= 1 + swarmSpeedShare(creep.rank);
    // A ranked Spurtz's fury: faster the longer it fights (Lab "Fury", beta 9).
    boost *= furyOf(creep);
    return Math.trunc(boost === 1 ? creep.attackDelay : creep.attackDelay / boost);
  };

  /**
   * The ticks from one of Krampus's Ice Shards to the next:
   * {@link KRAMPUS_SHARD_DELAY_MULTIPLIER} times the real gap between his
   * blows, which come every {@link swingDelay} ticks plus the tick that
   * swings (57 plain, 38 with the Monster Speed Buff). So a shard of twice
   * the damage keeps his damage a second at a flyer what it was, whatever
   * speeds or slows his swing.
   */
  const shardDelay = (creep: Creep): number =>
    KRAMPUS_SHARD_DELAY_MULTIPLIER * (swingDelay(creep) + 1);

  /** One swing, with the specialist multipliers of `CreepBase.as:884-894`. */
  const swing = (creep: Creep): void => {
    const target = creep.targetBuilding >= 0 ? buildingOf(creep.targetBuilding) : null;
    if (creep.explode) {
      explodeCreep(creep);
      return;
    }
    if (creep.targetCreep >= 0) {
      const other = byCreepId.get(creep.targetCreep);
      if (other && other.hp > 0) {
        recordHit(creep, other.ix, other.iy, strikeCreep(creep, other, null));
        if (creep.rank > 0) onAttack(creep, creep.damage, other, null);
        if (creep.frost) frostHit(creep, creep.damage, other, null);
        if (creep.monsterId === KING_WORMZER_ID) {
          kingWormzerSplash(creep, creep.damage, other, null);
        }
      }
      return;
    }
    if (!target || target.hp <= 0) return;
    // Korath counts every swing towards his quake (`Korath.as:78`).
    if (creep.champion && (creep.monsterId === KORATH_ID || isKrampus(creep.monsterId))) {
      creep.hits += 1;
    }
    // A monster's shot is `rangedAttack`'s plain `damage`, outside the specialist
    // multipliers (`CreepBase.as:886-894`, `:919-920`); Sabnox doubles its own at
    // a tower (`Sabnox.as:12-17`).
    const shot = !creep.champion && creep.range > 1;
    const multiplier = shot
      ? creep.monsterId === SABNOX_ID && target.kind === "tower"
        ? SPECIALIST_DAMAGE_MULTIPLIER
        : 1
      : specialistMultiplier(creep.targetGroup, target.kind);
    // Fomor's fireball lands as a `DummyTarget`, which loots at 1 (`FIREBALL.as:165`,
    // `BFOUNDATION.as:528-533`), not at its own 2 (issue #222). So does every
    // monster's shot: a fireball as a `DummyTarget`, Rezghul's `Projectilev2` as
    // itself (`Projectilev2.as:155`), neither of them a `MonsterBase`.
    const fireball = (creep.champion && creep.monsterId === FOMOR_ID) || shot;
    const looting = fireball ? 1 : lootOf(creep);
    // A ranked Crabatron's critical hit doubles the blow (Lab "Critical Hits").
    const crit = critRoll(creep);
    const fury = furyOf(creep);
    const base = fury === 1 ? creep.damage * multiplier : creep.damage * multiplier * fury;
    const blow = crit ? base * CRIT_MULTIPLIER : base;
    const dealt = damageBuilding(target, blow, creep, looting, true, crit ? "crit" : "hit");
    // A shot or fireball is drawn to the footprint point nearest the shooter,
    // where its reach is measured (`sightPointOf`); a blow, at the stored X/Y.
    const aim = fireball ? sightPointOf(creep.ix, creep.iy, target) : target;
    recordHit(creep, aim.x, aim.y, dealt, lastBlowMods);
    if (creep.abilities > 0) championBlow(creep, dealt, null, target, null);
    if (creep.rank > 0) onAttack(creep, creep.damage * multiplier, null, target);
    if (creep.frost) frostHit(creep, creep.damage * multiplier, null, target);
    // Krampus's Frostbite (beta 10, `champions.ts`): the raid's by his level,
    // a player's own by his crystals.
    if (creep.champion && hasFrostbite(creep.monsterId, creep.level, creep.power)) {
      frostbite(creep, creep.damage * KRAMPUS_FROSTBITE_SHARE, null, target);
      freezeRoll(creep, target);
    }
    if (creep.monsterId === KING_WORMZER_ID) {
      kingWormzerSplash(creep, creep.damage * multiplier, null, target);
    }
    if (creep.monsterId === GOBBARD_ID && !creep.champion) {
      gobbardSplash(creep, blow, aim, target);
    }
    // Krallen looks again from a harvester she has drained (`ChampionBase.as:836-840`),
    // but without `loseTarget`, so she still holds it, and `setWaypoints`
    // (`:704-716`) takes the new route only when it has fewer waypoints than
    // she has left to walk. Standing at the harvester with none left, no route
    // is shorter: she keeps hitting it until it falls (`:791-797`), and only
    // then picks again. Moving on at once (owner, 24 Nov 2026) left a trail of
    // half-hit harvesters wherever they held little loot.
    if (
      creep.champion &&
      creep.monsterId === KRALLEN_ID &&
      isLootable(target.type) &&
      !unlootedForKrallen(target, fightsAsFlashKrallen(creep)) &&
      creep.waypoints.length - creep.waypointIndex > 0
    ) {
      findTarget(creep, false, true);
    }
  };

  /**
   * A blow's damage at a creep: triple for a hunter's melee blow
   * (`CreepBase.as:884-886`). A shot is fired without it (`:902-903`).
   */
  const huntBlow = (creep: Creep): number => {
    // Balthazar's blow at a monster goes by its Lab rank, attacking or
    // defending: 1x, 2x, 3x (Lab "Monster Hunter", beta 9; before, an
    // attacking one hunted at Flash's 3x and a defending one struck 1x).
    if (creep.monsterId === BALTHAZAR_ID && !creep.champion) {
      return creep.damage * balthazarMonsterMultiplier(creep.rank);
    }
    const fury = furyOf(creep);
    const blow = fury === 1 ? creep.damage : creep.damage * fury;
    return creep.hunts && creep.range <= 1 ? blow * HUNT_DAMAGE_MULTIPLIER : blow;
  };

  /** `CREATURES._creatureCount > 0 || CREATURES._hasLivingGuardian` (`CreepBase.as:851`). */
  const anyHuntable = (): boolean =>
    defendersOut > 0 || cageSlots.some((slot) => slot.report.hp > 0);

  /**
   * A hunter after the champion still in its cage (`MonsterBase.as:960-965`):
   * it flies there and strikes it in its cage at triple damage, from within
   * the 50 px every melee blow at a creep needs (`CreepBase.as:1563-1567`).
   * The blow turns the champion on it (`:906-914`), which comes out at the
   * start of the next step ({@link tickCageSlot}). Once the champion is out,
   * or dead, the hunter goes on as at any other creep: false hands the tick
   * back.
   */
  const huntPenned = (creep: Creep): boolean => {
    const slot = cageSlots[creep.huntPen];
    const pen = slot?.pen;
    if (!slot || !pen || slot.report.hp <= 0) {
      creep.huntPen = -1;
      const out = slot?.champion;
      if (out && out.hp > 0 && !out.gone && byCreepId.get(out.id) === out) {
        creep.targetCreep = out.id;
      } else {
        // Dead in its cage: `loseTarget` and a fresh look (`CreepBase.as:860-863`).
        loseTarget(creep);
      }
      return false;
    }
    const squared = screenDistanceSquared(creep.ix, creep.iy, pen.ix, pen.iy);
    creep.atTarget = squared < creepReach(creep.range);
    if (creep.atTarget) {
      creep.attacking = true;
      if (creep.attackCooldown <= 0) {
        creep.attackCooldown += swingDelay(creep);
        const before = slot.report.hp;
        damageCaged(slot, huntBlow(creep));
        // `recordHit`'s, but on neither a building nor a creep on the field.
        visual.push({
          kind: "hit",
          tick,
          creepId: creep.id,
          buildingId: -1,
          creepTargetId: -1,
          ix: creep.ix,
          iy: creep.iy,
          targetIx: pen.ix,
          targetIy: pen.iy,
          ranged: false,
          flying: creep.flying,
          amount: before - slot.report.hp,
        });
        if (slot.pen) slot.provokedBy = creep.id;
      } else {
        creep.attackCooldown -= 1;
      }
      return true;
    }
    creep.attacking = false;
    creep.waypoints = [{ x: pen.ix, y: pen.iy }];
    creep.waypointIndex = 0;
    moveCreep(creep);
    return true;
  };

  /**
   * One blow at another creep. Korath's at a flyer is his fireball, a quarter
   * of his damage (`Korath.as:72-75`, `:110-115`); his others are blows that
   * count towards his quake (`:78`); both leave his flame on what they hit
   * (`:87`, `:155-160`) once he has the Burn power ({@link hasFlame}). `by`
   * is who the blow turns, for issue #195.
   */
  const strikeCreep = (creep: Creep, foe: Creep, by: Creep | null): number => {
    const krampus = creep.champion && isKrampus(creep.monsterId);
    if (!(creep.champion && creep.monsterId === KORATH_ID) && !krampus) {
      // A ranked Crabatron's critical hit doubles the blow (Lab "Critical Hits").
      const crit = critRoll(creep);
      const blow = crit ? huntBlow(creep) * CRIT_MULTIPLIER : huntBlow(creep);
      const dealt = damageCreep(foe, blow, by, creep, crit ? "crit" : "hit");
      if (creep.abilities > 0) championBlow(creep, dealt, foe, null, by);
      return dealt;
    }
    if (foe.flying && hasFireball(creep.monsterId, creep.level, creep.power)) {
      // Krampus's Ice Shards and Korath's breaths land later
      // ({@link landFlyerShots}), on their own timer: his fights fire them
      // through {@link shootsAt}; a swing that gets here otherwise fires one
      // only when that timer is ready too.
      if (creep.shotCooldown <= 0) fireAtFlyer(creep, foe, by);
      return 0;
    }
    creep.hits += 1;
    const dealt = damageCreep(foe, creep.damage, by, creep);
    burn(foe, creep);
    if (krampus && hasFrostbite(creep.monsterId, creep.level, creep.power)) {
      frostbite(creep, creep.damage * KRAMPUS_FROSTBITE_SHARE, foe, null);
    }
    return dealt;
  };

  /**
   * Whether `creep` is a champion with a shot at flyers (Krampus's Ice
   * Shards, Korath's Breath of Fire) and `foe` a flyer he shoots at.
   */
  const shootsFlyer = (creep: Creep, foe: Creep): boolean =>
    creep.champion && foe.flying && hasFireball(creep.monsterId, creep.level, creep.power);

  /**
   * Krampus's or Korath's tick at a flyer in his reach (owners, 2 and 5 Dec
   * 2026): the shot fires on its own timer ({@link shardDelay},
   * {@link korathBreathDelay}), and his swing's timer winds on towards his next
   * blow at the ground, as at any target. True when a shot flew.
   */
  const shootsAt = (creep: Creep, foe: Creep, by: Creep | null): boolean => {
    if (creep.attackCooldown > 0) creep.attackCooldown -= 1;
    if (creep.shotCooldown > 0) return false;
    fireAtFlyer(creep, foe, by);
    return true;
  };

  /**
   * A shot at `foe` with the timer ready: it sets the timer to the next and
   * puts the hit on its way. Krampus's Ice Shard lands
   * {@link KRAMPUS_SHARD_HIT_TICKS} from now; Korath's breath
   * {@link KORATH_BREATH_HIT_TICKS} from now, dealing his fireballs' damage
   * over its gap ({@link korathBreathDamage}).
   */
  const fireAtFlyer = (creep: Creep, foe: Creep, by: Creep | null): void => {
    if (isKrampus(creep.monsterId)) {
      creep.shotCooldown += shardDelay(creep);
      flyerShots.push({
        shooter: creep,
        foe,
        by,
        landTick: tick + KRAMPUS_SHARD_HIT_TICKS,
        damage: krampusShardDamage(creep.damage),
        frostbite: creep.damage * KRAMPUS_FROSTBITE_SHARE,
      });
      return;
    }
    // 1.6 times the real gap between his blows, with every speed-up and
    // slow-down his swing has: 81 plain, so 130; 54 with the Monster Speed Buff, so 86.
    const blowGap = swingDelay(creep) + 1;
    const gap = korathBreathDelay(blowGap);
    creep.shotCooldown += gap;
    flyerShots.push({
      shooter: creep,
      foe,
      by,
      landTick: tick + KORATH_BREATH_HIT_TICKS,
      damage: korathBreathDamage(creep.damage, gap, blowGap),
      frostbite: 0,
    });
  };

  /**
   * The flyer shots that land this tick, in the order fired, after every
   * creep has acted. Each lands on the flyer it was fired at wherever it has
   * gone. An Ice Shard chills it and leaves frostbite, then deals its damage;
   * a breath lights Korath's flame on it (once he has Burn), then deals its
   * damage, as each did on the swing before. A flyer dead or gone by then
   * wastes it. One fired by a champion who has fallen or left since still
   * lands; it turns no one on him then.
   */
  const landFlyerShots = (): void => {
    if (flyerShots.length === 0) return;
    let write = 0;
    for (let read = 0; read < flyerShots.length; read += 1) {
      const shot = flyerShots[read] as FlyerShotHit;
      if (shot.landTick > tick) {
        flyerShots[write] = shot;
        write += 1;
        continue;
      }
      const foe = shot.foe;
      if (foe.hp <= 0 || foe.gone || byCreepId.get(foe.id) !== foe) continue;
      const shooter = shot.shooter;
      const standing = shooter.hp > 0 && !shooter.gone;
      if (isKrampus(shooter.monsterId)) {
        chillCreep(foe, KRAMPUS_SHARD_SLOW, KRAMPUS_SHARD_SECONDS * TICKS_PER_SECOND);
        frostbite(shooter, shot.frostbite, foe, null);
      } else {
        // The flame catches as the breath lands, before its damage (`FIREBALL.as:138-149`).
        burn(foe, shooter);
      }
      damageCreep(foe, shot.damage, standing ? shot.by : null, shooter);
    }
    flyerShots.length = write;
  };

  /**
   * Whether `creep` shrugs off `what` (`champions.ts` `immuneTo`, the
   * champion pentagon); when it does, the drawing pops an "immune" mark over
   * it. Call it where the effect would otherwise land.
   */
  const shrugsOff = (creep: Creep, what: ImmuneTo): boolean => {
    if (!immuneTo(what, creep)) return false;
    visual.push({ kind: "immune", tick, creepId: creep.id, what, ix: creep.ix, iy: creep.iy });
    return true;
  };

  /**
   * `addFlameDOT`: a flame of a tenth of Korath's damage, unless one burns
   * already. Only a Korath with the Burn power lights one (owner, 11 Nov 2026).
   */
  const burn = (foe: Creep, korath: Creep): void => {
    if (!hasFlame(korath.monsterId, korath.power)) return;
    if (foe.hp <= 0 || foe.burnDps > 0) return;
    if (shrugsOff(foe, "burn")) return;
    foe.burnDps = korath.damage * FLAME_SHARE;
    foe.burnTick = 0;
    foe.burnBy = korath;
  };

  /**
   * The flame's tick, `CStatusEffect.tick`, which runs before its creep acts
   * (`MonsterBase.as:516-536`). Every {@link FLAME_INTERVAL} ticks it takes its
   * damage, through the creep's armour, from no one. True when it killed.
   */
  const tickBurn = (creep: Creep): boolean => {
    creep.burnTick += 1;
    if (creep.burnTick < FLAME_INTERVAL) return false;
    creep.burnTick -= FLAME_INTERVAL;
    damageCreep(creep, creep.burnDps, null, creep.burnBy, "dot");
    return creep.hp <= 0;
  };

  /** Whether the Descent's yard is on fire under this creep (Inferno WP 1.21). */
  const inDescentFire = (creep: Creep): boolean =>
    descentBurn > 0 && burnsInDescent(creep.monsterId);

  /**
   * Whether the Descent's burn is on this creep: in its fire and not a Drull
   * whose Obsidian Hide keeps it off (`immuneTo`).
   */
  const descentBurning = (creep: Creep): boolean =>
    inDescentFire(creep) && !immuneTo("burn", creep);

  /**
   * The Descent burn's tick (Inferno WP 1.21), beside the flame's: every
   * {@link DESCENT_BURN_INTERVAL} ticks the creep has been on the field it
   * loses its share of full health, through its armour, from no one. True
   * when it killed.
   */
  const tickDescentBurn = (creep: Creep): boolean => {
    const age = tick - creep.born;
    if (age <= 0 || age % DESCENT_BURN_INTERVAL !== 0) return false;
    if (shrugsOff(creep, "burn")) return false;
    damageCreep(creep, creep.maxHp * descentBurn, null, null, "dot");
    return creep.hp <= 0;
  };

  const mistShare = options.brukkarg?.mist ?? 0;
  const mistEvery = ticks(MIST_SECONDS);

  /** Whether a Brukkarg yard's mist poisons this creep: any attacker it may (`mistPoisons`). */
  const inMist = (creep: Creep): boolean =>
    mistShare > 0 && !creep.friendly && mistPoisons(creep.monsterId);

  /**
   * The mist's bite (`brukkarg.ts`), as {@link tickDescentBurn}: every
   * {@link MIST_SECONDS} the creep has been on the field it loses its share of
   * full health, through its armour, from no one. True when it killed.
   */
  const tickMist = (creep: Creep): boolean => {
    const age = tick - creep.born;
    if (age <= 0 || age % mistEvery !== 0) return false;
    damageCreep(creep, creep.maxHp * mistShare, null, null, "dot");
    return creep.hp <= 0;
  };

  /**
   * A ranked Sabnox's burn on a creep (Lab "Burn", beta 9): once a second,
   * on the burn's own beat, its damage, through the creep's armour, a tick
   * no Malphus dodges; it goes out after {@link SABNOX_BURN_SECONDS} of them.
   * True when it killed.
   */
  const tickSabnoxBurn = (creep: Creep): boolean => {
    creep.sabnoxTick += 1;
    if (creep.sabnoxTick < TICKS_PER_SECOND) return false;
    creep.sabnoxTick -= TICKS_PER_SECOND;
    creep.sabnoxLeft -= 1;
    const dps = creep.sabnoxDps;
    const by = creep.sabnoxBy;
    if (creep.sabnoxLeft <= 0) {
      creep.sabnoxDps = 0;
      creep.sabnoxBy = null;
    }
    damageCreep(creep, dps, null, by, "dot");
    return creep.hp <= 0;
  };

  /**
   * A ranked Zagnoid's regeneration (Lab "Regeneration", beta 9): once a
   * second on the field it heals its rank's share of its full health, never
   * past it, kept whole (`BattleOptions.wholeHealth`).
   */
  const tickRegeneration = (creep: Creep): void => {
    const age = tick - creep.born;
    if (age <= 0 || age % TICKS_PER_SECOND !== 0 || creep.hp >= creep.maxHp) return;
    if (hushed(creep)) return;
    creep.hp = healthAfter(
      Math.min(creep.maxHp, creep.hp + creep.maxHp * zagnoidHealShare(creep.rank)),
    );
  };

  /** A building's burn from a ranked Sabnox (Lab "Burn", beta 9), keyed by building id. */
  interface BuildingBurn {
    readonly building: EngineBuilding;
    dps: number;
    left: number;
    beat: number;
    by: Creep;
  }
  const buildingBurns = new Map<number, BuildingBurn>();

  /**
   * Sabnox's burn (Lab "Burn", beta 9) on what it hit: its rank's share of
   * the blow, once a second for {@link SABNOX_BURN_SECONDS}. One burn per
   * target: a new hit sets the strength to its own and the seconds back to
   * four, on the beat the burn already keeps, so a fast striker never holds
   * it off its first tick. A defender's Sabnox burns monsters only.
   */
  const ignite = (
    sabnox: Creep,
    damage: number,
    foe: Creep | null,
    building: EngineBuilding | null,
  ): void => {
    const dps = damage * sabnoxBurnShare(sabnox.rank);
    if (dps <= 0) return;
    if (foe) {
      if (foe.hp <= 0 || foe.gone) return;
      if (shrugsOff(foe, "burn")) return;
      if (foe.sabnoxLeft <= 0) foe.sabnoxTick = 0;
      foe.sabnoxDps = dps;
      foe.sabnoxLeft = SABNOX_BURN_SECONDS;
      foe.sabnoxBy = sabnox;
      return;
    }
    if (!building || building.hp <= 0 || sabnox.friendly) return;
    const burning = buildingBurns.get(building.id);
    if (burning) {
      burning.dps = dps;
      burning.left = SABNOX_BURN_SECONDS;
      burning.by = sabnox;
    } else {
      const left = SABNOX_BURN_SECONDS;
      buildingBurns.set(building.id, { building, dps, left, beat: 0, by: sabnox });
    }
  };

  /** Every burning building's second (see {@link ignite}), in the order they caught. */
  const tickBuildingBurns = (): void => {
    if (buildingBurns.size === 0) return;
    for (const [id, burn] of buildingBurns) {
      if (burn.building.hp <= 0) {
        buildingBurns.delete(id);
        continue;
      }
      burn.beat += 1;
      if (burn.beat < TICKS_PER_SECOND) continue;
      burn.beat -= TICKS_PER_SECOND;
      burn.left -= 1;
      if (burn.left <= 0) buildingBurns.delete(id);
      damageBuilding(burn.building, burn.dps, burn.by, 1, true, "dot");
    }
  };

  /**
   * A frost monster's hit (`frost.ts`), beside its own abilities: a Fang's
   * bite leaves frostbite, a Teratorn's frostball chills what it hit. Every
   * other frost monster hits as itself.
   */
  const frostHit = (
    creep: Creep,
    damage: number,
    foe: Creep | null,
    building: EngineBuilding | null,
  ): void => {
    if (creep.monsterId === FANG_ID) {
      frostbite(creep, damage * frostbiteShare(creep.level), foe, building);
    }
    else if (creep.monsterId === TERATORN_ID) frostball(creep, foe, building);
  };

  /**
   * A frost Fang's frostbite (`frost.ts`): its level's share of the bite,
   * once a second for {@link FROSTBITE_SECONDS}, through armour, on a
   * monster or a building. One per target: a new bite sets the strength and
   * the seconds again on the beat it already keeps. A defender's Fang bites
   * monsters only.
   */
  const frostbite = (
    fang: Creep,
    dps: number,
    foe: Creep | null,
    building: EngineBuilding | null,
  ): void => {
    if (dps <= 0) return;
    if (foe) {
      if (foe.hp <= 0 || foe.gone) return;
      if (shrugsOff(foe, "frostbite")) return;
      if (foe.frostbiteLeft <= 0) foe.frostbiteTick = 0;
      foe.frostbiteDps = dps;
      foe.frostbiteLeft = FROSTBITE_SECONDS;
      foe.frostbiteBy = fang;
      return;
    }
    if (!building || building.hp <= 0 || fang.friendly) return;
    const bitten = buildingFrostbites.get(building.id);
    if (bitten) {
      bitten.dps = dps;
      bitten.left = FROSTBITE_SECONDS;
      bitten.by = fang;
    } else {
      const left = FROSTBITE_SECONDS;
      buildingFrostbites.set(building.id, { building, dps, left, beat: 0, by: fang });
    }
  };

  /** Frostbitten buildings, keyed by building id, in the order they were bitten. */
  const buildingFrostbites = new Map<number, BuildingBurn>();

  /** A frostbitten creep's second (see {@link frostbite}). True when it killed. */
  const tickFrostbite = (creep: Creep): boolean => {
    creep.frostbiteTick += 1;
    if (creep.frostbiteTick < TICKS_PER_SECOND) return false;
    creep.frostbiteTick -= TICKS_PER_SECOND;
    creep.frostbiteLeft -= 1;
    const dps = creep.frostbiteDps;
    const by = creep.frostbiteBy;
    if (creep.frostbiteLeft <= 0) {
      creep.frostbiteDps = 0;
      creep.frostbiteBy = null;
    }
    damageCreep(creep, dps, null, by, "dot");
    return creep.hp <= 0;
  };

  /** Every frostbitten building's second (see {@link frostbite}). */
  const tickBuildingFrostbites = (): void => {
    if (buildingFrostbites.size === 0) return;
    for (const [id, bite] of buildingFrostbites) {
      if (bite.building.hp <= 0) {
        buildingFrostbites.delete(id);
        continue;
      }
      bite.beat += 1;
      if (bite.beat < TICKS_PER_SECOND) continue;
      bite.beat -= TICKS_PER_SECOND;
      bite.left -= 1;
      if (bite.left <= 0) buildingFrostbites.delete(id);
      damageBuilding(bite.building, bite.dps, bite.by, 1, true, "dot");
    }
  };

  /**
   * A frost Teratorn's frostball (`frost.ts`): it bursts where it lands, and
   * for {@link FROSTBALL_TICKS} every tower within {@link FROSTBALL_RADIUS}
   * of the building it hit acts, or the monster it hit moves and swings, its
   * level's share slower. A fireball's bounces are not chilled.
   */
  const frostball = (
    teratorn: Creep,
    foe: Creep | null,
    building: EngineBuilding | null,
  ): void => {
    const percent = frostballSlow(teratorn.level);
    if (percent <= 0) return;
    if (foe) {
      chillCreep(foe, percent, FROSTBALL_TICKS);
      return;
    }
    if (!building || teratorn.friendly) return;
    const at = towerScanPoint(building);
    chillTowersNear(at.x, at.y, FROSTBALL_RADIUS, percent, FROSTBALL_TICKS);
  };

  /** Chills every standing tower whose scan point is within `radius` of a yard point. */
  const chillTowersNear = (
    x: number,
    y: number,
    radius: number,
    percent: number,
    ticksLong: number,
  ): void => {
    const reach = radius * radius;
    for (const tower of towers) {
      if (tower.building.hp <= 0) continue;
      const at = towerScanPoint(tower.building);
      const dx = at.x - x;
      const dy = at.y - y;
      if (dx * dx + dy * dy > reach) continue;
      chillTower(tower, percent, ticksLong);
    }
  };

  /**
   * A timed frost chill on a tower (`frost.ts`), apart from Krampus's aura:
   * the stronger chill holds, to the later of the two ends, and a weaker one
   * is dropped while the stronger lasts (`mergeChill`, B10-26). Never more
   * than one.
   */
  const chillTower = (tower: Tower, percent: number, ticksLong: number): void => {
    if (tower.building.hp <= 0) return;
    const held = { percent: tower.frostChill, until: tower.frostUntil };
    const chill = mergeChill(held, { percent, until: tick + ticksLong }, tick);
    tower.frostChill = chill.percent;
    tower.frostUntil = chill.until;
  };

  /** The same on a creep, as a speed and swing-rate multiplier. */
  const chillCreep = (creep: Creep, percent: number, ticksLong: number): void => {
    if (creep.hp <= 0 || creep.gone) return;
    if (shrugsOff(creep, "chill")) return;
    // The multiplier back to its whole percent (every chill is a whole percent).
    const held = { percent: Math.round((1 - creep.frostSlow) * 100), until: creep.frostSlowUntil };
    const chill = mergeChill(held, { percent, until: tick + ticksLong }, tick);
    if (chill === held) return;
    creep.frostSlow = (100 - chill.percent) / 100;
    creep.frostSlowUntil = chill.until;
  };

  /** A creep's frost multiplier on speed and swings: Krampus's or a frostball's, the stronger. */
  const chillOf = (creep: Creep): number =>
    creep.frostSlowUntil > tick ? Math.min(creep.chill, creep.frostSlow) : creep.chill;

  /**
   * The Brimstone rune aura an attacker stands in (beta 12): the speed
   * multiplier of the strongest standing runed building whose aura reaches
   * it, 1 when none does. A defender is never slowed by its own yard.
   */
  const runeSpeedOf = (creep: Creep): number => {
    if (creep.friendly) return 1;
    for (const aura of runeAuras) {
      if (aura.building.hp <= 0) continue;
      const dx = creep.x - aura.x;
      const dy = creep.y - aura.y;
      if (dx * dx + dy * dy <= aura.reach) return aura.speed;
    }
    return 1;
  };

  /** Frost areas still on the ground, for drawing ({@link Battle.frostAreas}). */
  const frostAreaList: FrostArea[] = [];

  /**
   * A frost Eye-ra's burst (`frost.ts`): every standing tower whose scan
   * point is inside its level's radius acts its level's share slower until
   * the area melts. Towers never move, so the area is applied once.
   * Attacking only: the yard's towers are the defenders'.
   */
  const frostArea = (eyeRa: Creep, originX: number, originY: number): void => {
    if (eyeRa.friendly) return;
    const radius = frostAreaRadius(eyeRa.level);
    const ticksLong = frostAreaTicks(eyeRa.level);
    chillTowersNear(originX, originY, radius, frostAreaSlow(eyeRa.level), ticksLong);
    frostAreaList.push({ ix: originX, iy: originY, radius, from: tick, until: tick + ticksLong });
  };

  /**
   * A ranked Valgos's blow on a wall (Lab "Wall Crusher", beta 9): the same
   * blow on its rank's count more walls, the nearest standing ones within
   * {@link VALGOS_WALL_RADIUS} of the wall struck. Attacking only.
   */
  const crushWalls = (valgos: Creep, damage: number, wall: EngineBuilding): void => {
    if (valgos.friendly || wall.kind !== "wall") return;
    const reach = VALGOS_WALL_RADIUS * VALGOS_WALL_RADIUS;
    const near: { building: EngineBuilding; squared: number }[] = [];
    for (const building of yard.buildings) {
      if (building === wall || building.kind !== "wall" || building.hp <= 0) continue;
      const squared = Math.trunc(distanceSquared(wall.cx, wall.cy, building.cx, building.cy));
      if (squared < reach) near.push({ building, squared });
    }
    near.sort((one, other) => one.squared - other.squared || one.building.id - other.building.id);
    for (const { building } of near.slice(0, valgosExtraWalls(valgos.rank))) {
      damageBuilding(building, damage, valgos, lootOf(valgos), true);
    }
  };

  /**
   * A ranked Grokus's shockwave (Lab "Shockwave", beta 9): its rank's share
   * of the blow, in full, on every other standing building within its rank's
   * reach of it. Buildings only, attacking only (owner: "Grokus AOE hits
   * nearby BUILDINGS").
   */
  const shockwave = (
    grokus: Creep,
    damage: number,
    foe: Creep | null,
    building: EngineBuilding | null,
  ): void => {
    if (grokus.friendly) return;
    const radius = grokusRadius(grokus.rank);
    const targets = splashTargets(grokus, radius, foe, building).filter(
      (target) => target.building !== null,
    );
    dealSplash(grokus, damage * grokusSplashShare(grokus.rank), radius, radius, targets);
    noteSplash(grokus, radius, targets.length);
  };

  /**
   * What a splash can reach (`Targeting.getTargetsInRange`, `getBuildingsInRange`):
   * a building that stands and is a target at all.
   */
  const splashable = (building: EngineBuilding): boolean =>
    building.hp > 0 &&
    building.kind !== "decoration" &&
    building.kind !== "immovable" &&
    building.kind !== "enemy" &&
    building.kind !== "trap" &&
    !UNTARGETABLE_TYPES.includes(building.type);

  /** A splash's target: a creep or a building, with its distance from the splash. */
  interface SplashTarget {
    readonly creep: Creep | null;
    readonly building: EngineBuilding | null;
    readonly dist: number;
  }

  /**
   * `AOEDamage.getAllTargets` (`AOEDamage.as:34-57`): every ground creep of
   * the other side and, for an attacker, every building, within `radius` of
   * the striker (a building in screen pixels to its drawn top corner, as
   * `getBuildingsInRange` measures, `Targeting.as:151-173`, and its falloff
   * from that distance; until beta 9 it was yard units, which reached 141 px
   * across the screen but 71 up and down it), nearest first (`sortOn dist`;
   * a tie goes creeps before buildings, then by id, which Flash leaves to the
   * sort). A defender's
   * monsters never splash buildings (`:36-39`), and nor does a splash that
   * leaves them out with `buildings` false. `skipCreep` and `skipBuilding` are
   * the initial target when it is left out.
   */
  const splashTargets = (
    striker: Creep,
    radius: number,
    skipCreep: Creep | null,
    skipBuilding: EngineBuilding | null,
    buildings = true,
  ): SplashTarget[] => {
    const found: SplashTarget[] = [];
    const side = striker.friendly ? TARGETS_ATTACKERS : TARGETS_DEFENDERS;
    for (const hit of index.inRange(radius, striker.x, striker.y, side | TARGETS_GROUND)) {
      if (hit.creep.id === striker.id || hit.creep === skipCreep || hit.creep.gone) continue;
      found.push({ creep: hit.creep, building: null, dist: hit.dist });
    }
    if (!striker.friendly && buildings) {
      for (const building of yard.buildings) {
        if (building === skipBuilding || !splashable(building)) continue;
        const dist = screenPxBlastDistance(striker.ix, striker.iy, building, radius);
        if (dist !== undefined) found.push({ creep: null, building, dist });
      }
    }
    return found.sort((one, other) => {
      if (one.dist !== other.dist) return one.dist - other.dist;
      if (!!one.creep !== !!other.creep) return one.creep ? -1 : 1;
      const oneId = one.creep?.id ?? one.building?.id ?? 0;
      return oneId - (other.creep?.id ?? other.building?.id ?? 0);
    });
  };

  /**
   * `Targeting.DealLinearAEDamage` over `targets` (`Targeting.as:340-389`):
   * what `linearAreaDamage` gives at each one's distance. A building takes it
   * as from a `DummyTarget`, so it loots at 1 (as the quake does).
   */
  const dealSplash = (
    striker: Creep,
    damage: number,
    radius: number,
    inner: number,
    targets: readonly SplashTarget[],
  ): void => {
    for (const { creep, building, dist } of targets) {
      const dealt = linearAreaDamage(damage, radius, inner, dist);
      if (dealt === undefined) continue;
      if (building) damageBuilding(building, dealt, striker, 1);
      else if (creep && !creep.gone) damageCreep(creep, dealt, null, striker);
    }
  };

  /** Which target a splash last went off for, as Wormzer's `m_lastTarget` compares them. */
  const splashKey = (foe: Creep | null, building: EngineBuilding | null): number =>
    building ? building.id : -2 - (foe?.id ?? 0);

  /**
   * `CreepBase.attacked` (`CreepBase.as:750-760`): the hit's own abilities,
   * handed the target and the damage it was dealt. A ranked Fink splashes
   * `rank` more targets (`Fink.as:10`, `AOEDamageOnAttack`: radius 60, full
   * damage inside it, the target left out); a ranked Wormzer splashes
   * everything within 100 for the swing times its rank, the target included,
   * once per target in a row (`Wormzer.as:14`, `AOEDamageOnAttackOncePerTarget`).
   */
  const onAttack = (
    creep: Creep,
    damage: number,
    foe: Creep | null,
    building: EngineBuilding | null,
  ): void => {
    if (creep.monsterId === FINK_ID) {
      const targets = splashTargets(creep, FINK_RADIUS, foe, building);
      targets.length = Math.min(targets.length, finkExtraTargets(creep.rank));
      dealSplash(creep, damage, FINK_RADIUS, FINK_RADIUS, targets);
      noteSplash(creep, FINK_RADIUS, targets.length);
    } else if (creep.monsterId === WORMZER_ID) {
      const key = splashKey(foe, building);
      if (key === creep.lastSplash) return;
      creep.lastSplash = key;
      const targets = splashTargets(creep, WORMZER_RADIUS, null, null);
      dealSplash(creep, damage * wormzerMultiplier(creep.rank), WORMZER_RADIUS, 0, targets);
      noteSplash(creep, WORMZER_RADIUS, targets.length);
    } else if (creep.monsterId === BANDITO_ID) {
      // The whirlwind: the other side's ground monsters within 60, the target left
      // out, no cap, full damage (`Bandito.as:15`, `BanditoAOEDamageSpin`:
      // `includeInitialTarget` false). No building, the owner's choice (2026-10-20).
      const targets = splashTargets(creep, BANDITO_RADIUS, foe, null, false);
      dealSplash(creep, damage, BANDITO_RADIUS, BANDITO_RADIUS, targets);
      noteSplash(creep, BANDITO_RADIUS, targets.length);
    } else if (creep.monsterId === FANG_ID) {
      if (foe) poison(foe, creep);
    } else if (creep.monsterId === TERATORN_ID) {
      if (building) bounceFireball(creep, building, damage);
    } else if (creep.monsterId === VALGOS_ID) {
      if (building) crushWalls(creep, damage, building);
    } else if (creep.monsterId === GROKUS_ID) {
      shockwave(creep, damage, foe, building);
    } else if (creep.monsterId === SABNOX_ID) {
      ignite(creep, damage, foe, building);
    }
  };

  /** The renderer's note of a splash (issue #352); not simulation state. */
  const noteSplash = (creep: Creep, radius: number, hits: number): void => {
    visual.push({
      kind: "splash",
      tick,
      creepId: creep.id,
      moveId: creep.monsterId,
      ix: creep.ix,
      iy: creep.iy,
      radius,
      hits,
    });
  };

  /**
   * King Wormzer's splash ({@link KING_WORMZER_ID}), a Lab rank's gift since
   * beta 9 (Lab "Quake Splash"): the buildings within its rank's reach, 60,
   * 80, 100, the swing times x1, x2, x4, once per target in a row. Rank 0
   * splashes nothing; rank 3 is the x4 within 100 every King Wormzer had
   * before beta 9. No monster is hurt, and a defender's splash finds no
   * building.
   */
  const kingWormzerSplash = (
    creep: Creep,
    damage: number,
    foe: Creep | null,
    building: EngineBuilding | null,
  ): void => {
    if (creep.rank <= 0) return;
    const key = splashKey(foe, building);
    if (key === creep.lastSplash) return;
    creep.lastSplash = key;
    const radius = kingWormzerRadius(creep.rank);
    const targets = splashTargets(creep, radius, null, null).filter(
      (target) => target.building !== null,
    );
    dealSplash(creep, damage * kingWormzerMultiplier(creep.rank), radius, 0, targets);
    noteSplash(creep, radius, targets.length);
  };

  /**
   * Gobbard's magma splash ({@link GOBBARD_ID}, beta 12): where the blob lands,
   * the aim point on the target's footprint, every other standing building
   * within {@link GOBBARD_SPLASH_RADIUS} screen px (to its drawn top corner, as
   * `splashTargets` measures) takes {@link GOBBARD_SPLASH_SHARE} of the blob,
   * in full inside {@link GOBBARD_SPLASH_INNER}, then falling to a fifth at
   * the edge. Buildings only; a defender's blob splashes none.
   */
  const gobbardSplash = (
    creep: Creep,
    blow: number,
    at: { readonly x: number; readonly y: number },
    target: EngineBuilding,
  ): void => {
    if (creep.friendly) return;
    const found: SplashTarget[] = [];
    for (const building of yard.buildings) {
      if (building === target || !splashable(building)) continue;
      const dist = screenPxBlastDistance(at.x, at.y, building, GOBBARD_SPLASH_RADIUS);
      if (dist !== undefined) found.push({ creep: null, building, dist });
    }
    found.sort((one, other) => one.dist - other.dist || one.building!.id - other.building!.id);
    const share = blow * GOBBARD_SPLASH_SHARE;
    dealSplash(creep, share, GOBBARD_SPLASH_RADIUS, GOBBARD_SPLASH_INNER, found);
    visual.push({
      kind: "splash",
      tick,
      creepId: creep.id,
      moveId: creep.monsterId,
      ix: at.x,
      iy: at.y,
      radius: GOBBARD_SPLASH_RADIUS,
      hits: found.length,
    });
  };

  /**
   * `PoisonOnAttack.onAttack` (`PoisonOnAttack.as:12`, `DOTEffect.as`): a bite
   * on a creep leaves one venom on it, and each further bite adds a stack. The
   * venom's strength is the first Fang's damage times its rank's share, and it
   * never runs out. A building takes none (`param1 is MonsterBase`).
   */
  const poison = (foe: Creep, fang: Creep): void => {
    if (foe.hp <= 0 || foe.gone) return;
    if (foe.venomStacks === 0) {
      foe.venomDps = fang.damage * venomShare(fang.rank);
      foe.venomTick = 0;
      foe.venomBy = fang;
    }
    foe.venomStacks += 1;
  };

  /**
   * The venom's bite, ahead of its creep acting like the flame's: every
   * {@link VENOM_INTERVAL_SECONDS} it takes stacks times the stack's damage,
   * through the creep's armour, from no one. True when it killed.
   */
  const tickVenom = (creep: Creep): boolean => {
    creep.venomTick += 1;
    if (creep.venomTick < ticks(VENOM_INTERVAL_SECONDS)) return false;
    creep.venomTick = 0;
    damageCreep(creep, creep.venomStacks * creep.venomDps, null, creep.venomBy, "dot");
    return creep.hp <= 0;
  };

  /**
   * `FIREBALL.FindGlaiveTarget` (`FIREBALL.as:269-340`): after the fireball
   * lands, a ranked Teratorn's jumps on `rank` times, each to the nearest
   * other building within 100 screen px of the last (not a wall, mushroom,
   * decoration, immovable, enemy, trap or jarred tower), or, when none is, to
   * the nearest standing wall that close; it skips back to the one before only
   * when another stands. Each jump is half the last, and loots as a
   * `DummyTarget` does (1).
   */
  const bounceFireball = (creep: Creep, first: EngineBuilding, damage: number): void => {
    let from = first;
    let previous: EngineBuilding | null = null;
    let dealt = damage;
    for (let jump = 0; jump < bounceCount(creep.rank); jump += 1) {
      dealt *= 0.5;
      const originX = from.sx;
      const originY = from.sy + from.middle;
      const near: { building: EngineBuilding; dist: number }[] = [];
      const gather = (allowed: (building: EngineBuilding) => boolean): void => {
        for (const building of yard.buildings) {
          if (building === from || !allowed(building)) continue;
          const dist = Math.trunc(
            Math.sqrt(
              distanceSquared(originX, originY, building.sx, building.sy + building.middle),
            ),
          );
          if (dist <= BOUNCE_RADIUS) near.push({ building, dist });
        }
      };
      gather(glaiveable);
      // With no building that close it jumps to a standing wall (`FIREBALL.as:294-307`).
      if (near.length === 0) gather((building) => building.kind === "wall" && building.hp > 0);
      near.sort((one, other) => one.dist - other.dist || one.building.id - other.building.id);
      if (near[0]?.building === previous) near.shift();
      const next = near[0]?.building;
      if (!next) return;
      const amount = damageBuilding(next, dealt, creep, 1);
      visual.push({
        kind: "bounce",
        tick,
        creepId: creep.id,
        fromBuildingId: from.id,
        toBuildingId: next.id,
        fromIx: from.x,
        fromIy: from.y,
        toIx: next.x,
        toIy: next.y,
        amount,
      });
      previous = from;
      from = next;
    }
  };

  /** A building a fireball may jump to (`FIREBALL.as:279`). */
  const glaiveable = (building: EngineBuilding): boolean =>
    building.hp > 0 &&
    building.kind !== "wall" &&
    building.kind !== "mushroom" &&
    building.kind !== "decoration" &&
    building.kind !== "immovable" &&
    building.kind !== "enemy" &&
    building.kind !== "trap" &&
    !(building.kind === "tower" && building.jarred) &&
    !UNTARGETABLE_TYPES.includes(building.type);

  /** A foe a defender can no longer see: a cloaked Brain, or a Bolt mid-blink (issue #352). */
  const unseen = (foe: Creep): boolean => foe.invisible || foe.blinkHops > 0;

  /**
   * `AOEDamageOnDeath` (`ProjectX.as:14`, `AOEDamageOnDeath.as:12-15`): a ranked
   * Project X's last act is a blast of 60 round it, for its damage times the
   * rank, on everything of the other side on the ground and, if it is an
   * attacker, every building.
   */
  const projectXBlast = (creep: Creep): void => {
    const targets = splashTargets(creep, PROJECT_X_RADIUS, null, null);
    dealSplash(creep, creep.damage * projectXMultiplier(creep.rank), PROJECT_X_RADIUS, 0, targets);
    noteSplash(creep, PROJECT_X_RADIUS, targets.length);
  };

  /**
   * A ranked Eye-ra's airburst (`CreepBase.airburst`, `:1735-1790`). Its swing
   * is worth the rank's percentage more (120, 130, 140: the Lab screen's); the
   * building it aims at takes all of it, every other building within 60 of it
   * takes a share falling to nothing at the edge, and the enemy creeps within
   * 90 do alike, both radii stretched by the same percentage. Flash's creep
   * loop reads a stale point and reaches almost no one; here it reaches
   * whoever stands in the circle, which is what the code means.
   */
  const airburst = (creep: Creep, originX: number, originY: number): void => {
    const boosted = (creep.damage * airburstPercent(creep.rank)) / 100;
    const aim = creep.targetBuilding >= 0 ? buildingOf(creep.targetBuilding) : null;
    const struck: BlastHit[] = [];
    if (aim && aim.hp > 0) struck.push([aim, damageBuilding(aim, boosted, creep)]);
    const buildingRadius = airburstRadius(AIRBURST_BUILDING_RADIUS, creep.rank);
    const buildingReach = buildingRadius * buildingRadius;
    for (const building of yard.buildings) {
      if (building === aim || building.hp <= 0) continue;
      if (building.kind === "decoration" || building.kind === "enemy") continue;
      if (building.kind === "trap") continue;
      const squared = yardToAnchorSquared(originX, originY, building);
      if (squared >= buildingReach) continue;
      const share = (boosted * (buildingReach - squared)) / buildingReach;
      struck.push([building, damageBuilding(building, Math.trunc(share), creep)]);
    }
    noteBlast(creep, originX, originY, buildingRadius, struck);
    const creepRadius = airburstRadius(AIRBURST_CREEP_RADIUS, creep.rank);
    const creepCircle = creepRadius * creepRadius;
    const foe = creep.targetCreep >= 0 ? byCreepId.get(creep.targetCreep) : undefined;
    for (const other of creeps) {
      if (!other.friendly || other.gone || other.hp <= 0) continue;
      const squared = screenPxCreepsSquared(creep, other);
      if (squared >= creepCircle) continue;
      const share = (boosted * (creepCircle - squared)) / creepCircle;
      damageCreep(other, other === foe ? boosted : Math.trunc(share), null, creep);
    }
  };

  /**
   * What an Eye-ra's blast shows: a hit on every building it reached, for the
   * flash and the red number, then a ring the blast's size. Drawing only. A
   * blast with no wall in it used to leave nothing on screen but the creep's
   * splat, so the Eye-ra seemed to vanish (fix/eyera-nowalls).
   */
  const noteBlast = (
    creep: Creep,
    originX: number,
    originY: number,
    radius: number,
    struck: readonly BlastHit[],
    creepsHurt = 0,
  ): void => {
    for (const [building, amount] of struck) {
      visual.push({
        kind: "hit",
        tick,
        creepId: creep.id,
        buildingId: building.id,
        creepTargetId: -1,
        ix: creep.ix,
        iy: creep.iy,
        targetIx: building.x,
        targetIy: building.y,
        ranged: false,
        flying: creep.flying,
        amount,
      });
    }
    // The blast is a circle in cartesian; on screen it is twice as wide as it
    // is tall, with a half-width of the radius times root two.
    visual.push({
      kind: "splash",
      tick,
      creepId: creep.id,
      moveId: creep.monsterId,
      ix: originX,
      iy: originY,
      radius: Math.round(radius * Math.SQRT2),
      hits: struck.length + creepsHurt,
    });
  };

  /** Eye-ra's blast: radius 60 in cartesian, linear in the squared distance. */
  const explodeCreep = (creep: Creep): void => {
    const originX = creep.x - 5;
    const originY = creep.y - 5;
    if (creep.rank > 0 && creep.monsterId === EYE_RA_ID) {
      airburst(creep, originX, originY);
      if (creep.frost) frostArea(creep, originX, originY);
      creep.hp = 0;
      creep.gone = true;
      countLost(creep);
      recordDeath(creep);
      onDeath(creep);
      return;
    }
    // The building it walked to takes the whole blast, as a ranked airburst's
    // does. Flash's own test, below, measures to the building's anchor corner,
    // so an Eye-ra that came at any other side blew up and hurt nothing: about
    // two blasts in five on a yard with no walls (fix/eyera-nowalls).
    const aim = creep.targetBuilding >= 0 ? buildingOf(creep.targetBuilding) : null;
    const struck: BlastHit[] = [];
    if (aim && aim.hp > 0) struck.push([aim, damageBuilding(aim, creep.damage, creep)]);
    for (const building of yard.buildings) {
      if (building === aim) continue;
      if (building.hp <= 0 || building.kind === "decoration" || building.kind === "enemy") continue;
      // `tmpPointB.add(tmpPointC)` at `CreepBase.as:797` discards its result, so
      // the `_middle` offset the client meant to apply never reaches the test.
      const squared = yardToAnchorSquared(originX, originY, building);
      if (squared >= 3600) continue;
      const dealt = damageBuilding(
        building,
        Math.round(creep.damage * ((3600 - squared) / 3600)),
        creep,
      );
      struck.push([building, dealt]);
    }
    const hurt = blastDefenders(creep);
    if (creep.frost) frostArea(creep, originX, originY);
    noteBlast(creep, originX, originY, 60, struck, hurt);
    creep.hp = 0;
    creep.gone = true;
    countLost(creep);
    recordDeath(creep);
    onDeath(creep);
  };

  /**
   * The rest of an attacking Eye-ra's blast (`CreepBase.as:804-827`): it hurts
   * monsters too. The defender it is on, if any, takes the whole blow within
   * {@link EYE_RA_FOE_SQUARED}; every other defending monster on the ground within
   * {@link EYE_RA_DEFENDER_RADIUS} a share falling to nothing at the edge; and
   * the yard's champion (not Krallen, `CHAMPIONCAGE.isBasicGuardian`) within
   * {@link EYE_RA_GUARDIAN_RADIUS} alike, flying or not. All measured on
   * screen, as `_tmpPoint` is. Returns how many it hurt.
   */
  const blastDefenders = (creep: Creep): number => {
    let hurt = 0;
    const foe = creep.targetCreep >= 0 ? byCreepId.get(creep.targetCreep) : undefined;
    if (foe && foe.friendly && foe.hp > 0 && !foe.gone) {
      const squared = screenPxCreepsSquared(creep, foe);
      const hit = squared < EYE_RA_FOE_SQUARED && damageCreep(foe, creep.damage, null, creep) > 0;
      if (hit) hurt += 1;
    }
    const monsterReach = EYE_RA_DEFENDER_RADIUS * EYE_RA_DEFENDER_RADIUS;
    const guardianReach = EYE_RA_GUARDIAN_RADIUS * EYE_RA_GUARDIAN_RADIUS;
    for (const other of creeps) {
      if (!other.friendly || other.gone || other.hp <= 0) continue;
      const squared = screenPxCreepsSquared(creep, other);
      let dealt = 0;
      if (other.champion) {
        if (other.monsterId === KRALLEN_ID || squared >= guardianReach) continue;
        dealt = Math.trunc((creep.damage * (guardianReach - squared)) / guardianReach);
      } else {
        if (other === foe || other.flying || squared >= monsterReach) continue;
        if (other.behaviour !== "defend" && other.behaviour !== "bunker") continue;
        dealt = Math.trunc((creep.damage * (monsterReach - squared)) / monsterReach);
      }
      if (dealt > 0 && damageCreep(other, dealt, null, creep) > 0) hurt += 1;
    }
    return hurt;
  };

  /**
   * A defending Eye-ra at the attacker it chased (`CreepBase.as:1122-1163`):
   * it blows up there and is used up, not sent back into its bunker. A ranked
   * one airbursts ({@link defenderAirburst}); a plain one deals
   * `DealLinearAEDamage` within {@link EYE_RA_DEFENDER_RADIUS} to every
   * attacker on the ground, cloaked or under ground too.
   */
  const defenderExplode = (creep: Creep): void => {
    if (creep.rank > 0 && creep.monsterId === EYE_RA_ID) defenderAirburst(creep);
    else defenderBlast(creep);
    creep.hp = 0;
    creep.gone = true;
    recordDeath(creep);
    onDeath(creep);
  };

  /** A defending Eye-ra's plain blast, shown as an attacker's is. */
  const defenderBlast = (creep: Creep): void => {
    const flags = TARGETS_ATTACKERS | TARGETS_GROUND | TARGETS_INVISIBLE;
    let hurt = 0;
    for (const hit of index.inRange(EYE_RA_DEFENDER_RADIUS, creep.x, creep.y, flags, creep.id)) {
      if (hit.creep.gone || hit.creep.hp <= 0) continue;
      const dealt = linearAreaDamage(creep.damage, EYE_RA_DEFENDER_RADIUS, 0, hit.dist);
      if (dealt === undefined) continue;
      if (damageCreep(hit.creep, dealt, null, creep) > 0) hurt += 1;
    }
    noteBlast(creep, creep.ix, creep.iy, EYE_RA_DEFENDER_RADIUS, [], hurt);
  };

  /**
   * A ranked defending Eye-ra's airburst (`CreepBase.airburst`, `:1803-1840`):
   * every attacker on the ground within 90 stretched by the rank's multiplier
   * takes the swing times that multiplier, the nearest all of it and the rest
   * a share falling to nothing at the edge; then every flyer within 90 takes
   * the same at a tenth more per rank (0.2, 0.3, 0.4). Flash's own order of
   * "first" is its grid's; here it is the nearest. Monster Overdrive is
   * already in `damage` ({@link boostDamage}), so it is not applied again.
   */
  const defenderAirburst = (creep: Creep): void => {
    const multiplier = airburstPercent(creep.rank) / 100;
    const groundRadius = airburstRadius(AIRBURST_CREEP_RADIUS, creep.rank);
    let hurt = 0;
    const burst = (radius: number, flags: number, share: number): void => {
      const hits = index.inRange(radius, creep.x, creep.y, flags, creep.id);
      hits.forEach((hit, order) => {
        if (hit.creep.gone || hit.creep.hp <= 0) return;
        const part = order === 0 ? share : (share * (radius - hit.dist)) / radius;
        if (damageCreep(hit.creep, creep.damage * part * multiplier, null, creep) > 0) hurt += 1;
      });
    };
    burst(groundRadius, TARGETS_ATTACKERS | TARGETS_GROUND | TARGETS_INVISIBLE, 1);
    burst(AIRBURST_CREEP_RADIUS, TARGETS_ATTACKERS | TARGETS_FLYING, 0.1 * creep.rank + 0.1);
    noteBlast(creep, creep.ix, creep.iy, groundRadius, [], hurt);
  };

  /**
   * A defending Eye-ra killed blows up where it falls (`tickBDefend`,
   * `CreepBase.as:995-1044`): the plain blast, at once rather than on its
   * next tick. A bunker's Eye-ra on an Inferno yard or outpost does not:
   * Flash pens it first (`:1004-1010`); the Descent is neither.
   */
  const deathBlast = (creep: Creep): void => {
    if (creep.homeBunker >= 0 && yard.kind === "inferno" && options.descentYard === undefined) {
      return;
    }
    defenderBlast(creep);
  };

  const moveCreep = (creep: Creep): void => {
    let speed = creep.baseSpeed;
    // Enraged: `MultiplicationPropertyModifier` on its speed (`Enrage.as:22`, issue #222).
    if (creep.enrage !== 1) speed *= creep.enrage;
    // A putty bomb's boost, on top of Fomor's (`ResourceBomb.as:170-185`).
    if (creep.puttySpeed !== 1) speed *= creep.puttySpeed;
    // Krampus's frost aura (beta 10), or a frostball's chill; a Brimstone
    // rune's aura (beta 12) instead when it is the bigger slow, never both.
    let chill = chillOf(creep);
    if (runeAuras.length > 0) chill = Math.min(chill, runeSpeedOf(creep));
    if (chill !== 1) speed *= chill;
    // The Monster Speed Buff (`HyperSpeed.k_moveSpeedModifier`).
    if (boosted(creep, "monsterSpeed")) speed *= MONSTER_SPEED_BUFF;
    // A ranked Spurtz's fury (Lab "Fury", beta 9).
    const fury = furyOf(creep);
    if (fury !== 1) speed *= fury;
    const factor = BEHAVIOUR_SPEED[creep.behaviour];
    if (factor !== undefined) speed *= factor;
    // Mid-hop, Malphus goes three times as fast on the way up and twice on
    // the way down (`CreepBase.as:1471-1478`).
    if (creep.hopStart >= 0) {
      const into = tick - creep.hopStart;
      if (into >= HOP_TICKS) creep.hopStart = -1;
      else speed *= into < HOP_UP_TICKS ? HOP_UP_SPEED : HOP_DOWN_SPEED;
    }
    // In a Root Tower's roots it gets nowhere, but it still finds that it
    // has arrived where it already stands, and so swings (`brukkarg.ts`).
    if (rooted(creep)) speed = 0;
    if (creep.attacking) return;
    if (creep.waypointIndex >= creep.waypoints.length) return;

    let waypoint = creep.waypoints[creep.waypointIndex] as Cart;
    // `move()` drains waypoints within 10 screen px (`CreepBase.as:1494-1503`).
    while (screenDistanceSquared(creep.ix, creep.iy, waypoint.x, waypoint.y) <= 100) {
      // Turning early cuts the corner. A creep on foot no longer cuts one
      // through a standing wall (owner, 9 Dec 2026,
      // `BattleOptions.footprintCells`): it walks on to the waypoint itself
      // first, then turns.
      const next = creep.waypoints[creep.waypointIndex + 1];
      if (
        footprintCellsRules &&
        next &&
        !creep.ignoreWalls &&
        (creep.ix !== waypoint.x || creep.iy !== waypoint.y) &&
        grid.crossesWall(creep.ix, creep.iy, next.x, next.y)
      ) {
        stepCreepUpTo(creep, waypoint.x, waypoint.y, speed);
        return;
      }
      creep.waypointIndex += 1;
      if (creep.waypointIndex >= creep.waypoints.length) {
        // The route ran out: a melee creep is where it was going.
        creep.atTarget = true;
        return;
      }
      waypoint = creep.waypoints[creep.waypointIndex] as Cart;
      if (speed > 0 && creep.hopStart < 0 && hopsOver(creep, waypoint)) creep.hopStart = tick;
    }

    // Flash walks `_tmpPoint` `speed` screen px towards the waypoint
    // (`CreepBase.as:1679-1680`), so a creep covers the same ground on screen
    // whichever way it heads. The step is taken on screen, then turned back
    // into yard units: screen (a, d) is yard (a / 2 + d, d - a / 2).
    stepCreep(creep, waypoint.x, waypoint.y, speed);
  };

  /**
   * Whether a jumper's next waypoint sets off a hop (`CreepBase.as:1505-1526`):
   * it lies on a standing wall. `PATHING.GetBuildingFromISO` reads the grid's
   * registered building, and only a wall registers (`BWALL.as:11-13`), so
   * Malphus hops over walls and walks through every other building.
   */
  const hopsOver = (creep: Creep, waypoint: Cart): boolean => {
    if (!creep.ignoreWalls || creep.burrows || creep.champion) return false;
    const id = grid.wallAt(cellOf(Math.trunc(waypoint.x), Math.trunc(waypoint.y)));
    const wall = id >= 0 ? buildingOf(id) : null;
    return !!wall && wall.hp > 0;
  };

  /**
   * {@link stepCreep}, landing on the point when it is nearer than a step,
   * for a creep that must stand on its waypoint before it turns.
   */
  const stepCreepUpTo = (creep: Creep, toX: number, toY: number, speed: number): void => {
    if (screenDistanceSquared(creep.ix, creep.iy, toX, toY) <= speed * speed) {
      creep.ix = toX;
      creep.iy = toY;
      const cart = rangePointOf(creep.ix, creep.iy);
      creep.x = cart.x;
      creep.y = cart.y;
      return;
    }
    stepCreep(creep, toX, toY, speed);
  };

  /** `speed` screen px towards a yard point, as {@link moveCreep} takes them. */
  const stepCreep = (creep: Creep, toX: number, toY: number, speed: number): void => {
    const deltaX = toX - creep.ix;
    const deltaY = toY - creep.iy;
    const across = deltaX - deltaY;
    const down = (deltaX + deltaY) * 0.5;
    const length = Math.sqrt(across * across + down * down);
    if (length > 0) {
      const stepAcross = (across / length) * speed;
      const stepDown = (down / length) * speed;
      creep.ix += stepAcross * 0.5 + stepDown;
      creep.iy += stepDown - stepAcross * 0.5;
      const cart = rangePointOf(creep.ix, creep.iy);
      creep.x = cart.x;
      creep.y = cart.y;
    }
  };

  /**
   * A bunker defender: it chases attackers and never touches a building.
   *
   * `k_sBHVR_DEFEND` keeps a creep on the nearest enemy creep and drops it for
   * another when that one dies (`CreepBase.as:1531-1556`, `:1596-1604`). It is
   * simpler than an attacker's loop because there is no pathing and no target
   * group: a defender walks straight at whoever it is on.
   */
  const tickDefender = (creep: Creep): void => {
    // A defender with a home chases nothing outside its leash (issue #195).
    const home = creep.home;
    const leashed = (other: Creep): boolean =>
      !home ||
      distanceSquared(home.centreX, home.centreY, other.x, other.y) < home.leash * home.leash;
    let target = creep.targetCreep >= 0 ? byCreepId.get(creep.targetCreep) : undefined;
    if (!target || target.hp <= 0 || target.gone || !leashed(target) || unseen(target)) {
      // A Balthazar passes over an Eye-ra (`CreepBase.as:667-671`).
      const found = index
        .inRange(DEFEND_SEARCH, creep.x, creep.y, creep.hitFlags)
        .find(
          (hit) =>
            leashed(hit.creep) &&
            !(creep.monsterId === BALTHAZAR_ID && hit.creep.monsterId === EYE_RA_ID),
        )?.creep;
      if (!found) {
        if (creep.blinkHops > 0) stopBlink(creep);
        creep.targetCreep = -1;
        creep.atTarget = false;
        creep.attacking = false;
        creep.homing = true;
        goHome(creep);
        return;
      }
      creep.targetCreep = found.id;
      target = found;
      if (creep.burrows) {
        const squared = screenPxCreepsSquared(creep, found);
        creep.surfaceChase = squared < DEFEND_SURFACE_SQUARED;
      }
    }
    creep.homing = false;
    fight(creep, target);
  };

  /**
   * A hatched Spurtz (issue #313): `tickBDefend` with no home
   * (`CreepBase.as:1038-1068`). It fights its foe while that one lives, looks
   * again when it dies, and while it is not swinging looks again every
   * {@link SPURTZ_RELOOK_FRAMES} of its frames. With nobody to fight it
   * stands where it is until its cannon culls it.
   */
  const tickSpurtz = (creep: Creep): void => {
    let foe = creep.targetCreep >= 0 ? byCreepId.get(creep.targetCreep) : undefined;
    if (creep.targetCreep >= 0 && (!foe || foe.hp <= 0 || foe.gone)) {
      creep.targetCreep = -1;
      creep.atTarget = false;
      creep.attacking = false;
      foe = lookForSpurtzFoe(creep);
    } else if (foe && !creep.attacking && (tick - creep.born) % SPURTZ_RELOOK_FRAMES === 0) {
      foe = lookForSpurtzFoe(creep);
    }
    if (!foe) {
      creep.attacking = false;
      return;
    }
    fight(creep, foe);
  };

  /**
   * `findDefenseTargets` for a Spurtz (`CreepBase.as:660-694`): the nearest
   * attacker it can hit within {@link SPURTZ_LOOK} that is not retreating,
   * else the foe it has while that one lives, else none.
   */
  const lookForSpurtzFoe = (creep: Creep): Creep | undefined => {
    const found = index
      .inRange(SPURTZ_LOOK, creep.x, creep.y, creep.hitFlags)
      .find((hit) => hit.creep.behaviour !== "retreat" && !hit.creep.gone)?.creep;
    if (found) {
      creep.targetCreep = found.id;
      return found;
    }
    const held = creep.targetCreep >= 0 ? byCreepId.get(creep.targetCreep) : undefined;
    if (held && held.hp > 0 && !held.gone && !unseen(held)) return held;
    creep.targetCreep = -1;
    return undefined;
  };

  /**
   * One tick of a fight between two creeps: a swing inside the reach, else a
   * step straight at the foe. The reach is never under 2,500 (50 px),
   * measured on screen like the range `canShootCreep` also accepts
   * (`CreepBase.as:1543`, `:723-727`): the owner's defender rule of 29 Sep
   * (fidelity note 9); Flash's `DEFENSE_RANGE_SQUARED` is 900 (`:37`).
   */
  /**
   * `canShootCreep` for an attacker turned on a defender: a monster
   * (`CreepBase.as:720-733`) or Fomor, flying or not (`Fomor.as:34-46`, the
   * only champion `ChampionBase.as:1461` asks it of), needs a clear line past
   * the walls (`PATHING.LineOfSight`) unless the two are close. Any other
   * champion strikes from its range (`:1461`). A defender never asks.
   */
  const seesFoe = (creep: Creep, foe: Creep, squared: number): boolean =>
    (creep.champion && creep.monsterId !== FOMOR_ID) ||
    squared < CLOSE_FIGHT_SQUARED ||
    grid.lineOfSight(creep.x, creep.y, foe.x, foe.y, -1);

  /**
   * `canShootBuilding` and `canHitBuilding` (`CreepBase.as:735-748`,
   * `ChampionBase.as:424-438`): the building in range and, for a creep on foot,
   * no standing wall between it and the building but the target itself
   * (`PATHING.LineOfSight`). Since patch 7.9 both are measured to the
   * footprint tile nearest the creep, in yard units ({@link reachesBuilding});
   * Flash measured to the anchor, its top corner. A flyer shoots over walls
   * (`ChampionBase.as:432-434`; a flying monster strikes from where it circles
   * in, `MonsterBase.as:1121-1158`). Short of that, a walker keeps to its route.
   */
  const canShootBuilding = (creep: Creep, building: EngineBuilding, range: number): boolean => {
    if (!reachesBuilding(creep.ix, creep.iy, building, range)) return false;
    // Gobbard lobs its blob over walls (beta 12, `GOBBARD_ID`).
    if (creep.flying || creep.monsterId === GOBBARD_ID) return true;
    // Sight runs to the middle of the building's own grid cell nearest the
    // footprint point in reach, so it ends on the building (patch 7.9).
    const sight = sightPointOf(creep.ix, creep.iy, building);
    return grid.lineOfSight(
      creep.x,
      creep.y,
      ownCellMiddle(sight.x, building.cx, building.w, footprintCellsRules),
      ownCellMiddle(sight.y, building.cy, building.h, footprintCellsRules),
      building.id,
    );
  };

  /**
   * Whether `creep` strikes `foe` from where it stands, rather than steps at it.
   * An attacking champion shoots a flyer from its flyer reach. (A defending
   * one runs `tickCageChampion`, never this, so Flash's defending Korath's
   * double, `ChampionBase.as:876`, had no path here; the owner dropped it.)
   */
  const strikesFoe = (creep: Creep, foe: Creep, squared: number): boolean => {
    const range = flyerShotReach(creep, foe) ?? creep.range;
    return (
      (squared < creepReach(range) && (creep.friendly || seesFoe(creep, foe, squared))) ||
      creep.heldBy === foe.id
    );
  };

  /**
   * Whether an attacker on foot would have to step into a standing wall to
   * reach `foe` (`BattleOptions.wallStopsChase`, owner's fix B, 6 Dec 2026):
   * the foe is out of its reach and a wall stands on the straight line to it.
   * Such a foe is not chased: the attacker keeps to its buildings.
   */
  const walledOff = (creep: Creep, foe: Creep): boolean =>
    wallStopsChaseRules &&
    !creep.friendly &&
    !creep.flying &&
    !creep.burrows &&
    !strikesFoe(creep, foe, screenPxCreepsSquared(creep, foe)) &&
    !grid.walkClear(creep.ix, creep.iy, foe.ix, foe.iy);

  const fight = (creep: Creep, foe: Creep): void => {
    const squared = screenPxCreepsSquared(creep, foe);
    creep.atTarget = strikesFoe(creep, foe, squared);
    // A defending Bolt blinks at its foe; an attacker's blink ends when it turns to fight.
    const blinks = creep.friendly && creep.rank > 0 && creep.monsterId === BOLT_ID;
    if (creep.blinkHops > 0 && (creep.atTarget || !blinks)) stopBlink(creep);
    if (creep.atTarget) {
      creep.attacking = true;
      // A defender at Flash's Krallen turns her on it (`CreepBase.as:1106-1110`).
      if (creep.friendly && !creep.explode && fightsAsFlashKrallen(foe)) foe.provokedBy = creep.id;
      if (shootsFlyer(creep, foe)) {
        // Krampus's Ice Shards and Korath's breaths, on their own timer; the hit lands later.
        if (shootsAt(creep, foe, creep)) {
          if (defended) recordHit(creep, foe.ix, foe.iy, 0);
          if (creep.friendly) pullKrallen(creep);
        }
        return;
      }
      if (creep.attackCooldown <= 0) {
        creep.attackCooldown += swingDelay(creep);
        // A defending Eye-ra's swing is its blast (`CreepBase.as:1122-1163`).
        if (creep.friendly && creep.explode) {
          defenderExplode(creep);
          return;
        }
        const dealt = strikeCreep(creep, foe, creep);
        if (defended) recordHit(creep, foe.ix, foe.iy, dealt);
        if (creep.friendly) pullKrallen(creep);
        if (creep.rank > 0) onAttack(creep, creep.damage, foe, null);
        if (creep.frost) frostHit(creep, creep.damage, foe, null);
      } else {
        creep.attackCooldown -= 1;
      }
      return;
    }
    creep.attacking = false;
    creep.waypoints = [{ x: foe.ix, y: foe.iy }];
    creep.waypointIndex = 0;
    if (blinks && tickBlink(creep)) return;
    moveCreep(creep);
  };

  /**
   * A defender with nothing to fight walks home (issue #195). A bunker's
   * monster goes back in, to be sent out again, while its bunker stands; the
   * champion, and a monster whose bunker fell, waits there. A defender with no
   * home (a Mini, a zombie) stands where it is.
   */
  const goHome = (creep: Creep): void => {
    const home = creep.home;
    if (!home) return;
    if (screenDistanceSquared(creep.ix, creep.iy, home.ix, home.iy) <= 100) {
      const bunker = creep.homeBunker >= 0 ? bunkerById.get(creep.homeBunker) : undefined;
      if (bunker && bunker.building.hp > 0) {
        bunker.pool.set(creep.monsterId, (bunker.pool.get(creep.monsterId) ?? 0) + 1);
        if (
          housedWoundsRules &&
          bunker.building.type === HOUSING_BUNKER_TYPE &&
          creep.hp < creep.maxHp
        ) {
          const hurt = bunker.wounded.get(creep.monsterId) ?? [];
          hurt.push(creep.hp);
          bunker.wounded.set(creep.monsterId, hurt);
        }
        creep.gone = true;
      }
      return;
    }
    creep.waypoints = [{ x: home.ix, y: home.iy }];
    creep.waypointIndex = 0;
    moveCreep(creep);
  };

  /**
   * A defender's blow turns Flash's Krallen on it when she stands within
   * {@link KRALLEN_AGGRO_RADIUS} of it, among the first
   * {@link KRALLEN_AGGRO_COUNT} attackers on the ground there, nearest first
   * (`CreepBase.as:1196-1203`, `ChampionBase.aggro`, `:939-950`). Only she is
   * turned so: every other attacker already turns on a defender in its
   * reach (issue #195), which takes in this one. Like a blow, it decides her
   * foe only once she has none ({@link engage}).
   */
  const pullKrallen = (defender: Creep): void => {
    if (!flashKrallenRules) return;
    const hits = index.inRange(
      KRALLEN_AGGRO_RADIUS,
      defender.x,
      defender.y,
      TARGETS_ATTACKERS | TARGETS_GROUND,
    );
    const count = Math.min(hits.length, KRALLEN_AGGRO_COUNT);
    for (let at = 0; at < count; at += 1) {
      const other = (hits[at] as CreepHit<Creep>).creep;
      if (!other.gone && fightsAsFlashKrallen(other)) other.provokedBy = defender.id;
    }
  };

  /** An attacker that can fight a defender at all (issue #195). */
  const fightsBack = (creep: Creep): boolean =>
    creep.behaviour === "attack" && !creep.explode && creep.damage > 0;

  /**
   * An attacker's fight with a defender (issue #195): the one it is on while
   * it lives, else the one that last hit it, else the nearest in its reach.
   * True when the tick went on the fight; false when there is none, and the
   * attacker goes back to the buildings.
   */
  const engage = (creep: Creep): boolean => {
    const fightable = (other: Creep | undefined): other is Creep =>
      !!other &&
      other.friendly &&
      other.hp > 0 &&
      !other.gone &&
      other.targetable &&
      canHit(creep.hitFlags, other.flags);
    // A foe past a wall and out of reach is dropped, or never taken up, so
    // the attacker keeps to its building route (owner's fix B, 6 Dec 2026).
    const usable = (other: Creep | undefined): other is Creep =>
      fightable(other) && !walledOff(creep, other);
    let foe = creep.targetCreep >= 0 ? byCreepId.get(creep.targetCreep) : undefined;
    // A defending champion that has been at it comes first ({@link holdChampion}).
    if (creep.heldBy >= 0) {
      const holder = byCreepId.get(creep.heldBy);
      if (usable(holder)) foe = holder;
      else creep.heldBy = -1;
    }
    if (!usable(foe)) {
      const by = creep.provokedBy >= 0 ? byCreepId.get(creep.provokedBy) : undefined;
      foe = usable(by) ? by : undefined;
    }
    creep.provokedBy = -1;
    // Krallen under Flash's rules turns only on a defender that reached or hit
    // her, or hit beside her ({@link pullKrallen}); one merely in her reach
    // leaves her on her building (`CreepBase.as:1106-1110`, `:1176-1203`).
    if (!usable(foe) && defendersOut > 0 && !fightsAsFlashKrallen(creep)) {
      const ground = creepReach(creep.range);
      // A flyer it shoots is picked from its flyer reach (`champions.ts` `flyerReachOf`).
      const flyerShot =
        creep.champion && hasFireball(creep.monsterId, creep.level, creep.power)
          ? creepReach(flyerReachOf(creep.level, creep.range))
          : 0;
      const reach = Math.max(ground, flyerShot);
      foe = index
        .inRange(2 * Math.sqrt(reach), creep.x, creep.y, creep.hitFlags)
        .find(({ creep: other }) => {
          const squared = screenPxCreepsSquared(creep, other);
          return (
            squared < (flyerShot > 0 && other.flying ? flyerShot : ground) && usable(other)
          );
        })
        ?.creep;
    }
    if (!usable(foe)) {
      if (creep.targetCreep >= 0) loseTarget(creep);
      return false;
    }
    if (creep.targetCreep !== foe.id) {
      loseTarget(creep);
      creep.targetCreep = foe.id;
    }
    fight(creep, foe);
    return true;
  };

  /**
   * `findHealingTargets` (`CreepBase.as:606-657`): the nearest wounded ally
   * within 600 that can be healed, else the one it is already on while that
   * one is still wounded. Meanwhile it follows the nearest ally that can be
   * healed at all (`:615-624`). With nobody wounded it waits out
   * `_healerGiveUpTimer` a look at a time and then leaves (`:642-651`). A
   * yard with nothing left standing sends it home at once (`:610-611`).
   */
  const findHealingTargets = (creep: Creep): void => {
    if (!yard.buildings.some(isAttackableBuilding)) {
      creep.behaviour = "retreat";
      return;
    }
    const hits = index.inRange(HEAL_SEARCH, creep.x, creep.y, oldStyleTargets(1), creep.id);
    const current = creep.targetCreep >= 0 ? byCreepId.get(creep.targetCreep) : undefined;
    const wounded = (other: Creep | undefined): boolean =>
      !!other && other.hp > 0 && other.hp < other.maxHp;
    if (!wounded(current)) {
      const follow = hits.find((hit) => !isAntiHeal(hit.creep.monsterId));
      if (follow) creep.targetCreep = follow.creep.id;
    }
    const pick = hits.find(
      ({ creep: other }) =>
        other.behaviour !== "retreat" && !isAntiHeal(other.monsterId) && other.hp < other.maxHp,
    );
    if (pick) {
      creep.targetCreep = pick.creep.id;
    } else if (!wounded(current)) {
      if (creep.giveUp > 0) creep.giveUp -= 1;
      else creep.behaviour = "retreat";
    }
  };

  /**
   * A healer, `k_sBHVR_HEAL` (`CreepBase.as:1302-1370`): C15 Zafreeti and C16
   * Vorg carry negative damage and spend it on their own side (issue #129).
   *
   * It re-looks when its patient dies, every 100 of its own frames while the
   * patient is whole, and every 120 while it is not healing; it closes to its
   * range and backs off to it again only past 1.25 of it squared (`:1317-1344`).
   * In range, each swing heals the patient by the damage's size, a champion by
   * a tenth, never past full health (`FIREBALL.as:150-159`), and only while
   * the patient is still wounded (`:1351-1361`). The heal lands on the tick it
   * is thrown, as every projectile does here (fidelity note 1).
   */
  const tickHealer = (creep: Creep): void => {
    const frame = tick - creep.born;
    let target = creep.targetCreep >= 0 ? byCreepId.get(creep.targetCreep) : undefined;
    if (target && target.hp > 0) {
      const squared = screenPxCreepsSquared(creep, target);
      const reach = creep.range * creep.range;
      if (target.hp >= target.maxHp && frame % 100 === 0) {
        creep.atTarget = false;
        creep.attacking = false;
        findHealingTargets(creep);
      } else if (!creep.attacking && frame % 120 === 0) {
        findHealingTargets(creep);
      } else if (squared < reach) {
        creep.atTarget = true;
      } else if (creep.attacking && squared > reach * 1.25) {
        creep.attacking = false;
        creep.atTarget = false;
      }
    } else {
      creep.targetCreep = -1;
      creep.atTarget = false;
      creep.attacking = false;
      findHealingTargets(creep);
    }
    if (creep.behaviour !== "heal") return;
    target = creep.targetCreep >= 0 ? byCreepId.get(creep.targetCreep) : undefined;
    if (!target || target.hp <= 0) return;

    if (creep.atTarget) {
      if (creep.attackCooldown <= 0) {
        creep.attackCooldown += swingDelay(creep);
        if (target.hp < target.maxHp) {
          creep.attacking = true;
          healCreep(creep, target);
        } else {
          creep.attacking = false;
        }
      } else {
        creep.attackCooldown -= 1;
      }
      return;
    }
    creep.attacking = false;
    creep.waypoints = [{ x: target.ix, y: target.iy }];
    creep.waypointIndex = 0;
    moveCreep(creep);
  };

  /**
   * Whether a Frostmaw Hush Totem stops `creep` being healed (`frostmaw.ts`):
   * an attacker within the reach of a standing one's scan point. When it
   * does, the drawing marks the heal that did not land.
   */
  const hushed = (creep: Creep): boolean => {
    if (hushTotems.length === 0 || creep.friendly) return false;
    for (const totem of hushTotems) {
      if (totem.building.hp <= 0) continue;
      const at = towerScanPoint(totem.building);
      const dx = creep.x - at.x;
      const dy = creep.y - at.y;
      if (dx * dx + dy * dy > totem.range * totem.range) continue;
      visual.push({ kind: "hushed", tick, creepId: creep.id, ix: creep.ix, iy: creep.iy });
      return true;
    }
    return false;
  };

  /** One heal: its damage's size, a tenth on a champion, up to full (`FIREBALL.as:150-159`). */
  const healCreep = (healer: Creep, target: Creep): void => {
    if (hushed(target)) return;
    const size = Math.abs(healer.damage) * (target.champion ? 0.1 : 1);
    const healed = Math.min(size, target.maxHp - target.hp);
    if (healed <= 0) return;
    target.hp = healthAfter(target.hp + healed);
    if (target.champion) {
      championHp = target.hp;
      championsHp[target.monsterId] = target.hp;
    }
    recordHit(healer, target.ix, target.iy, -healed);
  };


  /* ── Gorgo's, Drull's and Fomor's abilities (`championAbilities.ts`) ───── */

  /** Whether `creep` is a champion with `ability` unlocked. */
  const abilityOn = (creep: Creep, ability: ChampionAbilityId): boolean =>
    creep.abilities > 0 &&
    creep.champion &&
    hasAbility(creep.monsterId, creep.abilities, ability);

  /** The `ability` visual event at `creep`; `radius` in yard units, drawn in screen px. */
  const showAbility = (
    creep: Creep,
    ability: ChampionAbilityId,
    radius: number,
    extra: { toIx?: number; toIy?: number; count?: number } = {},
  ): void => {
    visual.push({
      kind: "ability",
      tick,
      creepId: creep.id,
      ability,
      friendly: creep.friendly,
      ix: creep.ix,
      iy: creep.iy,
      radius: radius * Math.SQRT2,
      ...extra,
    });
  };

  /** Health an ability gives back, never past full; what it gave. */
  const restore = (target: Creep, amount: number): number => {
    if (target.hp <= 0 || target.gone) return 0;
    if (target.hp < target.maxHp && hushed(target)) return 0;
    const healed = Math.min(amount, target.maxHp - target.hp);
    if (!(healed > 0)) return 0;
    target.hp = healthAfter(target.hp + healed);
    return healed;
  };

  /** The flags of everything on the other side of `creep`, on the ground or in the air. */
  const foesOf = (creep: Creep): number =>
    (creep.friendly ? TARGETS_ATTACKERS : TARGETS_DEFENDERS) | TARGETS_GROUND | TARGETS_FLYING;

  /** The flags of everything on `creep`'s own side, hidden ones too. */
  const alliesOf = (creep: Creep): number =>
    (creep.friendly ? TARGETS_DEFENDERS : TARGETS_ATTACKERS) |
    TARGETS_GROUND |
    TARGETS_FLYING |
    TARGETS_INVISIBLE;

  /**
   * Stone Skin: a blow that leaves Gorgo under half health, with the skin
   * ready, turns it to stone ({@link damageCreep} takes the cut off).
   */
  const stoneSkin = (gorgo: Creep): void => {
    if (!abilityOn(gorgo, "stoneSkin") || tick < gorgo.stoneReady) return;
    if (gorgo.hp >= gorgo.maxHp * STONE_SKIN_BELOW) return;
    gorgo.stoneUntil = tick + STONE_SKIN_TICKS;
    gorgo.stoneReady = tick + STONE_SKIN_COOLDOWN;
    showAbility(gorgo, "stoneSkin", 0);
  };

  /**
   * Chest Pound: attacking, the towers near Gorgo that can hit him shoot
   * only him for a while ({@link tauntTarget}); defending, the attackers near
   * him that can fight turn on him for as long ({@link releasePound}). Each
   * remembers what it was on, to go back to when the hold ends. Nothing near:
   * he tries again in a second.
   */
  const chestPound = (gorgo: Creep): void => {
    if (tick < gorgo.nextPound) return;
    const radius = chestPoundRadius(gorgo.level);
    const until = tick + chestPoundTicks(gorgo.level);
    let count = 0;
    if (gorgo.friendly) {
      for (const { creep: other } of index.inRange(radius, gorgo.x, gorgo.y, foesOf(gorgo))) {
        if (other.gone || other.hp <= 0 || other.support || !fightsBack(other)) continue;
        if (!canHit(other.hitFlags, gorgo.flags) || other.targetCreep === gorgo.id) continue;
        if (other.poundBy < 0) {
          other.poundCreep = other.targetCreep;
          other.poundBuilding = other.targetBuilding;
        }
        other.poundBy = gorgo.id;
        other.poundUntil = until;
        loseTarget(other);
        other.targetCreep = gorgo.id;
        count += 1;
      }
    } else {
      for (const tower of towers) {
        const building = tower.building;
        // A tower on the Vacuum's hose shoots nothing else, so it cannot turn on him.
        if (building.hp <= 0 || tower.gun || tower.onHose) continue;
        if (!canHit(towerTargets(building.type), gorgo.flags)) continue;
        if (yardToCentreSquared(gorgo.x, gorgo.y, building) >= radius * radius) continue;
        // Only a tower that can reach him (B10-16): one out of its sight would
        // spend the pound, and wear its mark, while it shot on at others.
        if (!towerHolds(gorgo, building, sightOf(tower))) continue;
        if (tower.tauntBy < 0) tower.tauntPrev = tower.targets.slice();
        tower.tauntBy = gorgo.id;
        tower.tauntUntil = until;
        count += 1;
      }
    }
    if (count === 0) {
      gorgo.nextPound = tick + CHEST_POUND_RETRY;
      return;
    }
    gorgo.nextPound = tick + CHEST_POUND_EVERY;
    showAbility(gorgo, "chestPound", radius, { count });
  };

  /**
   * A taunted tower's aim: the Gorgo that pounded at it, while the hold
   * lasts and he lives, can be hit and stands in its sight ({@link sightOf},
   * cut inside Krampus's aura, as {@link liveTargets} keeps it). Otherwise it
   * goes back to what it was shooting before the pound, and aims as it would if
   * that is gone or out of reach; a tower would keep him to the end of its
   * range else, a tower holding on to what it shoots (`BTOWER.as:171-229`).
   * The hold is over once its time is up, or once he falls.
   */
  const tauntTarget = (tower: Tower, scan: TowerScan): void => {
    const gorgo = byCreepId.get(tower.tauntBy);
    // A dead Gorgo's hold is over at once, not when its time is up (B10-16).
    const alive = gorgo !== undefined && gorgo.hp > 0 && !gorgo.gone;
    const held = alive && tower.tauntUntil > tick;
    if (
      !held ||
      !gorgo.targetable ||
      !canHit(scan.flags, gorgo.flags) ||
      !towerHolds(gorgo, tower.building, sightOf(tower))
    ) {
      if (tower.targets.length === 1 && tower.targets[0] === tower.tauntBy) {
        tower.targets = tower.tauntPrev.slice();
      }
      if (!held) {
        tower.tauntBy = -1;
        tower.tauntPrev = [];
      }
      return;
    }
    tower.targets = [gorgo.id];
  };

  /**
   * A defending Gorgo's Chest Pound has held `creep` its time: if it is
   * still on him, it goes back to the creep it fought before, else the
   * building it was going for, else it looks as it would. A Gorgo still in
   * its reach, or one that hits it, it may then turn on again the usual way
   * ({@link engage}).
   */
  const releasePound = (creep: Creep): void => {
    const by = creep.poundBy;
    const before = creep.poundCreep;
    const building = creep.poundBuilding >= 0 ? buildingOf(creep.poundBuilding) : null;
    creep.poundBy = -1;
    creep.poundCreep = -1;
    creep.poundBuilding = -1;
    if (creep.targetCreep !== by) return;
    loseTarget(creep);
    const foe = before >= 0 ? byCreepId.get(before) : undefined;
    if (
      foe &&
      foe.friendly &&
      foe.hp > 0 &&
      !foe.gone &&
      foe.targetable &&
      canHit(creep.hitFlags, foe.flags)
    ) {
      creep.targetCreep = foe.id;
    } else if (building && isAttackableBuilding(building)) {
      routeTo(creep, building);
    }
  };

  /**
   * Ground Slam: the towers (attacking) and ground creeps of the other side
   * near Gorgo are stunned, 1 s at every level. Flyers are not on the ground
   * to be shaken, and Krampus is never stunned.
   */
  const groundSlam = (gorgo: Creep): void => {
    const radius = groundSlamRadius(gorgo.level);
    const until = tick + groundSlamTicks(gorgo.level);
    let count = 0;
    if (!gorgo.friendly) {
      for (const tower of towers) {
        if (tower.building.hp <= 0) continue;
        if (yardToCentreSquared(gorgo.x, gorgo.y, tower.building) >= radius * radius) continue;
        tower.stunUntil = Math.max(tower.stunUntil, until);
        count += 1;
      }
    }
    const flags = (gorgo.friendly ? TARGETS_ATTACKERS : TARGETS_DEFENDERS) | TARGETS_GROUND;
    for (const { creep: other } of index.inRange(radius, gorgo.x, gorgo.y, flags)) {
      if (other.gone || other.hp <= 0 || other.flying) continue;
      // Krampus is Unstoppable (`immuneTo`).
      if (shrugsOff(other, "stun")) continue;
      other.stunUntil = Math.max(other.stunUntil, until);
      count += 1;
    }
    showAbility(gorgo, "groundSlam", radius, { count });
  };

  /**
   * What follows a champion's blow that took `dealt` off `foe` or
   * `building`: Gorgo's Ground Slam, and Drull's Twin Bite, Bloodthirst and
   * Obsidian Hide. `by` is who the blow turns, as {@link strikeCreep} has it.
   */
  const championBlow = (
    creep: Creep,
    dealt: number,
    foe: Creep | null,
    building: EngineBuilding | null,
    by: Creep | null,
  ): void => {
    // An Ichi's thorns may have killed him with this very blow (B10-17): a
    // fallen champion casts nothing.
    if (creep.hp <= 0 || creep.gone) return;
    if (creep.monsterId === GORGO_ID) {
      creep.blows += 1;
      if (abilityOn(creep, "groundSlam") && creep.blows % GROUND_SLAM_BLOWS === 0) {
        groundSlam(creep);
      }
      return;
    }
    if (creep.monsterId !== DRULL_ID) return;
    creep.blows += 1;
    let total = dealt;
    /** Another blow at the same target, its number shown as a hit. */
    const again = (raw: number): number => {
      let more = 0;
      if (foe && foe.hp > 0 && !foe.gone) {
        more = damageCreep(foe, raw, by, creep);
        recordHit(creep, foe.ix, foe.iy, more);
      } else if (building && building.hp > 0) {
        more = damageBuilding(building, raw, creep, lootOf(creep));
        recordHit(creep, building.x, building.y, more, lastBlowMods);
      }
      return more;
    };
    if (abilityOn(creep, "twinBite") && creep.blows % TWIN_BITE_BLOWS === 0) {
      const at = foe ?? building;
      const bite = again(creep.damage * twinBiteShare(creep.level));
      total += bite;
      // Its target fell to the first head: the second has nothing to bite.
      if (bite > 0) showAbility(creep, "twinBite", 0, {
        ...(at ? { toIx: "ix" in at ? at.ix : at.x, toIy: "iy" in at ? at.iy : at.y } : {}),
        count: Math.round(bite),
      });
    }
    // The second head's bite can meet thorns of its own.
    if (creep.hp <= 0 || creep.gone) return;
    if (abilityOn(creep, "bloodthirst")) restore(creep, total * bloodthirstShare(creep.level));
    if (abilityOn(creep, "obsidianHide")) {
      // A layer more for this blow; all fall away once he stops biting.
      const worn = creep.scalesUntil > tick ? creep.scales : 0;
      creep.scales = Math.min(OBSIDIAN_HIDE_LAYERS, worn + 1);
      creep.scalesUntil = tick + OBSIDIAN_HIDE_TICKS;
      // Its word once, as the first layer forms.
      if (worn === 0) showAbility(creep, "obsidianHide", 0);
    }
  };

  /**
   * Healing Mist: every hurt ally in Fomor's ring, not himself, heals a share
   * of its full health. Nobody hurt: he tries again in a second.
   */
  const healingMist = (fomor: Creep): void => {
    if (tick < fomor.nextMist) return;
    const share = healingMistShare(fomor.level);
    let count = 0;
    const near = index.inRange(FOMOR_ABILITY_RADIUS, fomor.x, fomor.y, alliesOf(fomor), fomor.id);
    for (const { creep: other } of near) {
      const heal = other.maxHp * share * (other.champion ? HEALING_MIST_CHAMPION_SHARE : 1);
      if (restore(other, heal) > 0) count += 1;
    }
    if (count === 0) {
      fomor.nextMist = tick + CHEST_POUND_RETRY;
      return;
    }
    fomor.nextMist = tick + HEALING_MIST_EVERY;
    showAbility(fomor, "healingMist", FOMOR_ABILITY_RADIUS, { count });
  };

  /**
   * Bubble: the ally in Fomor's ring, not himself, that has lost the most of
   * its health and has no bubble yet gets one. Nobody hurt: again in a second.
   */
  const bubble = (fomor: Creep): void => {
    if (tick < fomor.nextBubble) return;
    let best: Creep | null = null;
    let left = 1;
    const near = index.inRange(FOMOR_ABILITY_RADIUS, fomor.x, fomor.y, alliesOf(fomor), fomor.id);
    for (const { creep: other } of near) {
      if (other.gone || other.hp <= 0 || other.maxHp <= 0) continue;
      if (other.shield > 0 && other.shieldUntil > tick) continue;
      const share = other.hp / other.maxHp;
      if (share < left) {
        best = other;
        left = share;
      }
    }
    if (!best) {
      fomor.nextBubble = tick + CHEST_POUND_RETRY;
      return;
    }
    best.shield = bubbleHealth(fomor.level);
    best.shieldUntil = tick + BUBBLE_TICKS;
    fomor.nextBubble = tick + BUBBLE_EVERY;
    showAbility(fomor, "bubble", 0, { toIx: best.ix, toIy: best.iy });
  };

  /**
   * Acid Spit: what Fomor is shooting, a creep or a building, is marked;
   * every blow on it does more for a while. Shooting nothing: again in a second.
   */
  const acidSpit = (fomor: Creep): void => {
    if (tick < fomor.nextSpit) return;
    const share = acidSpitShare(fomor.level);
    const until = tick + ACID_SPIT_TICKS;
    const foe = fomor.targetCreep >= 0 ? byCreepId.get(fomor.targetCreep) : undefined;
    const building = fomor.targetBuilding >= 0 ? buildingOf(fomor.targetBuilding) : null;
    if (fomor.attacking && foe && foe.hp > 0 && !foe.gone) {
      foe.markedUntil = until;
      foe.markShare = share;
      showAbility(fomor, "acidSpit", 0, { toIx: foe.ix, toIy: foe.iy });
    } else if (fomor.attacking && building && building.hp > 0 && !fomor.friendly) {
      buildingMarks.set(building.id, { until, share });
      showAbility(fomor, "acidSpit", 0, { toIx: building.x, toIy: building.y });
    } else {
      fomor.nextSpit = tick + CHEST_POUND_RETRY;
      return;
    }
    fomor.nextSpit = tick + ACID_SPIT_EVERY;
  };

  /** A champion's abilities that go off on their own clock, while it fights. */
  const tickAbilities = (creep: Creep): void => {
    if (!inBattle(creep)) return;
    if (creep.monsterId === GORGO_ID) {
      if (abilityOn(creep, "chestPound")) chestPound(creep);
      return;
    }
    if (creep.monsterId !== FOMOR_ID) return;
    if (abilityOn(creep, "healingMist")) healingMist(creep);
    if (abilityOn(creep, "bubble")) bubble(creep);
    if (abilityOn(creep, "acidSpit")) acidSpit(creep);
  };

  /* ── Champion abilities (issue #222) ───────────────────────────────────── */

  /**
   * How far a creep reaches a building, in yard units from its nearest tile
   * ({@link buildingReachOf}): a ranged monster's or Fomor's range scaled to
   * Flash's on screen, a melee champion's one cell. Every building reach goes
   * through here, so `canShootBuilding` is always handed this.
   */
  const buildingReach = (creep: Creep): number =>
    buildingReachOf(creep.monsterId, creep.champion, creep.range);

  /** Whether a following Fomor reaches a building from where it stands (`Fomor.as:226-229`). */
  const inBuildingReach = (creep: Creep, building: EngineBuilding): boolean => {
    const reach = buildingReach(creep);
    return reachSquared(creep.ix, creep.iy, building) < reach * reach;
  };

  /** Whether a champion's aura is live: `inBattleState` (`MonsterBase.as:350-352`). */
  const inBattle = (creep: Creep): boolean =>
    !creep.gone && creep.hp > 0 && (creep.friendly ? !creep.homing : creep.behaviour === "attack");

  /**
   * What a Fomor's lesson judges it by (champion modes round 2, `brain.ts`
   * `lessonScore`): every other attacker's blow on a building while it fights
   * goes on its `army`, and a blow from inside its rage ring on its `ring` as
   * well (a ring blow counts for both, so the ring is never more than the
   * army). Only while Fomor itself is in battle: once it dies, is called back
   * or walks home, a rage it left behind (held until the aura's next tick)
   * adds nothing. Only watches: nothing in the battle reads it.
   */
  const judgeForFomor = (striker: Creep, applied: number): void => {
    if (applied <= 0) return;
    for (const [id, lesson] of lessons) {
      if (!lesson.fomor || id === striker.id) continue;
      const fomor = byCreepId.get(id);
      if (!fomor || !inBattle(fomor)) continue;
      lesson.fomor.army += applied;
      if (striker.enragedBy === id) lesson.fomor.ring += applied;
    }
  };

  /**
   * `AOEEnrage.tick` (`components/abilities/AOEEnrage.as:56-73`): every
   * {@link ENRAGE_INTERVAL} ticks, while Fomor fights, every creep of its side
   * within {@link ENRAGE_RADIUS} but itself is enraged, and every one it
   * enraged that is no longer there calms down. Out of battle it lets every
   * one go. One enrage at a time: a creep already enraged is left as it is.
   */
  const tickEnrage = (fomor: Creep, aura: Aura): void => {
    aura.counter += 1;
    if (aura.counter < ENRAGE_INTERVAL) return;
    aura.counter = 0;
    const kept = new Set<Creep>();
    if (inBattle(fomor)) {
      const side = fomor.friendly ? TARGETS_DEFENDERS : TARGETS_ATTACKERS;
      const flags = side | TARGETS_GROUND | TARGETS_FLYING | TARGETS_INVISIBLE;
      const buff = fomorBuff(fomor.level, fomor.power);
      const near = index.inRange(ENRAGE_RADIUS, fomor.x, fomor.y, flags, fomor.id);
      for (const { creep: other } of near) {
        if (other.gone) continue;
        kept.add(other);
        if (other.enragedBy >= 0) continue;
        other.enrage = enrageMultiplier(buff);
        other.armour = enrageArmour(buff);
        other.enragedBy = fomor.id;
        aura.members.push(other);
      }
    }
    letGo(fomor, aura, kept);
  };

  /** Lets go of every creep an aura holds that `kept` does not name. */
  const letGo = (
    owner: Creep,
    aura: Aura,
    kept: ReadonlySet<Creep>,
    keptTowers: ReadonlySet<Tower> = new Set(),
  ): void => {
    aura.members = aura.members.filter((member) => {
      if (kept.has(member)) return true;
      if (member.enragedBy === owner.id) {
        member.enrage = 1;
        member.armour = 0;
        member.enragedBy = -1;
      }
      if (member.lootBuffedBy === owner.id) {
        member.lootBonus = 0;
        member.lootBuffedBy = -1;
      }
      if (member.chilledBy === owner.id) {
        member.chill = 1;
        member.chilledBy = -1;
      }
      return false;
    });
    if (aura.towers) letGoTowers(owner, aura, keptTowers);
  };

  /** Krampus off the field: everything its aura holds goes free, once. */
  const releaseFrost = (krampus: Creep, aura: Aura): void => {
    if (aura.members.length > 0 || (aura.towers?.length ?? 0) > 0) letGo(krampus, aura, new Set());
  };

  /** Lets go of every tower Krampus's aura holds that `kept` does not name. */
  const letGoTowers = (owner: Creep, aura: Aura, kept: ReadonlySet<Tower>): void => {
    aura.towers = (aura.towers ?? []).filter((tower) => {
      if (kept.has(tower)) return true;
      if (tower.chilledBy === owner.id) {
        tower.sightCut = 0;
        tower.chilledBy = -1;
      }
      return false;
    });
  };

  /**
   * Krampus's frost aura (beta 10, owner 27 Nov 2026: "frost aura slows
   * nearby towers AND monsters"). Every {@link KRAMPUS_AURA_INTERVAL} ticks,
   * while Krampus fights, every creep of the OTHER side within its radius is
   * chilled (moves and swings {@link krampusSlowPercent} slower) and, when
   * Krampus attacks a yard, so is every standing tower whose scan point is
   * inside it (acts on that share fewer ticks); whatever it chilled that is no
   * longer inside is let go, and all of it when Krampus falls or leaves. One
   * chill at a time: a creep or tower already chilled by another Krampus is
   * left as it is. Deterministic: whole ticks, no random draws.
   */
  const tickFrostAura = (krampus: Creep, aura: Aura): void => {
    aura.counter += 1;
    if (aura.counter < KRAMPUS_AURA_INTERVAL) return;
    aura.counter = 0;
    const kept = new Set<Creep>();
    const keptTowers = new Set<Tower>();
    if (inBattle(krampus)) {
      const radius = frostAuraRadius(krampus.monsterId, krampus.level);
      const percent = frostSlowPercent(krampus.monsterId, krampus.level);
      const cut = krampusSightCut(krampus.level);
      const side = krampus.friendly ? TARGETS_ATTACKERS : TARGETS_DEFENDERS;
      const flags = side | TARGETS_GROUND | TARGETS_FLYING | TARGETS_INVISIBLE;
      for (const { creep: other } of index.inRange(
        radius,
        krampus.x,
        krampus.y,
        flags,
        krampus.id,
      )) {
        if (other.gone || other.friendly === krampus.friendly) continue;
        if (other.chilledBy >= 0 && other.chilledBy !== krampus.id) continue;
        // Drull's Obsidian Hide and Korath's Inner fire keep the frost off (`immuneTo`).
        if (shrugsOff(other, "chill")) continue;
        kept.add(other);
        if (other.chilledBy === krampus.id) continue;
        other.chill = (100 - percent) / 100;
        other.chilledBy = krampus.id;
        aura.members.push(other);
      }
      // The yard's towers are the defenders': only an attacking Krampus chills them.
      if (!krampus.friendly) {
        const reach = radius * radius;
        for (const tower of towers) {
          if (tower.building.hp <= 0) continue;
          if (tower.chilledBy >= 0 && tower.chilledBy !== krampus.id) continue;
          const at = towerScanPoint(tower.building);
          const dx = at.x - krampus.x;
          const dy = at.y - krampus.y;
          if (dx * dx + dy * dy > reach) continue;
          keptTowers.add(tower);
          if (tower.chilledBy === krampus.id) continue;
          tower.sightCut = cut;
          tower.chilledBy = krampus.id;
          (aura.towers ??= []).push(tower);
        }
      }
    }
    letGo(krampus, aura, kept, keptTowers);
  };

  /**
   * `ProximityLootBuff.tick` (`components/abilities/ProximityLootBuff.as:33-58`):
   * while Krallen attacks, on every {@link LOOT_AURA_FRAMES}th of her frames,
   * every other attacker within her `buffRadius` on screen gains her
   * {@link lootAuraBonus} on its looting property, and every one she gave it
   * to that has strayed out loses it.
   */
  const tickLootAura = (krallen: Creep, aura: Aura): void => {
    if (krallen.behaviour !== "attack" || krallen.frame % LOOT_AURA_FRAMES !== 0) return;
    const radius = krallenAuraRadius(krallen.level);
    const reach = radius * radius;
    const near = (other: Creep): boolean => screenPxCreepsSquared(krallen, other) < reach;
    for (const other of creeps) {
      if (other === krallen || other.friendly || other.gone || other.hp <= 0) continue;
      if (!near(other) || other.lootBuffedBy >= 0) continue;
      other.lootBonus = lootAuraBonus(krallen.level);
      other.lootBuffedBy = krallen.id;
      aura.members.push(other);
    }
    letGo(krallen, aura, new Set(aura.members.filter(near)));
  };

  /** A champion's components, which tick before it acts (`MonsterBase.as:516-536`). */
  const tickAura = (creep: Creep): void => {
    const aura = creep.aura;
    if (!aura) return;
    if (creep.monsterId === FOMOR_ID) tickEnrage(creep, aura);
    else if (isKrampus(creep.monsterId)) tickFrostAura(creep, aura);
    else tickLootAura(creep, aura);
  };

  /**
   * `Korath.doQuakeCheck` (`Korath.as:167-190`): three swings in and with his
   * swing ready, he stands for his quake instead of swinging; it lands on frame
   * 48 and he is done on frame 72. True while he stands.
   */
  const quakeCheck = (creep: Creep): boolean => {
    if (creep.quaking) {
      const frame = creep.frame % QUAKE_FRAME_CYCLE;
      if (frame === QUAKE_STRIKE_FRAME) {
        creep.hits = 0;
        quake(creep);
      } else if (frame === QUAKE_END_FRAME) {
        creep.quaking = false;
      }
    } else if (
      creep.attackCooldown <= 0 &&
      creep.hits >= QUAKE_SWINGS &&
      hasQuake(creep.monsterId, creep.level, creep.power)
    ) {
      creep.quaking = true;
      creep.frame = 0;
    }
    return creep.quaking;
  };

  /**
   * `Korath.quake` (`Korath.as:192-209`): `DealLinearAEDamage` over two and a
   * half of his ranges, full inside one and a half. It reaches the other
   * side's creeps on the ground, measured as creeps are, and when he attacks
   * every building but the untargetable, measured on screen to its anchor as
   * `getBuildingsInRange` does (`Targeting.as:151-173`). A building takes it
   * from a `DummyTarget`, so it loots at 1.
   */
  const quake = (creep: Creep): void => {
    const radius = creep.range * QUAKE_RADIUS_RANGES;
    const inner = creep.range * QUAKE_INNER_RANGES;
    const side = creep.friendly ? TARGETS_ATTACKERS : TARGETS_DEFENDERS;
    const flags = side | TARGETS_GROUND | TARGETS_INVISIBLE;
    for (const hit of index.inRange(radius, creep.x, creep.y, flags)) {
      const dealt = linearAreaDamage(creep.damage, radius, inner, hit.dist);
      if (dealt !== undefined && !hit.creep.gone) damageCreep(hit.creep, dealt, null, creep);
    }
    if (!creep.friendly) {
      for (const building of yard.buildings) {
        if (building.hp <= 0 || UNTARGETABLE_TYPES.includes(building.type)) continue;
        const dist = screenPxBlastDistance(creep.ix, creep.iy, building, radius);
        if (dist === undefined) continue;
        const dealt = linearAreaDamage(creep.damage, radius, inner, dist);
        if (dealt !== undefined) damageBuilding(building, dealt, creep, 1);
      }
    }
    // Krampus's Blizzard Stomp (beta 10): the towers inside it freeze up.
    if (isKrampus(creep.monsterId) && !creep.friendly) {
      const ticksLong = KRAMPUS_BLIZZARD_SECONDS * TICKS_PER_SECOND;
      chillTowersNear(creep.x, creep.y, radius, KRAMPUS_BLIZZARD_SLOW, ticksLong);
    }
    visual.push({ kind: "quake", tick, creepId: creep.id, ix: creep.ix, iy: creep.iy, radius });
  };

  /** An Aerial Defense that still shoots: standing, not under a jar, not busy. */
  const aerialStanding = (building: EngineBuilding | null): boolean =>
    building !== null &&
    building.type === AERIAL_DEFENSE_TYPE &&
    building.hp > 0 &&
    building.kind === "tower" &&
    !building.jarred &&
    !building.busy;

  /**
   * Whether Fomor's "Aerial Defense first" habit holds him now (patch 11.4,
   * {@link BattleOptions.fomorAerialFirst}): an attacking Fomor with the habit
   * above 0, while an Aerial Defense stands that counts for him, as the
   * habit's feature counts one (`aerialUp`): he flies, or a flier of his side
   * is out.
   */
  const fomorAerialFirst = (creep: Creep): boolean => {
    if (!fomorAerialFirstRules || !creep.champion || creep.friendly) return false;
    if (creep.monsterId !== FOMOR_ID) return false;
    const weights = creep.weights;
    if (weights === null || weights.aerial <= 0) return false;
    if (!yard.buildings.some(aerialStanding)) return false;
    if (creep.flying) return true;
    return creeps.some(
      (other) => other !== creep && !other.friendly && !other.gone && other.hp > 0 && other.flying,
    );
  };

  /**
   * The distance units a standing Aerial Defense's score loses while Fomor's
   * "Aerial Defense first" holds him: more than any yard is wide plus any
   * other bonus, so one always wins.
   */
  const AERIAL_FIRST_BONUS = 1_000_000;

  /** Whether a monster Fomor might back is on an Aerial Defense ({@link fomorAerialFirst}). */
  const onAerial = (other: Creep): boolean =>
    other.targetBuilding >= 0 && aerialStanding(buildingOf(other.targetBuilding));

  /** A building `findBuffTargets` counts as still standing (`Fomor.as:53-57`). */
  const standsForFomor = (building: EngineBuilding): boolean =>
    building.hp > 0 &&
    building.kind !== "decoration" &&
    building.kind !== "immovable" &&
    building.kind !== "enemy";

  /**
   * `Fomor.findBuffTargets` (`Fomor.as:48-115`): the nearest ally within 1,500
   * that is wounded and not a healer, else the one it already follows while
   * that one is still wounded. It follows that ally; with none, it goes back
   * to attacking buildings, and with no building left it leaves. In Defensive
   * it stays with the biggest group before it does ({@link groupMate}).
   *
   * The ally is looked for among the attackers only: a fight with a defender
   * is issue #195's, which comes first, so `_targetCreep` is never live here.
   */
  const findBuffTargets = (creep: Creep): void => {
    if (!yard.buildings.some(standsForFomor)) {
      creep.behaviour = "retreat";
      return;
    }
    // With "Aerial Defense first" holding him (patch 11.4), only a monster on
    // an Aerial Defense may be backed; with none, he goes for one himself.
    const aerialFirst = fomorAerialFirst(creep);
    const around = index.inRange(FOMOR_BUFF_SEARCH, creep.x, creep.y, oldStyleTargets(1), creep.id);
    const hits = aerialFirst ? around.filter((hit) => onAerial(hit.creep)) : around;
    let first = 0;
    while (first < hits.length) {
      const other = (hits[first] as CreepHit<Creep>).creep;
      if (!other.gone && other.behaviour !== "heal" && other.hp !== other.maxHp) break;
      first += 1;
    }
    let ally = hits[first]?.creep;
    // Its habits' choice of monster (champion modes wave 2), only when one is
    // not 0; a lesson watches every choice. Otherwise Flash's nearest.
    const weights = creep.weights;
    const scored = weights !== null && (weights.big !== 0 || weights.crowd !== 0);
    const lesson = lessons.size > 0 ? lessons.get(creep.id) : undefined;
    if (ally && (scored || lesson)) {
      ally = backedAlly(creep, hits, first, scored ? weights : null, lesson);
    }
    const helper = creep.helpCreep >= 0 ? byCreepId.get(creep.helpCreep) : undefined;
    if (ally) {
      lesson?.fomor?.backed.add(ally);
      creep.helpCreep = ally.id;
      followAlly(creep, ally);
    } else if (
      helper &&
      helper.hp > 0 &&
      helper.hp < helper.maxHp &&
      (!aerialFirst || onAerial(helper))
    ) {
      followAlly(creep, helper);
    } else {
      const mate = aerialFirst ? undefined : groupMate(creep);
      if (!mate) {
        backToBuildings(creep);
        return;
      }
      creep.helpCreep = mate.id;
      followAlly(creep, mate);
    }
    creep.support = true;
    creep.hasHelpTarget = true;
  };

  /** A monster of Fomor's side that can lead him: on the field, still fighting, and no healer. */
  const leadsFomor = (creep: Creep, other: Creep): boolean =>
    other !== creep &&
    !other.friendly &&
    !other.gone &&
    other.hp > 0 &&
    other.behaviour !== "heal" &&
    other.behaviour !== "retreat";

  /**
   * Whom a Defensive Fomor stays with while nobody is hurt
   * ({@link BattleOptions.fomorStays}): the monster within
   * {@link FOMOR_BUFF_SEARCH} with the most others within
   * {@link FOMOR_CROWD_RANGE}. A tie keeps the one he already follows, else
   * goes to the nearest. None for any other champion or Mode, or with no such
   * monster left.
   */
  const groupMate = (creep: Creep): Creep | undefined => {
    if (!creep.staysWithGroup) return undefined;
    let best: Creep | undefined;
    let most = -1;
    // Nearest first, so the first of a tie is the nearest.
    const mask = oldStyleTargets(1);
    for (const hit of index.inRange(FOMOR_BUFF_SEARCH, creep.x, creep.y, mask, creep.id)) {
      const other = hit.creep;
      if (!leadsFomor(creep, other)) continue;
      let round = 0;
      for (const by of index.inRange(FOMOR_CROWD_RANGE, other.x, other.y, mask, other.id)) {
        if (leadsFomor(creep, by.creep)) round += 1;
      }
      if (round > most || (round === most && other.id === creep.helpCreep)) {
        best = other;
        most = round;
      }
    }
    return best;
  };

  /**
   * A Fomor with a group keeps up with it: to the monster he follows, or, once
   * beside it while it fights a building he cannot reach from there, up to
   * that building. Following alone left him hovering behind it, not shooting.
   */
  const closeUp = (creep: Creep, mate: Creep): void => {
    const aim = mate.targetBuilding >= 0 ? buildingOf(mate.targetBuilding) : null;
    const beside = screenPxCreepsSquared(creep, mate) < creep.range * creep.range;
    if (aim && aim.hp > 0 && mate.atTarget && beside) headFor(creep, aim);
    else followAlly(creep, mate);
  };

  /**
   * Whether a Fomor with a group stays on the whole monster he follows, on a
   * frame he may look again: it can still lead him, no other monster is hurt,
   * no Aerial Defense comes first, and (every {@link FOMOR_LOOK_FRAMES}) no
   * other group is bigger.
   */
  const keepsGroup = (creep: Creep, mate: Creep): boolean => {
    if (!creep.staysWithGroup || !leadsFomor(creep, mate)) return false;
    if (fomorAerialFirst(creep)) return false;
    const mask = oldStyleTargets(1);
    for (const hit of index.inRange(FOMOR_BUFF_SEARCH, creep.x, creep.y, mask, creep.id)) {
      const other = hit.creep;
      if (!other.gone && other.behaviour !== "heal" && other.hp !== other.maxHp) return false;
    }
    return creep.frame % FOMOR_LOOK_FRAMES !== 0 || groupMate(creep) === mate;
  };

  /**
   * Which wounded monster Fomor backs by its habits (champion modes wave 2,
   * `habits.ts`): each wounded non-healer `findBuffTargets` sees, nearest
   * first, scored as a building is, its distance less `big` per share of the
   * biggest one's health and `crowd` per share of {@link FOMOR_CROWD_CAP}
   * monsters round it; ties go to the nearer. With no weights (a lesson only
   * watching) the nearest is kept. A lesson is credited as `findAndLearn`
   * credits a building: the chosen one's features less their mean.
   */
  const backedAlly = (
    creep: Creep,
    hits: readonly CreepHit<Creep>[],
    from: number,
    weights: StanceWeights | null,
    lesson: LessonRecord | undefined,
  ): Creep => {
    const candidates: { readonly creep: Creep; readonly dist: number }[] = [];
    for (let i = from; i < hits.length; i += 1) {
      const hit = hits[i] as CreepHit<Creep>;
      const other = hit.creep;
      if (other.gone || other.behaviour === "heal" || other.hp === other.maxHp) continue;
      candidates.push({ creep: other, dist: hit.dist });
    }
    let most = 0;
    for (const one of candidates) most = Math.max(most, one.creep.maxHp);
    const crowdAt = (ally: Creep): number => {
      let count = 0;
      const near = index.inRange(FOMOR_CROWD_RANGE, ally.x, ally.y, oldStyleTargets(1), ally.id);
      for (const hit of near) {
        if (hit.creep === creep || hit.creep.gone) continue;
        count += 1;
        if (count >= FOMOR_CROWD_CAP) break;
      }
      return count / FOMOR_CROWD_CAP;
    };
    const bigOf = (ally: Creep): number => (most > 0 ? ally.maxHp / most : 0);
    let best = candidates[0];
    if (weights && best) {
      let bestScore = 0;
      for (let i = 0; i < candidates.length; i += 1) {
        const one = candidates[i] as (typeof candidates)[number];
        const crowd = weights.crowd !== 0 ? weights.crowd * crowdAt(one.creep) : 0;
        const bonus = weights.big * bigOf(one.creep) + crowd;
        const score = Math.trunc(one.dist) - Math.trunc(bonus);
        if (i === 0 || score < bestScore) {
          best = one;
          bestScore = score;
        }
      }
    }
    if (lesson && best && candidates.length >= 2) {
      let big = 0;
      let crowd = 0;
      for (const one of candidates) {
        big += bigOf(one.creep);
        crowd += crowdAt(one.creep);
      }
      lesson.credit.big += bigOf(best.creep) - big / candidates.length;
      lesson.credit.crowd += crowdAt(best.creep) - crowd / candidates.length;
      if (lesson.fomor) lesson.fomor.allyPicks += 1;
      else lesson.picks += 1;
    }
    return best ? best.creep : (hits[from] as CreepHit<Creep>).creep;
  };

  /**
   * Fomor heads for its ally. Flying, its waypoint is the ally's own
   * `_tmpPoint`, which moves with it (`Fomor.as:74-76`); on foot it asks the
   * grid for a route to where the ally was (`WaypointTo`, `:79`), so a wall
   * is walked round or, where the route runs into one, taken on, exactly as
   * {@link routeTo} does on the way to a building.
   */
  const followAlly = (creep: Creep, ally: Creep): void => {
    creep.waypointIndex = 0;
    creep.followHelper = creep.flying;
    creep.wallInWay = -1;
    if (creep.flying) {
      creep.waypoints = [{ x: ally.ix, y: ally.iy }];
      return;
    }
    const route = grid.path(
      {
        fromX: creep.ix,
        fromY: creep.iy,
        target: pointTarget(ally.ix, ally.iy),
        ignoreWalls: creep.ignoreWalls,
      },
      rng,
    );
    if (route.blockedBy >= 0) {
      const wall = buildingOf(route.blockedBy);
      if (wall && wall.hp > 0) {
        creep.targetBuilding = wall.id;
        creep.wallInWay = wall.id;
      }
    }
    creep.waypoints =
      route.waypoints.length > 1
        ? walkedWaypoints(creep, route.waypoints)
        : [{ x: ally.ix, y: ally.iy }];
  };

  /** `ChampionBase.changeModeAttack` (`:288-293`): back to buildings. */
  const backToBuildings = (creep: Creep): void => {
    creep.support = false;
    creep.hasHelpTarget = false;
    creep.followHelper = false;
    creep.wallInWay = -1;
    creep.atTarget = false;
    creep.targetCreep = -1;
    findTarget(creep);
  };

  /** Fomor drops its ally and its building (`Fomor.as:262-268`, `:314-320`). */
  const dropSupport = (creep: Creep): void => {
    creep.attacking = false;
    creep.atTarget = false;
    creep.targetCreep = -1;
    creep.helpCreep = -1;
    creep.targetBuilding = -1;
    creep.followHelper = false;
    creep.wallInWay = -1;
  };

  /**
   * Fomor heads for a building: straight in the air, by the grid on foot,
   * where {@link routeTo} takes on the wall the route runs into.
   */
  const headFor = (creep: Creep, building: EngineBuilding): void => {
    creep.followHelper = false;
    creep.wallInWay = -1;
    if (creep.flying) {
      creep.waypoints = [{ x: building.x, y: building.y }];
      creep.waypointIndex = 0;
      creep.targetBuilding = building.id;
      return;
    }
    routeTo(creep, building);
    if (creep.targetBuilding !== building.id) creep.wallInWay = creep.targetBuilding;
  };

  /**
   * The wall in a walking Fomor's way ({@link Creep.wallInWay}) while it
   * stands and Fomor can shoot it from where it is, else null.
   *
   * Following an ally, Fomor aims at the ally's building every tick
   * (`Fomor.as:199-201`), so the wall its route ran into never stays its
   * target. Without this it walked up to that wall, found the building out of
   * its range, planned its way again, and shot neither: a Fomor on foot by a
   * walled Town Hall stood there the whole attack (player report, 2 Nov 2026).
   */
  const wallToShoot = (creep: Creep): EngineBuilding | null => {
    const wall = creep.wallInWay >= 0 ? buildingOf(creep.wallInWay) : null;
    return wall && wall.hp > 0 && canShootBuilding(creep, wall, buildingReach(creep)) ? wall : null;
  };

  /**
   * `ChampionBase.move` for a following Fomor (`:1399-1416`): a building in
   * reach, or the wall in its way, stops it where it is; else it walks its
   * waypoints, the moving one included.
   */
  const supportMove = (creep: Creep): void => {
    const aim = creep.targetBuilding >= 0 ? buildingOf(creep.targetBuilding) : null;
    if (
      !creep.atTarget &&
      ((aim && aim.hp > 0 && canShootBuilding(creep, aim, buildingReach(creep))) ||
        wallToShoot(creep))
    ) {
      creep.atTarget = true;
      return;
    }
    if (creep.followHelper && creep.waypointIndex < creep.waypoints.length) {
      const ally = byCreepId.get(creep.helpCreep);
      if (ally) creep.waypoints[creep.waypointIndex] = { x: ally.ix, y: ally.iy };
    }
    moveCreep(creep);
  };

  /**
   * `Fomor.tickBBuff` (`Fomor.as:159-341`): stay with the ally, take on the
   * building it is on, and shoot that building whenever both are in range.
   * It looks again when the ally dies, when the ally is whole on a frame
   * divisible by 20, every 100 frames and every 120 while idle.
   */
  const supportThink = (creep: Creep): void => {
    const frame = creep.frame;
    // `reach` is to the ally, screen pixels squared; a building is reached
    // from `buildingReach` (`inBuildingReach`, `canShootBuilding`).
    const range = creep.range;
    const reach = range * range;
    const toBuilding = buildingReach(creep);
    const stillSupporting = (): boolean => creep.support && creep.behaviour === "attack";
    // In Defensive with nobody hurt: asked on every frame he may look again.
    const mate =
      creep.staysWithGroup && creep.hasHelpTarget ? byCreepId.get(creep.helpCreep) : undefined;
    const staying =
      mate !== undefined &&
      mate.hp === mate.maxHp &&
      frame % FOMOR_HEALED_FRAMES === 0 &&
      keepsGroup(creep, mate);
    if (frame % FOMOR_LOOK_FRAMES === 0 && !creep.attacking && !staying) {
      findBuffTargets(creep);
      if (!stillSupporting()) return;
    }
    if (creep.hasHelpTarget && creep.helpCreep >= 0) {
      const ally = byCreepId.get(creep.helpCreep);
      if (ally && ally.targetBuilding >= 0) creep.targetBuilding = ally.targetBuilding;
      const allyAim = ally && ally.targetBuilding >= 0 ? buildingOf(ally.targetBuilding) : null;
      if (
        !ally ||
        ally.hp <= 0 ||
        (ally.hp === ally.maxHp && frame % FOMOR_HEALED_FRAMES === 0 && !staying)
      ) {
        creep.hasHelpTarget = false;
        creep.attacking = false;
        creep.atTarget = false;
        if (!ally || ally.hp <= 0) creep.helpCreep = -1;
        findBuffTargets(creep);
        if (!stillSupporting()) return;
      } else if (
        screenPxCreepsSquared(creep, ally) < reach &&
        allyAim &&
        inBuildingReach(creep, allyAim)
      ) {
        creep.atTarget = true;
      } else if (!creep.attacking && !staying && frame % FOMOR_IDLE_FRAMES === 0) {
        findBuffTargets(creep);
        if (!stillSupporting()) return;
      } else if (
        creep.attacking &&
        screenPxCreepsSquared(creep, ally) > reach * FOMOR_DRIFT * FOMOR_DRIFT
      ) {
        creep.attacking = false;
        creep.atTarget = false;
      } else if (creep.waypointIndex >= creep.waypoints.length && !creep.atTarget) {
        const aim = creep.targetBuilding >= 0 ? buildingOf(creep.targetBuilding) : null;
        if ((aim && canShootBuilding(creep, aim, toBuilding)) || wallToShoot(creep)) {
          creep.atTarget = true;
        } else if (aim) {
          headFor(creep, aim);
        }
      }
    } else if (creep.hasHelpTarget) {
      const aim = creep.targetBuilding >= 0 ? buildingOf(creep.targetBuilding) : null;
      if (aim && aim.hp > 0) {
        if (canShootBuilding(creep, aim, toBuilding)) {
          creep.atTarget = true;
        } else {
          creep.atTarget = false;
          creep.attacking = false;
        }
      } else {
        dropSupport(creep);
        findBuffTargets(creep);
        if (!stillSupporting()) return;
      }
    } else {
      dropSupport(creep);
      findBuffTargets(creep);
      if (!stillSupporting()) return;
    }
    // On foot he asks the grid for a way, so less often.
    if (staying && !creep.atTarget && (creep.flying || frame % FOMOR_LOOK_FRAMES === 0)) {
      closeUp(creep, mate);
    }

    if (!creep.atTarget) {
      creep.attacking = false;
      return;
    }
    if (creep.attackCooldown > 0) {
      creep.attackCooldown -= 1;
      return;
    }
    creep.attackCooldown += swingDelay(creep);
    const ally = creep.helpCreep >= 0 ? byCreepId.get(creep.helpCreep) : undefined;
    const allyAim = ally && ally.targetBuilding >= 0 ? buildingOf(ally.targetBuilding) : null;
    const ownAim = creep.targetBuilding >= 0 ? buildingOf(creep.targetBuilding) : null;
    if ((allyAim && allyAim.hp > 0) || (ownAim && ownAim.hp > 0)) {
      if (ally) creep.targetBuilding = ally.targetBuilding;
      const aim = creep.targetBuilding >= 0 ? buildingOf(creep.targetBuilding) : null;
      if (aim && inBuildingReach(creep, aim)) {
        creep.attacking = true;
        swing(creep);
      } else if (aim) {
        // Out of reach: on foot, the wall in its way is shot instead.
        if (!wallToShoot(creep)) headFor(creep, aim);
        const wall = wallToShoot(creep);
        if (wall) {
          creep.targetBuilding = wall.id;
          creep.atTarget = true;
          creep.attacking = true;
          swing(creep);
        } else {
          creep.attacking = false;
          creep.atTarget = false;
        }
      } else {
        dropSupport(creep);
        findBuffTargets(creep);
      }
    } else {
      dropSupport(creep);
      creep.hasHelpTarget = false;
      findBuffTargets(creep);
    }
  };

  /**
   * Champions that left the field with an aura still holding creeps
   * (issue #222). Flash walks a champion back to its `_spawnPoint` and only
   * drops it when it gets there (`ChampionBase.as:1139-1144`); until then its
   * components still tick. Krallen's aura only works while she attacks, so
   * what it gave stays given until she is off the field; Fomor's lets every
   * creep go at its next look. Nothing else about it is simulated: it has left
   * the fight with the health it had (fidelity note 7).
   */
  const leaving: Creep[] = [];

  const startLeaving = (creep: Creep): void => {
    const aura = creep.aura;
    if (!aura || aura.members.length === 0) return;
    creep.behaviour = "retreat";
    creep.attacking = false;
    creep.atTarget = false;
    creep.waypoints = [{ x: creep.spawnX, y: creep.spawnY }];
    creep.waypointIndex = 0;
    leaving.push(creep);
  };

  /** Each leaving champion: its components, then `tickBRetreat`, then `move()`. */
  const tickLeaving = (): void => {
    if (leaving.length === 0) return;
    let write = 0;
    for (let read = 0; read < leaving.length; read += 1) {
      const creep = leaving[read] as Creep;
      const aura = creep.aura as Aura;
      tickAura(creep);
      if (creep.atTarget || aura.members.length === 0) {
        letGo(creep, aura, new Set());
        continue;
      }
      moveCreep(creep);
      leaving[write] = creep;
      write += 1;
    }
    leaving.length = write;
  };

  /**
   * `Invisibility.tick` (`Invisibility.as:18-34`): a ranked Brain with a
   * target to walk to cloaks, which takes `TARGETS_INVISIBLE` into its flags so
   * only what reaches the invisible (the trap, Fomor's aura, Korath's quake)
   * can see it. Once it has arrived it stays cloaked for the rank's delay, then
   * shows itself until it has to walk again. So towers, bunker monsters and
   * caged champions leave it alone while it is cloaked, as Flash's `BTOWER`
   * skips an `invisible` creep (`BTOWER.as:208`). Flash also sets its aggro
   * range to 1, but nothing in Flash reads that, so it changes nothing here.
   */
  const tickCloak = (creep: Creep): void => {
    if (creep.invisible) {
      if (!creep.atTarget) {
        creep.cloakEnds = -1;
      } else if (creep.cloakEnds >= 0) {
        if (tick >= creep.cloakEnds) {
          creep.invisible = false;
          creep.flags &= ~TARGETS_INVISIBLE;
          creep.cloakEnds = -1;
        }
      } else {
        creep.cloakEnds = tick + ticks(cloakDelaySeconds(creep.rank));
      }
    } else if ((creep.targetBuilding >= 0 || creep.targetCreep >= 0) && !creep.atTarget) {
      creep.invisible = true;
      creep.flags |= TARGETS_INVISIBLE;
    }
  };

  /**
   * `MonsterBase.renderBurrow` (`MonsterBase.as:625-691`): an attacking
   * burrower is underground whenever its `_speed` is above 0, and `move()`
   * zeroes that only while it is `_attacking` (`CreepBase.as:1456-1471`). So it
   * digs in as it sets off, tunnels to its target, pops up to swing and goes
   * back under for the next. Underground it is `invisible` (`:663`), which
   * takes `TARGETS_INVISIBLE` into its flags, so no tower picks it, no
   * defender or bunker sees it, and only what reaches the invisible (a trap,
   * the cannon's blast, the Laser, the Railgun) hurts it. Run after its tick,
   * so it surfaces on the tick it starts to swing. A defender tunnels too
   * while it chases a foe (`_doDefenseBurrow`, `:657`), except up to one it
   * took close by ({@link DEFEND_SURFACE_SQUARED}); walking home it goes
   * above ground, as Flash's `changeModeBunker` does (`CreepBase.as:419`).
   * A retreating attacker stays up (`MonsterBase.as:763-766`).
   */
  const tickBurrow = (creep: Creep): void => {
    const chasing = creep.friendly
      ? creep.behaviour === "defend" &&
        !creep.homing &&
        creep.targetCreep >= 0 &&
        !creep.surfaceChase
      : creep.behaviour === "attack";
    const under = chasing && !creep.attacking;
    if (under === creep.invisible) return;
    creep.invisible = under;
    if (under) creep.flags |= TARGETS_INVISIBLE;
    else creep.flags &= ~TARGETS_INVISIBLE;
  };

  /** Ends a blink: the creep can be shot again. */
  const stopBlink = (creep: Creep): void => {
    creep.blinkHops = 0;
    creep.targetable = true;
  };

  /**
   * `Blink.tick` (`Blink.as:35-79`): while a ranked Bolt is not at its target,
   * has fewer than rank*5 waypoints of route left and the end of it is within
   * rank*150 screen px, it blinks: untargetable, it jumps a tenth of the way
   * to the last waypoint each tick for ten ticks and then counts as arrived.
   * It does not walk meanwhile. True when this tick was a hop or the blink's
   * start. A defender's route is the one step to its foe ({@link fight}), so a
   * bunker's Bolt blinks at a foe within its range (owner, 2026-10-20).
   */
  const tickBlink = (creep: Creep): boolean => {
    const last = creep.waypoints[creep.waypoints.length - 1];
    const left = creep.waypoints.length - creep.waypointIndex;
    const within =
      !rooted(creep) &&
      !creep.atTarget &&
      !!last &&
      left > 0 &&
      left < blinkRouteLimit(creep.rank) &&
      screenDistanceSquared(creep.ix, creep.iy, last.x, last.y) <=
        blinkRange(creep.rank) * blinkRange(creep.rank);
    if (!within || !last) {
      if (creep.blinkHops > 0) stopBlink(creep);
      return false;
    }
    if (creep.blinkHops === 0) {
      creep.blinkHops = BLINK_HOPS;
      creep.blinkStep =
        Math.sqrt(screenDistanceSquared(creep.ix, creep.iy, last.x, last.y)) / BLINK_HOPS;
      creep.targetable = false;
      creep.attacking = false;
      return true;
    }
    stepCreep(creep, last.x, last.y, creep.blinkStep);
    creep.blinkHops -= 1;
    visual.push({
      kind: "blink",
      tick,
      creepId: creep.id,
      hop: BLINK_HOPS - creep.blinkHops,
      ix: creep.ix,
      iy: creep.iy,
    });
    if (creep.blinkHops === 0) {
      stopBlink(creep);
      creep.atTarget = true;
    }
    return true;
  };

  const tickCreep = (creep: Creep): void => {
    if (creep.hp <= 0 || creep.gone) {
      // Krampus's frost thaws as soon as it falls or leaves (beta 10); Flash's
      // own auras keep their old behaviour.
      if (isKrampus(creep.monsterId) && creep.aura) releaseFrost(creep, creep.aura);
      return;
    }
    if (creep.behaviour === "retreat") {
      creep.gone = true;
      return;
    }
    // The flyer shots' own timer (Krampus's, Korath's) runs every tick he is on the field.
    if (creep.shotCooldown > 0) creep.shotCooldown -= 1;
    // The flame and the auras tick before their creep acts, and a champion's
    // frame counts up in `tickState` before its behaviour reads it (issue #222).
    if (creep.burnDps > 0 && tickBurn(creep)) return;
    if (inDescentFire(creep) && tickDescentBurn(creep)) return;
    if (inMist(creep) && tickMist(creep)) return;
    if (creep.venomStacks > 0 && tickVenom(creep)) return;
    if (creep.sabnoxLeft > 0 && tickSabnoxBurn(creep)) return;
    if (creep.frostbiteLeft > 0 && tickFrostbite(creep)) return;
    if (creep.rank > 0 && creep.monsterId === ZAGNOID_ID) tickRegeneration(creep);
    if (creep.rank > 0 && creep.monsterId === BRAIN_ID) tickCloak(creep);
    // Stunned by Gorgo's Ground Slam: it stands, and swings at nothing.
    if (creep.stunUntil > tick) {
      creep.attacking = false;
      return;
    }
    if (creep.champion) {
      tickAura(creep);
      creep.frame += 1;
      if ((creep.monsterId === KORATH_ID || isKrampus(creep.monsterId)) && quakeCheck(creep)) {
        moveCreep(creep);
        return;
      }
      if (creep.abilities > 0) tickAbilities(creep);
    }
    if (creep.monsterId === REZGHUL_ID) tickRaise(creep);
    if (creep.friendly) {
      if (creep.behaviour === "decoy") tickDecoyed(creep);
      else if (creep.champion) tickCageChampion(creep);
      else if (creep.hatchedBy >= 0) tickSpurtz(creep);
      else tickDefender(creep);
      return;
    }
    if (creep.behaviour === "heal") {
      tickHealer(creep);
      return;
    }
    if (creep.huntPen >= 0 && huntPenned(creep)) return;
    // A defending Gorgo's Chest Pound has held it its time.
    if (creep.poundBy >= 0 && tick >= creep.poundUntil) releasePound(creep);
    if (defended && fightsBack(creep) && engage(creep)) return;
    if (creep.support) {
      // `move()`, then `tickBBuff` (`MonsterBase.tick`, `Fomor.as:22-32`).
      supportMove(creep);
      supportThink(creep);
      return;
    }

    const target = creep.targetBuilding >= 0 ? buildingOf(creep.targetBuilding) : null;
    const stale =
      !target ||
      target.hp <= 0 ||
      (creep.targetGroup === TARGET_GROUP.RESOURCES && target.looted) ||
      (target.kind === "tower" && !isBunker(target.type) && target.jarred);
    let hunting = true;
    if (creep.targetBuilding >= 0 && stale) {
      loseTarget(creep);
      hunting = findTarget(creep);
    }
    // A champion looks again every 100 of its frames, a flyer never once it has
    // looked (`ChampionBase.as:804`, issue #222); a monster every 150 ticks.
    const lookAgain = creep.champion
      ? !creep.looking && creep.frame % CHAMPION_RETARGET_FRAMES === 0
      : (tick + creep.phase) % RETARGET_TICKS === 0;
    if (hunting && !creep.attacking && lookAgain) {
      hunting = findTarget(creep, true);
    } else if (
      hunting &&
      creep.hunts &&
      creep.targetGroup === TARGET_GROUP.CHAMPIONS &&
      lookAgain &&
      anyHuntable()
    ) {
      // A hunter at a building looks for a creep again all the same (`CreepBase.as:851-852`).
      hunting = findTarget(creep, true);
    }
    if (hunting && creep.targetBuilding < 0) hunting = findTarget(creep);
    if (!hunting) return;
    // A Bolt that blinks spends the tick on its hop (issue #352).
    if (creep.rank > 0 && creep.monsterId === BOLT_ID && tickBlink(creep)) return;

    // A ranged creep or a champion stops as soon as its target is inside its
    // reach, with no wall in the way on foot (`CreepBase.as:735-748`): from
    // the nearest tile (patch 7.9), its range scaled by 1/√2 (pick C, 24 Nov
    // 2026), but a melee champion's one cell, `MELEE_BUILDING_REACH`
    // (patch 7.10). Both are `buildingReach`.
    if (!creep.atTarget && creep.range > 1) {
      const aim = creep.targetBuilding >= 0 ? buildingOf(creep.targetBuilding) : null;
      if (aim && canShootBuilding(creep, aim, buildingReach(creep))) creep.atTarget = true;
    }

    if (creep.atTarget) {
      creep.attacking = true;
      if (creep.attackCooldown <= 0) {
        creep.attackCooldown += swingDelay(creep);
        swing(creep);
      } else {
        creep.attackCooldown -= 1;
      }
    } else {
      creep.attacking = false;
    }
    // Fomor looks for a wounded ally every 100 frames (`Fomor.as:117-126`).
    if (
      creep.champion &&
      creep.monsterId === FOMOR_ID &&
      creep.behaviour === "attack" &&
      creep.frame % FOMOR_LOOK_FRAMES === 0
    ) {
      findBuffTargets(creep);
      if (creep.support && creep.behaviour === "attack") {
        supportThink(creep);
        supportMove(creep);
        return;
      }
    }
    moveCreep(creep);
  };

  /* ── Towers, traps and bunkers ─────────────────────────────────────────── */

  /** Where a tower looks from and how far, squared, with what it may hit. */
  interface TowerScan {
    readonly flags: number;
    readonly x: number;
    readonly y: number;
    readonly reach: number;
  }

  /**
   * How far a tower sees: its range, cut while Krampus's frost aura holds it
   * (`krampusSightCut`), a whole number. What it finds and keeps in its
   * sights; a Quake Tower's blast still reaches its full {@link Tower.range}.
   */
  const sightOf = (tower: Tower): number =>
    tower.sightCut > 0 ? Math.trunc((tower.range * (100 - tower.sightCut)) / 100) : tower.range;

  const scanOf = (tower: Tower): TowerScan => {
    const scan = towerScanPoint(tower.building);
    return {
      flags: towerTargets(tower.building.type),
      x: scan.x,
      y: scan.y,
      reach: sightOf(tower) * sightOf(tower),
    };
  };

  /**
   * The targets it holds that it may still shoot: alive, hittable and in
   * range of the middle of its footprint, where it found them
   * ({@link towerHolds}; deliberately not Flash's anchor, owner's pick B).
   */
  const liveTargets = (tower: Tower, scan: TowerScan): Creep[] => {
    const live: Creep[] = [];
    for (const id of tower.targets) {
      const creep = byCreepId.get(id);
      if (!creep || creep.hp <= 0 || !creep.targetable) continue;
      if (!canHit(scan.flags, creep.flags)) continue;
      if (!towerHolds(creep, tower.building, sightOf(tower))) continue;
      live.push(creep);
    }
    return live;
  };

  /** `FindTargets(count, 1)`: the nearest `count` in range (`BTOWER.as:382-427`). */
  const findTowerTargets = (tower: Tower, scan: TowerScan, count: number): void => {
    const found = index.inRange(sightOf(tower), scan.x, scan.y, scan.flags);
    tower.targets = found.slice(0, count).map((hit) => hit.creep.id);
  };

  /** One shot on a tower's report, and the tick of its first (issue #22). */
  const countShot = (report: TowerReport): void => {
    report.shots += 1;
    if (report.firstShotTick === null) report.firstShotTick = tick;
  };

  const tickTower = (tower: Tower): void => {
    const building = tower.building;
    // Frozen solid by Krampus's blow (beta 10): nothing at all till it thaws.
    if (tower.frozenUntil > tick) return;
    // A frost Eye-ra's area, a frostball or Krampus's Blizzard Stomp: a chilled
    // tower sits out its share of ticks; the stronger chill holds.
    const chill = tower.frostUntil > tick ? tower.frostChill : 0;
    if (chill > 0) {
      tower.chillCount += 100 - chill;
      if (tower.chillCount < 100) return;
      tower.chillCount -= 100;
    } else if (tower.frostUntil > 0) {
      // A frost chill melted: the next one starts its count afresh, as the aura's does.
      tower.frostUntil = 0;
      tower.frostChill = 0;
      tower.chillCount = 0;
    }
    tower.frame += 1;
    // A Spurtz Cannon culls and finishes its burst even once it has fallen (issue #313).
    if (tower.gun) {
      tickSpurtzCannon(tower, tower.gun);
      return;
    }
    if (building.hp <= 0) return;
    // Stunned by Gorgo's Ground Slam: it holds its fire, its clock standing still.
    if (tower.stunUntil > tick || jamHolds(tower)) return;
    const stats = towerStats(building.type, building.level, yard.kind);
    const base = stats?.damage;
    if (stats?.range === undefined || base === undefined) return;
    // Tower Overdrive (fidelity note 19): on the shot before it is cut to a whole number.
    const boost = towerBoost();
    const damage = boost === 1 ? base : base * boost;
    if (building.type === AERIAL_DEFENSE_TYPE) {
      tickSalvo(tower, damage, stats.rate ?? 0, stats.splash ?? 0);
      return;
    }
    // The Frostmaw towers that do not shoot (`frostmaw.ts`): the Spire's and
    // the Beacon's pulses; the Hush Totem only stands (see `hushed`).
    if (building.type === FROST_SPIRE_TYPE) {
      tickSpire(tower, stats.rate ?? 0);
      return;
    }
    if (building.type === AURORA_BEACON_TYPE) {
      tickBeacon(tower, stats.rate ?? 0);
      return;
    }
    if (building.type === HUSH_TOTEM_TYPE) return;
    if (building.type === ROOT_TOWER_TYPE) {
      tickRootTower(tower, stats.rate ?? 0);
      return;
    }
    // A Quake Tower winding up does nothing else, its fire tick standing still.
    if (building.type === QUAKE_TOWER_TYPE && tower.stage === 1) {
      windQuake(tower, damage);
      return;
    }
    rearm(tower, damage, stats.rate ?? 0, stats.splash ?? 0);
    if (building.type === TESLA_TYPE) tickZaps(tower, damage, stats.rate ?? 0);
  };

  /** `BTOWER.TickAttack` (`BTOWER.as:171-229`): count down, then find targets or fire. */
  const rearm = (tower: Tower, damage: number, rate: number, splash: number): void => {
    const building = tower.building;
    tower.fireTick -= 1;
    if (tower.fireTick > 0) return;
    tower.fireTick += rate * TOWER_REARM_MULTIPLIER;

    // On the Vacuum's hose it shoots nothing else till the hose is gone (`BTOWER.as:197-204`).
    if (tower.onHose) {
      if (vacuum) shootHose(tower, damage, splash, towerTargets(building.type));
      else tower.onHose = false;
      return;
    }
    const scan = scanOf(tower);
    // Gorgo's Chest Pound: a taunted tower shoots only him.
    if (tower.tauntBy >= 0) tauntTarget(tower, scan);
    const live = liveTargets(tower, scan);
    if (live.length === 0) {
      // With nobody to shoot, the hose if it can reach it (`:181-185`).
      if (hoseInReach(tower)) {
        tower.onHose = true;
        tower.fireTick = TOWER_ACQUIRE_TICKS;
        return;
      }
      findTowerTargets(tower, scan, 1);
      // Every re-acquire path resets the fire tick to 30 (`BTOWER.as:184`, `:189`, `:220`).
      tower.fireTick = TOWER_ACQUIRE_TICKS;
      return;
    }

    // Every tower's shot is worth less as it is hurt (issue #264, `towerHealthScale`):
    // `int(damage * scale)`, but the Railgun's beam is not truncated (`BUILDING118.as:195`).
    const shot = towerShotDamage(damage, building.hp, building.maxHp);
    for (const creep of live) {
      // A landed jar takes the shot instead (Inferno WP 6.7, `BTOWER.Fire`, `isJard`).
      const jar = crackJar(building);
      if (building.type === TESLA_TYPE) {
        armCoil(tower, creep.id);
        continue;
      }
      if (building.type === QUAKE_TOWER_TYPE) {
        // `INFERNOQUAKETOWER.Fire` (`:128-135`): the wind-up starts. Its jar
        // takes the blow at the end of it ({@link windQuake}).
        tower.stage = 1;
        tower.charge = 0;
        continue;
      }
      if (jar && hitJar(tower, jar, damage)) continue;
      countShot(tower.report);
      if (building.type === ICICLE_LANCE_TYPE) {
        fireLance(tower, creep, shot);
        continue;
      }
      if (building.type === LASER_TYPE) {
        fireLaser(tower, creep, shot, splash);
        continue;
      }
      if (building.type === RAILGUN_TYPE) {
        fireRailgun(tower, creep, damage * towerHealthScale(building.hp, building.maxHp));
        continue;
      }
      // The Magma Tower's fireball is such a shell (`INFERNO_MAGMA_TOWER.as:56-79`):
      // one target, no splash. Its `FlameEffect` (`:81-89`) is a listener
      // nothing ever adds, so a creep it hits does not burn.
      fireShell(tower, creep, shot, splash, shellBlastTargets(building.type));
    }
  };

  /** A pulse tower's countdown (Spire, Beacon): true on the tick it pulses. */
  const pulses = (tower: Tower, rate: number): boolean => {
    tower.fireTick -= 1;
    if (tower.fireTick > 0) return false;
    tower.fireTick += Math.max(1, rate * TOWER_REARM_MULTIPLIER);
    return true;
  };

  /** The attackers a Frostmaw tower reaches now, nearest first. */
  const frostmawReach = (tower: Tower): Creep[] => {
    const scan = scanOf(tower);
    const found: Creep[] = [];
    for (const hit of index.inRange(sightOf(tower), scan.x, scan.y, scan.flags)) {
      if (hit.creep.hp > 0 && hit.creep.targetable) found.push(hit.creep);
    }
    return found;
  };

  /**
   * A Frost Spire (`frostmaw.ts`): every pulse, each attacker in reach is
   * slowed for a second; once it has had monsters in reach for its level's
   * freeze time, a freeze pulse holds them all solid. With nobody in reach
   * the freeze clock starts again.
   */
  const tickSpire = (tower: Tower, rate: number): void => {
    if (!pulses(tower, rate)) return;
    const found = frostmawReach(tower);
    if (found.length === 0) {
      tower.charge = 0;
      return;
    }
    const level = tower.building.level;
    tower.charge += Math.max(1, rate * TOWER_REARM_MULTIPLIER);
    if (tower.charge >= ticks(spireFreezeEverySeconds(level))) {
      tower.charge = 0;
      countShot(tower.report);
      visual.push({
        kind: "frostPulse",
        tick,
        towerId: tower.building.id,
        what: "freeze",
        radius: sightOf(tower),
      });
      const hold = ticks(spireFreezeSeconds(level));
      for (const creep of found) freezeCreep(creep, hold);
    }
    const slow = spireSlow(level);
    const slowTicks = ticks(SPIRE_SLOW_SECONDS);
    for (const creep of found) chillCreep(creep, slow, slowTicks);
  };

  /**
   * Frozen solid for `hold` ticks: it stands and swings at nothing (a
   * stun), unless it shrugs stuns off.
   */
  const freezeCreep = (creep: Creep, hold: number): void => {
    if (creep.hp <= 0 || creep.gone) return;
    if (shrugsOff(creep, "stun")) return;
    creep.stunUntil = Math.max(creep.stunUntil, tick + hold);
    creep.iceUntil = Math.max(creep.iceUntil, tick + hold);
    creep.attacking = false;
  };

  /** Whether a Root Tower's roots hold this creep now; they let go if the tower falls. */
  const rooted = (creep: Creep): boolean => {
    if (creep.rootUntil <= tick) return false;
    // A trap is gone the moment it goes off (`fired`): its roots hold their time
    // out. No field of its own on `Creep`: one more made every battle four times
    // as slow on the server (31 Dec 2026).
    const by = buildingOf(creep.rootBy);
    return by !== null && (by.fired || by.hp > 0);
  };

  /**
   * Whether a Root Tower may hold this creep: on foot, not Krampus, not
   * mid-hop, and long enough free of the last roots.
   */
  const canRoot = (creep: Creep): boolean =>
    creep.hp > 0 &&
    !creep.gone &&
    creep.targetable &&
    !creep.flying &&
    !isKrampus(creep.monsterId) &&
    creep.hopStart < 0 &&
    (creep.rootBy < 0 || tick >= creep.rootUntil + ticks(ROOT_IMMUNE_SECONDS));

  /** Holds a creep that {@link canRoot} to its spot, by a Root Tower or a trap. */
  const root = (creep: Creep, by: number): void => {
    const share = creep.champion ? ROOT_CHAMPION_SHARE : 1;
    creep.rootUntil = tick + ticks(ROOT_HOLD_SECONDS * share);
    creep.rootBy = by;
    const { ix, iy } = creep;
    visual.push({ kind: "root", tick, towerId: by, creepId: creep.id, ix, iy });
  };

  /**
   * A Root Tower's throw (`brukkarg.ts`): the nearest
   * {@link ROOT_TARGETS} it may hold are rooted to the spot; a Gorgo whose
   * Chest Pound holds the tower takes the throw alone. With nobody to hold it
   * looks again soon, its throw kept.
   */
  const tickRootTower = (tower: Tower, rate: number): void => {
    tower.fireTick -= 1;
    if (tower.fireTick > 0) return;
    const scan = scanOf(tower);
    const taunted = tower.tauntBy >= 0 && tower.tauntUntil > tick;
    const caught = index
      .inRange(sightOf(tower), scan.x, scan.y, scan.flags)
      .map((hit) => hit.creep)
      .filter((creep) => canRoot(creep) && (!taunted || creep.id === tower.tauntBy))
      .slice(0, ROOT_TARGETS);
    if (caught.length === 0) {
      tower.fireTick = TOWER_ACQUIRE_TICKS;
      return;
    }
    tower.fireTick = rate * TOWER_REARM_MULTIPLIER;
    countShot(tower.report);
    const towerId = tower.building.id;
    for (const creep of caught) {
      root(creep, towerId);
    }
  };

  /**
   * An Aurora Beacon (`frostmaw.ts`): every pulse it heals each standing
   * building in reach, never itself or another Beacon, a trap or past the
   * health it began the battle with, and each defender in reach.
   */
  const tickBeacon = (tower: Tower, rate: number): void => {
    if (!pulses(tower, rate)) return;
    const beacon = tower.building;
    const at = towerScanPoint(beacon);
    const reach = tower.range * tower.range;
    const amount = beaconBuildingHeal(beacon.level);
    let healed = false;
    for (const other of yard.buildings) {
      if (other === beacon || other.type === AURORA_BEACON_TYPE || other.trap) continue;
      if (other.hp <= 0) continue;
      const cap = healthAtStart.get(other.id) ?? other.maxHp;
      if (other.hp >= cap) continue;
      const mid = towerScanPoint(other);
      const dx = mid.x - at.x;
      const dy = mid.y - at.y;
      if (dx * dx + dy * dy > reach) continue;
      other.hp = healthAfter(Math.min(cap, other.hp + amount));
      end.changed(other);
      healed = true;
    }
    const mend = beaconDefenderHeal(beacon.level);
    for (const creep of creeps) {
      if (!creep.friendly || creep.hp <= 0 || creep.gone || creep.hp >= creep.maxHp) continue;
      const dx = creep.x - at.x;
      const dy = creep.y - at.y;
      if (dx * dx + dy * dy > reach) continue;
      if (restore(creep, mend) > 0) healed = true;
    }
    if (!healed) return;
    countShot(tower.report);
    const radius = tower.range;
    visual.push({ kind: "frostPulse", tick, towerId: beacon.id, what: "heal", radius });
  };

  /**
   * An Icicle Lance's shot (`frostmaw.ts`): an icicle from its scan point
   * along the line through `creep`, out to its range. It goes through the
   * first {@link lancePierce} attackers within {@link LANCE_HALF_WIDTH} of
   * that line, nearest first: the first takes `shot`, each after it
   * {@link LANCE_PIERCE_KEEP}% of the one before. All land at once.
   */
  const fireLance = (tower: Tower, creep: Creep, shot: number): void => {
    const building = tower.building;
    const from = towerScanPoint(building);
    const dx = creep.x - from.x;
    const dy = creep.y - from.y;
    const length = Math.sqrt(dx * dx + dy * dy);
    const ux = length > 0 ? dx / length : 1;
    const uy = length > 0 ? dy / length : 0;
    const reach = sightOf(tower);
    const along: Array<{ readonly creep: Creep; readonly t: number }> = [];
    for (const hit of index.inRange(reach, from.x, from.y, towerTargets(building.type))) {
      const other = hit.creep;
      if (other.hp <= 0 || !other.targetable) continue;
      const ox = other.x - from.x;
      const oy = other.y - from.y;
      const t = ox * ux + oy * uy;
      if (t <= 0) continue;
      if (Math.abs(ox * uy - oy * ux) > LANCE_HALF_WIDTH) continue;
      along.push({ creep: other, t });
    }
    along.sort((one, other) => one.t - other.t || one.creep.id - other.creep.id);
    const pierce = lancePierce(building.level);
    const hits = along.slice(0, pierce);
    let dealt = shot;
    for (const { creep: other } of hits) {
      const before = other.hp;
      tower.report.damageDealt += towerHurt(tower.report, other, Math.trunc(dealt));
      if (before > 0 && other.hp <= 0) tower.report.kills += 1;
      dealt = (dealt * LANCE_PIERCE_KEEP) / 100;
    }
    const stop = hits.length >= pierce ? (hits[hits.length - 1]?.t ?? reach) : reach;
    visual.push({
      kind: "shot",
      tick,
      towerId: building.id,
      creepId: creep.id,
      ix: creep.ix,
      iy: creep.iy,
      icicle: {
        fromIx: from.x,
        fromIy: from.y,
        toIx: from.x + ux * stop,
        toIy: from.y + uy * stop,
      },
    });
  };

  /**
   * A Snowball Mortar's snowball has landed (`frostmaw.ts`): every attacker
   * in its splash round where it burst is slowed its level's share for
   * {@link MORTAR_SLOW_SECONDS}.
   */
  const snowSplash = (shell: TowerShell, x: number, y: number): void => {
    const slow = mortarSlow(shell.tower.building.level);
    const hold = ticks(MORTAR_SLOW_SECONDS);
    for (const hit of index.inRange(Math.max(shell.splash, 1), x, y, shell.flags)) {
      chillCreep(hit.creep, slow, hold);
    }
  };

  /**
   * A Rime Wall's second (`frostmaw.ts`): each standing one that has rested
   * {@link RIME_REFREEZE_DELAY_SECONDS} since its last hit refreezes
   * {@link RIME_REFREEZE_PER_SECOND}, up to full.
   */
  const tickRimeWalls = (): void => {
    const rest = ticks(RIME_REFREEZE_DELAY_SECONDS);
    for (const wall of rimeWalls) {
      if (wall.hp <= 0 || wall.hp >= wall.maxHp) continue;
      const hit = rimeHitAt.get(wall.id);
      if (hit !== undefined && tick - hit < rest) continue;
      wall.hp = healthAfter(Math.min(wall.maxHp, wall.hp + RIME_REFREEZE_PER_SECOND));
      end.changed(wall);
    }
  };

  /**
   * One tick of a Quake Tower's wind-up (`INFERNOQUAKETOWER.TickAttack`,
   * `:107-122`), and its quake on the tick after the strip's last cell
   * (`DelayedFire`, `:137-159`): a landed jar takes the blow instead.
   */
  const windQuake = (tower: Tower, damage: number): void => {
    tower.quakeFrame += 1;
    const step =
      tower.quakeFrame % QUAKE_FRAME_TICKS === 0 || tower.charge >= QUAKE_ANIM_FRAMES - 4;
    if (!step) return;
    if (tower.charge < QUAKE_ANIM_FRAMES) {
      // `AnimFrame(false)` draws the cell before the tick moves on.
      visual.push({ kind: "towerCell", tick, towerId: tower.building.id, cell: tower.charge });
      tower.charge += 1;
      return;
    }
    tower.stage = 0;
    const jar = jarOn(tower.building);
    if (jar && hitJar(tower, jar, damage)) return;
    quakeTower(tower, Math.trunc(damage));
  };

  /**
   * `INFERNOQUAKETOWER.Quake` (`:161-189`): every creep on the ground or unseen
   * within the range of the scan point takes {@link quakeDamage}. The tower's
   * health does not weaken it. A Vacuum hose within range of the tower's
   * `_position` takes `int(power / range * (range - d))`, `d` the tower to the
   * Town Hall the hose is on (`:183-187`), with no floor.
   */
  const quakeTower = (tower: Tower, power: number): void => {
    countShot(tower.report);
    visual.push({ kind: "towerQuake", tick, towerId: tower.building.id, radius: tower.range });
    const scan = towerScanPoint(tower.building);
    for (const hit of index.inRange(tower.range, scan.x, scan.y, QUAKE_TARGETS)) {
      const creep = hit.creep;
      const before = creep.hp;
      const dealt = quakeDamage(power, tower.range, hit.dist, creep.hp);
      tower.report.damageDealt += towerHurt(tower.report, creep, dealt);
      if (before > 0 && creep.hp <= 0) tower.report.kills += 1;
    }
    const hose = vacuum;
    if (!hose) return;
    const building = tower.building;
    const x = hose.target.sx - building.sx;
    const y = vacuumHoseY(hose.target.sy, tick - hose.droppedAt) - building.sy;
    if (Math.sqrt(x * x + y * y) >= tower.range) return;
    const hallY = hose.target.sy - building.sy;
    const hall = Math.sqrt(x * x + hallY * hallY);
    hose.health -= Math.trunc((power / tower.range) * (tower.range - hall));
  };

  /**
   * A shell at `creep` carrying `shot`. A tower in {@link SHELL_TOP} sends it
   * flying ({@link tickTowerShells}); any other hurts at once, its blast too.
   */
  const fireShell = (
    tower: Tower,
    creep: Creep,
    shot: number,
    splash: number,
    flags: number,
  ): void => {
    visual.push({
      kind: "shot",
      tick,
      towerId: tower.building.id,
      creepId: creep.id,
      ix: creep.ix,
      iy: creep.iy,
    });
    const building = tower.building;
    const top = SHELL_TOP[building.type];
    if (top !== undefined) {
      // `PROJECTILES.Spawn(new Point(_mc.x, _mc.y + _top), ...)` (`BUILDING20.as:43`
      // and the others), or `FIREBALLS.Spawn2` for the Magma Tower.
      const rise = building.type === 21 && yard.kind === "inferno" ? SNIPER_INFERNO_TOP : top;
      const fireball = building.type === MAGMA_TOWER_TYPE;
      towerShells.push({
        tower,
        target: creep,
        x: building.sx,
        y: building.sy + rise,
        stepX: 0,
        stepY: 0,
        frame: 4,
        speed: towerStats(building.type, building.level, yard.kind)?.speed ?? 0,
        damage: shot,
        // A `FIREBALL` at a flyer has no blast (`FIREBALLS.as:103-108`).
        splash: fireball && creep.flying ? 0 : splash,
        flags,
        exact: fireball,
      });
      return;
    }
    hurtOnTarget(tower.report, creep, shot, splash, flags);
  };

  /**
   * `shot` on `creep` itself, then its blast round it, if any: an instant
   * shot's, or a shell's with {@link SHELL_BLASTS_WHERE_IT_LANDS} off.
   */
  const hurtOnTarget = (
    report: TowerReport,
    creep: Creep,
    shot: number,
    splash: number,
    flags: number,
  ): void => {
    const before = creep.hp;
    report.damageDealt += towerHurt(report, creep, shot);
    if (before > 0 && creep.hp <= 0) report.kills += 1;
    if (splash <= 0) return;
    // `DealLinearAEDamage` over the blast, with its floor of a fifth (`:340-389`),
    // of what the shell carries.
    for (const hit of index.inRange(splash, creep.x, creep.y, flags, creep.id)) {
      const linear = (shot / splash) * (splash - hit.dist);
      const dealt = Math.max(linear, shot / 5);
      const health = hit.creep.hp;
      report.damageDealt += towerHurt(report, hit.creep, dealt);
      if (health > 0 && hit.creep.hp <= 0) report.kills += 1;
    }
  };

  /**
   * `PROJECTILES.Tick` then `FIREBALLS.Tick` for the towers' shells, after the
   * creeps, in the order fired (`GLOBAL.as:1290-1291`). A shell whose target
   * has died is gone, its blast with it (`PROJECTILE.as:20-23`); the
   * Magma's `FIREBALL` flies on to land on nothing (`FIREBALL.as:142-146`),
   * which comes to the same. One whose target has left the field is gone too.
   */
  const tickTowerShells = (): void => {
    if (towerShells.length === 0) return;
    // The blasts look for creeps where they stand now, after their moves.
    index.rebuild(creeps);
    let write = 0;
    for (let read = 0; read < towerShells.length; read += 1) {
      const shell = towerShells[read] as TowerShell;
      if (flyShell(shell)) continue;
      towerShells[write] = shell;
      write += 1;
    }
    towerShells.length = write;
  };

  /**
   * One loop of a shell (`PROJECTILE.Tick` and `Move`, `PROJECTILE.as:18-53`):
   * the distance to its target, as a whole number, then its move, then that
   * distance less the move, whole again; within its `speed`, it lands. True
   * once it is done with.
   */
  const flyShell = (shell: TowerShell): boolean => {
    shell.frame += 1;
    const target = shell.target;
    if (target.hp <= 0 || target.gone) return true;
    const at = screenPointOf(target.ix, target.iy);
    // A flyer is aimed at where it is drawn, its altitude up (`PROJECTILE.as:24`).
    const lift = target.flying ? (FLYER_ALTITUDES[target.monsterId] ?? FLYER_ALTITUDE) : 0;
    const aimX = shell.exact ? at.x : Math.trunc(at.x);
    const aimY = (shell.exact ? at.y : Math.trunc(at.y)) - lift;
    const toX = aimX - shell.x;
    const toY = aimY - shell.y;
    const length = Math.sqrt(toX * toX + toY * toY);
    const step = shell.speed * 0.5;
    if (shell.frame % SHELL_AIM_FRAMES === 0) {
      // `cos(atan2(dy, dx))` and its sine: the unit vector (note 2); `atan2(0, 0)` is 0.
      shell.stepX = length > 0 ? (toX / length) * step : step;
      shell.stepY = length > 0 ? (toY / length) * step : 0;
    }
    shell.x += shell.stepX;
    shell.y += shell.stepY;
    if (Math.trunc(Math.trunc(length) - step) > shell.speed) return false;
    landShell(shell);
    return true;
  };

  /**
   * A shell lands. With a blast, `PROJECTILE.Splash` (`PROJECTILE.as:63-68`):
   * `DealLinearAEDamage` round the point it went off at, which is up to its
   * `speed` short of the target and, at a flyer, up in the air, so the target
   * takes only its share like the rest (`Targeting.as:340-389`). Without one,
   * or with {@link SHELL_BLASTS_WHERE_IT_LANDS} off, the target takes the shot.
   */
  const landShell = (shell: TowerShell): void => {
    const report = shell.tower.report;
    const target = shell.target;
    const snowball = shell.tower.building.type === SNOWBALL_MORTAR_TYPE;
    if (shell.splash <= 0 || !blastWhereItLands) {
      hurtOnTarget(report, target, shell.damage, shell.splash, shell.flags);
      if (snowball) snowSplash(shell, target.x, target.y);
      return;
    }
    const radius = shell.splash;
    const centre = fromIso(shell.x, shell.y);
    if (snowball) snowSplash(shell, centre.x, centre.y);
    for (const hit of index.inRange(radius, centre.x, centre.y, shell.flags)) {
      const dist = Math.trunc(hit.dist);
      if (radius < dist) continue;
      const linear = Math.trunc((shell.damage / radius) * (radius - dist));
      const dealt = Math.max(linear, Math.trunc(shell.damage / 5));
      const before = hit.creep.hp;
      report.damageDealt += towerHurt(report, hit.creep, dealt);
      if (before > 0 && hit.creep.hp <= 0) report.kills += 1;
    }
  };

  /**
   * A Spurtz Cannon's loop (issue #313, `SpurtzCannon.TickAttack`,
   * `SpurtzCannon.as:109-118`): its `TickFast` cull, standing or not, then
   * `BTOWER.TickAttack`'s reload, the barrel, the aim and a shot. Flash's goes
   * on turning and firing out its burst once it has fallen; ours stops dead,
   * the owner's call (2026-10-06).
   */
  const tickSpurtzCannon = (tower: Tower, gun: SpurtzGun): void => {
    const building = tower.building;
    cullSpurtz(tower, gun);
    if (building.hp <= 0) return;
    // Stunned by Gorgo's Ground Slam: as every tower, it holds its fire, its
    // reload, its barrel and its jar standing still (B10-15).
    if (tower.stunUntil > tick) return;
    if (jamHolds(tower)) {
      // Its breaking jar still finishes its strip, which this loop alone runs.
      const jar = jars.size > 0 ? jars.get(building.id) : undefined;
      if (jar) tickJar(jar);
      return;
    }
    const stats = towerStats(building.type, building.level, yard.kind);
    const base = stats?.damage;
    if (stats?.range === undefined || base === undefined) return;
    const boost = towerBoost();
    const damage = boost === 1 ? base : base * boost;

    tower.fireTick -= 1;
    if (tower.fireTick <= 0) {
      tower.fireTick += rateOf(building.type, stats.rate) * TOWER_REARM_MULTIPLIER;
      const scan = scanOf(tower);
      const live = liveTargets(tower, scan).length > 0;
      // `FindTargets` keeps the list it had when it finds nobody (`BTOWER.as:395-426`).
      const found = index.inRange(sightOf(tower), scan.x, scan.y, scan.flags);
      if (found.length > 0) {
        gun.targets = found.slice(0, SPURTZ_MAX_TARGETS).map((hit) => hit.creep);
        tower.targets = gun.targets.map((creep) => creep.id);
      } else {
        tower.targets = [];
      }
      if (!live) {
        tower.fireTick = TOWER_ACQUIRE_TICKS;
      } else if (gun.targets.length > 0) {
        // `Fire` on every target held: each takes the nearest ten again and
        // aims at the one it was handed, so the last of them wins (`:83-91`).
        gun.target = gun.targets[gun.targets.length - 1] as Creep;
        gun.index = 0;
        tower.shotsFired = 0;
        aimSpurtz(tower, gun);
        crackJar(building);
      }
    }
    // `BTOWER.TickAttack` ends with `TickJar`, before the Spurtz's own shot (Inferno WP 6.7).
    const own = jars.size > 0 ? jars.get(building.id) : undefined;
    if (own) tickJar(own);

    // `updateTarget` (`:120-131`): only the first in the list has to be alive.
    const first = gun.targets[0];
    if (!first || first.hp <= 0 || first.gone) {
      gun.target = null;
    } else if (
      Math.abs(gun.aim - gun.barrel) <= SPURTZ_SWITCH_ANGLE &&
      gun.targets.length > 1
    ) {
      gun.index = (gun.index + 1) % gun.targets.length;
      gun.target = gun.targets[gun.index] as Creep;
      aimSpurtz(tower, gun);
    }
    if (!gun.target) return;
    gun.barrel = turnSpurtzBarrel(gun.barrel, gun.aim);
    if (
      tower.fireTick % SPURTZ_SHOT_TICKS === 0 &&
      tower.shotsFired < (stats.shots ?? 0) &&
      (Math.abs(gun.aim - gun.barrel) <= SPURTZ_START_ANGLE || tower.shotsFired > 0)
    ) {
      // A landed jar takes it, and the burst does not count it (`shootJar`, `:173-201`).
      const jar = jarOn(building);
      if (jar) hitJar(tower, jar, damage);
      else if (tower.jamUntil <= tick)
        shootSpurtz(tower, gun, gun.target, damage, stats.speed ?? 0);
    }
  };

  /** `setAngleToTarget` (`:141-144`): from just above the anchor to where the target is drawn. */
  const aimSpurtz = (tower: Tower, gun: SpurtzGun): void => {
    if (!gun.target) return;
    const at = screenPointOf(gun.target.ix, gun.target.iy);
    gun.aim = seriesAtan2Degrees(
      tower.building.sy + SPURTZ_MUZZLE_RISE - Math.trunc(at.y),
      tower.building.sx - Math.trunc(at.x),
    );
  };

  /**
   * `shoot` (`:173-191`): a shell down the barrel as far as the target is,
   * scattered, from the muzzle; `FIREBALLS.Spawn2` then the random scale.
   */
  const shootSpurtz = (
    tower: Tower,
    gun: SpurtzGun,
    target: Creep,
    damage: number,
    speed: number,
  ): void => {
    const building = tower.building;
    const at = screenPointOf(target.ix, target.iy);
    const dx = Math.trunc(at.x) - building.sx;
    const dy = Math.trunc(at.y) - building.sy;
    const distance = Math.sqrt(dx * dx + dy * dy);
    // `barrel + 180` degrees: its cosine and sine are the barrel's, negated.
    const radians = gun.barrel * (Math.PI / 180);
    const scatter = distance * SPURTZ_SCATTER;
    const toX = building.sx - seriesCos(radians) * distance + (rng.float() * scatter * 2 - scatter);
    const toY = building.sy - seriesSin(radians) * distance + (rng.float() * scatter * 2 - scatter);
    const fromX = building.sx;
    const fromY = building.sy - SPURTZ_MUZZLE_RISE;
    const scale = rng.float() * SPURTZ_SCALE_SPREAD + SPURTZ_SCALE_MIN;
    // It flies at `speed * 0.5` along its heading; `atan2(0, 0)` is 0, along +x.
    const headX = toX - fromX;
    const headY = toY - fromY;
    const length = Math.sqrt(headX * headX + headY * headY);
    const step = speed * 0.5;
    const shell: SpurtzShell = {
      tower,
      x: fromX,
      y: fromY,
      toX,
      toY,
      stepX: length > 0 ? (headX / length) * step : step,
      stepY: length > 0 ? (headY / length) * step : 0,
      step,
      speed,
      damage: towerShotDamage(damage, building.hp, building.maxHp),
      scale,
    };
    spurtzShells.push(shell);
    tower.shotsFired += 1;
    countShot(tower.report);
    // It lands on the first loop its distance left is within `speed`; the first
    // of those loops is this one (`FIREBALLS.Tick` runs after the towers).
    const flight = step > 0 ? Math.max(1, Math.ceil((length - speed) / step)) : 1;
    // Where it goes off, which falls short of where it was fired by up to `speed`.
    const landX = fromX + shell.stepX * flight;
    const landY = fromY + shell.stepY * flight;
    visual.push({
      kind: "shot",
      tick,
      towerId: building.id,
      creepId: target.id,
      ix: landX / 2 + landY,
      iy: landY - landX / 2,
      lob: {
        fromIx: fromX / 2 + fromY,
        fromIy: fromY - fromX / 2,
        toIx: landX / 2 + landY,
        toIy: landY - landX / 2,
        landTick: tick + flight - 1,
        scale,
      },
    });
  };

  /**
   * `FIREBALLS.Tick` for the Spurtz shells, after the towers, in the order
   * they were fired (`FIREBALL.as:92-141`): each moves, and lands once its
   * distance left, less this move, is within its `speed`.
   */
  const tickSpurtzShells = (): void => {
    if (spurtzShells.length === 0) return;
    let write = 0;
    for (let read = 0; read < spurtzShells.length; read += 1) {
      const shell = spurtzShells[read] as SpurtzShell;
      const left = Math.sqrt((shell.toX - shell.x) ** 2 + (shell.toY - shell.y) ** 2);
      shell.x += shell.stepX;
      shell.y += shell.stepY;
      if (left - shell.step <= shell.speed) {
        landSpurtzShell(shell);
        continue;
      }
      spurtzShells[write] = shell;
      write += 1;
    }
    spurtzShells.length = write;
  };

  /**
   * `collidedWithTarget` (`SpurtzCannon.as:226-244`). Flash's blast borrows
   * the cannon's most recent shell, `_projectile`, for its size, its damage
   * and the height on screen it goes off at; ours is the landing shell's own,
   * the owner's call (2026-10-06). Ground attackers inside take
   * `DealLinearAEDamage` with its floor of a fifth, in whole points
   * (`Targeting.as:340-389`); then half the time a Spurtz hatches.
   */
  const landSpurtzShell = (shell: SpurtzShell): void => {
    const tower = shell.tower;
    const radius = spurtzBlastRadius(shell.scale);
    const centre = fromIso(shell.x, shell.y);
    const report = tower.report;
    for (const hit of index.inRange(radius, centre.x, centre.y, oldStyleTargets(0))) {
      const dist = Math.trunc(hit.dist);
      if (radius < dist) continue;
      const linear = Math.trunc((shell.damage / radius) * (radius - dist));
      const dealt = Math.max(linear, Math.trunc(shell.damage / 5));
      const before = hit.creep.hp;
      report.damageDealt += towerHurt(report, hit.creep, dealt);
      if (before > 0 && hit.creep.hp <= 0) report.kills += 1;
    }
    // Flash rolls `Math.random() > 0.5`; a chance c hatches above 1 - c, so
    // Flash's own chance draws and decides exactly as before.
    if (rng.float() > 1 - spurtzHatch.chance && broodRoom(tower)) {
      pendingSpurtz.push({ tower, x: Math.trunc(shell.x), y: Math.trunc(shell.y) });
    }
  };

  /** Whether this cannon may hatch another Spurtz under {@link spurtzHatch}'s `most`. */
  const broodRoom = (tower: Tower): boolean => {
    if (!Number.isFinite(spurtzHatch.most)) return true;
    const alive = tower.gun?.hatched.filter((one) => one.hp > 0 && !one.gone).length ?? 0;
    const waiting = pendingSpurtz.filter((one) => one.tower === tower).length;
    return alive + waiting < spurtzHatch.most;
  };

  /**
   * `killSpurts` (`SpurtzCannon.as:98-107`), from its `TickFast`: once a 40 fps
   * frame, standing or not, each Spurtz past {@link SPURTZ_CULL_FRAMES} frames
   * dies if it has nobody to fight, else one time in ten.
   */
  const cullSpurtz = (tower: Tower, gun: SpurtzGun): void => {
    if (tower.frame % SPURTZ_CULL_TICKS !== 0) return;
    for (let at = gun.hatched.length - 1; at >= 0; at -= 1) {
      const spurtz = gun.hatched[at] as Creep;
      if (
        tick - spurtz.born > SPURTZ_CULL_FRAMES &&
        (rng.float() > SPURTZ_CULL_ROLL || spurtz.targetCreep < 0) &&
        spurtz.hp > 0
      ) {
        spurtz.hp = 0;
        spurtz.gone = true;
        recordDeath(spurtz);
        onDeath(spurtz);
      }
      if (spurtz.hp <= 0 || spurtz.gone) gun.hatched.splice(at, 1);
    }
  };

  /**
   * The Aerial Defense Tower's reload and salvo (issue #265,
   * {@link AERIAL_DEFENSE_TYPE}, `BUILDING115.as:40-96`).
   */
  const tickSalvo = (tower: Tower, damage: number, rate: number, splash: number): void => {
    const building = tower.building;
    const salvo = aerialSalvo(building.level);
    if (tower.stage === 1) {
      tower.fireTick -= 1;
      if (tower.fireTick > 0) return;
      tower.stage = 2;
      tower.shotsFired = 0;
      tower.fireTick += rate * TOWER_REARM_MULTIPLIER;
    }
    const scan = scanOf(tower);
    // The Vacuum's hose comes before any creep (`BUILDING115.as:61-69`, Inferno WP 6.6).
    if (hoseInReach(tower)) {
      tower.onHose = true;
      tower.fireTick = TOWER_ACQUIRE_TICKS;
    } else if (liveTargets(tower, scan).length === 0) {
      tower.onHose = false;
      findTowerTargets(tower, scan, salvo);
      tower.fireTick = TOWER_ACQUIRE_TICKS;
    }
    // Flash fires at a hose that is gone and throws; ours goes back to its creeps.
    if (!vacuum) tower.onHose = false;
    if (!tower.onHose && tower.targets.length === 0) return;
    if (tower.shotsFired >= salvo) {
      tower.stage = 1;
      return;
    }
    if (tower.frame % AERIAL_SHOT_TICKS !== 0) return;
    if (tower.onHose) {
      tower.shotsFired += 1;
      shootHose(tower, damage, splash, scan.flags);
      return;
    }
    const aim = tower.targets[tower.shotsFired % tower.targets.length] as number;
    const creep = byCreepId.get(aim);
    // A target found dead costs the frame its shot; the tower looks again (`:84-93`).
    if (!creep || creep.hp <= 0) {
      findTowerTargets(tower, scan, salvo);
      return;
    }
    tower.shotsFired += 1;
    const jar = crackJar(building);
    if (jar && hitJar(tower, jar, damage)) return;
    countShot(tower.report);
    const shot = towerShotDamage(damage, building.hp, building.maxHp);
    fireShell(tower, creep, shot, splash, scan.flags);
  };

  /**
   * The Tesla's `Fire` (`BUILDING25.as:84-96`): it names its target, and an
   * idle coil starts to charge ({@link TESLA_TYPE}, issue #266).
   */
  const armCoil = (tower: Tower, creepId: number): void => {
    tower.zapTarget = creepId;
    if (tower.stage !== 0) return;
    tower.stage = 1;
    visual.push({ kind: "charge", tick, towerId: tower.building.id });
  };

  /**
   * The Tesla leaves its zaps for the wind-down (drawing only, {@link BattleVisualEvent}
   * `coilRest`). Spent, it can charge again once the wind-down is over, a cell
   * every second frame, at the first `Fire` after, one a reload apart.
   */
  const restCoil = (tower: Tower, rate: number, spent: boolean): void => {
    tower.stage = 3;
    const windTicks = ((TESLA_WIND_END - tower.charge) * 2 + 1) * TESLA_TICKS_PER_FRAME;
    const reload = Math.max(rate * TOWER_REARM_MULTIPLIER, TOWER_ACQUIRE_TICKS);
    visual.push({
      kind: "coilRest",
      tick,
      towerId: tower.building.id,
      rearmBy: spent ? tick + windTicks + reload : null,
    });
  };

  /**
   * A Twin Tesla's second monster (`brukkarg.ts`): the nearest other one it
   * may shoot, or null. Under a Chest Pound it has eyes for its Gorgo only.
   */
  const twinTargetOf = (tower: Tower, first: Creep): Creep | null => {
    if (tower.tauntBy >= 0 && tower.tauntUntil > tick) return null;
    const scan = scanOf(tower);
    for (const { creep } of index.inRange(sightOf(tower), scan.x, scan.y, scan.flags)) {
      if (creep.id !== first.id && creep.hp > 0 && !creep.gone && creep.targetable) return creep;
    }
    return null;
  };

  /** The Tesla's `TickFast`, once a frame: charge, zaps, wind-down (`BUILDING25.as:98-203`). */
  const tickZaps = (tower: Tower, damage: number, rate: number): void => {
    if (tower.frame % TESLA_TICKS_PER_FRAME !== 0) return;
    const frame = tower.frame / TESLA_TICKS_PER_FRAME;
    if (tower.stage === 1) {
      tower.charge += 1;
      if (tower.charge === TESLA_CHARGE_END) {
        tower.stage = 2;
        tower.shotsFired = 0;
      }
      return;
    }
    if (tower.stage === 3) {
      if (frame % 2 !== 0) return;
      tower.charge += 1;
      if (tower.charge === TESLA_WIND_END) {
        tower.charge = 0;
        tower.stage = 0;
      }
      return;
    }
    if (tower.stage !== 2) return;
    tower.charge += 1;
    if (tower.charge === TESLA_LOOP_END) tower.charge = TESLA_CHARGE_END;
    if (frame % TESLA_ZAP_FRAMES !== 0) return;
    const building = tower.building;
    const target = byCreepId.get(tower.zapTarget);
    // It zaps the creep it named wherever that is now; a dead one takes nothing.
    // Named none, it zaps the Vacuum's hose while it can reach it (`:137-152`).
    const zapsHose = tower.onHose && tower.zapTarget < 0 && hoseInReach(tower);
    // With anything to zap, a landed jar takes the zap first (`:130-136`, Inferno WP 6.7).
    const jar = tower.targets.length > 0 || tower.onHose ? jarOn(building) : null;
    if (jar) {
      hitJar(tower, jar, damage);
    } else if ((tower.targets.length > 0 || tower.onHose) && target && target.hp > 0) {
      countShot(tower.report);
      const twin = options.brukkarg?.twinTesla === true ? twinTargetOf(tower, target) : null;
      const whole = towerShotDamage(damage, building.hp, building.maxHp);
      const zap = twin ? Math.trunc((whole * TWIN_TESLA_PERCENT) / 100) : whole;
      for (const zapped of twin ? [target, twin] : [target]) {
        if (zapped.hp <= 0) continue;
        visual.push({
          kind: "shot",
          tick,
          towerId: building.id,
          creepId: zapped.id,
          ix: zapped.ix,
          iy: zapped.iy,
        });
        tower.report.damageDealt += towerHurt(tower.report, zapped, zap);
        if (zapped.hp <= 0) tower.report.kills += 1;
      }
    } else if (zapsHose && vacuum) {
      countShot(tower.report);
      vacuum.health -= towerShotDamage(damage, building.hp, building.maxHp);
    }
    tower.shotsFired += 1;
    if (tower.shotsFired >= rate) {
      restCoil(tower, rate, true);
      return;
    }
    // On the hose it stays on it while it can reach it, else it looks for creeps
    // (`:161-173`); one whose creep is gone turns to the hose if it can (`:174-177`).
    if (tower.onHose) {
      if (hoseInReach(tower)) return;
      findTowerTargets(tower, scanOf(tower), 1);
      if (tower.targets.length === 0) restCoil(tower, rate, false);
      return;
    }
    if (target && target.hp > 0 && target.targetable) return;
    if (hoseInReach(tower)) {
      tower.onHose = true;
      return;
    }
    const scan = scanOf(tower);
    findTowerTargets(tower, scan, 1);
    if (tower.targets.length === 0) restCoil(tower, rate, false);
  };


  /**
   * The Railgun's shot (issue #261): a beam at `aim` and on past it that hurts
   * every ground creep on its line by `dealt`, its damage already scaled by its
   * own health ({@link RAILGUN_TYPE}, `BUILDING118.as:133-198`).
   */
  const fireRailgun = (tower: Tower, aim: Creep, dealt: number): void => {
    const building = tower.building;
    // On screen, as `Fire` works: the muzzle, then 50 segments along the bearing.
    const fromX = building.sx;
    const fromY = building.sy + RAILGUN_MUZZLE_DROP;
    // It aims at the target's `x`/`y`, its graphic, drawn at `int(_tmpPoint)`
    // (`GameObject.as:126-132`, `MonsterBase.as:614-616`).
    const target = screenPointOf(aim.ix, aim.iy);
    // `cos(atan2(dy, dx))` and `sin(atan2(dy, dx))` are the unit vector along
    // `(dx, dy)`, taken with `sqrt` alone (§3.4 rule 3); `atan2(0, 0)` is 0,
    // straight along +x.
    const dx = Math.trunc(target.x) - fromX;
    const dy = Math.trunc(target.y) - fromY;
    const length = Math.sqrt(dx * dx + dy * dy);
    const alongX = length > 0 ? dx / length : 1;
    const alongY = length > 0 ? dy / length : 0;
    const toX = fromX + alongX * RAILGUN_SEGMENT * RAILGUN_SEGMENTS;
    const toY = fromY + alongY * RAILGUN_SEGMENT * RAILGUN_SEGMENTS;
    visual.push({
      kind: "shot",
      tick,
      towerId: building.id,
      creepId: aim.id,
      ix: aim.ix,
      iy: aim.iy,
      beam: {
        fromIx: fromX / 2 + fromY,
        fromIy: fromY - fromX / 2,
        toIx: toX / 2 + toY,
        toIy: toY - toX / 2,
      },
    });
    const muzzle = fromIso(fromX, fromY);
    for (const hit of index.inRange(RAILGUN_REACH, muzzle.x, muzzle.y, TRAP_TARGETS)) {
      const at = screenPointOf(hit.creep.ix, hit.creep.iy);
      if (!beamHits(fromX, fromY, toX, toY, at.x, at.y, RAILGUN_BEAM_RADIUS)) continue;
      const before = hit.creep.hp;
      tower.report.damageDealt += towerHurt(tower.report, hit.creep, dealt);
      if (before > 0 && hit.creep.hp <= 0) tower.report.kills += 1;
    }
  };

  /**
   * The Laser's shot (issue #267, {@link LASER_TYPE}): a beam from below the
   * tower that starts short of `aim` and sweeps across it. It hurts nothing
   * now; {@link tickLaserBeams} pulses it from the next tick on.
   */
  const fireLaser = (tower: Tower, aim: Creep, damage: number, splash: number): void => {
    const building = tower.building;
    // `EFFECTS.Laser(x, y + 35, target.x, target.y, ...)`, all `int` (`BUILDING23.as:65`).
    const fromX = building.sx;
    const fromY = building.sy + LASER_DROP;
    const target = screenPointOf(aim.ix, aim.iy);
    const toX = Math.trunc(target.x);
    const toY = Math.trunc(target.y);
    visual.push({
      kind: "shot",
      tick,
      towerId: building.id,
      creepId: aim.id,
      ix: aim.ix,
      iy: aim.iy,
      sweep: {
        fromIx: fromX / 2 + fromY,
        fromIy: fromY - fromX / 2,
        toIx: toX / 2 + toY,
        toIy: toY - toX / 2,
      },
    });
    laserBeams.push({
      tower,
      sweep: laserSweep(fromX, fromY, toX, toY),
      damage,
      splash,
      duration: 0,
      frame: 0,
      scorched: new Map(),
    });
  };

  /**
   * A Burning Laser's burn (`brukkarg.ts`) on a monster its beam just pulsed:
   * {@link LASER_BURN_SHARE} of all this beam has done to it so far, over
   * {@link LASER_BURN_SECONDS}, on Sabnox's burn ({@link ignite}): one burn
   * per monster, never added up. A new hit sets the seconds back; the
   * stronger of the two burns holds, so a new beam's first pulse does not
   * damp the last one's fire.
   */
  const scorch = (beam: LaserBeam, creep: Creep, pulsed: number): void => {
    if (pulsed <= 0) return;
    const met = beam.scorched.get(creep.id);
    const done = (met ?? 0) + pulsed;
    beam.scorched.set(creep.id, done);
    if (creep.hp <= 0 || creep.gone) return;
    // Obsidian Hide says so once a beam, not at each of its pulses.
    if (met === undefined ? shrugsOff(creep, "burn") : immuneTo("burn", creep)) return;
    if (creep.sabnoxLeft <= 0) {
      creep.sabnoxTick = 0;
      creep.sabnoxDps = 0;
    }
    creep.sabnoxDps = Math.max(creep.sabnoxDps, (done * LASER_BURN_SHARE) / LASER_BURN_SECONDS);
    creep.sabnoxLeft = LASER_BURN_SECONDS;
    creep.sabnoxBy = null;
  };

  /**
   * `LASERS.Tick`, once a loop (`LASER.as:71-172`): each beam turns, and
   * every {@link LASER_PULSE_TICKS} of its frames pulses what is round its
   * end; past {@link LASER_TICKS} it is gone.
   */
  const tickLaserBeams = (): void => {
    if (laserBeams.length === 0) return;
    let write = 0;
    for (let read = 0; read < laserBeams.length; read += 1) {
      const beam = laserBeams[read] as LaserBeam;
      if (beam.duration > LASER_TICKS) continue;
      laserBeams[write] = beam;
      write += 1;
      beam.duration += 1;
      const pulse = beam.frame % LASER_PULSE_TICKS === 0;
      beam.frame += 1;
      if (!pulse) continue;
      const end = laserEnd(beam.sweep, beam.duration);
      if (!end) continue;
      const at = fromIso(end.x, end.y);
      const report = beam.tower.report;
      for (const hit of index.inRange(beam.splash, at.x, at.y, TRAP_TARGETS)) {
        const before = hit.creep.hp;
        const pulsed = laserPulse(beam.damage, beam.splash, hit.dist);
        report.damageDealt += towerHurt(report, hit.creep, pulsed);
        if (before > 0 && hit.creep.hp <= 0) report.kills += 1;
        if (options.brukkarg?.burningLaser === true) scorch(beam, hit.creep, pulsed);
      }
    }
    laserBeams.length = write;
  };

  const tickTrap = (trap: Trap): void => {
    const building = trap.building;
    if (building.fired || building.hp <= 0) return;
    if (trap.retarget > 0) {
      trap.retarget -= 1;
      return;
    }
    trap.retarget = TRAP_RETARGET_TICKS;
    const spec = trapStats(building.type);
    if (!spec) return;
    const watching = index.inRange(TRAP_TRIGGER_RANGE, building.cx, building.cy, TRAP_TARGETS);
    // A Heavy Trap only goes off for the big creatures (issue #259).
    if (!watching.some((hit) => tripsTrap(building.type, hit.creep.monsterId))) return;

    // `Explode` hits everything inside `size`, not just what tripped it.
    let touched = 0;
    let dealt = 0;
    let kills = 0;
    for (const hit of index.inRange(spec.size, building.cx, building.cy, TRAP_TARGETS)) {
      if (hit.creep.hp <= 0) continue;
      touched += 1;
      dealt += damageCreep(hit.creep, trapBlast(trapDamageAt(building.type, hit.dist)));
      if (hit.creep.hp <= 0) kills += 1;
      else if (options.brukkarg?.rootTraps === true && canRoot(hit.creep)) {
        root(hit.creep, building.id);
      }
    }
    // A Heavy Trap's second pass, over the flyers at half (`BHEAVYTRAP.as:68-82`, issue #259).
    if (building.type === HEAVY_TRAP_TYPE) {
      for (const hit of index.inRange(spec.size, building.cx, building.cy, oldStyleTargets(2))) {
        if (hit.creep.hp <= 0) continue;
        touched += 1;
        dealt += damageCreep(hit.creep, trapBlast(heavyTrapFlyerDamageAt(hit.dist)));
        if (hit.creep.hp <= 0) kills += 1;
      }
    }
    if (touched === 0) return;
    building.fired = true;
    building.hp = 0;
    end.changed(building);
    stir();
    firedTraps.push(building.id);
    trapReports.push({ id: building.id, type: building.type, tick, damageDealt: dealt, kills });
    grid.removeBuilding(building);
  };

  const tickBunker = (bunker: Bunker): void => {
    const building = bunker.building;
    if (building.hp <= 0 || bunker.jamUntil > tick) return;
    bunker.tickNumber += 1;
    // Only through a door that is fully up (`_animTick >= 15`, `BUILDING22.as:344`).
    if (bunker.tickNumber % 30 !== 0 || bunker.door < BUNKER_DOOR_FRAMES) return;
    let left = 0;
    for (const count of bunker.pool.values()) left += count;
    if (left === 0) return;

    const stats = towerStats(building.type, building.level, yard.kind);
    const range = stats?.range ?? 0;
    if (range <= 0) return;
    // `FindTargets(3)` (`BUILDING22.as:80-160`): the three nearest walkers, and
    // the three nearest flyers only for a bunker holding a monster that can
    // hit one. Scanned from the middle of the footprint, like a tower (`:90`).
    const scan = towerScanPoint(building);
    const walkers = index
      .inRange(range, scan.x, scan.y, oldStyleTargets(0))
      .slice(0, BUNKER_TARGETS);
    const interceptor = bunkerInterceptor(bunker);
    const flyers = interceptor
      ? index.inRange(range, scan.x, scan.y, oldStyleTargets(2)).slice(0, BUNKER_TARGETS)
      : [];

    // `:345-365`: an interceptor after a flyer; else, at a walker, the last
    // kind in the bunker's list with one still in. A healer has nothing to
    // fight with, so it stays in (issue #195).
    let monsterId = flyers.length > 0 ? interceptor : undefined;
    let foes = flyers;
    if (!monsterId && walkers.length > 0) {
      foes = walkers;
      for (const [id, count] of [...bunker.pool.entries()].sort(byMonsterList)) {
        if (count > 0 && monsterStat(id, "damage", 1) > 0) monsterId = id;
      }
    }
    if (!monsterId) return;
    // Its target is any of the three, at random (`:384-388`).
    const foe = (foes[rng.int(foes.length)] as { creep: Creep }).creep;
    const defender = sendFromBunker(bunker, monsterId, foe, range, scan);
    // It looks for foes of its own with its `targetMode` (`CreepBase.as:663`):
    // air and ground for an interceptor, else ground only.
    defender.hitFlags = oldStyleTargets(interceptsFlyers(monsterId) ? 1 : 0);
  };

  /**
   * Whether a Monster Bunker's monster can go after a flyer (`BUILDING22.as:123`,
   * `:348-359`): a DAVE or an Eye-ra with its Monster Lab power-up, or a
   * Balthazar or an IC7.
   */
  const interceptsFlyers = (monsterId: string): boolean =>
    BUNKER_INTERCEPTORS.includes(monsterId) &&
    (!BUNKER_POWERED_INTERCEPTORS.has(monsterId) || rankOf(options.defenderRanks, monsterId) > 0);

  /**
   * The interceptor a Monster Bunker would send after a flyer: the first of
   * {@link BUNKER_INTERCEPTORS} it still holds. Without one it never looks at
   * flyers, and stays shut for them.
   */
  const bunkerInterceptor = (bunker: Bunker): string | undefined =>
    BUNKER_INTERCEPTORS.find((id) => (bunker.pool.get(id) ?? 0) > 0 && interceptsFlyers(id));

  /**
   * A Housing Bunker's turn ({@link HOUSING_BUNKER_TYPE}): every 30 ticks, a
   * Balthazar or Sabnox after each flyer in range, then everything it still
   * holds at the nearest walker. A bunker keeps its healers in (issue #195).
   */
  const tickHousingBunker = (bunker: Bunker): void => {
    const building = bunker.building;
    if (building.hp <= 0 || bunker.jamUntil > tick) return;
    bunker.tickNumber += 1;
    if (bunker.tickNumber % 30 !== 0 || building.busy) return;
    if (![...bunker.pool.values()].some((count) => count > 0)) return;
    const range = towerStats(building.type, building.level, yard.kind)?.range ?? 0;
    if (range <= 0) return;
    // Scanned from the middle of the footprint, like a tower (`HOUSINGBUNKER.as:156`).
    const scan = towerScanPoint(building);
    const nearest = (flags: number): Creep[] => {
      const found: Creep[] = [];
      const hits = index.inRange(range, scan.x, scan.y, flags);
      for (let at = 0; at < hits.length && at < HOUSING_BUNKER_TARGETS; at += 1) {
        const creep = (hits[at] as { creep: Creep }).creep;
        if (creep.behaviour !== "retreat" && !creep.gone) found.push(creep);
      }
      return found;
    };
    const walkers = nearest(oldStyleTargets(0));
    const canIntercept = HOUSING_BUNKER_INTERCEPTORS.some((id) => (bunker.pool.get(id) ?? 0) > 0);
    const flyers = canIntercept ? nearest(oldStyleTargets(2)) : [];
    for (const flyer of flyers) {
      const monsterId = HOUSING_BUNKER_INTERCEPTORS.find((id) => (bunker.pool.get(id) ?? 0) > 0);
      if (!monsterId) break;
      sendFromBunker(bunker, monsterId, flyer, range, scan);
    }
    const walker = walkers[0];
    if (!walker) return;
    for (const [monsterId, count] of [...bunker.pool.entries()].sort()) {
      if (monsterStat(monsterId, "damage", 1) <= 0) continue;
      for (let sent = 0; sent < count; sent += 1) {
        sendFromBunker(bunker, monsterId, walker, range, scan);
      }
    }
  };

  /**
   * One of a bunker's monsters out at `foe`. It chases nothing outside the
   * bunker's own range, and walks back in (issue #195).
   */
  const sendFromBunker = (
    bunker: Bunker,
    monsterId: string,
    foe: Creep,
    range: number,
    scan: Cart,
  ): Creep => {
    const building = bunker.building;
    const held = bunker.pool.get(monsterId) ?? 0;
    // The whole ones go first, then the hurt ones as they came in.
    const hurt = bunker.wounded.get(monsterId);
    const health = hurt && hurt.length >= held ? hurt.shift() : undefined;
    bunker.pool.set(monsterId, held - 1);
    bunker.dispatched += 1;
    const sentBy = bunkerReports.get(building.id);
    if (sentBy) sentBy.sent += 1;
    visual.push({ kind: "release", tick, buildingId: building.id });
    const level = clampLevel(options.defenderLevels ?? options.levels, monsterId);
    const defender = spawnCreep(
      monsterId,
      level,
      { x: building.x, y: building.y },
      true,
      "defend",
      building.id,
      1,
      rankOf(options.defenderRanks, monsterId),
    );
    if (health !== undefined) defender.hp = health;
    defender.targetCreep = foe.id;
    defender.home = {
      ix: building.x,
      iy: building.y,
      centreX: scan.x,
      centreY: scan.y,
      leash: range,
    };
    return defender;
  };

  /**
   * A Housing Bunker fell: every monster it houses dies, those it never sent
   * and those out fighting (`HOUSINGBUNKER.as:116-127`), each counted against it.
   */
  const housingBunkerFalls = (id: number): void => {
    const bunker = bunkerById.get(id);
    if (!bunker) return;
    for (const [monsterId, count] of [...bunker.pool.entries()].sort()) {
      for (let lost = 0; lost < count; lost += 1) addBunkerLoss(bunkerLosses, id, monsterId);
    }
    bunker.pool.clear();
    bunker.wounded.clear();
    for (const creep of creeps) {
      if (creep.homeBunker === id && !creep.gone && creep.hp > 0) creep.hp = 0;
    }
  };

  /**
   * A caged champion in its cage (issue #260): it counts its frame and every
   * {@link CAGE_LOOK_FRAMES} looks around itself (`tickBPen`,
   * `ChampionBase.as:1055-1057`), and comes out at what it finds. One that got
   * back from a fight goes in first, and does not look that frame
   * (`tickBCage`, `:1114-1133`). Each of the cage's champions does this on its
   * own, in the order supplied (issue #310).
   */
  const tickCageSlot = (slot: CageSlot): void => {
    const out = slot.champion;
    if (!slot.pen && out && out.homing && out.atTarget && out.hp > 0 && !out.gone) {
      goInCage(slot, out);
      return;
    }
    const pen = slot.pen;
    if (!pen) return;
    const frame = pen.frame + 1;
    // A hunter's blow in there turns it on the hunter (`CreepBase.as:906-914`).
    const hunter = slot.provokedBy >= 0 ? byCreepId.get(slot.provokedBy) : undefined;
    slot.provokedBy = -1;
    const foe =
      hunter && hunter.hp > 0 && !hunter.gone
        ? hunter
        : frame % CAGE_LOOK_FRAMES === 0
          ? defenceTarget(pen.x, pen.y, pen.hitFlags, pen.flying)
          : undefined;
    if (!foe) {
      pen.frame = frame;
      return;
    }
    // Its own tick this step counts the frame, as `tickState` does before `tickBPen`.
    let champion = slot.champion;
    if (champion) {
      champion.frame = pen.frame;
      champion.targetable = true;
      // Back in its place, so the creeps still step in id order.
      const after = creeps.findIndex((creep) => creep.id > (champion as Creep).id);
      creeps.splice(after < 0 ? creeps.length : after, 0, champion);
      byCreepId.set(champion.id, champion);
    } else {
      champion = releaseChampion(slot.caged, pen, slot.report.hp);
    }
    slot.pen = null;
    if (!champion) return;
    slot.champion = champion;
    champion.born = tick;
    champion.homing = false;
    champion.attacking = false;
    champion.atTarget = false;
    takeFoe(champion, foe);
  };

  const tickCage = (): void => {
    for (const slot of cageSlots) tickCageSlot(slot);
  };

  /**
   * A caged champion goes back in (issue #260): off the field, where it
   * stopped, with the health it has and the frame it is on. It lets go of
   * whatever its aura held.
   */
  const goInCage = (slot: CageSlot, creep: Creep): void => {
    slot.pen = {
      ix: creep.ix,
      iy: creep.iy,
      x: creep.x,
      y: creep.y,
      // This is its tick: `tickState` counts the frame before `tickBCage` sends it in.
      frame: creep.frame + 1,
      flying: creep.flying,
      hitFlags: creep.hitFlags,
    };
    slot.report.hp = creep.hp;
    if (creep.aura) letGo(creep, creep.aura, new Set());
    creep.targetCreep = -1;
    creep.atTarget = false;
    creep.attacking = false;
    creep.waypoints = [];
    // Still in this step's index: hidden, so no scan finds it there.
    creep.targetable = false;
    const at = creeps.indexOf(creep);
    if (at >= 0) creeps.splice(at, 1);
    byCreepId.delete(creep.id);
  };

  /**
   * `FindDefenseTargets`' pick (`ChampionBase.as:504-516`): the nearest
   * attacker within {@link CHAMPION_DEFEND_SCAN} that it can hit, passing over
   * one that is retreating and, for a champion on the ground, an Eye-ra.
   */
  const defenceTarget = (
    x: number,
    y: number,
    flags: number,
    flying: boolean,
  ): Creep | undefined =>
    index
      .inRange(CHAMPION_DEFEND_SCAN, x, y, flags)
      .find(
        ({ creep }) => creep.behaviour !== "retreat" && (flying || creep.monsterId !== EYE_RA_ID),
      )?.creep;

  /** The caged champion's foe while it lives, else undefined. */
  const liveFoe = (creep: Creep): Creep | undefined => {
    const foe = creep.targetCreep >= 0 ? byCreepId.get(creep.targetCreep) : undefined;
    return foe && foe.hp > 0 && !foe.gone && !unseen(foe) ? foe : undefined;
  };

  /** `interceptTarget`: on to a new foe, swinging at once if already in range (`:482-485`). */
  const takeFoe = (creep: Creep, foe: Creep): void => {
    creep.targetCreep = foe.id;
    const squared = screenPxCreepsSquared(creep, foe);
    const reach = flyerShotReach(creep, foe) ?? creep.range;
    if (squared < reach * reach) creep.atTarget = true;
  };

  /**
   * `FindDefenseTargets` (`ChampionBase.as:504-545`) for the caged champion
   * out of its cage: the nearest foe around it, else the one it has while that
   * one lives, else back to the cage.
   */
  const lookForFoe = (creep: Creep): void => {
    const found = defenceTarget(creep.x, creep.y, creep.hitFlags, creep.flying);
    if (found) {
      creep.homing = false;
      takeFoe(creep, found);
      return;
    }
    if (liveFoe(creep)) {
      creep.homing = false;
      return;
    }
    if (creep.homing) return;
    // `changeModeCage` (`:295-303`).
    creep.targetCreep = -1;
    creep.atTarget = false;
    creep.attacking = false;
    creep.homing = true;
  };

  /**
   * The caged champion at its foe, every tick (`tickBDefend`,
   * `ChampionBase.as:889-905`): on the ground, it turns an attacking champion
   * on itself, and that champion is "at" it at once, however far off (the
   * `substr(0, 1) == "G"` test, `:894`). So the attacker's champion swings
   * back from where it stands, at a Fomor shooting it from 140 too, and keeps
   * on until this one falls: nothing in its own `tickBAttack` looks at the
   * distance again (`:791-818`). Other attackers turn when its blow lands
   * ({@link damageCreep}).
   */
  const holdChampion = (creep: Creep, foe: Creep): void => {
    if (creep.flying || !foe.champion || foe.friendly || foe.support || !fightsBack(foe)) return;
    foe.heldBy = creep.id;
  };

  /** A step straight at a point: the cage, or a foe where it stands now. */
  const walkTo = (creep: Creep, to: Cart): void => {
    creep.attacking = false;
    creep.waypoints = [to];
    creep.waypointIndex = 0;
    moveCreep(creep);
  };

  /**
   * The caged champion out of its cage (issue #260): `tickBDefend`
   * (`ChampionBase.as:851-918`) while it has a foe, and on its way back
   * `tickBCage` (`:1113-1137`), which only looks. No leash: it chases a foe
   * wherever it goes.
   */
  const tickCageChampion = (creep: Creep): void => {
    // The tick it came out, `tickBPen` found its foe and `move()` only sets off.
    if (creep.born === tick) {
      const foe = liveFoe(creep);
      if (foe && !creep.atTarget) walkTo(creep, { x: foe.ix, y: foe.iy });
      return;
    }
    if (creep.homing) {
      if (creep.frame % CAGE_LOOK_FRAMES === 0) lookForFoe(creep);
      if (creep.homing) {
        walkTo(creep, cageDoor as Cart);
        return;
      }
    }
    let foe = liveFoe(creep);
    if (!foe) {
      creep.atTarget = false;
      creep.attacking = false;
      lookForFoe(creep);
      foe = liveFoe(creep);
    } else {
      const squared = screenPxCreepsSquared(creep, foe);
      const range = creep.range;
      const flyerReach = flyerShotReach(creep, foe);
      if (squared < range * range) {
        creep.atTarget = true;
      } else if (flyerReach !== null && squared < flyerReach * flyerReach) {
        // A flyer it shoots, from its flyer reach. Flash's Korath doubled his
        // range here (`:876-877`); the owner dropped that (1 Dec 2026).
        creep.atTarget = true;
      } else if (!creep.attacking && creep.frame % CHASE_LOOK_FRAMES === 0) {
        lookForFoe(creep);
        foe = liveFoe(creep);
      } else if (creep.attacking && squared > 4 * range * range) {
        // It swings on at a foe that backs off, until it is twice its range away (`:882-887`).
        creep.attacking = false;
        creep.atTarget = false;
        lookForFoe(creep);
        foe = liveFoe(creep);
      }
    }
    if (!foe || creep.homing) {
      walkTo(creep, cageDoor as Cart);
      return;
    }
    if (creep.atTarget) {
      creep.attacking = true;
      holdChampion(creep, foe);
      if (shootsFlyer(creep, foe)) {
        // Krampus's Ice Shards and Korath's breaths, on their own timer; the hit lands later.
        if (shootsAt(creep, foe, creep)) {
          recordHit(creep, foe.ix, foe.iy, 0);
          pullKrallen(creep);
        }
        return;
      }
      if (creep.attackCooldown <= 0) {
        creep.attackCooldown += swingDelay(creep);
        recordHit(creep, foe.ix, foe.iy, strikeCreep(creep, foe, creep));
        pullKrallen(creep);
      } else {
        creep.attackCooldown -= 1;
      }
      return;
    }
    walkTo(creep, { x: foe.ix, y: foe.iy });
  };

  /* ── The tick ──────────────────────────────────────────────────────────── */

  const anyAttackerLeft = (): boolean =>
    creeps.some((creep) => !creep.friendly && !creep.gone && creep.hp > 0);

  /** Drops visual events older than the memory window; the list stays short. */
  const pruneVisual = (): void => {
    const oldest = tick - VISUAL_MEMORY_TICKS;
    let drop = 0;
    while (drop < visual.length && (visual[drop] as BattleVisualEvent).tick < oldest) drop += 1;
    if (drop > 0) visual.splice(0, drop);
  };

  /**
   * Pokey's "Swarm" (owner, 2 Nov 2026): a ranked Pokey is swarming this tick
   * while it and 4 or more other Pokeys of its side are swinging at one target.
   */
  const markSwarms = (): void => {
    const counts = new Map<number, number>();
    for (const creep of creeps) {
      creep.swarming = false;
      const key = swarmKey(creep);
      if (key !== null) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const creep of creeps) {
      const key = swarmKey(creep);
      if (key !== null && creep.rank > 0) creep.swarming = (counts.get(key) ?? 0) >= SWARM_SIZE;
    }
  };

  /** A swinging Pokey's target and side as one number; null for anything else. */
  const swarmKey = (creep: Creep): number | null => {
    if (creep.monsterId !== POKEY_ID || creep.hp <= 0 || creep.gone || !creep.attacking) {
      return null;
    }
    const target = creep.targetCreep >= 0 ? creep.targetCreep * 2 + 1 : creep.targetBuilding * 2;
    if (target < 0) return null;
    return target * 2 + (creep.friendly ? 1 : 0);
  };

  const step = (): void => {
    if (finished) return;
    tick += 1;
    pruneVisual();
    if (tick >= retreatAt || (retreated && !anyAttackerLeft()) || raidTimeUp()) {
      finished = true;
      return;
    }

    index.rebuild(creeps);
    tickLaserBeams();
    for (const trap of traps) tickTrap(trap);
    tickJars();
    for (const tower of towers) tickTower(tower);
    tickSpurtzShells();
    for (const bunker of bunkers) {
      if (bunker.building.type === HOUSING_BUNKER_TYPE) tickHousingBunker(bunker);
      else tickBunker(bunker);
    }
    if (defended) {
      tickCage();
      defendersOut = 0;
      for (const creep of creeps) if (creep.friendly && creep.hp > 0) defendersOut += 1;
    }
    tickPutty();
    tickCatapult();
    tickJams();
    tickDecoy();
    tickBunkerDoors();
    tickVacuum();
    tickBuildingBurns();
    tickBuildingFrostbites();
    if (rimeWalls.length > 0 && tick % TICKS_PER_SECOND === 0) tickRimeWalls();
    if (swarmsPossible) markSwarms();
    for (const creep of creeps) {
      tickCreep(creep);
      if (creep.burrows) tickBurrow(creep);
    }
    tickLeaving();
    landRaiseOrbs();
    landFlyerShots();
    tickTowerShells();
    if (wildChampionsLeave.length > 0) tickWildChampions();
    if (giantFuses.length > 0) tickGiantFuses();

    end.facts.attackers = 0;
    if (creeps.length > 0) {
      let write = 0;
      for (let read = 0; read < creeps.length; read += 1) {
        const creep = creeps[read] as Creep;
        if (creep.gone || creep.hp <= 0) {
          byCreepId.delete(creep.id);
          // Krampus's frost thaws as he goes, however he goes (B10-10): a wild
          // one whose time is up (`tickWildChampions`) or one that retreated
          // is pruned here before `tickCreep` sees it again, and the walk-off
          // below starts only for an aura that holds creeps, not towers.
          if (isKrampus(creep.monsterId) && creep.aura) releaseFrost(creep, creep.aura);
          // A champion whose aura still holds creeps walks off first (issue #222).
          if (creep.champion) startLeaving(creep);
          if (creep.homeBunker >= 0 && creep.hp <= 0) {
            addBunkerLoss(bunkerLosses, creep.homeBunker, creep.monsterId);
          }
          // Only a death zeroes the champion's health: one that retreated or
          // walked home keeps the health it left with, which the attack save
          // writes back verbatim as the attacker's champion.
          // A lesson's span ends when its champion leaves alive (issue #219).
          const lesson = lessons.size > 0 ? lessons.get(creep.id) : undefined;
          if (lesson && creep.hp > 0 && lesson.leftAt === null) lesson.leftAt = tick;
          if (creep.champion && creep.hp <= 0) {
            if (creep.friendly) {
              const slot = cageSlotOf(creep);
              if (slot) slot.report.hp = 0;
            } else {
              championHp = 0;
              championsHp[creep.monsterId] = 0;
            }
          }
          continue;
        }
        if (creep.champion && creep.friendly) {
          const slot = cageSlotOf(creep);
          if (slot) slot.report.hp = creep.hp;
        } else if (creep.champion) {
          championHp = creep.hp;
          championsHp[creep.monsterId] = creep.hp;
        }
        if (!creep.friendly && creep.hp > 0) end.facts.attackers += 1;
        creeps[write] = creep;
        write += 1;
      }
      creeps.length = write;
    }
    const beforeBirths = creeps.length;
    bornAtStepEnd();
    for (let i = beforeBirths; i < creeps.length; i += 1) {
      const creep = creeps[i]!;
      if (!creep.friendly && creep.hp > 0) end.facts.attackers += 1;
    }

    if (tick >= countdown && !retreated) retreated = true;
    if (creepsFlung > 0 && !anyAttackerLeft() && (retreated || (raid && tick > raidSpawnsUntil))) {
      finished = true;
    }
  };

  const apply = (event: AttackEvent): void => {
    if (finished) return;
    // Raid waves in a raid battle only, and nothing else there (fidelity note 17).
    if ((event.kind === "raid") !== raid) return;
    // No fling or bomb once the countdown has run out (`DROPZONE.as:53`).
    if ((event.kind === "fling" || event.kind === "bomb") && tick >= countdown) return;
    if (event.kind === "raid") raidWave(event);
    else if (event.kind === "fling") fling(event);
    else if (event.kind === "bomb") bomb(event);
    else if (event.kind === "siege") siege(event);
    else if (event.kind === "retreat") {
      retreated = true;
      for (const creep of creeps) {
        if (!creep.friendly) creep.gone = true;
      }
    } else if (event.kind === "championRetreat") {
      // Flash's "Retreat" on the champion's own button (`CHAMPIONBUTTON.as:98-103`,
      // issue #222): that champion leaves with the health it has, the attack goes on.
      const id = championByType(event.c);
      for (const creep of creeps) {
        if (creep.champion && !creep.friendly && creep.monsterId === id) creep.gone = true;
      }
    }
  };

  const healthMap = (givenBack?: ReadonlyMap<EngineBuilding, number>): Record<string, number> => {
    const map: Record<string, number> = {};
    for (const building of yard.buildings) {
      if (building.fired) {
        map[String(building.id)] = 0;
        continue;
      }
      const hp = building.hp + (givenBack?.get(building) ?? 0);
      if (hp < building.maxHp) map[String(building.id)] = Math.max(0, Math.trunc(hp));
    }
    return map;
  };

  const creepSnapshots = (): CreepSnapshot[] =>
    creeps.map((creep) => ({
      id: creep.id,
      monsterId: creep.monsterId,
      level: creep.level,
      champion: creep.champion,
      friendly: creep.friendly,
      ix: creep.ix,
      iy: creep.iy,
      hp: creep.hp,
      maxHp: creep.maxHp,
      flying: creep.flying,
      state: creep.attacking ? "attacking" : "walking",
      targetBuilding: creep.targetBuilding,
      targetCreep: creep.targetCreep,
      burning: creep.burnDps > 0 || creep.sabnoxLeft > 0 || descentBurning(creep),
      enraged: creep.enragedBy >= 0,
      puttied: creep.puttyUntil > 0,
      lootBoosted: creep.lootBuffedBy >= 0,
      ...(creep.chilledBy >= 0 || creep.frostSlowUntil > tick ? { chilled: true } : {}),
      ...(creep.iceUntil > tick ? { iced: true } : {}),
      ...(creep.frost ? { frost: true } : {}),
      ...(creep.frostbiteLeft > 0 ? { frostbitten: true } : {}),
      quaking: creep.quaking,
      ...(creep.rank > 0 ? { rank: creep.rank } : {}),
      ...(creep.invisible && !creep.burrows ? { invisible: true } : {}),
      ...(creep.invisible && creep.burrows ? { burrowed: true } : {}),
      ...(creep.blinkHops > 0 ? { blinking: true } : {}),
      ...(creep.venomStacks > 0 ? { poisonStacks: creep.venomStacks } : {}),
      ...(creep.hopStart >= 0 && tick - creep.hopStart < HOP_TICKS
        ? { hop: tick - creep.hopStart }
        : {}),
      ...(creep.swarming ? { swarming: true } : {}),
      ...(creep.weakUntil > tick ? { weakened: true } : {}),
      ...(creep.splitCopy ? { splitCopy: true } : {}),
      ...(creep.giant ? { giantSize: creep.giant.size } : {}),
      ...(creep.zombie ? { zombie: true } : {}),
      ...(creep.stoneUntil > tick ? { stone: true } : {}),
      // Frozen solid by a Frost Spire is drawn iced, not dazed (`iced` below).
      ...(creep.stunUntil > tick && !(creep.iceUntil > tick) ? { stunned: true } : {}),
      ...(creep.shield > 0 && creep.shieldUntil > tick ? { shield: creep.shield } : {}),
      ...(creep.markedUntil > tick ? { marked: true } : {}),
      ...(creep.scales > 0 && creep.scalesUntil > tick ? { scales: creep.scales } : {}),
      ...(rooted(creep) ? { rootedBy: creep.rootBy } : {}),
      ...(inMist(creep) ? { misted: true } : {}),
    }));

  const abilityMarks = (): {
    stunned: number[];
    marked: number[];
    jammed: number[];
    taunted: { tower: number; by: number }[];
  } => ({
    stunned: towers
      .filter((tower) => tower.stunUntil > tick && tower.building.hp > 0)
      .map((tower) => tower.building.id)
      .sort((one, other) => one - other),
    marked: [...buildingMarks.entries()]
      .filter(([id, mark]) => mark.until > tick && (buildingOf(id)?.hp ?? 0) > 0)
      .map(([id]) => id)
      .sort((one, other) => one - other),
    jammed: [...towers, ...bunkers]
      .filter((stopped) => stopped.jamUntil > tick && stopped.building.hp > 0)
      .map((stopped) => stopped.building.id)
      .sort((one, other) => one - other),
    // Only a live Gorgo's holds: a tower lets go of a dead one at its next
    // rearm, and a stunned tower may not rearm before the hold's time is up.
    taunted: towers
      .filter((tower) => tower.tauntBy >= 0 && tower.tauntUntil > tick && tower.building.hp > 0)
      .filter((tower) => {
        const gorgo = byCreepId.get(tower.tauntBy);
        return gorgo !== undefined && gorgo.hp > 0 && !gorgo.gone;
      })
      .map((tower) => ({ tower: tower.building.id, by: tower.tauntBy }))
      .sort((one, other) => one.tower - other.tower),
  });

  const chilledTowers = (): number[] =>
    towers
      .filter((tower) => tower.frostUntil > tick && tower.building.hp > 0)
      .map((tower) => tower.building.id)
      .sort((one, other) => one - other);

  const frozenTowers = (): number[] =>
    towers
      .filter((tower) => tower.frozenUntil > tick && tower.building.hp > 0)
      .map((tower) => tower.building.id)
      .sort((one, other) => one - other);

  const blindedTowers = (): number[] =>
    towers
      .filter((tower) => tower.sightCut > 0 && tower.building.hp > 0)
      .map((tower) => tower.building.id)
      .sort((one, other) => one - other);

  const weakenedTowers = (): number[] =>
    towers
      .filter((tower) => tower.weakUntil > tick && tower.building.hp > 0)
      .map((tower) => tower.building.id)
      .sort((one, other) => one - other);

  const recentEvents = (sinceTick: number): BattleVisualEvent[] => {
    let start = 0;
    while (start < visual.length && (visual[start] as BattleVisualEvent).tick <= sinceTick) {
      start += 1;
    }
    return visual.slice(start);
  };

  const siegeSnapshot = (): SiegeSnapshot => ({
    active: decoy ? DECOY.id : vacuum ? VACUUM.id : jarDrop ? JARS.id : null,
    decoy: decoy && {
      x: decoy.at.x,
      y: decoy.at.y,
      droppedAt: decoy.droppedAt,
      landsAt: decoy.plan.landsAt,
      explodesAt: decoy.plan.explodesAt,
      range: decoy.plan.range,
    },
    vacuum: vacuum && {
      buildingId: vacuum.target.id,
      droppedAt: vacuum.droppedAt,
      endsAt: vacuum.plan.endsAt,
      health: vacuum.health,
      durability: vacuum.plan.durability,
      took: vacuum.took,
    },
    jars: [...jars.values()].map((jar) => ({
      buildingId: jar.building.id,
      landsAt: jar.landsAt,
      frame: jar.frame,
      breaking: jar.breaking,
      health: jar.health,
      durability: jar.durability,
    })),
  });

  const state = (): BattleState => ({
    tick,
    health: healthMap(),
    destroyedIds: [...destroyedIds].sort((one, other) => one - other),
    firedTraps: [...firedTraps].sort((one, other) => one - other),
    loot: { ...loot },
    defenderLoss: { ...defenderLoss },
    creepsFlung,
    creepsAlive: creeps.filter((creep) => !creep.friendly && creep.hp > 0).length,
    creepsKilled,
    championHp,
    championsHp: { ...championsHp },
    towers: towers.map((tower) => ({ ...tower.report })),
    rngDraws: rng.count(),
    over: finished,
    bunkerLosses: bunkerLossRecord(bunkerLosses),
    bunkerGarrisons: garrisonsAfter(),
    traps: trapReports.map((trap) => ({ ...trap })),
    bunkers: [...bunkerReports.values()]
      .sort((one, other) => one.id - other.id)
      .map((bunker) => ({ ...bunker })),
    defenderChampions: cageSlots.map((slot) => ({ ...slot.report })),
    attackers: [
      ...[...monsterRows.values()].sort((one, other) => compareIds(one.monsterId, other.monsterId)),
      ...championRows,
    ].map((row) => ({ ...row })),
    ...(options.learn ? { lessons: lessonsNow() } : {}),
  });

  /** {@link BattleState.lessons}: each lesson as it stands, its span cut at now. */
  const lessonsNow = (): ChampionLesson[] =>
    [...lessons.values()].map((lesson) => ({
      t: lesson.t,
      picks: lesson.picks,
      credit: { ...lesson.credit },
      k: yard.kind,
      dealt: lesson.dealt,
      potential: lesson.perTick * Math.max(0, (lesson.leftAt ?? tick) - lesson.flungAt),
      startHp: lesson.startHp,
      endHp: Math.max(0, championsHp[lesson.monsterId] ?? 0),
      ...(lesson.fomor
        ? {
            allyPicks: lesson.fomor.allyPicks,
            army: lesson.fomor.army,
            ring: lesson.fomor.ring,
            backed: lesson.fomor.backed.size,
            backedLived: [...lesson.fomor.backed].filter((ally) => ally.hp > 0).length,
          }
        : {}),
    }));

  /** {@link Battle.cagedChampions}. */
  const cagedChampions = (): CagedChampionSnapshot[] => {
    const out: CagedChampionSnapshot[] = [];
    for (const slot of cageSlots) {
      const pen = slot.pen;
      if (!pen || slot.report.hp <= 0) continue;
      out.push({ t: slot.caged.t, l: slot.caged.l, ix: pen.ix, iy: pen.iy });
    }
    return out;
  };

  /** {@link Battle.bunkerPools}. */
  const bunkerPools = (): Record<number, Record<string, number>> => {
    const out: Record<number, Record<string, number>> = {};
    for (const bunker of bunkers) {
      const building = bunker.building;
      if (building.type !== HOUSING_BUNKER_TYPE || building.hp <= 0) continue;
      const pool: Record<string, number> = {};
      for (const [monsterId, count] of bunker.pool) if (count > 0) pool[monsterId] = count;
      out[building.id] = pool;
    }
    return out;
  };

  /** {@link BattleState.bunkerGarrisons}: each supplied bunker's pool, plus its defenders out. */
  const garrisonsAfter = (): Record<number, Record<string, number>> => {
    const out: Record<number, Record<string, number>> = {};
    for (const bunker of bunkers) {
      if (!options.bunkers?.[bunker.building.id]) continue;
      const held = new Map<string, number>();
      if (bunker.building.hp > 0) {
        for (const [monsterId, count] of bunker.pool) held.set(monsterId, count);
      }
      for (const creep of creeps) {
        if (creep.homeBunker !== bunker.building.id || creep.hp <= 0 || creep.gone) continue;
        held.set(creep.monsterId, (held.get(creep.monsterId) ?? 0) + 1);
      }
      const garrison: Record<string, number> = {};
      for (const monsterId of [...held.keys()].sort()) {
        const count = held.get(monsterId) ?? 0;
        if (count > 0) garrison[monsterId] = count;
      }
      out[bunker.building.id] = garrison;
    }
    return out;
  };

  /**
   * The numbers a checkpoint folds in, in one fixed order (§3.4 rule 5).
   *
   * Buildings by id, then creeps by id, then the battle's running totals. The
   * random stream's own position is last, because a divergence that has not yet
   * moved anything still shows up there.
   */
  const checkpoint = (): number[] => {
    const values: number[] = [tick];
    for (const building of yard.buildings) {
      values.push(building.id, building.hp, building.stored, building.fired ? 1 : 0);
    }
    for (const creep of creeps) {
      values.push(creep.id, creep.ix, creep.iy, creep.hp, creep.targetBuilding);
    }
    values.push(
      loot.r1,
      loot.r2,
      loot.r3,
      loot.r4,
      defenderLoss.r1,
      defenderLoss.r2,
      defenderLoss.r3,
      defenderLoss.r4,
      creepsFlung,
      creepsKilled,
      rng.state(),
      rng.count(),
    );
    // A battle with a defence folds it in too (issue #195); one without folds
    // exactly what it always did, so the digests of such battles are unchanged.
    if (defended) {
      for (const creep of creeps) values.push(creep.id, creep.targetCreep);
      for (const bunker of bunkers) {
        values.push(bunker.building.id);
        for (const [monsterId, count] of [...bunker.pool.entries()].sort()) {
          values.push(monsterId.length, count);
        }
        // Only a bunker with a hurt monster in it folds more than it always did.
        for (const [, hurt] of [...bunker.wounded.entries()].sort()) values.push(...hurt);
      }
      // Each caged champion's health, or -1 for none: one folds as it always did (issue #310).
      if (cageSlots.length === 0) values.push(-1);
      for (const slot of cageSlots) values.push(slot.report.hp);
    }
    return values;
  };

  return {
    get tick() {
      return tick;
    },
    endFacts: () => end.facts,
    apply: (event) => {
      apply(event);
      // Event boundaries include living `gone` attackers until compaction.
      end.facts.attackers = 0;
      for (const creep of creeps) {
        if (!creep.friendly && creep.hp > 0) end.facts.attackers += 1;
      }
    },
    step,
    runTo: (target: number) => {
      while (tick < target && !finished) step();
    },
    over: () => finished,
    state,
    checkpoint,
    creeps: creepSnapshots,
    recentEvents,
    siege: siegeSnapshot,
    bunkerPools,
    weakenedTowers,
    abilityMarks,
    chilledTowers,
    frozenTowers,
    blindedTowers,
    healthWithoutCatapult: () => healthMap(catapultTook),
    catapultShots: () => catapultAims.map((shot) => ({ ...shot })),
    towerSights: () =>
      towers
        .filter((tower) => tower.building.hp > 0)
        .map((tower) => {
          const at = towerScanPoint(tower.building);
          const { id } = tower.building;
          return { id, x: at.x, y: at.y, range: tower.range, sight: sightOf(tower) };
        }),
    frostAreas: (): FrostArea[] => {
      // Melted areas leave the list as they are read; drawing only.
      for (let at = frostAreaList.length - 1; at >= 0; at -= 1) {
        if ((frostAreaList[at] as FrostArea).until <= tick) frostAreaList.splice(at, 1);
      }
      return frostAreaList.slice();
    },
    cagedChampions,
  };
};

/** Whether a building is one a creep could ever pick, for a caller's filter. */
export const isAttackableBuilding = (building: EngineBuilding): boolean =>
  isMainTarget(building.kind) && building.hp > 0;

/** Dead defenders per bunker id, then per monster id (issue #130). */
export type BunkerLossTally = Map<number, Map<string, number>>;

/**
 * One of a bunker's defenders died: it is gone from the garrison for good
 * (`CreepBase.as:1004-1030`, issue #130).
 */
export const addBunkerLoss = (
  tally: BunkerLossTally,
  bunkerId: number,
  monsterId: string,
): void => {
  const lost = tally.get(bunkerId) ?? new Map<string, number>();
  lost.set(monsterId, (lost.get(monsterId) ?? 0) + 1);
  tally.set(bunkerId, lost);
};

/** {@link BattleState.bunkerLosses} from a tally, in id order so both runtimes agree. */
export const bunkerLossRecord = (
  tally: BunkerLossTally,
): Record<number, Record<string, number>> => {
  const record: Record<number, Record<string, number>> = {};
  for (const id of [...tally.keys()].sort((one, other) => one - other)) {
    const lost = tally.get(id) as Map<string, number>;
    const byMonster: Record<string, number> = {};
    for (const monsterId of [...lost.keys()].sort()) {
      byMonster[monsterId] = lost.get(monsterId) as number;
    }
    record[id] = byMonster;
  }
  return record;
};

/** An id a stored bunker may still carry for a monster renamed since. */
const LEGACY_MONSTER_IDS: Readonly<Record<string, string>> = { C100: "C12" };

/**
 * Every bunker's garrison as {@link BattleOptions.bunkers} takes it, read off
 * the defender's stored `buildingdata` (issue #130).
 *
 * A bunker keeps what it holds on its own entry, `m = { monsterId: count }`
 * (`client/scripts/BUILDING22.as:674-679`, `Setup`), and the engine knows the
 * building by the id {@link buildEngineYard} gives it: the entry's `id`, else
 * its key. Counts are whole and above zero, of monsters the rules know; a Map
 * Room 3 main yard's per-creep lists count by their length, as the original
 * exported them (`BUILDING22.as:688-692`). Both sides of an attack read the
 * garrison here, so the client's battle and the server's replay dispatch the
 * same defenders.
 */
export const bunkerGarrisons = (
  buildingdata: CombatBuildingDataMap | readonly CombatBuildingData[] | null | undefined,
): Record<number, Roster> => {
  const garrisons: Record<number, Roster> = {};
  if (!buildingdata || typeof buildingdata !== "object") return garrisons;
  const entries: Array<[string, CombatBuildingData]> = Array.isArray(buildingdata)
    ? (buildingdata as readonly CombatBuildingData[]).map((data, index) => [String(index), data])
    : Object.entries(buildingdata as CombatBuildingDataMap);
  for (const [key, data] of entries) {
    if (!data || typeof data !== "object" || !isBunker(numberOf(data.t))) continue;
    const held = data["m"];
    if (!held || typeof held !== "object" || Array.isArray(held)) continue;
    const roster: Record<string, number> = {};
    for (const [raw, value] of Object.entries(held as Record<string, unknown>)) {
      const id = LEGACY_MONSTER_IDS[raw] ?? raw;
      const count = Array.isArray(value) ? value.length : Math.floor(numberOf(value));
      if (!isKnownMonster(id) || !(count > 0)) continue;
      roster[id] = (roster[id] ?? 0) + count;
    }
    if (Object.keys(roster).length === 0) continue;
    garrisons[Math.floor(numberOf(data.id ?? key))] = roster;
  }
  return garrisons;
};

/**
 * A yard's housed monsters as its Housing Bunkers' garrisons (Inferno plan WP
 * 1.6), by building id, as {@link BattleOptions.bunkers} takes them.
 *
 * On an Inferno yard the Housing Bunkers are the housing: `HOUSING.Populate`
 * puts each housed monster, the save's `monsters`, in a standing one
 * (`client/scripts/HOUSING.as:201-235`). Flash draws the bunker at random for
 * each monster; this deals them out in turn instead, monster ids in order and
 * bunkers by id, so the split is even and the same on every run. A bunker
 * whose `buildinghealthdata` entry is 0 is down and takes none. Counts are
 * read as {@link bunkerGarrisons} reads a bunker's own.
 *
 * @param buildingdata - The yard's stored buildings.
 * @param monsters - The yard's housed monsters, `{ monsterId: count }`.
 * @param buildinghealthdata - The yard's stored health, by building id.
 */
export const housedGarrisons = (
  buildingdata: CombatBuildingDataMap | readonly CombatBuildingData[] | null | undefined,
  monsters: unknown,
  buildinghealthdata?: Readonly<Record<string, unknown>> | null,
): Record<number, Roster> => {
  const garrisons: Record<number, Record<string, number>> = {};
  if (!buildingdata || typeof buildingdata !== "object") return garrisons;
  if (!monsters || typeof monsters !== "object" || Array.isArray(monsters)) return garrisons;
  const entries: Array<[string, CombatBuildingData]> = Array.isArray(buildingdata)
    ? (buildingdata as readonly CombatBuildingData[]).map((data, index) => [String(index), data])
    : Object.entries(buildingdata as CombatBuildingDataMap);
  const houses: number[] = [];
  for (const [key, data] of entries) {
    if (!data || typeof data !== "object") continue;
    if (Math.floor(numberOf(data.t)) !== HOUSING_BUNKER_TYPE) continue;
    const id = Math.floor(numberOf(data.id ?? key));
    const health = buildinghealthdata?.[String(id)];
    if (health !== undefined && !(numberOf(health) > 0)) continue;
    houses.push(id);
  }
  if (houses.length === 0) return garrisons;
  houses.sort((one, other) => one - other);
  const counts = new Map<string, number>();
  for (const [raw, value] of Object.entries(monsters as Record<string, unknown>)) {
    const id = LEGACY_MONSTER_IDS[raw] ?? raw;
    const count = Array.isArray(value) ? value.length : Math.floor(numberOf(value));
    if (!isKnownMonster(id) || !(count > 0)) continue;
    counts.set(id, (counts.get(id) ?? 0) + count);
  }
  let turn = 0;
  for (const id of [...counts.keys()].sort()) {
    for (let dealt = 0; dealt < (counts.get(id) as number); dealt += 1) {
      const house = houses[turn % houses.length] as number;
      const garrison = (garrisons[house] ??= {});
      garrison[id] = (garrison[id] ?? 0) + 1;
      turn += 1;
    }
  }
  return garrisons;
};
