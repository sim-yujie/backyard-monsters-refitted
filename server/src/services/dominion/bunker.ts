import { BaseType } from "../../enums/Base.js";
import { maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { BUNKER_TYPE, BUNKERABLE_MONSTERS, planBunkerFill, planBunkerRemove, readBunker } from "../yard/bunker.js";
import { creditResources } from "../yard/credit.js";
import { readHoused } from "../yard/production.js";
import { housedIn, setHoused } from "./armies.js";
import { buildings, capOf, refuse, type Site, type World } from "./world.js";

const ACADEMY = Object.fromEntries(BUNKERABLE_MONSTERS.map((id) => [id, { level: maxTrainingLevel(id) }]));

/** Set the desired count of one species. A bunker fills from its own yard's Housing. */
export function setGarrison(w: World, slot: number, site: Site, id: number, monster: string, count: number): void {
  if (w.sites[site.id] !== site || site.owner !== slot || site.kind === "wild") refuse("Choose your own yard.");
  if (!Number.isSafeInteger(count) || count < 0) refuse("Choose a whole number of monsters.");
  if (!BUNKERABLE_MONSTERS.includes(monster)) refuse("That monster cannot go in a Monster Bunker.");

  const buildingdata = buildings(site);
  const bunker = Object.entries(buildingdata).find(([key, b]) => b.t === BUNKER_TYPE && Number(b.id ?? key) === id)?.[1];
  if (!bunker) return refuse("There is no Monster Bunker there.");

  const e = w.seats[slot]!.economy;
  const change = count - (readBunker(bunker)[monster] ?? 0);
  if (change === 0) return;
  const save = {
    type: site.kind === "main" ? BaseType.MAIN : BaseType.OUTPOST,
    buildingdata,
    buildinghealthdata: site.health,
    resources: e.resources,
    poolCap: capOf(w, slot),
    monsters: { housed: housedIn(w, site) },
    academy: ACADEMY,
  };

  try {
    if (change > 0) {
      const fill = planBunkerFill(save, id, { [monster]: change }, "housing");
      const putty = fill.report.cost.r3;
      if (e.resources.r3 < putty) refuse("You need more Putty to fill this Monster Bunker.");
      site.buildings = fill.slices.buildingdata;
      setHoused(w, site, readHoused(fill.slices.monsters));
      e.resources.r3 -= putty;
    } else {
      // The normal MR2 removal juices surface troops when possible. They
      // never go back into the field army, and the bunker Putty stays spent.
      const removal = planBunkerRemove(save, id, monster, -change);
      site.buildings = removal.slices.buildingdata;
      if (removal.credit) creditResources(e, removal.credit, save.poolCap);
    }
  } catch (error) {
    if (error instanceof ClientSafeError) refuse(error.message);
    throw error;
  }
}
