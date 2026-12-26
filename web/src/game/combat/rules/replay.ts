import { damagePercent, derivedDestroyed } from "./damagePercent.js";
import { createDigest } from "./digest.js";
import type { BrukkargPowers } from "./brukkarg.js";
import { createBattle } from "./engine.js";
import {
  ATTACK_MAX_SECONDS,
  CATAPULT_WARN_TICKS,
  RAID_MAX_SECONDS,
  ticks,
  type SpurtzHatchRule,
} from "./stats.js";
import { toCombatYard } from "./types.js";
import { buildEngineYard } from "./yard.js";
import type {
  AttackEvent,
  BattleOptions,
  BattleState,
  DefenceBonus,
  DefenderChampion,
  TowerReport,
} from "./engine.js";
import type {
  BuildingHealthMap,
  CombatBuildingDataMap,
  CombatTargetKind,
  FlingLog,
  MonsterLevels,
  MonsterRanks,
  RaidLog,
  ResourceAmounts,
  Roster,
} from "./types.js";

/**
 * Running a fling log against a yard, and proving two runtimes agree about it.
 *
 * This is the entry point `docs/design/server-combat.md` §2.8 names: give it
 * the defender's `buildingdata`, the log the attacking client sent (§3.10) and
 * the session's seed, and it returns the outcome the server writes — the health
 * map, the damage percentage, `destroyed`, both resource deltas, the fired
 * traps and the champion's remaining health — with no field taken from the
 * client. It is also what the Wild Monster Baiter calls to show a player what
 * their yard does to a roster, and what `bench.test.ts` times.
 *
 * ## Checkpoints
 *
 * Every 800 ticks — ten seconds — the engine's whole state is folded into a
 * digest (§3.4 rule 5). A golden fixture commits the list; the same fixture
 * runs under Vitest on Node and under `bun:test` on Bun and both must produce
 * it. A mismatch names the ten-second window the two runtimes parted company
 * in, which is the difference between a bug you can find and one you can only
 * stare at.
 *
 * ## The damage percentage is not recomputed here
 *
 * `damagePercent()` already implements `getBuildingSaveData`'s sum over a
 * `CombatYard` (`damagePercent.ts`, `BFOUNDATION.as:433-468`). The replay
 * builds that yard from the same `buildingdata` it simulated over and hands it
 * the health map the battle produced, so there is exactly one implementation of
 * the rule and the replay's `damage` is the same number the audit derives.
 */

/** How often the engine's state is folded into a digest. */
export const CHECKPOINT_TICKS = 800;

/**
 * The defence replay format (`docs/design/defence-replays.md` §4). A stored
 * replay carries this module's manifest `version`, a hash over every rules
 * file, so any change here hides older replays. Bump this when playback or
 * the conversion from a stored attack load to a battle changes OUTSIDE the
 * rules folder: the edit changes the hash, and replays recorded before it
 * stop being offered rather than play a different battle.
 */
export const REPLAY_FORMAT = 1;

