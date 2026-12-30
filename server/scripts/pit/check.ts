import { readFileSync } from "node:fs";
import { bandFor, NEWCOMER, wantedFor } from "./plan.js";
import { clearFloor, effortOf } from "./player.js";
import { COMPOUND, likeness, mapOf, problemsOf, TOO_ALIKE, TOWERS, TRAP, WALL, type PitBuilding, type PitYard } from "./yard.js";

/**
 * Checks pit floors: the rules, how close they are to a player's yard, and
 * test battles. Exit code 1 when a floor may not be used.
 *
 *   bun scripts/pit/check.ts <yard.json ...> [--players <player-yards.json>] [--no-fight] [--map]
 */
const args = process.argv.slice(2);
const at = args.indexOf("--players");
const players = at >= 0 ? (JSON.parse(readFileSync(args.splice(at, 2)[1]!, "utf8")) as { id: string; buildings: PitBuilding[] }[]) : [];
const files = args.filter((one) => !one.startsWith("--"));
let bad = 0;
for (const file of files) {
  const yard = JSON.parse(readFileSync(file, "utf8")) as PitYard;
  const problems = problemsOf(yard);
  let closest = { id: "none", buildings: 0, walls: 0 };
  for (const player of players) {
    const now = likeness(yard.buildings, player.buildings);
    if (now.buildings + now.walls > closest.buildings + closest.walls) closest = { id: player.id, ...now };
    if (now.buildings > TOO_ALIKE || now.walls > TOO_ALIKE) problems.push(`too close to player yard ${player.id}: ${Math.round(now.buildings * 100)}% of buildings, ${Math.round(now.walls * 100)}% of walls`);
  }
  const n = (test: (t: number) => boolean) => yard.buildings.filter(([t]) => test(t)).length;
  console.log(`\nFloor ${yard.floor}, hall ${yard.hall}: ${yard.idea}\n  ${yard.buildings.length} buildings, ${n((t) => TOWERS.includes(t))} towers, ${n((t) => t === WALL)} walls, ${n((t) => t === TRAP)} traps, ${n((t) => t === COMPOUND)} Compounds with ${Object.entries(yard.monsters).map(([id, count]) => `${count} ${id}`).join(", ")}`);
  if (players.length) console.log(`  closest player yard ${closest.id}: ${Math.round(closest.buildings * 100)}% buildings, ${Math.round(closest.walls * 100)}% walls`);
  if (problems.length) {
    bad++;
    console.log(`  NOT USABLE:\n${problems.slice(0, 20).map((one) => `  - ${one}`).join("\n")}${problems.length > 20 ? `\n  - and ${problems.length - 20} more` : ""}`);
  } else console.log("  rules: ok");
  if (args.includes("--map")) console.log(mapOf(yard));
  if (args.includes("--no-fight")) continue;
  const started = Date.now();
  const { player, plain } = bandFor(yard.floor);
  const wanted = wantedFor(yard.floor);
  let stuck = false;
  for (const who of [...(wanted.player === NEWCOMER ? [NEWCOMER] : []), player, plain]) {
    const tries = [1, 2, 3].map((seed) => clearFloor(yard, who, seed)).sort((a, b) => (a.attacks ?? 99) - (b.attacks ?? 99));
    const [, middle, worst] = tries;
    stuck ||= worst!.attacks === null;
    console.log(`  ${who.name} (room ${who.room}): ${tries.map((one) => one.attacks ?? "stuck").join(", ")} attacks, ${(middle!.magma / 1e6).toFixed(1)}M Magma [${middle!.damage.map((one, i) => `${Math.round(one)}% ${middle!.armies[i]}`).join(" -> ")}]`);
  }
  const effort = effortOf(yard, wanted.player);
  const plainEffort = effortOf(yard, plain, undefined, 6);
  // Two steps of `--harder` either way, and the maker's own margin.
  const right = !stuck && effort >= wanted.effort * 0.7 - 0.1 && effort <= wanted.effort * 1.4 + 0.2 && plainEffort <= wanted.plain * 1.25;
  console.log(`  effort: ${effort} for ${wanted.player.name} (made for about ${wanted.effort.toFixed(2)}), ${plainEffort} for ${plain.name} (at most about ${wanted.plain.toFixed(1)})`);
  console.log(`  difficulty: ${right ? "ok" : "WRONG for this floor's place in the plan"}  (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  if (!right) bad++;
}
process.exit(bad ? 1 : 0);
