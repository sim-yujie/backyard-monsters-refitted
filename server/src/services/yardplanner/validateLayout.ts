import { layoutInvalidErr } from "../../errors/errors.js";
import type { YardKind } from "../../game-data/buildingCosts.js";
import { footprintOf, MUSHROOM_TYPE, SERVER_PROP_TYPES } from "../../game-data/buildingFootprints.js";
import {
  LAYOUT_NAME_MAX,
  LAYOUT_NODE_MAX,
  LAYOUT_SLOTS,
  LayoutPayloadSchema,
  type LayoutNode,
  type LayoutPayload,
  type StoragePlacement,
} from "../../schemas/YardPlannerSchemas.js";
import type { BuildingData, BuildingDataMap } from "../../types/BuildingData.js";
import { areaProblem } from "./decorationArea.js";
import type { UsedTrap } from "./firedTraps.js";
import {
  overlaps,
  rectOf,
  sweepOverlaps,
  type FootprintRect,
} from "./layoutGeometry.js";

/**
 * Every rule the server enforces on a layout, in one place, so that saving a
 * layout and applying one cannot drift apart
 * (`docs/design/yard-planner-redesign.md` §5.2).
 *
 * Nothing here touches the database: callers hand in the save's `buildingdata`
 * and the bounds to measure against, which is what lets Apply check the plot
 * the player actually has while a save checks the plot the layout was drawn for.
 */

/**
 * How many offending ids an error message names before it stops.
 *
 * Shared with the batch routes (`wallUpgrade.ts`, `trapRearm.ts`) so that every
 * Yard Planner rejection reads the same way and carries the same amount of
 * detail.
 */
export const MAX_LISTED = 5;

/** `1, 2, 3, 4, 5 and 7 more` — a readable prefix of a list of ids or indexes. */
export const listIds = (ids: number[]): string => {
  const shown = ids.slice(0, MAX_LISTED).join(", ");
  return ids.length > MAX_LISTED ? `${shown} and ${ids.length - MAX_LISTED} more` : shown;
};

/** A route's `:slot` parameter, or the legacy `slotid` form field. */
export const parseSlot = (raw: unknown): number => {
  const slot = Number(raw);
  if (!Number.isInteger(slot) || slot < 0 || slot >= LAYOUT_SLOTS) {
    throw layoutInvalidErr(
      `That layout slot does not exist. Pick a slot from 0 to ${LAYOUT_SLOTS - 1}.`,
      { slot: raw }
    );
  }
  return slot;
};

/** A layout name: trimmed, non-empty, and short enough for the slot list. */
export const parseName = (raw: unknown): string => {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (name.length < 1 || name.length > LAYOUT_NAME_MAX) {
    throw layoutInvalidErr(
      `A layout name has to be between 1 and ${LAYOUT_NAME_MAX} characters.`,
      { name: raw }
    );
  }
  return name;
};

