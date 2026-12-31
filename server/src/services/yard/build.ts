import { spurtzAllowed } from "../../config/SpurtzConfig.js";
import {
  costOf,
  hallTypeOf,
  INFERNO_BUILDABLE_TYPES,
  OUTPOST_COSTS,
  OUTPOST_TRAITS,
  type CostRequirement,
  type CostStep,
  type YardKind,
} from "../../game-data/buildingCosts.js";
import type {
  BuildingData,
  BuildingDataMap,
  BuildingHealthData,
  FiredTrap,
} from "../../types/BuildingData.js";
import type { JsonObject } from "../../types/JsonObject.js";
import {
  cancelRefund,
  stepAmounts,
  type StorageCapSave,
} from "../base/economy/resourceBudget.js";
import { requirementDetail } from "../base/economy/transitions.js";
import { boardPointsOf } from "../maproom/v2/outpostEarned.js";
import {
  countOfType,
  hallName,
  isShort,
  pointsForBuild,
  shortfall,
  townHallLevel,
  yardKindOf,
  type ResourceAmounts,
} from "../yardplanner/costs.js";
import { withUsedTraps } from "../yardplanner/firedTraps.js";
import { areaProblem, type AreaProblem } from "../yardplanner/decorationArea.js";
import { currentExpansion, overlaps, rectOf } from "../yardplanner/layoutGeometry.js";
import { busyWorkers, sharperToolsMultiplier, workerCount } from "../yardplanner/workers.js";
import { buildingOrThrow, finishBuildingJob, RADIO_TOWER_TYPE } from "./buildingJobs.js";
import { fitCredit } from "./credit.js";
import { radioOn } from "../radio/state.js";
import { instantBuildPrice } from "./shiny.js";
import {
  chargePurse,
  fundPurse,
  isSurfaceInferno,
  purseReport,
  purseShortfall,
  purseShortfallErr,
  standingUnderHall,
  surfaceInfernoHall,
  underHallErr,
  type SurfaceInfernoSave,
} from "./surfaceInferno.js";
import { yardBadRequestErr, yardRefusedErr } from "./yardErrors.js";

