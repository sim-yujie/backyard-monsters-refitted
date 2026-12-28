import type { BaseLoadResponse, BuildingData } from "@/api/types";

/**
 * What the server pushes to a visit under way (`api/yardSocket.ts`), put into
 * the visit's save: the yard is then read from it as from a load.
 */

/** One building as the visitor may see it, with its health reading; null once it is gone. */
export type SeenBuilding = readonly [key: string, building: BuildingData | null, health: number | null];

/** `save` with the changes in it; with `all`, with nothing but them. */
export const withVisitChanges = <T extends BaseLoadResponse>(save: T, changes: readonly SeenBuilding[], all: boolean): T => {
  const buildings: Record<string, BuildingData> = all ? {} : { ...save.buildingdata };
  const health: Record<string, number> = all ? {} : { ...save.buildinghealthdata };
  for (const [key, building, reading] of changes) {
    delete health[String(building?.id ?? buildings[key]?.id ?? key)];
    if (!building) {
      delete buildings[key];
      continue;
    }
    buildings[key] = building;
    if (reading !== null) health[String(building.id)] = reading;
  }
  return { ...save, buildingdata: buildings, buildinghealthdata: health };
};
