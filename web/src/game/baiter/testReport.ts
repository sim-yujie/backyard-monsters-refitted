import type { AttackEndReason } from "@/game/attack/AttackSession";
import {
  championMode,
  clockOf,
  hitsFlyers,
  isFlyingMovement,
  monsterMovement,
  monsterName,
  trapStats,
  type AttackerReport,
  type BattleState,
} from "@/game/combat/rules";
import { championEntry } from "@/game/yard/championCatalogue";
import { typeName } from "@/game/yard/planner/summary";

/**
 * The report of one Baiter test (#22, WP4, `docs/design/baiter-simulator.md`
 * §7): the battle's own counters (WP0) turned into the rows the report panel
 * shows. Pure, so a headless battle can be checked against it.
 */

/** One of the yard's buildings as the test began. */
export interface ReportBuilding {
  readonly id: number;
  readonly type: number;
  readonly level: number;
  /** Its full health, for a standing building's "72%". */
  readonly maxHp: number;
}

export interface TestReportInput {
  readonly state: BattleState;
  readonly endReason: AttackEndReason | null;
  readonly buildings: readonly ReportBuilding[];
  readonly damagePercent: number;
  readonly buildingsDestroyed: number;
  readonly buildingsTotal: number;
  /** The tick each attacking champion fell at, by champion id, as the scene saw it. */
  readonly championFell?: Readonly<Record<string, number>>;
  /** The tick each trap was destroyed at without going off, by building id, as the scene saw it (report 137). */
  readonly trapFell?: Readonly<Record<number, number>>;
  /**
   * The tick of the first drop: the battle's clock runs from the moment the
   * screen opens, and the report's times count from the first drop. 0 when absent.
   */
  readonly startTick?: number;
  /**
   * The tick the countdown runs out on (#308). Once it has, the monsters pull
   * back for up to two minutes more, and the report's time stops at the
   * countdown rather than counting that retreat in: a test that ran out of
   * time took 5:00, not 7:00. Uncapped when absent.
   */
  readonly countdownTick?: number;
  /**
   * The attacking champions still on the field as it ended, by champion id
   * (#308). One alive and not among them left it: it retreated, or walked
   * home. Every one on the field when absent.
   */
  readonly championsOnField?: readonly string[];
}

/** How the test ended: the army beaten, every building down, the clock out, or stopped. */
export type TestResult = "held" | "flattened" | "time" | "stopped";

export interface TowerRow {
  readonly id: number;
  /** "Cannon Tower L5". */
  readonly name: string;
  readonly damage: number;
  readonly kills: number;
  readonly shots: number;
  /** "0:12", or "Never fired". */
  readonly firstShot: string;
  readonly fired: boolean;
  /** "Standing, 72%" or "Destroyed at 2:14". */
  readonly fate: string;
}

export interface TrapRow {
  readonly id: number;
  readonly name: string;
  /** m:ss it went off, or "Destroyed 0:52". */
  readonly at: string;
  readonly damage: number;
  readonly kills: number;
  /** A champion's quake destroyed it before it went off: it did nothing (report 137). */
  readonly destroyed?: true;
}

export interface BunkerRow {
  readonly id: number;
  readonly name: string;
  /** Defenders it held when the test began. */
  readonly held: number;
  readonly sent: number;
  readonly damage: number;
  readonly kills: number;
  readonly lost: number;
  readonly fate: string;
}

export interface CagedChampionRow {
  /** The champion's name, "Fomor" or "Krallen" (issue #310). */
  readonly name: string;
  readonly damage: number;
  readonly kills: number;
  /** Health left, 0 when it died. */
  readonly health: number;
}

export interface AttackerRow {
  /** "Bandito L3", or the champion's name and level. */
  readonly name: string;
  readonly champion: boolean;
  readonly sent: number;
  /** Born on the field rather than dropped: Slimeattikus Minis, zombies. */
  readonly spawned: number;
  readonly lost: number;
  readonly buildingDamage: number;
}

/** An attacking champion's end: alive with its health, or fallen (at m:ss when seen). */
export interface ChampionFate {
  readonly name: string;
  readonly survived: boolean;
  /**
   * Alive, and off the field by the end (#308): called back, gone home with
   * the army, or pulled back as the time ran out. Its health is what it left with.
   */
  readonly retreated: boolean;
  readonly health: number;
  readonly fellAt: string | null;
}