/**
 * The build menu's three routes (`docs/design/yard-buildings.md` §5.3,
 * decisions D13 and D19): `POST /bm/yard/build`, `/build/cancel` and
 * `/build/instant`.
 *
 * All three are pure: they read the caught-up save the yard action wrapper
 * hands them and return what should change, or throw the refusal. The wrapper
 * (`controllers/yard/yardAction.ts`) charges, credits through the storage cap,
 * awards the points and writes.
 *
 * ## What may be built
 *
 * {@link BUILDABLE_TYPES}: every main-yard type the original build menu listed
 * (`group` 1 to 3 without `block`, `client/scripts/BUILDINGSPOPUP.as:124`),
 * less what this project leaves out: the Spurtz Cannons
 * and the Map Room 3 structures (Stronghold, Resource Outpost, Outpost
 * Defender). The main yard's four Inferno buildings, the Quake and Magma
 * Towers, the Siege Factory and the Siege Lab, were left out too (D19) until
 * Inferno WP 6.1: they are listed, and their own gates come first
 * (`surfaceInferno.ts`). The Town Hall and the legacy Stone Block are `block`ed in
 * the props table itself (`client/scripts/YARD_PROPS.as:1310`, `:1842`).
 * Decorations come from the shop and the inventory (Phase 6, §8.3), not from
 * here. The web's build menu lists the same types
 * (`web/src/ui/yard/BuildMenu.ts`).
 *
 * An outpost builds {@link OUTPOST_BUILDABLE_TYPES} from the outpost table
 * (`client/scripts/OUTPOST_YARD_PROPS.as`, swapped in wholesale,
 * `client/scripts/GLOBAL.as:716-723`): its limits are `quantity[1]`, since its
 * hall is the core (112), always level 1, and its prerequisites are the
 * table's own (the Juicer, Hatchery and Bunker need a Housing, the HCC two
 * Hatcheries). It has one worker (`workers.ts`). Every rule below reads the
 * kind off the save (`yardKindOf`).
 *
 * ## The gates, in order
 *
 * `BASE.CanBuild` (`client/scripts/BASE.as:3640-3800`) first, then where the
 * building goes, then who builds it:
 *
 * 1. `400 notBuildable`: a type not in {@link BUILDABLE_TYPES}. A main-yard
 *    Inferno building then needs the Descent passed (`409 infernoLocked`) and
 *    counts gates 2 to 4 by the Inferno Under Hall (`409 underHall {have,
 *    need}` in place of `townHall`), and gate 5 is the Inferno purse
 *    (`409 shortfall` with `purse: "inferno"`; `surfaceInferno.ts`).
 * 2. `409 townHall {have, need}`: the Town Hall allows none of this type yet
 *    (`quantity[hall]` is 0; `need` is the first hall that allows one).
 * 3. `409 limit {have, allowed, next}`: the yard already holds as many as its
 *    hall allows (`BASE.as:3740-3752`). `next` is the hall that allows more,
 *    or null when none does. Buildings still under construction count.
 * 4. `409 townHall` / `409 requirements`: the build step's `re` list
 *    (`BASE.as:3757-3788`), a half-built prerequisite counting as level 0.
 * 5. `409 shortfall {r1..r4}`: the yard cannot pay `costs[0]`.
 * 6. `409 placement {placement, with?}`: the footprint leaves the plot
 *    (`outOfBounds`) or lands on a building (`overlap`, `with` its id): the
 *    rules Apply measures a layout by
 *    (`controllers/yardplanner/applyLayout.ts`, `services/yardplanner/layoutGeometry.ts`).
 *    A 409 rather than Apply's 400 because the client cannot always see it
 *    coming: another request can build on the spot first. A mushroom never
 *    blocks (#263): the action wrapper moves any mushroom the new building
 *    stands on to free ground before it writes (`moveMushroomsOffBuildings`).
 * 7. `409 workers {total, busy}`: every worker is on a job. Walls and traps
 *    need none (D13).
 *
 * The instant build skips 5 and 7: it charges Shiny instead of resources and
 * holds no worker, as `upgrade/instant` does.
 *
 * ## What is written
 *
 * A new id, one above every id the save knows (the Flash client's
 * `_buildingCount + 1`, `client/scripts/BASE.as:5067`). An ordinary building
 * gets `cB = floor(time × bst)` and the same figure as its length `cL` (#136);
 * the catch-up finishes it at level 1 and awards `pointsForBuild`
 * (`catchUpBuildings.ts`). A wall or trap is written finished, level 1, with
 * its points now (D13, as the planner's batch routes write their steps).
 *
 * The new building carries no `l`. The original wrote `l: 0` while building
 * (`client/scripts/BFOUNDATION.as:2975-2977`) and `Constructed()` set 1; the
 * server's completion only deletes `cB` (`advanceBuildingTimers.ts`), and the
 * web reads a stored `l: 0` as level 0, so a missing `l` — level 1 once `cB`
 * is gone, level 0 while it runs, on both sides — is the one spelling that
 * cannot finish as a level 0 building.
 */

/** Types the build menu offers (see the file comment). */
export const BUILDABLE_TYPES: ReadonlySet<number> = new Set([
  // Resources.
  1, 2, 3, 4, 6,
  // Buildings.
  5, 10, 11, 12, 19, 51,
  // Monster buildings.
  8, 9, 13, 15, 16, 26, 114, 116, 119,
  // Defences.
  17, 20, 21, 22, 23, 24, 25, 115, 117, 118,
  // The main yard's Inferno buildings (Inferno WP 6.1): Quake and Magma Towers, Siege Factory and Lab.
  129, 132, 133, 134,
  // The Observatory, this project's pass into an alliance (alliances phase 0, 10 Nov 2026).
  150,
  // The Radio Tower, offered while its alerts are on (`buildGates`; owner, 28 Dec 2026).
  RADIO_TOWER_TYPE,
]);

