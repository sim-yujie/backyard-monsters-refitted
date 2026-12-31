/**
 * No longer used for the floors in the game: since 29 Dec 2026 the yard maker
 * (`scripts/pit/maker`) makes them, and running this would overwrite them.
 *
 * Makes Moloch's Pit floors 1-10 (Gauntlet yards 401-410) from real player
 * Inferno yards (helper pit-r3, owner 13 Dec 2026, desk pit-pick2: "We have
 * so many good player yards now. Cant you learn from them?"), the way the
 * Wasteland Keeps were made (`wasteland/importLiveYards.ts`).
 *
 *   bun scripts/importPitFloors.ts <floors.json> [--only 1,5,10]
 *
 * `floors.json` is a list of `{ n, uh, band, buildings }`: the floor, the
 * source yard's Under Hall level, the floor's band (an Under Hall level) and
 * the source's buildings as `[type, level, X, Y]`. Nothing else: the file must
 * hold no player name, id or base id, and is never committed. It was made with
 * a read-only live query (`.claude/scripts/live-read.sh`) on `bym.save` rows
 * of type `inferno` (13 Dec 2026: 147 yards, one per player), picking by
 * Under Hall the yards with the most tower levels, walls and traps, the ones
 * that fill the plot first, and ordered so tower levels never drop from one
 * floor to the next: floors 1-2 Under Hall 3, 3-4 UH4, 5-7 UH5, 8-10 UH6.
 *
 * Wall gaps are closed first (owner: "close wall gaps"): a gap of one or two
 * blocks between two wall ends in line, or two blocks touching only at a
 * corner, gets blocks of the wall's level; a Booby Trap standing in such a gap
 * steps to the nearest free spot (or goes, if there is none).
 *
 * Every building keeps its type and spot. Its level is the source's, but no
 * higher than an Under Hall of the floor's band allows (the Inferno build
 * table's requirements, `INFERNO_COSTS`), so the floors rise in toughness;
 * the Under Hall itself stands at the band. The floor's defenders and
 * academy levels are kept from the floor's current file.
 *
 * Writes `game-data/tribes/inferno/gauntlet/yard-NN.ts` in the Inferno yard
 * editor's own file shape (`infernoEditor.ts` `designedYardSource`), on the
 * floor's current yard (its frame, plot and loot), replacing its buildings:
 * once the owner has saved a floor in the editor, use `--only` to leave it
 * alone. (The editor's module is not imported: outside the server it trips a
 * circular import.)
 */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { INFERNO_COSTS, UNDER_HALL_TYPE } from "../src/game-data/buildingCosts.js";
import { closeWallGaps, type LiveBuilding } from "../src/services/inferno/wallGaps.js";
import { gauntletYards } from "../src/game-data/tribes/inferno/gauntlet/index.js";

interface SourceFloor {
  n: number;
  uh: number;
  band: number;
  buildings: LiveBuilding[];
}

/** The highest level of `type` an Under Hall at `hall` allows (each step's Under Hall requirement). */
export const levelCapAt = (type: number, hall: number): number => {
  const costs = INFERNO_COSTS[type]?.costs ?? [];
  let cap = 0;
  for (const step of costs) {
    const needs = step[5].filter(([t]) => t === UNDER_HALL_TYPE).reduce((most, [, , level]) => Math.max(most, level), 0);
    if (needs > hall) break;
    cap++;
  }
  return Math.max(1, cap);
};

/** One source building as the floor keeps it. */
export const floorBuilding = ([t, l, x, y]: LiveBuilding, band: number, id: number) => {
  const level = t === UNDER_HALL_TYPE ? band : Math.min(Math.max(1, Math.floor(l) || 1), levelCapAt(t, band));
  return { X: Math.round(x), Y: Math.round(y), t, ...(level > 1 && { l: level }), id };
};

/** A floor's file, as the editor writes it (`infernoEditor.ts` `designedYardSource`). */
const fileSource = (yard: { n: number; label: string }): string => `import type { DesignedYard } from "../designedYardTypes.js";

/**
 * Gauntlet yard ${yard.n}: ${yard.label}.
 * Saved by the Inferno yard editor (\`controllers/tribeEditor/infernoEditor.ts\`);
 * open it there to change it rather than editing this file by hand.
 */
export const designedYard: DesignedYard = ${JSON.stringify(yard, null, 2)};
`;

if (import.meta.main) {
  const [file, ...rest] = process.argv.slice(2);
  if (!file) {
    console.error("Usage: bun scripts/importPitFloors.ts <floors.json> [--only 1,5,10]");
    process.exit(2);
  }
  const onlyAt = rest.indexOf("--only");
  const only = onlyAt >= 0 ? new Set((rest[onlyAt + 1] ?? "").split(",").map(Number)) : null;
  const floors = JSON.parse(await readFile(file, "utf8")) as SourceFloor[];
  const savedAt = new Date().toISOString();
  console.log("floor | source UH | band | buildings | towers (levels) | blocks (added) | traps");
  for (const floor of floors) {
    if (only && !only.has(floor.n)) continue;
    const old = gauntletYards[floor.n]?.yard as Record<string, unknown> | undefined;
    // The Under Hall first, as every yard keeps it.
    const ordered = closeWallGaps(floor.buildings).sort((a, b) => Number(b[0] === UNDER_HALL_TYPE) - Number(a[0] === UNDER_HALL_TYPE));
    const buildings = ordered.map((one, id) => floorBuilding(one, floor.band, id));
    if (!old) throw new Error(`Floor ${floor.n} has no yard file to start from`);
    const yard = {
      slot: "gauntlet",
      n: floor.n,
      label: `Floor ${floor.n} - UH${floor.uh} player yard`,
      from: "blank",
      savedAt,
      yard: { ...old, buildingdata: Object.fromEntries(buildings.map((b) => [String(b.id), b])), buildinghealthdata: {} },
    };
    const written = fileURLToPath(new URL(`../src/game-data/tribes/inferno/gauntlet/yard-${String(floor.n).padStart(2, "0")}.ts`, import.meta.url));
    await writeFile(written, fileSource(yard), "utf8");
    const towers = buildings.filter((b) => [21, 129, 130, 132].includes(b.t));
    const levels = towers.reduce((sum, b) => sum + (b.l ?? 1), 0);
    const count = (t: number) => buildings.filter((b) => b.t === t).length;
    console.log([floor.n, floor.uh, floor.band, buildings.length, `${towers.length} (${levels})`, `${count(17)} (${count(17) - floor.buildings.filter((b) => b[0] === 17).length})`, count(24)].join(" | "), "->", written);
  }
}
