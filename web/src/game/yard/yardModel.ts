import { isEventYardId } from "@/api/eventYards";
import { giftYardMargin, holdsChristmasGift } from "@/game/gift/christmasGift";
import type { BaseLoadResponse, BuildingData, Resources } from "@/api/types";
import { brukkargPowersOf, type BrukkargPowers } from "@/game/combat/rules/brukkarg";
import { MUSHROOM_TYPE } from "@/game/combat/rules/damagePercent";
import { landFeatureEffect, landFeatureOf, type LandFeatureId } from "@/game/combat/rules/landFeatures";
import { caveState, caveYardMargin } from "@/game/inferno/cave";
import { pitYardMargin } from "@/game/inferno/pitText";
import { frostChainOf, frostWatchMargin } from "@/game/raid/frostChain";
import { riftYardMargin } from "@/game/wasteland/riftSpot";
import { ArtState, buildingName, maxHealth, resolveArt } from "./buildingArt";
import { OUTPOST_CORE_TYPE, type ArtYardKind, type YardKind } from "./buildingCostData";
import { outpostTraitsOf } from "./buildingCosts";
import {
  depthKey,
  footprintBox,
  footprintCentre,
  footprintOf,
  FOREIGN_YARD_MARGIN,
  YARD_MARGIN,
  yardBounds,
  yardToWorld,
  type Rect,
  type YardBounds,
} from "./YardGrid";
import { usedTrapRecords } from "./usedTraps";
import { busyWorkers, sharperToolsMultiplier, workerCount } from "./workers";

/**
 * The yard, in the form the renderer and the panels want it.
 *
 * `/base/load` hands back a save row: a map of buildings keyed by id, a
 * separate health map, a mushroom list and a store-purchase blob. Turning that
 * into a draw list is one pass, done once when the yard opens, so nothing
 * downstream has to remember which fields are omitted at their default or which
 * of two places a building's health comes from.
 *
 * Everything is precomputed here — world position, footprint box, depth key,
 * art state — because it does not change while the yard is read-only, and a
 * render loop that recomputes 575 isometric projections a frame is a render
 * loop that drops frames for no reason.
 */

/** A building's visual state, from its health against its maximum. */
export const BuildingCondition = {
  HEALTHY: "healthy",
  DAMAGED: "damaged",
  DESTROYED: "destroyed",
} as const;
export type BuildingCondition = (typeof BuildingCondition)[keyof typeof BuildingCondition];

export interface YardBuilding {
  readonly id: number;
  readonly type: number;
  readonly name: string;
  /** Yard units. */
  readonly x: number;
  readonly y: number;
  /** Level; 0 while the initial build is still counting down. */
  readonly level: number;
  readonly fortification: number;
  /** Footprint in yard units. */
  readonly footprint: readonly [width: number, height: number];
  /** World pixels: the footprint's top corner, which is the art's anchor. */
  readonly worldX: number;
  readonly worldY: number;
  /** World pixels: the middle of the footprint diamond, for labels and outlines. */
  readonly centreX: number;
  readonly centreY: number;
  /** Axis-aligned world box of the footprint, for culling and hit testing. */
  readonly box: Rect;
  /** Painter's-order key: `depthKey` of the footprint centre. */
  readonly depth: number;
  readonly condition: BuildingCondition;
  /** Current health, or null when the save says nothing (meaning full). */
  readonly hp: number | null;
  /** Maximum health at this level, or null for a type with no health ladder. */
  readonly maxHp: number | null;
  /** Seconds left, and what on, or null. Counted from `savetime`. */
  readonly countdown: YardCountdown | null;
  /** The raw record, so the inspector can show fields this does not model. */
  readonly raw: BuildingData;
  /** A used trap: sprung, waiting to be armed again (`usedTraps.ts`). Only ever on the player's own yard. */
  readonly used?: true;
}

export interface YardCountdown {
  readonly kind: "build" | "upgrade" | "fortify" | "rebuild";
  /** Unix seconds the countdown is expected to finish at, were it running. */
  readonly endsAt: number;
  /** Seconds left at `savetime`, as the save stores it. */
  readonly seconds: number;
  /**
   * The countdown is frozen: the building is damaged or repairing, and the
   * server does not advance its countdown until it is back to full health
   * (`server/src/services/base/advanceBuildingTimers.ts:90-91`,
   * `client/scripts/BFOUNDATION.as:1367-1394`). `endsAt` is then only what
   * it would be were it running from `savetime`; `seconds` is the time left.
   */
  readonly paused: boolean;
  /** A visited building that is busy, its time kept from the visitor: `endsAt` and `seconds` are Infinity. */
  readonly untold?: true;
}