/** The `data` form field: a JSON string holding a version 2 payload. */
export const parsePayload = (raw: unknown): LayoutPayload => {
  if (typeof raw !== "string" || raw.length === 0) {
    throw layoutInvalidErr("That layout is missing its data.");
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch {
    throw layoutInvalidErr("That layout could not be read. Please try saving it again.");
  }

  const parsed = LayoutPayloadSchema.safeParse(decoded);
  if (!parsed.success) {
    const nodeCount = (decoded as { nodes?: unknown })?.nodes;
    if (Array.isArray(nodeCount) && nodeCount.length > LAYOUT_NODE_MAX) {
      throw layoutInvalidErr(
        `That layout has too many buildings in it. The limit is ${LAYOUT_NODE_MAX}.`,
        { nodes: nodeCount.length }
      );
    }
    throw layoutInvalidErr("That layout is not in a format this server understands.", {
      issues: parsed.error.issues.slice(0, MAX_LISTED).map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
  }
  return parsed.data;
};

/**
 * Checks every node against the caller's own buildings.
 *
 * A node has to name a building the caller owns, of the same type, and no
 * building may be listed twice. Ids the save does not have are reported back so
 * the client can say which ones went missing rather than failing silently.
 *
 * A slot save passes its drawer in with the placed nodes, so a building cannot
 * be both on the plot and in the drawer either.
 */
export const checkNodesOwned = (
  nodes: readonly Pick<LayoutNode, "id" | "t">[],
  buildingdata: BuildingDataMap | null | undefined
): void => {
  const buildings = buildingdata ?? {};
  const unknown: number[] = [];
  const mismatched: number[] = [];
  const duplicated: number[] = [];
  const seen = new Set<number>();

  for (const node of nodes) {
    if (seen.has(node.id)) duplicated.push(node.id);
    seen.add(node.id);

    const building = buildings[String(node.id)] as BuildingData | undefined;
    if (!building) unknown.push(node.id);
    else if (Number(building.t) !== node.t) mismatched.push(node.id);
  }

  if (unknown.length > 0) {
    throw layoutInvalidErr(
      `This layout refers to ${unknown.length} building${
        unknown.length === 1 ? "" : "s"
      } that are no longer in your yard (${listIds(unknown)}).`,
      { unknown: unknown.slice(0, MAX_LISTED) }
    );
  }
  if (mismatched.length > 0) {
    throw layoutInvalidErr(
      `This layout has the wrong building type for ${listIds(mismatched)}.`,
      { mismatched: mismatched.slice(0, MAX_LISTED) }
    );
  }
  if (duplicated.length > 0) {
    throw layoutInvalidErr(`This layout lists ${listIds(duplicated)} more than once.`, {
      duplicated: duplicated.slice(0, MAX_LISTED),
    });
  }
};

/**
 * Whether `node` is a decoration left exactly where the save has it. One of
 * those may stay wherever it is, on ground kept free too: nothing moves a
 * decoration on its own. Moving one, or placing a new one, follows
 * `decorationArea.ts`.
 */
const decorationUnmoved = (node: LayoutNode, saved: BuildingDataMap | null | undefined): boolean => {
  if (!footprintOf(node.t).decoration) return false;
  const building = saved?.[String(node.id)] as BuildingData | undefined;
  return (
    building !== undefined &&
    Number(building.t) === node.t &&
    Number(building.X) === node.x &&
    Number(building.Y) === node.y
  );
};

/**
 * Checks positions: inside the plot for `expansion` (a decoration on the main
 * yard: in the larger area round it, `decorationArea.ts`), and no two
 * footprints on the same cells. Mushrooms are not obstacles: Apply moves any a building
 * lands on (#263). With `saved` (the caller's `buildingdata`) a decoration at
 * its saved spot is not held to either. Footprints are `kind`'s: the
 * Inferno's Under Hall and Academy are bigger than the main yard's.
 */
export const checkNodePlacement = (
  nodes: LayoutNode[],
  expansion: number,
  saved?: BuildingDataMap | null,
  kind: YardKind = "main"
): void => {
  const outside: number[] = [];
  const keptFree: number[] = [];
  const placed: { id: number; rect: FootprintRect }[] = [];

  for (const node of nodes) {
    const rect = rectOf(node.t, node.x, node.y, kind);
    const problem = areaProblem(node.t, rect, expansion, kind);
    if (problem && !decorationUnmoved(node, saved)) (problem === "keptFree" ? keptFree : outside).push(node.id);
    placed.push({ id: node.id, rect });
  }

  if (outside.length > 0) {
    throw layoutInvalidErr(
      `${outside.length} building${
        outside.length === 1 ? " does" : "s do"
      } not fit inside your yard (${listIds(outside)}).`,
      { outOfBounds: outside.slice(0, MAX_LISTED), expansion }
    );
  }
  if (keptFree.length > 0) {
    throw layoutInvalidErr(
      `${keptFree.length} decoration${
        keptFree.length === 1 ? " stands" : "s stand"
      } on a spot that has to stay free (${listIds(keptFree)}).`,
      { keptFree: keptFree.slice(0, MAX_LISTED) }
    );
  }

  const collision = sweepOverlaps(placed.map(({ id, rect }) => ({ key: id, rect })));
  if (collision) {
    throw layoutInvalidErr(
      `Two buildings in this layout are on top of each other (${collision[0]} and ${collision[1]}).`,
      { overlapping: [collision[0], collision[1]] }
    );
  }
};

/**
 * Checks the decorations a layout takes out of storage (#128): each a
 * decoration, where one may stand (`decorationArea.ts`; no exception: none of
 * them has a spot yet), clear of every node and of each other (a mushroom moves, #263). Refusals name them
 * by their place in `fromStorage`. Whether storage holds them is Apply's
 * check, once it knows what the same Apply puts in.
 */
export const checkStoragePlacements = (
  placements: readonly StoragePlacement[],
  nodes: readonly LayoutNode[],
  expansion: number,
  kind: YardKind = "main"
): void => {
  const notDecorations = placements.flatMap((one, index) => (footprintOf(one.t).decoration ? [] : [index]));
  if (notDecorations.length > 0) {
    throw layoutInvalidErr("Only decorations come out of storage.", {
      fromStorageNotDecoration: notDecorations.slice(0, MAX_LISTED),
    });
  }

  const rects = placements.map((one) => rectOf(one.t, one.x, one.y, kind));
  const problems = placements.map((one, index) => areaProblem(one.t, rects[index]!, expansion, kind));
  const outside = problems.flatMap((problem, index) => (problem === "outOfBounds" ? [index] : []));
  if (outside.length > 0) {
    throw layoutInvalidErr(
      `${outside.length} decoration${outside.length === 1 ? " does" : "s do"} not fit inside your yard.`,
      { fromStorageOutOfBounds: outside.slice(0, MAX_LISTED), expansion }
    );
  }
  const keptFree = problems.flatMap((problem, index) => (problem === "keptFree" ? [index] : []));
  if (keptFree.length > 0) {
    throw layoutInvalidErr(
      `${keptFree.length} decoration${keptFree.length === 1 ? " stands" : "s stand"} on a spot that has to stay free.`,
      { fromStorageKeptFree: keptFree.slice(0, MAX_LISTED) }
    );
  }

  const others = nodes.map((node) => rectOf(node.t, node.x, node.y, kind));
  const overlapping = rects.flatMap((rect, index) =>
    others.some((other) => overlaps(rect, other)) ||
    rects.some((other, at) => at !== index && overlaps(rect, other))
      ? [index]
      : []
  );
  if (overlapping.length > 0) {
    throw layoutInvalidErr("A decoration from storage is on top of something else.", {
      fromStorageOverlapping: overlapping.slice(0, MAX_LISTED),
    });
  }
};

/**
 * Refuses a layout that leaves a used trap out and puts something on its spot,
 * so no used trap is lost (a page from before Beta 13 does not know them).
 */
export const checkUsedTrapsClear = (
  used: readonly UsedTrap[],
  nodes: readonly LayoutNode[],
  fromStorage: readonly StoragePlacement[],
  kind: YardKind = "main"
): void => {
  const listed = new Set(nodes.map((node) => node.id));
  const left = used.filter((trap) => !listed.has(trap.id));
  if (left.length === 0) return;
  const rects = [...nodes, ...fromStorage].map((one) => rectOf(one.t, one.x, one.y, kind));
  const covered = left.filter((trap) => {
    const rect = rectOf(trap.t, trap.X, trap.Y, kind);
    return rects.some((other) => overlaps(rect, other));
  });
  if (covered.length === 0) return;
  throw layoutInvalidErr(
    `${covered.length === 1 ? "A used trap stands" : `${covered.length} used traps stand`} where this layout puts something else. Refresh the page to see ${covered.length === 1 ? "it" : "them"}, then try again.`,
    { overlapping: covered.slice(0, MAX_LISTED).map((trap) => trap.id) }
  );
};

/**
 * Buildings in the yard that the layout does not place.
 *
 * Decorations are exempt, because the Flash planner recycled unplaced
 * decorations into storage instead of blocking
 * (`com/monsters/baseplanner/BasePlanner.as:113-122`), and so are mushrooms,
 * which the planner skips entirely (`client/scripts/BASE.as:5097-5109`). The
 * Trojan Horse is exempt too: the client never lists it (`applyLayout.ts`
 * leaves it alone regardless), so Apply must not hard-block on its absence
 * (`docs/design/trojan-horse.md` §7, issue #324).
 */
export const unplacedBuildings = (
  nodes: LayoutNode[],
  buildingdata: BuildingDataMap | null | undefined
): number[] => {
  const placed = new Set(nodes.map((node) => node.id));
  const unplaced: number[] = [];

  for (const [key, building] of Object.entries(buildingdata ?? {})) {
    const type = Number((building as BuildingData).t);
    if (type === MUSHROOM_TYPE || SERVER_PROP_TYPES.has(type) || footprintOf(type).decoration) continue;

    const id = Number((building as BuildingData).id ?? key);
    if (!placed.has(id)) unplaced.push(id);
  }
  return unplaced.sort((a, b) => a - b);
};

/**
 * Props `kind` strings that carry cost rows but are not buildings a player
 * upgrades.
 *
 * Two totems (types 121 and 131) and the mushroom row have ladders in the
 * generated table even though nothing in the game climbs them, and the
 * `placeholder` entries are build-menu stubs. Refusing them by kind rather
 * than by type id means a regenerated table cannot quietly open one up
 * (`docs/design/planner-upgrades.md` §2.2). `upgradeLadder` in `startUpgrades.ts`
 * reads it.
 */
export const UNPLANNABLE_KINDS: ReadonlySet<string> = new Set([
  "decoration",
  "mushroom",
  "placeholder",
]);
