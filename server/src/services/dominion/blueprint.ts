import z from "zod";
import { layoutInvalidErr } from "../../errors/errors.js";
import { LAYOUT_NODE_MAX } from "../../schemas/YardPlannerSchemas.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { GRID } from "../bots/layout.js";
import { IMMOBILE_TYPES } from "../yard/move.js";
import { checkNodePlacement, checkNodesOwned } from "../yardplanner/validateLayout.js";
import { PRACTICE_EXPANSION } from "./layout.js";

export const dominionPositions = z.array(z.strictObject({
  id: z.number().int().nonnegative(),
  x: z.number().int(),
  y: z.number().int(),
})).max(LAYOUT_NODE_MAX);

export type DominionPosition = z.infer<typeof dominionPositions>[number];

/** Validate the whole rearrangement before changing any building. Swaps are atomic. */
export function applyDominionBlueprint(
  buildings: BuildingDataMap,
  positions: readonly DominionPosition[],
  kind: "main" | "outpost" = "main",
): BuildingDataMap {
  if (positions.length !== Object.keys(buildings).length) {
    throw layoutInvalidErr("Place every building before applying your layout.");
  }

  const nodes = positions.map(({ id, x, y }) => ({ id, x, y, t: buildings[String(id)]?.t ?? 0 }));
  checkNodesOwned(nodes, buildings);
  for (const { id, x, y, t } of nodes) {
    const building = buildings[String(id)]!;
    if (x === Number(building.X ?? building.x) && y === Number(building.Y ?? building.y)) continue;
    if (IMMOBILE_TYPES.has(t)) throw layoutInvalidErr("That building cannot be moved.", { id });
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || x % GRID !== 0 || y % GRID !== 0) {
      throw layoutInvalidErr("Building positions must be on the five-unit yard grid.", { id });
    }
  }

  checkNodePlacement(nodes, kind === "main" ? PRACTICE_EXPANSION : 0, buildings, kind);
  return Object.fromEntries(nodes.map(({ id, x, y }) => {
    const key = String(id);
    return [key, { ...buildings[key]!, x, y, X: x, Y: y }];
  }));
}