/** What {@link replayAttack} is handed. */
export interface ReplayInput {
  readonly buildingdata: CombatBuildingDataMap;
  readonly buildinghealthdata?: BuildingHealthMap | null;
  readonly resources?: Partial<ResourceAmounts> | null;
  readonly kind?: CombatTargetKind;
  /** The map cell's height, which stretches an outpost's tower range (`towerRange`). */
  readonly height?: number | null;
  /** A client's fling log, or with {@link raid} the server's raid log. */
  readonly log: FlingLog | RaidLog;
  /** The seed to run with; the log's `seed` when absent. */
  readonly seed?: number;
  readonly levels?: MonsterLevels;
  readonly playerLevel?: number;
  readonly declareWar?: boolean;
  readonly bunkers?: Readonly<Record<number, Roster>>;
  readonly defenderLevels?: MonsterLevels;
  /** The attacker's Monster Lab ranks (issue #352); absent, every monster is rank 0. */
  readonly ranks?: MonsterRanks;
  /** The defender's Monster Lab ranks, for its bunkers' monsters (issue #352). */
  readonly defenderRanks?: MonsterRanks;
  /** The champions in the defender's Champion Cage (issues #195, #310). */
  readonly defenderChampions?: readonly DefenderChampion[] | null;
  /** Map Room 2's neighbour defence bonus (`BattleOptions.defenceBonus`); absent, none. */
  readonly defenceBonus?: DefenceBonus;
  /**
   * Ticks to keep simulating after the last event; the default is the whole
   * attack, or for a raid its whole cap.
   */
  readonly tailTicks?: number;
  /** Record the attacking champions' lessons (`BattleOptions.learn`, issue #219). */
  readonly learn?: boolean;
  /**
   * Fight a wild monster raid (`BattleOptions.raid`, issue #226). A raid is
   * always on a main yard, whatever {@link kind} says.
   */
  readonly raid?: boolean;
  /**
   * A raid's last wave's tick (`BattleOptions.raidSpawnsUntil`); absent, the
   * log's own ({@link raidSpawnsUntilOf}), so a raid whose waves land over
   * time is not over while one is still to come.
   */
  readonly raidSpawnsUntil?: number;
  /** False fights Krallen by the rules before patch 8.6's (`BattleOptions.flashKrallen`). */
  readonly flashKrallen?: boolean;
  /**
   * The yard's monsters are a frost camp's (`BattleOptions.frostDefenders`,
   * beta 10): set from the target the server handed out, never the page's.
   */
  readonly frostDefenders?: boolean;
  /**
   * The bunkers' monsters are the frost tribe's (`BattleOptions.frostBunkers`,
   * a Frozen Wasteland yard): set from the defence the server served.
   */
  readonly frostBunkers?: boolean;
  /** False keeps the fractions of health the rules before kept (`BattleOptions.wholeHealth`). */
  readonly wholeHealth?: boolean;
  /** Another main-yard Spurtz rule (`BattleOptions.spurtzHatch`), for tests and balance runs. */
  readonly spurtzHatch?: SpurtzHatchRule;
  /** Another main-yard Spurtz reload (`BattleOptions.spurtzReload`), for tests and balance runs. */
  readonly spurtzReload?: number;
  /**
   * False raises a Rezghul's zombie on the fractional full health the rules
   * before 9.4 did (`BattleOptions.wholeZombieHealth`).
   */
  readonly wholeZombieHealth?: boolean;
  /**
   * True fights Korath with no powers, as patch 9.6's rules did, for a
   * replay of an attack started on them (`BattleOptions.powerlessKorath`).
   * Absent or false, he has the powers his power level gives.
   */
  readonly powerlessKorath?: boolean;
  /**
   * False lets an attacker on foot walk through walls at a defender, as the
   * rules before patch 10.2 did (`BattleOptions.wallStopsChase`).
   */
  readonly wallStopsChase?: boolean;
  /**
   * False lays the pathing grid out from each building's anchor cell and lets
   * a creep cut wall corners, as the rules before the owner's 9 Dec 2026 fix
   * did (`BattleOptions.footprintCells`).
   */
  readonly footprintCells?: boolean;
  /**
   * False leaves Fomor's "Aerial Defense first" habit the nudge it was before
   * patch 11.4 (`BattleOptions.fomorAerialFirst`).
   */
  readonly fomorAerialFirst?: boolean;
  /**
   * False has a Defensive Fomor pick his own building whenever nobody is
   * hurt, as the rules before patch 13.3 did (`BattleOptions.fomorStays`).
   */
  readonly fomorStays?: boolean;
  /**
   * False fights a player's own Krampus by his level, as the rules before
   * patch 12.4 did (`BattleOptions.krampusCrystals`).
   */
  readonly krampusCrystals?: boolean;
  /**
   * False heals a Housing Bunker's defender that walks back in, as the rules
   * before bug #103's fix did (`BattleOptions.housedWounds`).
   */
  readonly housedWounds?: boolean;
  /**
   * False pays an outpost's producers' stock out whatever its owner's bank
   * holds, as the rules before 22 Dec 2026 did (`BattleOptions.outpostBank`).
   */
  readonly outpostBank?: boolean;
  /**
   * The powers of a Brukkarg yard's towers (`BattleOptions.brukkarg`): set
   * from the event yard the server handed out, never the page's.
   */
  readonly brukkarg?: BrukkargPowers;
}