/** The Yard Planner, which an outpost no longer builds (owner decision 2026-09-30). */
const YARD_PLANNER_TYPE = 10;

/**
 * Types an outpost's build menu offers: the main menu's, less what the outpost
 * table blocks or allows none of (`quantity[1]` 0), and less the Yard Planner.
 * Flash's outpost table allowed one (`OUTPOST_YARD_PROPS.as:805`), but its one
 * use now is the planner's Blueprint view, which outposts do not get: layout
 * mode itself needs no building (owner decision 2026-09-30). One an outpost
 * already has stays and does nothing. Nineteen types, the list the web's
 * outpost catalogue shows (`web/src/game/yard/buildCatalogue.ts`).
 */
export const OUTPOST_BUILDABLE_TYPES: ReadonlySet<number> = new Set(
  [...BUILDABLE_TYPES].filter((type) => {
    const row = OUTPOST_COSTS[type];
    return (
      type !== YARD_PLANNER_TYPE &&
      row !== undefined &&
      row.costs.length > 0 &&
      OUTPOST_TRAITS[type]?.blocked !== true &&
      (row.quantity[1] ?? 0) > 0
    );
  })
);

/**
 * Types the Inferno yard's build menu offers (`INFERNO_BUILDABLE_TYPES`, from
 * `client/scripts/INFERNOYARDPROPS.as` and `BUILDINGSPOPUP.as`): the four
 * harvesters, the Resource Pod, Monster Locker, Juicer, Incubator, walls,
 * Sniper, booby trap, Academy, Housing Bunker, Quake Tower, Inferno Cannon and
 * Magma Tower, and this project's Yard Planner, Incubator Control Centre and
 * General Store (owner, 20 Nov 2026: the Inferno's way into the Shop). Each one's count and Under Hall level are the table's own.
 */
export const INFERNO_YARD_BUILDABLE_TYPES: ReadonlySet<number> = new Set(INFERNO_BUILDABLE_TYPES);

/** The build menu of a yard of `kind`. */
export const buildableTypesOf = (kind: YardKind): ReadonlySet<number> =>
  kind === "outpost" ? OUTPOST_BUILDABLE_TYPES : kind === "inferno" ? INFERNO_YARD_BUILDABLE_TYPES : BUILDABLE_TYPES;

/** Walls and traps finish the moment they are placed and hold no worker (D13). */
const AT_ONCE_KINDS: ReadonlySet<string> = new Set(["wall", "trap"]);

/** The parts of a `Save` the build routes read. */
export interface BuildSave extends StorageCapSave, SurfaceInfernoSave {
  /** `BaseType`: an outpost or the Inferno yard builds from its own table. */
  type?: string;
  buildingdata?: BuildingDataMap | null;
  buildinghealthdata?: BuildingHealthData | null;
  resources?: JsonObject | null;
  storedata?: JsonObject | null;
  mushrooms?: JsonObject | null;
  /** Event rewards: a Spurtz reward lets the main yard build Spurtz Cannons (`config/SpurtzConfig.ts`). */
  rewards?: JsonObject | null;
  /** The used traps: they hold their place in the limit and their ground (`firedTraps.ts`). */
  firedtraps?: FiredTrap[] | null;
}

/** Where the new building goes: its type and footprint origin in yard units. */
export interface BuildRequest {
  type: number;
  x: number;
  y: number;
}

