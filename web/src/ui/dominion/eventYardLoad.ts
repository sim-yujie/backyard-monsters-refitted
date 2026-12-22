import type { PracticeView, PracticeYard } from "@/api/dominionTypes";
import type { BaseLoadResponse, BuildingDataMap } from "@/api/types";
import { maxTrainingLevel } from "@/game/monsters/monsterCatalogue";
import { fixedWorkSource, type WorkSource } from "@/game/yard/buildingWork";
import { hatchWork } from "./hatchProduction";

export const dataOf = (yard: PracticeYard): BuildingDataMap => Object.fromEntries(
  Object.entries(yard.buildingdata).map(([key, b]) => [key, { ...b, X: b.x, Y: b.y }]),
);

/** Native yard rings and attack previews read the same terrain fields. */
export function terrainOf(yard: PracticeYard): Pick<BaseLoadResponse, "cellheight" | "landfeature"> {
  return {
    ...(yard.height !== undefined && { cellheight: yard.height }),
    ...(yard.kind !== "main" && yard.lf !== undefined && { landfeature: yard.lf }),
  };
}

// A render-only projection. No ordinary yard save, banking, seasonal plugins or API bindings.
export function eventYardLoad(view: PracticeView, tile: PracticeYard): BaseLoadResponse {
  const ownHome = tile.mine && tile.kind === "main";
  const housed = ownHome ? view.army.housed : {};
  const champions = ownHome ? view.army.champions.filter(c => c.active) : tile.champion;
  return {
    error: 0, id: 0, baseid: `dominion-${tile.id}`, basesaveid: 0, currenttime: view.now, savetime: view.now,
    type: tile.kind === "wild" ? "tribe" : tile.kind,
    worldsize: [view.size, view.size], basename: tile.name,
    buildingdata: dataOf(tile), buildinghealthdata: tile.buildinghealthdata,
    resources: tile.mine ? { ...view.resources } : {},
    storedata: tile.kind === "main" ? { ENL: { q: 6 } } : {},
    ...terrainOf(tile),
    monsters: { housed, ...hatchWork(view, tile) },
    academy: Object.fromEntries(Object.keys(housed).map(id => [id, { level: maxTrainingLevel(id) }])),
    champion: champions.map(({ t, l, hp }) => ({ t, l, hp, fd: 0, ft: view.endsAt, fb: 0, pl: 0, status: 0 })),
  };
}

export function eventYardWork(view: PracticeView, load: BaseLoadResponse, clock = () => performance.now() / 1000): WorkSource | null {
  if (view.preparing || view.now >= view.endsAt) return null;
  const autoCollect = load.type === "main" || load.type === "outpost";
  return fixedWorkSource(autoCollect ? { ...load, autoCollectUntil: view.endsAt } : load, clock);
}
