import {
  RAID_MAX_SECONDS,
  TICKS_PER_SECOND,
  battleDefence,
  buildEngineYard,
  createBattle,
  damagePercent,
  countsTowardDamage,
  digestState,
  healthOf,
  raidSpawnsUntilOf,
  ticks,
  toCombatYard,
  type BuildingHealthMap,
  type CombatBuildingDataMap,
  type CombatYard,
  type DefenderForces,
  type RaidLog,
  type ResourceAmounts,
  type RaidEvent,
} from "../../game-rules/combat/index.js";
import { POKEY_ID } from "../../game-rules/combat/specialMoves.js";

/**
 * The share of the yard's health still standing, 0 to 1, over the buildings
 * the damage percentage counts (`damagePercent.ts`): one division of the
 * health points themselves. `1 - damage / 100` drifts below an exact share
 * for some yards: a yard holding exactly 90% read 0.8999999999999999 and
 * missed the good defence (B10-09). An empty yard has lost nothing: 1.
 *
 * Kept here rather than in the shared combat rules, whose version stamps the
 * defence replays (`sync-combat-rules.mjs`).
 */
export const healthShareOf = (yard: CombatYard, health: BuildingHealthMap, dropped?: ReadonlySet<number>): number => {
  let total = 0;
  let totalMax = 0;
  for (const building of yard.buildings) {
    if (!countsTowardDamage(building, health, dropped)) continue;
    total += healthOf(building, health);
    totalMax += building.maxHp;
  }
  return totalMax > 0 ? total / totalMax : 1;
};

/**
 * A wild monster raid's fight, run once on the server when it starts (#226
 * WP3, `docs/design/wild-raids.md` §6). Pure, and free of the database, Redis
 * and the logger, so it runs in the replay worker (`replayRunner.ts`).
 *
 * It is `replayRaid` (`game-rules/combat/replay.ts`) step for step, as
 * `abandonedAttack.ts` is `replayAttack`'s: the same yard, options and loop,
 * so the same digest (`raidFight.test.ts` holds the two together). It runs
 * the engine itself only to read the yard the battle leaves behind, which the
 * replay's outcome does not carry and the landing needs:
 *
 * - **What came out of the bank**, from storage hits and falls, apart from
 *   **what each harvester gave up** from its unbanked amount (`st`).
 *   `defenderLoss` is the two together; on a main yard a harvester's loot
 *   never touches the bank (`engine.ts` `takeLoot`).
 * - **The yard's health share**: what is left of the yard over the same
 *   buildings an attack's damage percentage counts (`countsTowardDamage` in
 *   `damagePercent.ts`: no mushrooms, walls, fired traps or health-less
 *   types), so the share is `1 - damage / 100`. Flash's `CleanUp` sums a
 *   similar set for the good-defence popup (`WMATTACK.as:829-835`); the
 *   shared rule is used so a raid and an attack read one yard alike.
 *
 * The raid is a main-yard defence (§6.2 item 5): kind `main`, the player's own
 * bunkers, academy levels (the raiders fight at them too, §5.4) and caged
 * champion; no hit limit (owner decision, 2026-10-06).
 */

/**
 * The battle's `ranks` for a raid whose Pokeys come ranked (Brukkarg War's
 * harder waves, `waveTalk.ts`): the engine only looks for their Swarm when a
 * side's own ranks name Pokey, which a raid has none of; every other power
 * reads the raider's rank itself. Nothing for any other raid. The page's
 * copy is `raidRanks` in `web/src/game/raid/raidSession.ts`: both must agree,
 * or the page shows another fight than the one that lands.
 */
export const raidRanks = (events: readonly RaidEvent[]): Record<string, number> => {
  const rank = Math.max(0, ...events.filter((event) => (event.monsters[POKEY_ID] ?? 0) > 0).map((event) => event.rank ?? 0));
  return rank > 0 ? { [POKEY_ID]: rank } : {};
};

/** What the fight is handed: the yard frozen at the fight's start, and the plan. */
export interface RaidFightInput {
  readonly buildingdata: CombatBuildingDataMap;
  readonly buildinghealthdata?: BuildingHealthMap | null;
  readonly resources?: Partial<ResourceAmounts> | null;
  readonly log: RaidLog;
  /** The player's bunkers, academy levels and caged champion (`defenderForcesOf`). */
  readonly defence?: DefenderForces | null;
  /**
   * The tick every spawn has happened by, for a fight spread over more than
   * one instant (`BattleOptions.raidSpawnsUntil`); absent, the log's own
   * last wave's tick (`raidSpawnsUntilOf`, 0 when every wave lands at
   * `t: 0`). The Trojan Horse passes
   * `TROJAN_LAST_SPAWN_TICK` (`docs/design/trojan-horse.md` §5,
   * `trojanArmy.ts`).
   */
  readonly raidSpawnsUntil?: number;
  /**
   * The tick the fight is cut off at, for a wave event's surrender (beta 10,
   * owner's pick A, 27 Nov 2026): waves due after it never land, and the
   * outcome is the yard as it stood then; the raiders left go home. Absent,
   * the fight runs to its end.
   */
  readonly stopAt?: number;
  /**
   * The yard's kind: "inferno" for Moloch's raid on the Inferno yard (beta
   * 11, `infernoRaid.ts`), whose buildings read the Inferno tables. Absent,
   * the main yard.
   */
  readonly kind?: "main" | "inferno";
}