export interface TestReport {
  readonly result: TestResult;
  /** "Your yard held", "Flattened", "Time ran out" or "Stopped". */
  readonly resultLine: string;
  readonly damagePercent: number;
  readonly buildingsDestroyed: number;
  readonly buildingsTotal: number;
  /** m:ss from the first drop to the end, or to the countdown's end when that came first. */
  readonly time: string;
  /** Monsters on the field (dropped and born) and how many of them were beaten. */
  readonly attackersSent: number;
  readonly attackersBeaten: number;
  readonly champions: readonly ChampionFate[];
  /** One plain hint read off the numbers, or null when none applies. */
  readonly hint: string | null;
  /** Most damage first; towers that never fired at the bottom. */
  readonly towers: readonly TowerRow[];
  /** The ones that went off or were destroyed, in the order it happened. */
  readonly traps: readonly TrapRow[];
  readonly bunkers: readonly BunkerRow[];
  /** One row per caged champion that defended, in cage order: up to two (issue #310). */
  readonly cagedChampions: readonly CagedChampionRow[];
  /** Monsters by id, then the champions. */
  readonly attackers: readonly AttackerRow[];
}

const RESULT_LINES: Readonly<Record<TestResult, string>> = {
  held: "Your yard held",
  flattened: "Flattened",
  time: "Time ran out",
  stopped: "Stopped",
};

/** The army beaten is a held yard; Stop, or leaving, is a stopped test. */
export const resultOf = (endReason: AttackEndReason | null): TestResult => {
  if (endReason === "exhausted") return "held";
  if (endReason === "destroyed") return "flattened";
  if (endReason === "expired") return "time";
  return "stopped";
};

const sum = (values: Iterable<number>): number => {
  let total = 0;
  for (const value of values) total += value;
  return total;
};

/** "Standing, 72%" off the battle's health map (absent is full), or when it fell. */
const fateOf = (
  at: (tick: number) => string,
  destroyedTick: number | null,
  health: number | undefined,
  maxHp: number,
): string => {
  if (destroyedTick !== null) return `Destroyed at ${at(destroyedTick)}`;
  if (maxHp <= 0) return "Standing";
  const left = health ?? maxHp;
  return `Standing, ${Math.max(0, Math.floor((left / maxHp) * 100))}%`;
};

const attackerName = (row: AttackerReport): string =>
  row.champion
    ? `${championEntry(row.monsterId)?.name ?? "Champion"} L${row.level}`
    : `${monsterName(row.monsterId)} L${row.level}`;

/** Whether a dropped attacker flies at its level. */
const flies = (row: AttackerReport): boolean =>
  isFlyingMovement(row.champion ? championMode(row.monsterId, "movement", row.level) : monsterMovement(row.monsterId));

/** "Sniper Towers", "Sniper Towers and Cannon Towers", "A, B and C". */
const listOf = (names: readonly string[]): string =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/**
 * The one hint: a ground-only tower against an army that only flew comes
 * first, then towers that never fired. Nothing to say before anything was sent.
 */
const hintOf = (state: BattleState): string | null => {
  const dropped = state.attackers.filter((row) => row.sent > 0);
  if (dropped.length === 0) return null;
  const grounded = state.towers.filter((tower) => !hitsFlyers(tower.type));
  if (grounded.length > 0 && dropped.every(flies)) {
    const types = [...new Set(grounded.map((tower) => tower.type))];
    const names = grounded.length === 1 ? types.map((type) => typeName(type)) : types.map((type) => `${typeName(type)}s`).sort();
    return `Your ${listOf(names)} can't hit flying monsters, and this army flew.`;
  }
  const silent = state.towers.filter((tower) => tower.firstShotTick === null).length;
  if (silent > 0) return silent === 1 ? "1 tower never fired." : `${silent} towers never fired.`;
  return null;
};