export interface YardMushroom {
  /**
   * Its place in `mushrooms.l`. Mushrooms have no stored id; the Flash client
   * numbered them the same way on every load (`client/scripts/MUSHROOMS.as:89`),
   * and the pick route takes this index (`POST /bm/yard/mushroom/pick`).
   */
  readonly id: number;
  readonly x: number;
  readonly y: number;
  /** Where it stands: the centre of its footprint, in world px. */
  readonly worldX: number;
  readonly worldY: number;
  /** Its draw order among the buildings: `depthKey` of where it stands. */
  readonly depth: number;
  /**
   * Which of the five art variants this mushroom shows, 1..5, as the save
   * stores it (`client/scripts/BMUSHROOM.as:52-62`, generated at
   * `MUSHROOMS.as:62`): which of the five pictures it shows (`mushroomArt.ts`).
   */
  readonly variant: number;
}

/**
 * The yard's workers: how many it has, and how many are already on a job.
 *
 * Derived, never stored (spec `docs/specs/base-building.md:741-743`). The rules
 * live in `workers.ts` so that the planner's "2 free / 5" and the number the
 * server charges against are the same reading of the same save.
 */
export interface YardWorkers {
  /** `1 + storedata.BEW.q`, capped at five; one on an outpost. */
  readonly total: number;
  /** Buildings with a build, upgrade or fortify countdown running. */
  readonly busy: number;
}

export interface Yard {
  readonly bounds: YardBounds;
  readonly expansionLevel: number;
  /**
   * Somebody else's yard — an attack target or a visit — rather than the
   * player's own. Drawn on open grass with no plot edge, the way the Flash
   * client drew every yard outside BUILD mode (`client/scripts/MAP.as:362-365`
   * draws the edge only there), and with `FOREIGN_YARD_MARGIN` of ground
   * around the plot. A wild monster camp is always foreign.
   */
  readonly foreign: boolean;
  /** A wild monster camp, on the plot `WMBASE.Setup` grows it to (`wildYardSize`). */
  readonly wild?: boolean;
  /**
   * The plot edge is drawn although the yard is foreign: the tribe yard
   * editor's yard (LOCAL only), where the edge is where building stops.
   */
  readonly plotEdge?: boolean;
  /**
   * Which props table the yard reads: `outpost` for a player's outpost (its
   * save's `type`), whose limits, prices and level caps are its own and whose
   * core stands in for the Town Hall; `main` for everything else.
   */
  readonly kind: YardKind;
  /**
   * The kind its pictures are picked by: `"frost"` for a Frostmaw yard of the
   * Frozen Wasteland (`BaseLoadResponse.frostmaw`), which otherwise reads as
   * {@link kind}. Absent: {@link kind}.
   */
  readonly artKind?: ArtYardKind;
  /**
   * The outpost's map cell height (issue #262), 0 where there is none. Every
   * tower's range on a Map Room 2 outpost is stretched or shrunk by it —
   * `towerRange` in the shared combat rules, the one function the engine,
   * the planner's rings and the info panel's range row all read — from a
   * height of 100 up (`client/scripts/BTOWER.as:80-85`). The server sends it
   * as `cellheight` on the owner's own outpost build load as well as an
   * attack load (`baseLoad.ts`); a main yard's load never does, so this is
   * always 0 there.
   */
  readonly cellHeight: number;
  /**
   * The tower range change of the Map Room 2 cell's land feature, whole
   * percent (`landFeatures.ts`, the load's `landfeature`), applied after the
   * height by `towerRange`; 0 off Map Room 2, on open ground or with the land
   * switch off.
   */
  readonly landRangePct: number;
  /**
   * The Map Room 2 cell's land feature (the load's `landfeature`): open
   * ground off Map Room 2, on open ground or with the land switch off. The
   * outpost view's bonus chips show what it does (`OutpostBonus.ts`).
   */
  readonly landFeature: LandFeatureId;
  /**
   * The friendly cells around an own outpost (the load's `cellneighbours`,
   * `docs/mr2-neighbours.md`), for the outpost view's bonus chips: 0 with
   * none next to it; null with the neighbour bonus off, or on any other yard
   * (the load sends no count).
   */
  readonly cellNeighbours: number | null;
  /** Depth-sorted, so the renderer can draw straight down the list. */
  readonly buildings: readonly YardBuilding[];
  readonly mushrooms: readonly YardMushroom[];
  readonly resources: Resources;
  readonly credits: number;
  readonly baseName: string;
  readonly baseLevel: number;
  /**
   * The town hall, if this yard has one. The camera opens on it. On an outpost
   * it is the core (112), which stands in for the hall
   * (`client/scripts/BUILDING112.as:66-74`).
   */
  readonly townHall: YardBuilding | null;
  /**
   * Workers, counted off the store purchases and the running countdowns. The
   * planner needs both numbers to say how many planned upgrades can start.
   */
  readonly workers: YardWorkers;
  /**
   * What an upgrade's table time is multiplied by to get its countdown: 0.8
   * while Sharper Tools is running, otherwise 1 (`GLOBAL._buildTime`,
   * `client/scripts/BFOUNDATION.as:2295`).
   *
   * Read once at load, from the same `storedata.BST.e` the server reads when
   * Apply writes `cU`, so the planner's "15m 0s" and the countdown the yard
   * comes back with are the same number.
   */
  readonly buildTime: number;
  /** Unix seconds the save was taken at; countdowns are measured from it. */
  readonly savedAt: number;
  /** What the yard's scenery is scattered by ({@link scenerySeed}): the base's own, the same after every save. */
  readonly seed: number;
  /** One of Brukkarg's event yards (901 to 915): it stands on the swamp ground, for whoever looks. */
  readonly swamp?: boolean;
  /** What Brukkarg War's yard gives its own Teslas and Lasers (`rules/brukkarg.ts`); absent everywhere else. */
  readonly brukkarg?: BrukkargPowers;
}

