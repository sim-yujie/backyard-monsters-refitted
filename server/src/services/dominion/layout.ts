import { BaseType } from "../../enums/Base.js";
import { COSTS, fortifyStepsOf, maxLevel } from "../../game-data/buildingCosts.js";
import { maxTrainingLevel, housingSpace } from "../../game-data/monsterCatalogue.js";
import {
  dropObstaclesOf,
  flingZoneSize,
  GRID_CELL,
  GRID_HEIGHT,
  GRID_WIDTH,
  overlappingBuildings,
  type BuildingHealthMap,
  type CombatTargetKind,
  type FlingDrop,
  type MonsterLevels,
} from "../../game-rules/combat/index.js";
import type { BuildingData, BuildingDataMap } from "../../types/BuildingData.js";
import { GRID, layoutBotYard } from "../bots/layout.js";
import { tribeIdAt, tribeLayoutFor, TRIBE_IDS } from "../maproom/v2/tribeLayouts.js";
import { BUILDABLE_TYPES } from "../yard/build.js";
import { BUNKER_TYPE, bunkerCapacity } from "../yard/bunker.js";
import { planMove } from "../yard/move.js";
import { yardBadRequestErr } from "../yard/yardErrors.js";
import { TOWN_HALL_TYPE } from "../yardplanner/costs.js";
import { MAX_EXPANSIONS, yardSize } from "../yardplanner/layoutGeometry.js";

/** Identical footprint and building ids for practice, preparation and the live draw. */
export const DOMINION_HOME_SEED = 13;

/** Practice player yards use the fully expanded, centered plot. */
export const PRACTICE_EXPANSION = MAX_EXPANSIONS;
export const PRACTICE_PLOT = yardSize(PRACTICE_EXPANSION);

const YARDAGE = { ENL: { q: PRACTICE_EXPANSION } };
const HALL_LEVEL = maxLevel(TOWN_HALL_TYPE);
const MAX_EMPIRE_PLOT_LEVEL = 40;

const buildingAt = (id: number, t: number, l: number, x: number, y: number, fort = 0): BuildingData => ({
  id,
  t,
  l,
  X: x,
  Y: y,
  x,
  y,
  ...(fort > 0 && { fort }),
});

const placementOrder = (t: number): number => {
  switch (COSTS[t]?.kind) {
    case "wall": return 1;
    case "trap": return 2;
    default: return 0;
  }
};

/** The build-menu allowance at the final Town Hall, plus the Town Hall itself. */
const HOME_ENTRIES = [TOWN_HALL_TYPE, ...[...BUILDABLE_TYPES].sort((a, b) => placementOrder(a) - placementOrder(b))]
  .flatMap((t) => {
    const quantity = COSTS[t]?.quantity ?? [];
    const count = quantity[Math.min(HALL_LEVEL, quantity.length - 1)] ?? 0;
    return Array.from({ length: count }, () => ({ t, level: MAX_EMPIRE_PLOT_LEVEL, hall: HALL_LEVEL }));
  });

/** A fully built practice home, including empty bunkers the player can arrange and fill. */
export const practiceHome = (seed: number): BuildingDataMap => {
  const { buildings } = layoutBotYard(seed >>> 0, "towers", HOME_ENTRIES, MAX_EMPIRE_PLOT_LEVEL);
  return Object.fromEntries(buildings.map(({ id, t, X, Y }) => [
    String(id),
    buildingAt(id, t, maxLevel(t), X, Y, fortifyStepsOf(t, "main").length),
  ]));
};

export interface GarrisonOrder {
  /** The bunker's building id. */
  readonly id: number;
  readonly monster: string;
  readonly count: number;
}

const GARRISON_MONSTERS = ["C2", "C4", "C6", "C9", "C10"];
const GARRISON_FILL = 0.85;

/** The defenders a bot wants in each home bunker. It hatches and loads them itself. */
export const garrisonPlan = (home: BuildingDataMap, seed: number): GarrisonOrder[] =>
  Object.values(home).filter(({ t }) => t === BUNKER_TYPE).map(({ id, l }, index) => {
    const monster = GARRISON_MONSTERS[((seed >>> 0) + index) % GARRISON_MONSTERS.length]!;
    const space = housingSpace(monster, maxTrainingLevel(monster))!;
    return { id, monster, count: Math.floor(bunkerCapacity(l!) * GARRISON_FILL / space) };
  });

/** The native Map Room 2 camp, including the save selected for its level. */
export const practiceCampSave = (seed: number, level: number) => {
  const tribe = tribeIdAt(seed === 0 ? 0 : (seed - 1) % TRIBE_IDS.length);
  return tribeLayoutFor(tribe, level).save;
};

export const practiceCamp = (seed: number, level: number): BuildingDataMap => {
  const save = practiceCampSave(seed, level);
  // A battle owns its layout and can change garrisons. Keep the shared MR2
  // template intact, including legacy types, fortifications and coordinates.
  const source = save.buildingdata as BuildingDataMap | null | undefined;
  const buildings = structuredClone(source ?? {});
  for (const building of Object.values(buildings)) {
    building.x = Number(building.X ?? building.x);
    building.y = Number(building.Y ?? building.y);
  }
  return buildings;
};

/**
 * Move a practice building by its footprint origin in yard units, on the
 * ordinary five-unit grid. The outpost uses its regular, unexpanded plot.
 */
export const moveBuilding = (
  buildings: BuildingDataMap,
  id: number,
  x: number,
  y: number,
  kind: "main" | "outpost" = "main",
): BuildingDataMap => {
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || x % GRID !== 0 || y % GRID !== 0) {
    throw yardBadRequestErr("Building positions must be on the five-unit yard grid.", { x, y });
  }
  const save = {
    type: kind === "outpost" ? BaseType.OUTPOST : BaseType.MAIN,
    storedata: kind === "main" ? YARDAGE : {},
    buildingdata: buildings,
  };
  const { slices } = planMove(save, { id, x, y });
  // Only a used trap of the normal game moves without `buildingdata`; an event yard keeps its fired traps itself.
  const moved = slices.buildingdata ?? buildings;
  return { ...moved, [String(id)]: { ...moved[String(id)]!, x, y } };
};

/** Suggested drop centres, from east, south, west and north if space permits. */
export const practiceDropPoints = (
  buildings: BuildingDataMap,
  drop: Pick<FlingDrop, "monsters" | "champion">,
  levels?: MonsterLevels,
  health?: BuildingHealthMap,
  kind: CombatTargetKind = "main",
): { x: number; y: number }[] => {
  const obstacles = dropObstaclesOf(buildings, health, [], kind);
  const size = flingZoneSize(drop, levels);
  const maxStep = (Math.min(GRID_WIDTH, GRID_HEIGHT) / 2 - 1) * GRID_CELL - Math.ceil(size / 2);
  const points: { x: number; y: number }[] = [];
  for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
    for (let step = 100; step <= maxStep; step += GRID_CELL) {
      const point = { x: dx * step, y: dy * step };
      if (overlappingBuildings(point, size, obstacles).length === 0) {
        points.push(point);
        break;
      }
    }
  }
  return points;
};
