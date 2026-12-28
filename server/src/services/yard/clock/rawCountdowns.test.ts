import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * The guard (`docs/design/yard-clock.md` §3): a countdown on a stored row is
 * "seconds left as of `savetime`", so code that reads one without catching the
 * row up is wrong as soon as the job ends. Fails when a file not listed here
 * names a raw countdown field or the functions that replay them.
 *
 * New code reads a yard through `yardAsOf` (`asOf.ts`). The later steps take
 * files off the list; it must never grow.
 */

const SRC = fileURLToPath(new URL("../../../", import.meta.url));

/** Not server rules: tests and their helpers, stored yards, SQL of the past, seeds, one-off scripts. */
const SKIPPED = /(\.test\.ts|\.d\.ts)$|^(testing|game-data|scripts|database\/(migrations|seeds))\//;

/** Every file that reads a raw countdown today. Remove a line when its file is moved over. */
const TODAY = new Set<string>([
  "controllers/base/save/baseSave.ts",
  "controllers/yardplanner/applyLayout.ts",
  "controllers/yardplanner/rearmTraps.ts",
  "controllers/yardplanner/upgradeWalls.ts",
  "game-rules/combat/types.ts",
  "game-rules/combat/yard.ts",
  "services/alliance/joinGate.ts",
  "services/base/advanceBuildingTimers.ts",
  "services/base/combat/bombSpend.ts",
  "services/base/combat/housingLoss.ts",
  "services/base/economy/referenceYard.ts",
  "services/base/economy/transitions.ts",
  "services/base/finaliseAttack.ts",
  "services/base/mapSaveData.ts",
  // Monster Dominion's own worlds, older than this guard: no stored rows, and every build is instant.
  "services/dominion/construction.ts",
  "services/dominion/fight.ts",
  "services/dominion/yardArmy.ts",
  "services/events/yards/bonusYardCopy.ts",
  "services/events/yards/ownYardCopy.ts",
  // Names the fields to take them out of what a visitor is sent, on a yard already read as of now (step 5).
  "services/base/viewMask.ts",
  "services/friends/helpFacts.ts",
  "services/friends/helpRules.ts",
  "services/inferno/compoundGrant.ts",
  "services/inferno/descent.ts",
  "services/maproom/v2/autobank.ts",
  "services/maproom/v2/idleWorkers.ts",
  "services/maproom/v2/outpostEarned.ts",
  "services/monsters/transferRules.ts",
  "services/onboarding/guidedStart.ts",
  "services/quests/doable.ts",
  "services/raids/infernoRaidLanding.ts",
  "services/raids/raidLanding.ts",
  "services/raids/raidSchedule.ts",
  "services/wasteland/ownedKrampus.ts",
  "services/yard/academy.ts",
  "services/yard/armies.ts",
  "services/yard/build.ts",
  "services/yard/buildingJobs.ts",
  "services/yard/bunker.ts",
  "services/yard/catchUpBuildings.ts",
  "services/yard/catchUpHarvesters.ts",
  "services/yard/catchUpMonsters.ts",
  "services/yard/catchUpRepairs.ts",
  "services/yard/chamber.ts",
  "services/yard/champion.ts",
  // The silent comparison reads the old fields to check them; it goes with them (step 7).
  "services/yard/clock/compare.ts",
  "services/yard/clock/legacy.ts",
  "services/yard/derivedLevels.ts",
  "services/yard/fortify.ts",
  "services/yard/hatchery.ts",
  "services/yard/housing.ts",
  "services/yard/instantUpgrade.ts",
  "services/yard/juice.ts",
  "services/yard/lab.ts",
  "services/yard/locker.ts",
  "services/yard/mapRoom.ts",
  "services/yard/recycle.ts",
  "services/yard/repair.ts",
  "services/yard/siege.ts",
  "services/yard/starterKit.ts",
  "services/yard/upgrade.ts",
  "services/yard/wallBlocks.ts",
  "services/yardplanner/costs.ts",
  "services/yardplanner/plannerGate.ts",
  "services/yardplanner/startUpgrades.ts",
  "services/yardplanner/wallUpgrade.ts",
  "services/yardplanner/workers.ts",
  "types/BuildingData.ts",
  "utils/extractTownHall.ts",
]);

/** `cB`, `cU`, `cF`, `rE` as a field, a quoted name or a destructured key, and today's replay functions. */
const RAW =
  /(?:\.|\?\.|["'`])(?:cB|cU|cF|rE)\b|\b(?:cB|cU|cF|rE)\s*\??\s*[:,}=]|\b(?:advanceBuildingTimers|finishEndedTimers|isCountdownPaused)\b/;

/** The code without its comments. A `//` inside a string is cut too, which only shortens what is searched. */
const codeOf = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const readsRaw = (source: string): boolean => RAW.test(codeOf(source));

const files = (): string[] =>
  (readdirSync(SRC, { recursive: true }) as string[])
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => file.endsWith(".ts") && !SKIPPED.test(file));

test("the pattern sees a read however it is written, and not a comment", () => {
  for (const read of [
    "if (building.cU) return;",
    "Number(building?.cB)",
    'building["cF"]',
    "const { cU: _cancelled, ...rest } = building;",
    "const { cB } = building;",
    "return { ...building, cF: 1 };",
    "e.v->'cB' IS NOT NULL",
    "advanceBuildingTimers(row.buildingdata, health, elapsed)",
  ]) {
    expect(readsRaw(read), read).toBe(true);
  }
  for (const other of ["// building.cU", "/** `cB` counts down */", "building.cL", "building.cP", "const cUrl = 1;"]) {
    expect(readsRaw(other), other).toBe(false);
  }
});

test("no new server code reads a raw countdown", () => {
  const reading = files().filter((file) => readsRaw(readFileSync(SRC + file, "utf8")));
  expect(
    reading.filter((file) => !TODAY.has(file)),
    "Read the yard with yardAsOf (services/yard/clock/asOf.ts) instead of its raw countdown fields"
  ).toEqual([]);
  expect(
    [...TODAY].filter((file) => !reading.includes(file)),
    "These no longer read a raw countdown: take them off the list"
  ).toEqual([]);
});

test("the clock itself takes the time as an argument and touches no database", () => {
  const clock = files().filter((file) => file.startsWith("services/yard/clock/"));
  expect(clock.length).toBeGreaterThan(3);
  for (const file of clock) {
    expect(codeOf(readFileSync(SRC + file, "utf8")), file).not.toMatch(/Date\.now|new Date|getCurrentDateTime|server\.js|mikro-orm|redis/);
  }
});
