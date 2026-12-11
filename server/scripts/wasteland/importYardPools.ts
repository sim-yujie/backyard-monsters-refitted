/**
 * Writes the pools Drift, Gate and Hollow deal their yards from (owner, 11 Dec
 * 2026: "random yards per player"; `src/game-data/events/wastelandYardPools.ts`).
 *
 *   bun scripts/wasteland/importYardPools.ts <pools.json>
 *
 * `pools.json` is `{ drift: [...], gate: [...], hollow: [...] }`, each yard
 * `{ th, buildings }`: the source yard's Town Hall level and its buildings as
 * `[type, level, X, Y]`. Nothing else: the file must hold no player name, id
 * or base id, and is never committed. It is made from the read-only live read
 * (`.claude/scripts/live-read.sh`) by the lead's private pick step, which
 * keeps one yard per person, drops banned, bot and lopsided yards and the
 * Throne's and Keeps' players.
 *
 * Each yard keeps only the buildings a Frostmaw yard keeps (`frostConvert.ts`
 * `keptLiveBuildings`: no signs, flags or decorations), as they stand; the
 * ring's rules are put on when a yard is served. One file per ring,
 * `src/game-data/events/wasteland-pools/<ring>.json`, one yard per line.
 *
 * Re-importing changes every player's draw: never while a run is open.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WASTELAND_RING_NAMES } from "../../src/game-data/events/wastelandNumbers.js";
import { POOL_FILE_NAMES, POOL_TOWN_HALLS, WASTELAND_POOL_FOLDER } from "../../src/game-data/events/wastelandYardPools.js";
import { keptLiveBuildings, type LiveBuilding } from "../../src/services/wasteland/frostConvert.js";

interface SourceYard {
  th: number;
  buildings: LiveBuilding[];
}

const [file] = process.argv.slice(2);
if (!file) {
  console.error("Usage: bun scripts/wasteland/importYardPools.ts <pools.json>");
  process.exit(2);
}
const source = JSON.parse(await readFile(file, "utf8")) as Record<string, SourceYard[]>;
const dir = fileURLToPath(new URL(`../../src/game-data/events/${WASTELAND_POOL_FOLDER}/`, import.meta.url));
await mkdir(dir, { recursive: true });

const round = (value: number): number => Math.round(Number(value) || 0);

for (const [ringText, name] of Object.entries(POOL_FILE_NAMES)) {
  const ring = Number(ringText);
  const halls = POOL_TOWN_HALLS[ring] ?? [];
  const yards = (source[name] ?? []).map((yard) => {
    if (!halls.includes(yard.th)) throw new Error(`A TH${yard.th} yard in the ${name} pool (TH${halls.join("/")} only)`);
    const b = keptLiveBuildings(yard.buildings).map(([t, l, x, y]) => [t, Math.max(1, Math.floor(l) || 1), round(x), round(y)]);
    return { th: yard.th, b };
  });
  const from = `live TH${halls.join("/")} yards`;
  const text = `{"ring":${ring},"name":${JSON.stringify(WASTELAND_RING_NAMES[ring])},"from":${JSON.stringify(from)},"yards":[\n${yards
    .map((yard) => JSON.stringify(yard))
    .join(",\n")}\n]}\n`;
  const out = path.join(dir, `${name}.json`);
  await writeFile(out, text, "utf8");
  console.log(`${name}: ${yards.length} yards, ${(text.length / 1024).toFixed(0)} kB -> ${path.relative(process.cwd(), out)}`);
}