/** `report` of `POST /bm/yard/build`. */
export interface BuildReport {
  /** The new building's id. */
  id: number;
  t: number;
  x: number;
  y: number;
  /** The countdown written, after Sharper Tools; 0 for a wall or trap. */
  seconds: number;
  /** Whether it was written finished (a wall or trap, D13). */
  finished: boolean;
  /** What it cost: `costs[0]`. */
  cost: ResourceAmounts;
  /** Empire points awarded now: a finished wall or trap's; 0 while building. */
  points: number;
  /** A main-yard Inferno building's: the Inferno purse after it (`surfaceInferno.ts`). */
  purse?: ReturnType<typeof purseReport>;
}

/** `report` of `POST /bm/yard/build/instant`. */
export interface InstantBuildReport {
  id: number;
  t: number;
  x: number;
  y: number;
  /** Shiny charged. */
  credits: number;
  /** Empire points the finished build awarded. */
  points: number;
}

/** `report` of `POST /bm/yard/build/cancel`. */
export interface CancelBuildReport {
  id: number;
  t: number;
  /** What came back: `costs[0]`, less whatever the storage cap turned away. */
  refund: ResourceAmounts;
  /** A main-yard Inferno building's: the Inferno purse after it, which took the refund. */
  purse?: ReturnType<typeof purseReport>;
}

/** `quantity[hall]`, the last entry standing in for any hall past the end (`BASE.as:3717`). */
const allowedAt = (quantity: readonly number[], hall: number): number => {
  if (quantity.length === 0) return 0;
  return quantity[Math.min(Math.max(hall, 0), quantity.length - 1)] ?? 0;
};

/** The first hall level above `hall` that allows more than `allowed`, or null. */
const nextHallAllowing = (quantity: readonly number[], hall: number, allowed: number): number | null => {
  for (let level = hall + 1; level < quantity.length; level++) {
    if ((quantity[level] ?? 0) > allowed) return level;
  }
  return null;
};

/** One above every id the save uses: a building's, a used trap's, or one in `buildinghealthdata`. */
export const nextBuildingId = (save: BuildSave): number => {
  let top = 0;
  for (const [key, building] of Object.entries(withUsedTraps(save))) {
    top = Math.max(top, Number(building?.id ?? key) || 0, Number(key) || 0);
  }
  // A health entry left behind by a building that is gone must not become the
  // new one's damage.
  for (const key of Object.keys(save.buildinghealthdata ?? {})) top = Math.max(top, Number(key) || 0);
  return top + 1;
};

/**
 * The gates `build` and `build/instant` share: 1 to 4 and 6 of the file
 * comment. Returns the build step. The bot progression checks every build it
 * simulates against them too (`services/bots/progression.ts`).
 */
