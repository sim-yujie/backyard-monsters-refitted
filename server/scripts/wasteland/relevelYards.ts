/**
 * Brings the Frozen Wasteland's saved yard files (the Keeps, yards 37-42, and
 * the Ice Throne, 43) to the ring numbers in force (`WASTELAND_LEVEL_GROUPS`,
 * the frost towers' toughness), keeping every building where it stands and
 * everything the owner tuned but the levels and fortification (owner, 11 Dec
 * 2026: the Wasteland "way too hard", new numbers per tower group).
 *
 *   bun scripts/wasteland/relevelYards.ts [--only 37,43]
 *
 * Each building goes through `relevelledBuilding` (`frostConvert.ts`): towers,
 * bunkers, harvesters and silos at their group's level and fortification for
 * the yard's ring, frost towers at the ring's toughness, walls, traps and the
 * rest as they are. The file's label, source and save time are kept. Run it
 * again after changing the ring numbers; a yard already right is written the same.
 */
import { wastelandYards } from "../../src/game-data/events/wastelandYards.js";
import { relevelledBuilding } from "../../src/services/wasteland/frostConvert.js";
import { slotName, slotOfYard, writeWastelandYard } from "../../src/services/wasteland/wastelandYardFiles.js";

const rest = process.argv.slice(2);
const onlyAt = rest.indexOf("--only");
const only = onlyAt >= 0 ? new Set((rest[onlyAt + 1] ?? "").split(",").map(Number)) : null;

for (const yard of Object.values(wastelandYards())) {
  if (only && !only.has(yard.n)) continue;
  const slot = slotOfYard(yard.n);
  if (!slot) throw new Error(`No Wasteland yard ${yard.n}`);
  let changed = 0;
  const buildingdata: typeof yard.buildingdata = {};
  for (const [key, building] of Object.entries(yard.buildingdata)) {
    const next = relevelledBuilding(building, slot.ring);
    if (next.l !== building.l || next.fort !== building.fort) changed += 1;
    buildingdata[key] = next;
  }
  await writeWastelandYard({ ...yard, buildingdata });
  console.log(`${yard.n} | ${slotName(slot)} | ${changed} buildings relevelled`);
}