/**
 * The tick a raid log's last wave that lands a monster or champion comes on
 * (`BattleOptions.raidSpawnsUntil`), 0 for one whose waves all land at once.
 * The server's fight, its replay and the client's playback all read it from
 * the log, so they end on one tick
 * (beta 10's timed drops, `docs/design/wild-raids.md` "Beta 10 threat").
 */
export const raidSpawnsUntilOf = (
  events: readonly {
    readonly kind: string;
    readonly t: number;
    readonly monsters?: Readonly<Record<string, number>>;
    readonly champion?: unknown;
    readonly shot?: unknown;
  }[],
): number => {
  let last = 0;
  for (const event of events) {
    if (event.kind !== "raid" || !Number.isFinite(event.t)) continue;
    // Only a wave that lands something: a retreat wave lands nobody.
    const lands = event.champion !== undefined
      || Object.values(event.monsters ?? {}).some((count) => count > 0);
    if (lands) last = Math.max(last, Math.floor(event.t));
    // Brukkarg's catapult holds the raid open till its shot is fired (`brukkarg.ts`).
    if (event.shot !== undefined) last = Math.max(last, Math.floor(event.t) + CATAPULT_WARN_TICKS);
  }
  return last;
};

/** What {@link replayRaid} is handed: the defender's side only (issue #226). */
export interface RaidReplayInput {
  readonly buildingdata: CombatBuildingDataMap;
  readonly buildinghealthdata?: BuildingHealthMap | null;
  readonly resources?: Partial<ResourceAmounts> | null;
  readonly log: RaidLog;
  /** The seed to run with; the log's `seed` when absent. */
  readonly seed?: number;
  readonly bunkers?: Readonly<Record<number, Roster>>;
  /** The player's academy levels: their bunkers' defenders, and the raiders too. */
  readonly defenderLevels?: MonsterLevels;
  /** The player's Lab ranks for their bunkers' defenders; the raiders have none (issue #352). */
  readonly defenderRanks?: MonsterRanks;
  readonly defenderChampions?: readonly DefenderChampion[] | null;
  /** The last wave's tick; absent, the log's own ({@link raidSpawnsUntilOf}). */
  readonly raidSpawnsUntil?: number;
}

/** One checkpoint: the tick it was taken at and the digest of the state. */
export interface Checkpoint {
  readonly tick: number;
  readonly digest: string;
}

/** Everything the server writes, derived from the replay alone. */
export interface ReplayOutcome {
  /** Ticks simulated. */
  readonly ticks: number;
  /** `buildinghealthdata`: every building below full health. */
  readonly health: BuildingHealthMap;
  /** `damage`, the percentage `getBuildingSaveData` computes. */
  readonly damage: number;
  /** `destroyed`, for an outpost or a wild monster camp only. */
  readonly destroyed: 0 | 1 | undefined;
  /** `attackloot` before the attacker's storage cap is applied. */
  readonly attackloot: ResourceAmounts;
  /** What the defender lost, which is `resources` on the save. */
  readonly defenderLoss: ResourceAmounts;
  readonly firedTraps: readonly number[];
  readonly destroyedIds: readonly number[];
  readonly championHp: number | null;
  readonly creepsFlung: number;
  readonly creepsKilled: number;
  readonly towers: readonly TowerReport[];
  readonly checkpoints: readonly Checkpoint[];
  /** The digest of the final state, which is the one a fixture asserts first. */
  readonly digest: string;
  /** Draws taken from the random stream; a divergence shows here first. */
  readonly rngDraws: number;
  /** Each bunker's defenders that died, by monster id (`BattleState.bunkerLosses`, #130). */
  readonly bunkerLosses: BattleState["bunkerLosses"];
  /** What each supplied bunker holds afterwards (`BattleState.bunkerGarrisons`, #195). */
  readonly bunkerGarrisons: BattleState["bunkerGarrisons"];
  /** The report's tallies (issue #22); outputs only, in no checkpoint and no digest. */
  readonly traps: BattleState["traps"];
  readonly bunkers: BattleState["bunkers"];
  /** Each caged champion's health and tally afterwards (`BattleState.defenderChampions`, #310). */
  readonly defenderChampions: BattleState["defenderChampions"];
  readonly attackers: BattleState["attackers"];
  /** Each attacking champion's lesson, with `learn` only (`BattleState.lessons`, #219). */
  readonly lessons?: BattleState["lessons"];
}