export const buildGates =(save: BuildSave, request: BuildRequest): CostStep => {
  const { type } = request;
  const kind = yardKindOf(save);
  // Off or without Connect Discord, nobody starts a tower that could do nothing (`services/radio/state.ts`).
  if (type === RADIO_TOWER_TYPE && !radioOn()) throw yardBadRequestErr("The Radio Tower is switched off right now.", { type }, "notBuildable");
  const row = costOf(type, kind);
  const step = row?.costs[0];
  // Brukkarg War's Spurtz Cannons (beta 10): off the menu, but a main yard
  // holding the reward may build that many (`config/SpurtzConfig.ts`).
  const spurtz = kind === "main" ? spurtzAllowed(type, save.rewards) : 0;
  if (!row || !step || (!buildableTypesOf(kind).has(type) && spurtz <= 0)) {
    throw yardBadRequestErr("That cannot be built here.", { type }, "notBuildable");
  }

  const buildings = save.buildingdata ?? {};
  // A main-yard Inferno building counts by the Inferno Under Hall, once the
  // Descent is passed (`surfaceInferno.ts`).
  const inferno = isSurfaceInferno(save, type);
  const townHall = townHallLevel(buildings, kind);
  const hall = inferno ? surfaceInfernoHall(save) : townHall;
  const hallLabel = inferno ? "Under Hall" : hallName(kind);
  const allowed = spurtz > 0 ? spurtz : allowedAt(row.quantity, hall);
  if (allowed <= 0) {
    const need = nextHallAllowing(row.quantity, Math.max(hall, 0), 0) ?? 1;
    if (inferno) throw underHallErr({ have: hall, need });
    throw yardRefusedErr(
      "townHall",
      hall <= 0
        ? `You need ${/^[AEIOU]/.test(hallLabel) ? "an" : "a"} ${hallLabel} before you can build anything.`
        : `That needs a level ${need} ${hallLabel}.`,
      { townHall: { have: hall, need: hall <= 0 ? 1 : need } }
    );
  }

  // A used trap keeps its place: it is armed again, never bought again.
  const have = countOfType(withUsedTraps(save), type);
  if (have >= allowed) {
    const used = have - countOfType(buildings, type);
    if (used > 0) {
      throw yardRefusedErr(
        "limit",
        `You already have ${have}, and ${used} of them ${used === 1 ? "is" : "are"} used. Tap a used trap to arm it.`,
        { limit: { have, allowed, next: kind === "outpost" ? null : nextHallAllowing(row.quantity, hall, allowed) } }
      );
    }
    // The core never leaves level 1, so an outpost has no bigger hall to wait for.
    const next = kind === "outpost" || spurtz > 0 ? null : nextHallAllowing(row.quantity, hall, allowed);
    throw yardRefusedErr(
      "limit",
      next === null
        ? `You already have ${have}, the most a yard can hold.`
        : `You already have ${have}. Upgrade your ${hallLabel} to level ${next} to build more.`,
      { limit: { have, allowed, next } }
    );
  }

  const unmet = requirementDetail(step[5], buildings, townHall, hallTypeOf(kind), standingUnderHall(save));
  if (unmet) {
    if (unmet.underHall) throw underHallErr(unmet.underHall as { have: number; need: number });
    const gate = unmet.townHall as { have: number; need: number } | undefined;
    if (gate) {
      throw yardRefusedErr("townHall", `That needs a level ${gate.need} ${hallLabel}.`, {
        townHall: gate,
      });
    }
    throw yardRefusedErr("requirements", "That needs other buildings first.", {
      requirements: unmet.requirements as CostRequirement[],
    });
  }

  return step;
};

/** Why a footprint cannot go where it was asked: gate 6's `placement` detail. */
export type PlacementProblem = { placement: AreaProblem } | { placement: "overlap"; with: number };

/**
 * Gate 6's rule, without the refusal: inside the plot (a decoration on the
 * main yard: in the larger area round it, `decorationArea.ts`), clear of every
 * building and used trap. Null when the spot is free. Mushrooms are not looked at: they
 * move out of the way (#263). The Map Room migration checks the spot it picks
 * with it too (`mapRoom.ts`). Footprints are the yard's own kind's (the
 * Inferno's Under Hall and Academy differ, `buildingFootprints.ts`).
 *
 * @param except - A building to leave out: the one being moved (`move.ts`).
 */
export const placementProblem = (
  save: BuildSave,
  request: BuildRequest,
  except?: number
): PlacementProblem | null => {
  const { type, x, y } = request;
  const kind = yardKindOf(save);
  const rect = rectOf(type, x, y, kind);

  const outside = areaProblem(type, rect, currentExpansion(save.storedata, kind), kind);
  if (outside) return { placement: outside };

  for (const [key, building] of Object.entries(withUsedTraps(save))) {
    const id = Number(building.id ?? key);
    if (except !== undefined && id === except) continue;
    const other = rectOf(Number(building.t), Number(building.X), Number(building.Y), kind);
    if (overlaps(rect, other)) return { placement: "overlap", with: id };
  }
  return null;
};

/** `keptFree`'s sentence: ground the cave, the Frozen Rift or the Trojan Horse stands on. */
export const KEPT_FREE_MESSAGE = "That spot has to stay free. Try another one.";