/** The report of a finished test. */
export const buildTestReport = (input: TestReportInput): TestReport => {
  const { state } = input;
  const buildings = new Map(input.buildings.map((building) => [building.id, building]));
  const at = (tick: number): string => clockOf(tick - (input.startTick ?? 0));

  const towers: TowerRow[] = [...state.towers]
    .sort(
      (one, other) =>
        Number(other.firstShotTick !== null) - Number(one.firstShotTick !== null) ||
        other.damageDealt - one.damageDealt ||
        other.kills - one.kills ||
        one.id - other.id,
    )
    .map((tower) => ({
      id: tower.id,
      name: `${typeName(tower.type)} L${tower.level}`,
      damage: tower.damageDealt,
      kills: tower.kills,
      shots: tower.shots,
      firstShot: tower.firstShotTick === null ? "Never fired" : at(tower.firstShotTick),
      fired: tower.firstShotTick !== null,
      fate: fateOf(at, tower.destroyedTick, state.health[String(tower.id)], buildings.get(tower.id)?.maxHp ?? 0),
    }));

  const wentOff = state.traps.map((trap) => ({
    tick: trap.tick,
    row: { id: trap.id, name: typeName(trap.type), at: at(trap.tick), damage: trap.damageDealt, kills: trap.kills },
  }));
  // Korath's and Krampus's quakes break a trap without setting it off, and the battle's trap rows leave it out.
  const broken = state.destroyedIds.flatMap((id) => {
    const type = buildings.get(id)?.type;
    if (type === undefined || !trapStats(type)) return [];
    const tick = input.trapFell?.[id];
    const when = tick === undefined ? "Destroyed" : `Destroyed ${at(tick)}`;
    return [{ tick: tick ?? Infinity, row: { id, name: typeName(type), at: when, damage: 0, kills: 0, destroyed: true as const } }];
  });
  const traps: TrapRow[] = [...wentOff, ...broken]
    .sort((one, other) => (one.tick === other.tick ? 0 : one.tick - other.tick))
    .map(({ row }) => row);

  const bunkers: BunkerRow[] = state.bunkers.map((bunker) => {
    const building = buildings.get(bunker.id);
    const left = sum(Object.values(state.bunkerGarrisons[bunker.id] ?? {}));
    const lost = sum(Object.values(state.bunkerLosses[bunker.id] ?? {}));
    return {
      id: bunker.id,
      name: `${building ? typeName(building.type) : "Monster Bunker"} L${bunker.level}`,
      held: left + lost,
      sent: bunker.sent,
      damage: bunker.damageDealt,
      kills: bunker.kills,
      lost,
      fate: fateOf(at, bunker.destroyedTick, state.health[String(bunker.id)], building?.maxHp ?? 0),
    };
  });

  const cagedChampions: CagedChampionRow[] = state.defenderChampions.map((caged) => ({
    name: championEntry(`G${caged.t}`)?.name ?? "Champion",
    damage: caged.damageDealt,
    kills: caged.kills,
    health: caged.hp,
  }));

  const attackers: AttackerRow[] = state.attackers
    .filter((row) => row.sent + row.spawned > 0)
    .map((row) => ({
      name: attackerName(row),
      champion: row.champion,
      sent: row.sent,
      spawned: row.spawned,
      lost: row.lost,
      buildingDamage: row.buildingDamage,
    }));

  const result = resultOf(input.endReason);
  const monsters = state.attackers.filter((row) => !row.champion);
  const onField = input.championsOnField ? new Set(input.championsOnField) : null;
  const champions: ChampionFate[] = state.attackers
    .filter((row) => row.champion && row.sent > 0)
    .map((row) => {
      const health = state.championsHp[row.monsterId] ?? 0;
      const survived = row.lost === 0 && health > 0;
      const fell = input.championFell?.[row.monsterId];
      return {
        name: championEntry(row.monsterId)?.name ?? "Champion",
        survived,
        // When the time runs out the whole army pulls back, whoever is still out.
        retreated: survived && (result === "time" || (onField !== null && !onField.has(row.monsterId))),
        health: survived ? health : 0,
        fellAt: !survived && fell !== undefined ? at(fell) : null,
      };
    });

  return {
    result,
    resultLine: RESULT_LINES[result],
    damagePercent: input.damagePercent,
    buildingsDestroyed: input.buildingsDestroyed,
    buildingsTotal: input.buildingsTotal,
    time: at(Math.min(state.tick, input.countdownTick ?? state.tick)),
    attackersSent: sum(monsters.map((row) => row.sent + row.spawned)),
    attackersBeaten: sum(monsters.map((row) => row.lost)),
    champions,
    hint: hintOf(state),
    towers,
    traps,
    bunkers,
    cagedChampions,
    attackers,
  };
};