/**
 * A yard's own number for scattering its scenery (the grass, the season's
 * props), from its base id: never 0, and the same on every save and visit. It
 * was the time of the last save, so each pick of a mushroom or present stood
 * the Christmas trees somewhere else (owner, 23 Dec 2026).
 */
export const scenerySeed = (baseid: string | number | undefined): number => {
  let hash = 2166136261;
  for (const char of String(baseid ?? "")) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 1) || 1;
};

/**
 * Whether a yard is a Frostmaw yard of the Frozen Wasteland ({@link Yard.artKind}
 * `"frost"`): drawn with Frostmaw's art and on snow (owner, 9 Dec 2026).
 */
export const isFrostYard = (yard: Pick<Yard, "artKind">): boolean => yard.artKind === "frost";

/** Town hall type id, `client/scripts/YARD_PROPS.as:1299`. */
export const TOWN_HALL_TYPE = 14;

/**
 * Health below this fraction of maximum shows the damaged art
 * (`client/scripts/BFOUNDATION.as:495-497`, applied at `:2875-2884`).
 */
const DAMAGED_AT = 0.5;

/**
 * The visual state for a health reading.
 *
 * Zero or less is destroyed; below half of maximum is damaged; anything else,
 * including a building the save says nothing about, is healthy. A save only
 * writes `hp` when the building is below full health
 * (`client/scripts/BFOUNDATION.as:3025`), so a missing reading is not missing
 * information.
 *
 * When the props table has no health ladder for the type — every decoration —
 * any reading at all is treated as damage, because the alternative is showing
 * a wrecked building as intact.
 */
const conditionOf = (hp: number | null, max: number | null): BuildingCondition => {
  if (hp === null) return BuildingCondition.HEALTHY;
  if (hp <= 0) return BuildingCondition.DESTROYED;
  if (max === null || max <= 0) return BuildingCondition.DAMAGED;
  return hp < max * DAMAGED_AT ? BuildingCondition.DAMAGED : BuildingCondition.HEALTHY;
};

/** The art state for a condition. */
export const artStateFor = (condition: BuildingCondition): ArtState =>
  condition === BuildingCondition.DESTROYED
    ? ArtState.DESTROYED
    : condition === BuildingCondition.DAMAGED
      ? ArtState.DAMAGED
      : ArtState.DEFAULT;

/**
 * Whether a building's countdown is frozen: it is repairing, or the save
 * holds a health reading for it, which the save only writes below full
 * health. The server's own test, word for word
 * (`server/src/services/base/advanceBuildingTimers.ts:90-91`).
 */