const PLACEMENT_MESSAGES: Readonly<Record<PlacementProblem["placement"], string>> = {
  outOfBounds: "That spot is outside your yard.",
  keptFree: KEPT_FREE_MESSAGE,
  overlap: "Something is already built there.",
};

/** Gate 6: inside the plot, clear of every building (but `except`). */
export const placementGate = (save: BuildSave, request: BuildRequest, except?: number): void => {
  const problem = placementProblem(save, request, except);
  if (!problem) return;
  // A page from before Beta 13 does not draw used traps, so say what is there.
  const used = problem.placement === "overlap" && !save.buildingdata?.[String(problem.with)];
  throw yardRefusedErr(
    "placement",
    used ? "A used trap stands there. Arm it, move it or recycle it first." : PLACEMENT_MESSAGES[problem.placement],
    problem
  );
};

/** The new building, still to be built: `cB` and `cL` set, no `l` (see the file comment). */
const newBuilding = (id: number, request: BuildRequest, seconds: number): BuildingData =>
  ({ id, t: request.type, X: request.x, Y: request.y, cB: seconds, cL: seconds }) as unknown as BuildingData;

/** The new building, finished at level 1. */
const finishedBuilding = (id: number, request: BuildRequest): BuildingData =>
  ({ id, t: request.type, X: request.x, Y: request.y }) as unknown as BuildingData;

/**
 * Places a new building: a countdown and a worker, or for a wall or trap a
 * finished building (D13). Refuses with the gates of the file comment, in
 * order.
 *
 * @param save - The caught-up main yard.
 * @param request - The type and the footprint origin.
 * @param now - Unix seconds, for the Sharper Tools window.
 * @returns The new `buildingdata`, the debit, the points and the report.
 */
export const planBuild = (save: BuildSave, request: BuildRequest, now: number) => {
  const kind = yardKindOf(save);
  const step = buildGates(save, request);
  const cost = stepAmounts(step);

  // A main-yard Inferno building is paid from the Inferno purse (`surfaceInferno.ts`).
  const inferno = isSurfaceInferno(save, request.type);
  const missing = inferno ? purseShortfall(save.iresources, cost) : shortfall(save.resources, cost);
  if (isShort(missing)) {
    if (inferno) throw purseShortfallErr(missing);
    throw yardRefusedErr("shortfall", "You do not have enough resources for that.", {
      shortfall: missing,
    });
  }

  placementGate(save, request);

  const id = nextBuildingId(save);
  const atOnce = AT_ONCE_KINDS.has(costOf(request.type, kind)?.kind ?? "");

  if (atOnce) {
    const points = pointsForBuild(step);
    const report: BuildReport = {
      id,
      t: request.type,
      x: request.x,
      y: request.y,
      seconds: 0,
      finished: true,
      cost,
      points,
    };
    return {
      report,
      slices: { buildingdata: { ...save.buildingdata, [String(id)]: finishedBuilding(id, request) } },
      debit: cost,
      points,
      // A wall's count on an outpost's board, a trap's do not (patch 8.1).
      boardPoints: boardPointsOf(request.type, points),
    };
  }

  const buildings = save.buildingdata ?? {};
  const total = workerCount(save.storedata, kind);
  const busy = busyWorkers(buildings);
  if (busy >= total) {
    throw yardRefusedErr("workers", "All your workers are busy.", { workers: { total, busy } });
  }

  const seconds = Math.floor(step[4] * sharperToolsMultiplier(save.storedata, now));
  const report: BuildReport = {
    id,
    t: request.type,
    x: request.x,
    y: request.y,
    seconds,
    finished: false,
    cost,
    points: 0,
  };
  const buildingdata = { ...buildings, [String(id)]: newBuilding(id, request, seconds) };
  if (inferno) {
    const iresources = chargePurse(save.iresources, cost);
    return { report: { ...report, purse: purseReport(iresources) }, slices: { buildingdata, iresources } };
  }
  return { report, slices: { buildingdata }, debit: cost };
};

