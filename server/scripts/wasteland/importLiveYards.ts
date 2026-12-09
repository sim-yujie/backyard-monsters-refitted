/**
 * Makes the Frozen Wasteland's 43 yard files from live player yards (owner,
 * 8 Dec 2026: "helper copies live yards read-only, converts, loads into tribe
 * editor for owner tweaks; anonymous").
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
 * Each yard is converted (`frostConvert.ts`) at its slot's toughness and
 * written as `game-data/events/wasteland-yards/yard-NN.ts`; a yard file the
 * owner has since saved in the editor is replaced, so use `--only` to redo
 * just some.
 */
import { readFile } from "node:fs/promises";
import { armYard } from "../../src/game-data/events/wastelandArms.js";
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
console.log("n | base id | slot | toughness | source TH | towers | walls | traps | beacons | hush");
for (const source of yards) {
  if (only && !only.has(source.n)) continue;
  const slot = slotOfYard(source.n);
  if (!slot) throw new Error(`No Wasteland yard ${source.n}`);
  // Then only its arm's frost tower kept (`wastelandArms.ts`), as the yard is fought.
  const buildingdata = armYard(frostYardFromLive(source.buildings, slot.toughness), slot);
  await writeWastelandYard({
    n: source.n,
    label: slotName(slot),
    from: `live TH${source.th} yard`,
    savedAt,
    buildingdata,
  });
  const counts = frostCounts(buildingdata);
  const towers = [160, 161, 162, 163, 164].reduce((sum, t) => sum + (counts[t] ?? 0), 0);
  console.log(
    [source.n, slot.baseid, slotName(slot), slot.toughness, source.th, towers, counts[165] ?? 0, counts[166] ?? 0, counts[161] ?? 0, counts[164] ?? 0].join(" | "),
  );
}