export const isCountdownPaused = (
  building: BuildingData,
  health: BaseLoadResponse["buildinghealthdata"],
): boolean =>
  Boolean(building.rE) ||
  building.hp != null ||
  (health != null && String(building.id) in health);

/**
 * The countdown a building is running, measured from `savedAt`.
 *
 * Exported for `jobs.ts`, which turns every timer in the yard into a job with
 * an end time; this is its building half. `health` is the save's
 * `buildinghealthdata`, for the paused test.
 */
export const countdownOf = (
  building: BuildingData,
  savedAt: number,
  health: BaseLoadResponse["buildinghealthdata"] = null,
): YardCountdown | null => {
  const { busy } = building;
  if (busy && busy !== "repair") {
    const never = Number.POSITIVE_INFINITY;
    return { kind: busy, endsAt: never, seconds: never, paused: isCountdownPaused(building, health), untold: true };
  }
  const pairs: readonly [YardCountdown["kind"], number | undefined][] = [
    ["build", building.cB],
    ["upgrade", building.cU],
    ["fortify", building.cF],
    ["rebuild", building.cR],
  ];
  for (const [kind, seconds] of pairs) {
    if (typeof seconds === "number" && seconds > 0) {
      return {
        kind,
        endsAt: savedAt + seconds,
        seconds,
        paused: isCountdownPaused(building, health),
      };
    }
  }
  return null;
};

/**
 * One `mushrooms.l` entry as `[frame, X, Y]`: the save's own shape
 * (`client/scripts/BASE.as:2749-2757`), or an older object `{ frame, X, Y }`.
 *
 * Whether a mushroom is golden is not known until it is picked: the server
 * rolls it then (`docs/design/yard-buildings.md` §5.6), and the original drew
 * no difference either, so every mushroom looks the same.
 */
const mushroomEntry = (
  entry: unknown,
): { frame: number; x: number; y: number } => {
  if (Array.isArray(entry)) {
    return { frame: Number(entry[0]), x: Number(entry[1]) || 0, y: Number(entry[2]) || 0 };
  }
  const object = (entry ?? {}) as { frame?: unknown; X?: unknown; Y?: unknown };
  return { frame: Number(object.frame), x: Number(object.X) || 0, y: Number(object.Y) || 0 };
};

export interface ReadYardOptions {
  /**
   * The yard belongs to somebody else (a visit or an attack). Only the caller
   * knows: the response for a visit looks like the response for one's own
   * yard. A `type: "tribe"` response is foreign whether or not this is set.
   */
  readonly foreign?: boolean;
  /**
   * A Moloch yard (the Descent's or a tribe's on the Inferno map), fought on
   * the plot `WMBASE.Setup` grows, as a `type: "tribe"` camp is: Flash opens
   * it in its Inferno wild-monster mode (`IWMATTACK`, `BASE.as:1067-1068`)
   * though its load reads as an Inferno yard.
   */
  readonly wild?: boolean;
  /**
   * Adds the save's used traps (`usedTraps.ts`), for the player's own yard and
   * planner only. Off by default, so no battle ever reads one.
   */
  readonly usedTraps?: boolean;
  /** Draw the plot edge even on a foreign yard: the tribe yard editor's (see `Yard.plotEdge`). */
  readonly plotEdge?: boolean;
}

/** The `type` a wild monster camp's save carries (`server/src/enums/Base.ts`). */
const TRIBE_TYPE = "tribe";

/** The `type` a player's outpost save carries (`server/src/enums/Base.ts`). */
const OUTPOST_TYPE = "outpost";

/** The `type` the Inferno yard's save carries (`BaseType.INFERNO`). */
const INFERNO_TYPE = "inferno";

/**
 * Maximum health at a level, from the outpost table on an outpost.
 *
 * Flash swaps in `OUTPOST_YARD_PROPS` for an outpost, the owner's view and an
 * attacker's alike (`client/scripts/GLOBAL.as:716-723`): the core's 200,000
 * and the six-level towers' own ladders. A type it has no ladder for reads the
 * main one ({@link maxHealth}).
 */