/** What the landing needs of the fight, kept with the open raid until finish. */
export interface RaidFightOutcome {
  /** Ticks fought; the fight's length at 1x is this over {@link TICKS_PER_SECOND}. */
  readonly ticks: number;
  /** Every building below full health afterwards, by id. */
  readonly health: BuildingHealthMap;
  /** The damage percentage an attack would store. */
  readonly damage: number;
  /**
   * What the yard is left with when Brukkarg's catapult hit it: its damage is
   * repaired as the wave ends, the monsters' is not (owner, 24 Dec 2026).
   * `health`, `damage` and `healthShare` stay the fight's own, and those decide the wave.
   */
  readonly leftWith?: { readonly health: BuildingHealthMap; readonly damage: number };
  readonly firedTraps: readonly number[];
  readonly destroyedIds: readonly number[];
  /** Everything the raiders took: the bank's part and the harvesters' together. */
  readonly defenderLoss: ResourceAmounts;
  /** What left the bank (storage hits and falls). */
  readonly bankLoss: ResourceAmounts;
  /** What each harvester gave up from its unbanked amount, by building id; only those that gave any. */
  readonly harvesterLoss: Readonly<Record<string, number>>;
  /** What is left of the yard, 0 to 1, over the damage percentage's buildings ({@link healthShareOf}). */
  readonly healthShare: number;
  readonly bunkerGarrisons: Readonly<Record<number, Readonly<Record<string, number>>>>;
  /** Each caged champion by type and its health afterwards; empty when none defended (#310). */
  readonly defenderChampions: readonly { readonly t: number; readonly hp: number }[];
  readonly creepsFlung: number;
  readonly creepsKilled: number;
  /**
   * Raiders still standing when the fight ended: 0 when it ended because none
   * was left, more when the raid timer (`RAID_QUIET_SECONDS`,
   * `RAID_AFTER_LAST_WAVE_SECONDS`), a `retreat` wave or the cap ended it and
   * they left. Logged with a wave's landing; it does not decide the wave
   * (`waveBeaten`: one the raid timer ended counts as won).
   * Absent on an outcome stored before the raid timer.
   */
  readonly raidersLeft?: number;
  readonly digest: string;
}

const RESOURCES = ["r1", "r2", "r3", "r4"] as const;

/** The fight's length at 1x, seconds. */
export const fightSecondsOf = (outcome: Pick<RaidFightOutcome, "ticks">): number => outcome.ticks / TICKS_PER_SECOND;

export const fightRaid = (input: RaidFightInput): RaidFightOutcome => {
  const yard = buildEngineYard({
    buildingdata: input.buildingdata,
    buildinghealthdata: input.buildinghealthdata ?? null,
    resources: input.resources ?? null,
    kind: input.kind ?? "main",
  });
  const bankBefore = { ...yard.resources };
  const storedBefore = new Map(yard.buildings.map((building) => [building.id, building.stored]));

  const battle = createBattle(yard, {
    seed: input.log.seed,
    ...battleDefence(input.defence),
    raid: true,
    ranks: raidRanks(input.log.events),
    // Every wave must land before the raid can end: the log's last wave's
    // tick unless the caller says (beta 10's timed drops; the replay and the
    // client read the same, `raidSpawnsUntilOf`).
    raidSpawnsUntil: input.raidSpawnsUntil ?? raidSpawnsUntilOf(input.log.events),
  });
  // A raid's waves all land at once (`raidPlan.ts`); kept in log order, as the replay's sort keeps ties.
  const events = input.log.events
    .map((event, at) => ({ event, at }))
    .sort((one, other) => (one.event.t === other.event.t ? one.at - other.at : one.event.t - other.event.t))
    .map(({ event }) => event);
  const stopAt = input.stopAt === undefined ? null : Math.max(0, Math.floor(input.stopAt));
  let last = 0;
  for (const event of events) {
    const at = Math.max(0, Math.floor(event.t));
    if (stopAt !== null && at > stopAt) break;
    battle.runTo(at);
    battle.apply(event);
    last = Math.max(last, at);
  }
  battle.runTo(stopAt ?? last + ticks(RAID_MAX_SECONDS));

  const state = battle.state();
  const fired = new Set(state.firedTraps);
  const combatYard = toCombatYard({
    kind: input.kind ?? "main",
    buildingdata: input.buildingdata,
    buildinghealthdata: state.health,
    spent: fired,
  });

  const bankLoss: Record<string, number> = {};
  for (const key of RESOURCES) bankLoss[key] = Math.max(0, Math.trunc(bankBefore[key] - yard.resources[key]));

  const harvesterLoss: Record<string, number> = {};
  for (const building of yard.buildings) {
    const gave = (storedBefore.get(building.id) ?? 0) - building.stored;
    if (building.kind === "resource" && gave > 0) harvesterLoss[String(building.id)] = Math.trunc(gave);
  }
  const damage = damagePercent(combatYard, state.health, fired);
  const mended = battle.catapultShots?.().length ? battle.healthWithoutCatapult?.() : undefined;

  return {
    ticks: state.tick,
    health: state.health,
    damage,
    ...(mended ? { leftWith: { health: mended, damage: damagePercent(combatYard, mended, fired) } } : {}),
    firedTraps: [...state.firedTraps],
    destroyedIds: [...state.destroyedIds],
    defenderLoss: { ...state.defenderLoss },
    bankLoss: bankLoss as unknown as ResourceAmounts,
    harvesterLoss,
    healthShare: Math.max(0, Math.min(1, healthShareOf(combatYard, state.health, fired))),
    bunkerGarrisons: state.bunkerGarrisons,
    defenderChampions: state.defenderChampions.map((caged) => ({ t: caged.t, hp: caged.hp })),
    creepsFlung: state.creepsFlung,
    creepsKilled: state.creepsKilled,
    raidersLeft: state.creepsAlive,
    digest: digestState(battle.checkpoint()),
  };
};
