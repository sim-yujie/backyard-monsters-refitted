import { readFileSync } from "node:fs";
import { attacksFor, fightFloor, strengthFor, strengthOf } from "./fight.js";
import { COMPOUND, likeness, mapOf, problemsOf, TOO_ALIKE, TOWERS, TRAP, WALL, type PitBuilding, type PitYard } from "./yard.js";

/**
 * Checks pit floors: the rules, how close they are to a player's yard, and
 * test battles. Exit code 1 when a floor may not be used.
 *
 *   bun scripts/pit/check.ts <yard.json ...> [--players <player-yards.json>] [--quick] [--no-fight] [--map]
 */
const args = process.argv.slice(2);
const at = args.indexOf("--players");
const players = at >= 0 ? (JSON.parse(readFileSync(args.splice(at, 2)[1]!, "utf8")) as { id: string; buildings: PitBuilding[] }[]) : [];
const quick = args.includes("--quick");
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
  const report = fightFloor(yard, { quick });
  console.log(`  fling ${report.attacker.fling}, level ${report.attacker.level}: ${report.attacks === null ? `NOT beaten (${report.best.at(-1)?.damage ?? 0}%)` : `beaten in ${report.attacks}`} [${report.best.map((one) => `${one.damage}% ${one.army.split(" (")[0]} from ${one.side}°`).join(" -> ")}]`);
  if (!quick) console.log(`  strength: ${strengthOf(yard)} (this floor is made for about ${strengthFor(yard.floor)})`);
  const want = attacksFor(yard.floor);
  const right = report.attacks !== null && report.attacks >= want.least && report.attacks <= want.most;
  console.log(`  difficulty: ${right ? "ok" : `WRONG, this floor should take the test attacker ${want.least} to ${want.most} attacks`}`);
  if (!right) bad++;
  console.log(`  first attack by army: ${Object.entries(report.byArmy).map(([name, damage]) => `${name.split(" (")[0]} ${damage}%`).join(", ")}`);
  console.log(`  best army by side: ${Object.entries(report.bySide).map(([side, damage]) => `${side}° ${damage}%`).join(", ")}  (${((Date.now() - started) / 1000).toFixed(1)} s)`);
}
process.exit(bad ? 1 : 0);