export const maxHealthOn = (kind: YardKind, type: number, level: number): number | null => {
  const ladder = kind === "outpost" ? outpostTraitsOf(type)?.[2] : undefined;
  if (!ladder || ladder.length === 0) return maxHealth(type, level, kind);
  return ladder[Math.min(Math.max(level - 1, 0), ladder.length - 1)] ?? null;
};

/** Builds the draw list from a `/base/load` response. */
export const readYard = (response: BaseLoadResponse, options: ReadYardOptions = {}): Yard => {
  // A wild monster camp's save has no store purchases, so the store's rule
  // would put it on the smallest plot; its buildings were laid out for the
  // plot `WMBASE.Setup` grows it to. See `wildYardSize`.
  const wild = response.type === TRIBE_TYPE || options.wild === true;
  const foreign = wild || options.foreign === true;
  const outpost = response.type === OUTPOST_TYPE;
  const inferno = response.type === INFERNO_TYPE;
  const kind: YardKind = outpost ? "outpost" : inferno ? "inferno" : "main";
  // The Inferno yard grows with its own More Yardage, `ENLI`, which Flash
  // applies on top of `ENL`; the Inferno row's store data holds no `ENL`
  // (`client/scripts/STORE.as:2346-2366`).
  const expansionLevel =
    (response.storedata?.["ENL"]?.q ?? 0) + (inferno ? (response.storedata?.["ENLI"]?.q ?? 0) : 0);
  // Moloch's cave stands outside the plot (`game/inferno/cave.ts`): the
  // owner's main yard grows the grass around it to hold it, and the Inferno
  // yard, where it stands as the way back up (`INFERNO_EMERGENCE_EVENT.as:66-68`).
  // Frostmaw's watcher and its prints stand outside the main yard's north corner
  // (`game/raid/frostChain.ts`), and its portal further out (`game/wasteland/FrozenRift.ts`):
  // the grass grows to hold them too.
  const ownMargin = Math.max(
    inferno || (!outpost && caveState(response)) ? caveYardMargin(expansionLevel) : YARD_MARGIN,
    kind === "main" ? frostWatchMargin(frostChainOf(response)) : 0,
    // The Frostmaw portal stands far out north of the plot (`game/wasteland/FrozenRift.ts`).
    kind === "main" && frostChainOf(response)?.rift === true ? riftYardMargin(expansionLevel) : 0,
    // The Christmas present stands east of the plot (beta 13, `game/gift/christmasGift.ts`).
    kind === "main" && holdsChristmasGift(response.buildingdata) ? giftYardMargin(expansionLevel) : 0,
    // The Cinder Pit stands north of the Inferno yard's plot (beta 12, `game/inferno/pitText.ts`).
    // Only when the load carries the pit: the Inferno load leaves it out while the server's `INFERNO_NEXT` is off.
    inferno && !foreign && (response as { pit?: unknown }).pit != null ? pitYardMargin(expansionLevel) : 0,
  );
  const bounds = yardBounds(expansionLevel, {
    wild,
    margin: foreign ? FOREIGN_YARD_MARGIN : ownMargin,
  });

  // A yard that has never been saved reports savetime 0, which would put every
  // countdown decades in the past. The server's own clock is the honest
  // fallback: it is what the original replays forward from.
  const savedAt =
    typeof response.savetime === "number" && response.savetime > 0
      ? response.savetime
      : response.currenttime;

  const health = response.buildinghealthdata ?? {};
  const buildings: YardBuilding[] = [];

  const used = new Set<BuildingData>(options.usedTraps && !foreign ? usedTrapRecords(response) : []);
  const records: [string, BuildingData][] = [
    ...Object.entries(response.buildingdata ?? {}),
    ...[...used].map((raw): [string, BuildingData] => [String(raw.id), raw]),
  ];
  for (const [key, raw] of records) {
    if (!raw || typeof raw.t !== "number") continue;
    const isUsed = used.has(raw);

    const id = typeof raw.id === "number" ? raw.id : Number(key);
    const x = Number(raw.X) || 0;
    const y = Number(raw.Y) || 0;

    // Absent level means 1; a running build countdown means 0.
    const stored = typeof raw.l === "number" ? raw.l : 1;
    const level = (typeof raw.cB === "number" && raw.cB > 0) || raw.busy === "build" ? 0 : stored;

    // A used trap is not damaged: the 0 it went off with is not its health.
    const hp = isUsed ? null : (raw.hp ?? health[String(id)] ?? null);
    // Full health at the level the battle and repairs read (`repair.ts`
    // `healthLevelOf`): a Starter Kit building under its build has its kit level (#79).
    const maxHp = maxHealthOn(kind, raw.t, typeof raw.l === "number" && raw.l > 0 ? raw.l : level);
    // Its picture is the sprung one.
    const condition = isUsed ? BuildingCondition.DESTROYED : conditionOf(hp, maxHp);

    const world = yardToWorld(bounds, x, y);
    const centre = footprintCentre(bounds, raw.t, x, y, kind);

    buildings.push({
      id,
      type: raw.t,
      name: buildingName(raw.t, kind) ?? `Type ${raw.t}`,
      x,
      y,
      level,
      fortification: typeof raw.fort === "number" ? raw.fort : 0,
      footprint: footprintOf(raw.t, kind),
      worldX: world.x,
      worldY: world.y,
      centreX: centre.x,
      centreY: centre.y,
      box: footprintBox(bounds, raw.t, x, y, kind),
      // The footprint's centre, not its origin: see `depthKey` (#270).
      depth: depthKey(centre.x, centre.y, id),
      condition,
      hp,
      maxHp,
      countdown: countdownOf(raw, savedAt, response.buildinghealthdata),
      raw,
      ...(isUsed && { used: true as const }),
    });
  }

  buildings.sort((a, b) => a.depth - b.depth);

  // Mushrooms grow and show on a main yard only (`client/scripts/MUSHROOMS.as:159-161`);
  // an outpost copied from a main save may still list some (#191).
  const mushroomList = outpost ? [] : (response.mushrooms?.l ?? []);
  const mushrooms: YardMushroom[] = mushroomList.map((entry, index) => {
    const { frame, x, y } = mushroomEntry(entry);
    // It stands in the middle of its 30 x 30 ground, as a building's art
    // does, not on the footprint's north corner, where it leaned into the
    // wall it had grown against (owner bug, 28 Oct 2026). It sorts by that
    // point too, as a building sorts by its centre (#270).
    const centre = footprintCentre(bounds, MUSHROOM_TYPE, x, y);
    return {
      id: index,
      x,
      y,
      worldX: centre.x,
      worldY: centre.y,
      depth: depthKey(centre.x, centre.y, index),
      variant: Number.isInteger(frame) && frame >= 1 && frame <= 5 ? frame : 1,
    };
  });

  const powers = brukkargPowersOf(response.baseid);
  return {
    bounds,
    expansionLevel,
    foreign,
    ...(wild && { wild }),
    ...(options.plotEdge === true && { plotEdge: true }),
    kind,
    ...(response.frostmaw === true && kind === "main" && { artKind: "frost" as const }),
    cellHeight: typeof response.cellheight === "number" ? response.cellheight : 0,
    landRangePct: landFeatureEffect(response.landfeature).range,
    landFeature: landFeatureOf(response.landfeature),
    cellNeighbours:
      typeof response.cellneighbours === "number" && Number.isSafeInteger(response.cellneighbours)
        ? Math.max(0, Math.min(response.cellneighbours, 6))
        : null,
    buildings,
    mushrooms,
    resources: response.resources ?? {},
    credits: response.credits ?? 0,
    baseName: response.basename ?? "Your yard",
    baseLevel: typeof response.level === "number" ? response.level : 0,
    townHall:
      buildings.find((one) => one.type === TOWN_HALL_TYPE) ??
      buildings.find((one) => one.type === OUTPOST_CORE_TYPE) ??
      null,
    workers: {
      total: workerCount(response.storedata, kind),
      busy: busyWorkers({ buildings }),
    },
    // Against the server's clock rather than the browser's: a buff that has
    // seconds left on one and not the other is the server's call to make.
    buildTime: sharperToolsMultiplier(response.storedata, response.currenttime ?? savedAt),
    savedAt,
    seed: scenerySeed(response.baseid),
    ...(isEventYardId(response.baseid) && { swamp: true }),
    ...(powers && { brukkarg: powers }),
  };
};

/**
 * The art for a building in its current condition, or null when unmapped; `kind` is the kind the yard's pictures
 * are picked by (`Yard.artKind`: a Frostmaw yard's own Town Hall and Silo), else its own kind.
 */
export const artFor = (building: YardBuilding, kind: ArtYardKind = "main") =>
  resolveArt(building.type, building.level, artStateFor(building.condition), kind);
