/**
 * Makes the Frozen Wasteland's fixed yard files from live player yards (owner,
 * 8 Dec 2026: "helper copies live yards read-only, converts, loads into tribe
 * editor for owner tweaks; anonymous"). Since round 2 (11 Dec 2026) these are
 * the Keeps (yards 37-42) and the Ice Throne (43); Drift, Gate and Hollow are
 * dealt per player from pools (`importYardPools.ts`).
 *
 *   bun scripts/wasteland/importLiveYards.ts <yards.json> [--only 1,5,43]
 *
 * `yards.json` is a list of `{ n, th, buildings }`: Wasteland yard `n`
 * (1-43), the source yard's Town Hall level, and its buildings as
 * `[type, level, X, Y]`. Nothing else: the file must hold no player name, id
 * or base id, and is never committed. It was made with the read-only live
 * query (`.claude/scripts/live-read.sh`), picking active, non-bot main yards
 * by Town Hall level for each ring's toughness:
 *
 *   select (select jsonb_agg(jsonb_build_array((e.value->>'t')::int,
 *     coalesce((e.value->>'l')::int,1), (e.value->>'X')::float, (e.value->>'Y')::float))
 *     from jsonb_each(s.buildingdata::jsonb) e where jsonb_typeof(e.value)='object')
 *   from bym.save s where s.type='main' and s.baseid in (...)
 *
 * Each yard is converted (`frostConvert.ts`) for its slot (its arm's frost
 * pair, its ring's levels and fortification) and
 * written as `game-data/events/wasteland-yards/yard-NN.ts`; a yard file the
 * owner has since saved in the editor is replaced, so use `--only` to redo
 * just some.
 */
import { readFile } from "node:fs/promises";
import { isPoolRing } from "../../src/game-data/events/wastelandMap.js";
import { frostCounts, frostYardFromLive, type LiveBuilding } from "../../src/services/wasteland/frostConvert.js";
import { slotName, slotOfYard, writeWastelandYard } from "../../src/services/wasteland/wastelandYardFiles.js";

interface SourceYard {
  n: number;
  th: number;
  buildings: LiveBuilding[];
}

const [file, ...rest] = process.argv.slice(2);
if (!file) {
  console.error("Usage: bun scripts/wasteland/importLiveYards.ts <yards.json> [--only 1,5,43]");
  process.exit(2);
}
const onlyAt = rest.indexOf("--only");
const only = onlyAt >= 0 ? new Set((rest[onlyAt + 1] ?? "").split(",").map(Number)) : null;

const yards = JSON.parse(await readFile(file, "utf8")) as SourceYard[];
const savedAt = new Date().toISOString();
console.log("n | base id | slot | toughness | source TH | frost towers | normal towers | walls | traps");
for (const source of yards) {
  if (only && !only.has(source.n)) continue;
  const slot = slotOfYard(source.n);
  if (!slot) throw new Error(`No Wasteland yard ${source.n}`);
  if (isPoolRing(slot.ring)) throw new Error(`Wasteland yard ${source.n} is dealt from a pool: use importYardPools.ts`);
  const buildingdata = frostYardFromLive(source.buildings, slot);
  await writeWastelandYard({
    n: source.n,
    label: slotName(slot),
    from: `live TH${source.th} yard`,
    savedAt,
    buildingdata,
  });
  const counts = frostCounts(buildingdata);
  const towers = [160, 161, 162, 163, 164].reduce((sum, t) => sum + (counts[t] ?? 0), 0);
  const normal = [20, 21, 22, 23, 25, 115, 118, 129, 132, 136, 137, 151].reduce((sum, t) => sum + (counts[t] ?? 0), 0);
  console.log([source.n, slot.baseid, slotName(slot), slot.toughness, source.th, towers, normal, counts[165] ?? 0, counts[166] ?? 0].join(" | "));
}