/** The digest of one engine checkpoint. */
export const digestState = (values: readonly number[]): string => {
  const digest = createDigest();
  digest.pushAll(values);
  return digest.hex();
};

/**
 * Events in the order the engine must see them.
 *
 * A log is required to be non-decreasing in `t` (§3.10), but a replay must not
 * depend on a client honouring that: an out-of-order log would otherwise give
 * two servers two answers. The sort is stable on `t`, so events sharing a tick
 * keep the order the client sent them in, which is the order it rendered them.
 */
const ordered = (events: readonly AttackEvent[]): AttackEvent[] =>
  events
    .map((event, at) => ({ event, at }))
    .sort((one, other) =>
      one.event.t === other.event.t ? one.at - other.at : one.event.t - other.event.t,
    )
    .map(({ event }) => event);

/**
 * Replay a fling log over a yard and derive the outcome.
 *
 * The yard is built twice from the same `buildingdata`: once as the mutable
 * {@link buildEngineYard} the battle is fought over, and once as the
 * `CombatYard` the damage percentage is summed over. Neither input is mutated;
 * the engine's copy is its own.
 */
export const replayAttack = (input: ReplayInput): ReplayOutcome => {
  const kind: CombatTargetKind = input.raid ? "main" : (input.kind ?? "main");
  const yard = buildEngineYard({
    buildingdata: input.buildingdata,
    buildinghealthdata: input.buildinghealthdata ?? null,
    resources: input.resources ?? null,
    kind,
    height: input.height ?? null,
  });

  const options: BattleOptions = {
    seed: input.seed ?? input.log.seed,
    ...(input.levels ? { levels: input.levels } : {}),
    ...(input.playerLevel === undefined ? {} : { playerLevel: input.playerLevel }),
    ...(input.declareWar === undefined ? {} : { declareWar: input.declareWar }),
    ...(input.bunkers ? { bunkers: input.bunkers } : {}),
    ...(input.defenderLevels ? { defenderLevels: input.defenderLevels } : {}),
    ...(input.ranks ? { ranks: input.ranks } : {}),
    ...(input.defenderRanks ? { defenderRanks: input.defenderRanks } : {}),
    ...(input.defenderChampions ? { defenderChampions: input.defenderChampions } : {}),
    ...(input.defenceBonus ? { defenceBonus: input.defenceBonus } : {}),
    ...(input.learn ? { learn: true } : {}),
    ...(input.raid ? { raid: input.raid } : {}),
    ...(input.raid
      ? { raidSpawnsUntil: input.raidSpawnsUntil ?? raidSpawnsUntilOf(input.log.events) }
      : {}),
    ...(input.flashKrallen === false ? { flashKrallen: false } : {}),
    ...(input.frostDefenders === true ? { frostDefenders: true } : {}),
    ...(input.frostBunkers === true ? { frostBunkers: true } : {}),
    ...(input.wholeHealth === false ? { wholeHealth: false } : {}),
    ...(input.spurtzHatch ? { spurtzHatch: input.spurtzHatch } : {}),
    ...(input.spurtzReload !== undefined ? { spurtzReload: input.spurtzReload } : {}),
    ...(input.wholeZombieHealth === false ? { wholeZombieHealth: false } : {}),
    ...(input.powerlessKorath === true ? { powerlessKorath: true } : {}),
    ...(input.wallStopsChase === false ? { wallStopsChase: false } : {}),
    ...(input.footprintCells === false ? { footprintCells: false } : {}),
    ...(input.fomorAerialFirst === false ? { fomorAerialFirst: false } : {}),
    ...(input.fomorStays === false ? { fomorStays: false } : {}),
    ...(input.krampusCrystals === false ? { krampusCrystals: false } : {}),
    ...(input.housedWounds === false ? { housedWounds: false } : {}),
    ...(input.outpostBank === false ? { outpostBank: false } : {}),
    ...(input.brukkarg ? { brukkarg: input.brukkarg } : {}),
  };

  const battle = createBattle(yard, options);
  const events = ordered(input.log.events);
  const checkpoints: Checkpoint[] = [];
  let nextCheckpoint = CHECKPOINT_TICKS;

  const advanceTo = (target: number): void => {
    while (battle.tick < target && !battle.over()) {
      battle.runTo(Math.min(nextCheckpoint, target));
      if (battle.tick >= nextCheckpoint) {
        checkpoints.push({ tick: battle.tick, digest: digestState(battle.checkpoint()) });
        nextCheckpoint += CHECKPOINT_TICKS;
      }
    }
  };

  let last = 0;
  for (const event of events) {
    const at = Math.max(0, Math.floor(event.t));
    advanceTo(at);
    battle.apply(event);
    last = Math.max(last, at);
  }

  // Keep simulating after the last event, because the damage a fling does lands
  // long after the fling: the default is the whole attack window, and a caller
  // that wants a shorter tail says so.
  const tail = input.tailTicks ?? ticks(input.raid ? RAID_MAX_SECONDS : ATTACK_MAX_SECONDS);
  advanceTo(last + tail);

  const state: BattleState = battle.state();
  const health = state.health;
  const fired = new Set(state.firedTraps);
  const combatYard = toCombatYard({
    kind,
    buildingdata: input.buildingdata,
    buildinghealthdata: health,
    spent: fired,
  });
  const damage = damagePercent(combatYard, health, fired);

  return {
    ticks: state.tick,
    health,
    damage,
    destroyed: derivedDestroyed(damage, combatYard.kind),
    attackloot: state.loot,
    defenderLoss: state.defenderLoss,
    firedTraps: state.firedTraps,
    destroyedIds: state.destroyedIds,
    championHp: state.championHp,
    creepsFlung: state.creepsFlung,
    creepsKilled: state.creepsKilled,
    towers: state.towers,
    checkpoints,
    digest: digestState(battle.checkpoint()),
    rngDraws: state.rngDraws,
    bunkerLosses: state.bunkerLosses,
    bunkerGarrisons: state.bunkerGarrisons,
    traps: state.traps,
    bunkers: state.bunkers,
    defenderChampions: state.defenderChampions,
    attackers: state.attackers,
    ...(state.lessons ? { lessons: state.lessons } : {}),
  };
};

/**
 * Fight a wild monster raid over the player's own yard (issue #226).
 *
 * {@link replayAttack} on a main yard with no hit limit (dropped, owner
 * decision 2026-10-06) and its whole cap as the tail. The outcome's
 * `defenderLoss` is what the raiders stole; there is no attacker, so
 * `attackloot` means nothing here.
 */
export const replayRaid = (input: RaidReplayInput): ReplayOutcome =>
  replayAttack({
    buildingdata: input.buildingdata,
    buildinghealthdata: input.buildinghealthdata ?? null,
    resources: input.resources ?? null,
    kind: "main",
    log: input.log,
    ...(input.seed === undefined ? {} : { seed: input.seed }),
    ...(input.bunkers ? { bunkers: input.bunkers } : {}),
    ...(input.defenderLevels ? { defenderLevels: input.defenderLevels } : {}),
    ...(input.defenderRanks ? { defenderRanks: input.defenderRanks } : {}),
    ...(input.defenderChampions ? { defenderChampions: input.defenderChampions } : {}),
    ...(input.raidSpawnsUntil === undefined ? {} : { raidSpawnsUntil: input.raidSpawnsUntil }),
    raid: true,
  });