/**
 * Places a new building finished, for Shiny: no resources charged, no worker
 * held, the build's points awarded now (`BFOUNDATION.InstantBuildCost`,
 * `client/scripts/BFOUNDATION.as:2085-2098`). The building is finished the
 * way the catch-up finishes one, through `finishBuildingJob`, so the level,
 * points and the job record are the ones a countdown running out would give.
 *
 * Price: `instantBuildPrice(type)` (`services/yard/shiny.ts`). The Shiny lock
 * and the balance are the wrapper's.
 */
export const planInstantBuild = (save: BuildSave, request: BuildRequest, now: number) => {
  const kind = yardKindOf(save);
  buildGates(save, request);
  placementGate(save, request);

  const id = nextBuildingId(save);
  const shiny = instantBuildPrice(request.type, kind);
  const { building, job } = finishBuildingJob(newBuilding(id, request, 1), "cB", now, kind);
  const points = job.detail.points;

  const report: InstantBuildReport = {
    id,
    t: request.type,
    x: request.x,
    y: request.y,
    credits: shiny,
    points,
  };
  return {
    report,
    slices: { buildingdata: { ...save.buildingdata, [String(id)]: building } },
    shiny,
    points,
    boardPoints: boardPointsOf(request.type, points),
  };
};

/**
 * Cancels a building still under construction: it goes, and its full build
 * price comes back, clamped to the storage cap by the wrapper (BB §5 "Cancel
 * and refund"). Shiny spent speeding it up is not refunded.
 *
 * `paidByGuide` is what Bob's guided start paid towards it (`fund:<type>`):
 * that part does not come back, so cancelling after a skip cannot turn his
 * gift into resources.
 *
 * Refuses `400 badRequest` for no such building, `409 notBuilding` when no
 * `cB` is running on it.
 */
export const planCancelBuild = (save: BuildSave, id: number, paidByGuide?: Partial<ResourceAmounts>) => {
  const building = buildingOrThrow(save.buildingdata, id);
  if (!(Number(building.cB) > 0)) {
    throw yardRefusedErr("notBuilding", "That building is not under construction.");
  }

  const type = Number(building.t);
  const price = cancelRefund(type, 0, yardKindOf(save));
  const refund: ResourceAmounts = {
    r1: Math.max(0, price.r1 - (paidByGuide?.r1 ?? 0)),
    r2: Math.max(0, price.r2 - (paidByGuide?.r2 ?? 0)),
    r3: Math.max(0, price.r3 - (paidByGuide?.r3 ?? 0)),
    r4: Math.max(0, price.r4 - (paidByGuide?.r4 ?? 0)),
  };
  const { [String(id)]: _gone, ...buildingdata } = save.buildingdata ?? {};

  const slices: {
    buildingdata: BuildingDataMap;
    buildinghealthdata?: BuildingHealthData;
    iresources?: JsonObject;
  } = {
    buildingdata,
  };
  if (save.buildinghealthdata && String(id) in save.buildinghealthdata) {
    const { [String(id)]: _health, ...health } = save.buildinghealthdata;
    slices.buildinghealthdata = health;
  }

  // A main-yard Inferno building's price goes back to the Inferno purse, up to its caps.
  if (isSurfaceInferno(save, type)) {
    const { iresources, credited } = fundPurse(save.iresources, refund);
    const report: CancelBuildReport = { id, t: type, refund: credited, purse: purseReport(iresources) };
    return { report, slices: { ...slices, iresources } };
  }

  // What the wrapper's clamp will let through (`credit.ts`, T3), measured
  // against the yard as it stands once the building is gone.
  const report: CancelBuildReport = {
    id,
    t: type,
    refund: fitCredit({ ...save, buildingdata }, refund).credited,
  };
  return { report, slices, credit: refund };
};
