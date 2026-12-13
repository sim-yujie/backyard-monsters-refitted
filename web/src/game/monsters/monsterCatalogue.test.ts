import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  atLevel,
  compareListOrder,
  hatchCost,
  hatchTime,
  housingSpace,
  INFERNO_LISTED_MONSTERS,
  INFERNO_MONSTER_CATALOGUE,
  isInfernoListed,
  isInfernoMonster,
  isListed,
  LAB_ABILITIES,
  labAbility,
  labStep,
  LISTED_MONSTERS,
  maxTrainingLevel,
  MONSTER_CATALOGUE,
  monsterEntry,
  trainingStep,
} from "./monsterCatalogue";

/**
 * The generated monster catalogue, its helpers, the generator's tripwires and
 * the web/server sync.
 *
 * `server/src/game-data/monsterCatalogue.test.ts` checks the same rows from the
 * server's side, and cross-checks them against the server's combat stat table.
 */

const WEB = fileURLToPath(new URL("./monsterCatalogue.ts", import.meta.url));
const SERVER = fileURLToPath(
  new URL("../../../../server/src/game-data/monsterCatalogue.ts", import.meta.url),
);
const GENERATOR = fileURLToPath(
  new URL("../../../tools/gen-monster-catalogue.mjs", import.meta.url),
);
const SCRIPTS = fileURLToPath(new URL("../../../../client/scripts/", import.meta.url));

const lf = (path: string): string => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

const ids = (list: readonly { id: string }[]): string[] => list.map((one) => one.id);

describe("the monster catalogue", () => {
  it("holds the nineteen surface monsters and nothing else", () => {
    expect(ids(MONSTER_CATALOGUE)).toEqual(Array.from({ length: 19 }, (_, k) => `C${k + 1}`));
    expect(monsterEntry("C200")).toBeUndefined();
    expect(MONSTER_CATALOGUE.some((entry) => isInfernoMonster(entry.id))).toBe(false);
  });

  it("holds the eight Inferno monsters and Gobbard (beta 12) in their own list (Inferno WP 2.1)", () => {
    expect(ids(INFERNO_MONSTER_CATALOGUE)).toEqual(
      Array.from({ length: 9 }, (_, k) => `IC${k + 1}`),
    );
    expect(monsterEntry("IC1")?.name).toBe("Spurtz");
    expect(monsterEntry("IC9")?.name).toBe("Gobbard");
    expect(isInfernoListed("IC8")).toBe(true);
    expect(isInfernoListed("IC9")).toBe(true);
    expect(isInfernoListed("IC10")).toBe(false);
    expect(isListed("IC1")).toBe(false);
    expect(isInfernoListed("C1")).toBe(false);
    // Hatchery order is `index`: Valgos (IC4) comes before Malphus (IC3).
    expect(ids(INFERNO_LISTED_MONSTERS)).toEqual([
      "IC1",
      "IC2",
      "IC4",
      "IC3",
      "IC5",
      "IC6",
      "IC7",
      "IC8",
      "IC9",
    ]);
  });

  it("prices the Inferno roster as Flash (docs/design/inferno.md §2.6)", () => {
    const golden: Record<string, [number, number, number, number]> = {
      // id: unlock Sulfur, unlock seconds, locker level, housing
      IC1: [2400, 3600, 1, 15],
      IC2: [4800, 14400, 1, 15],
      IC3: [76800, 64800, 2, 15],
      IC4: [38400, 64800, 2, 30],
      IC5: [614400, 86400, 3, 40],
      IC6: [1228800, 86400, 3, 50],
      IC7: [2457600, 172800, 3, 80],
      IC8: [4915200, 259200, 4, 100],
    };
    for (const entry of INFERNO_MONSTER_CATALOGUE) {
      if (entry.pitFloor !== undefined) continue;
      expect([entry.resource, entry.time, entry.level, housingSpace(entry.id, 1)], entry.id).toEqual(
        golden[entry.id],
      );
      expect(entry.trainingCosts.length, entry.id).toBe(5);
    }
    // King Wormzer's five academy steps: 48 days in all (R4).
    const wormzer = INFERNO_MONSTER_CATALOGUE.find((entry) => entry.id === "IC8")!;
    expect(wormzer.trainingCosts.reduce((sum, [, seconds]) => sum + seconds, 0)).toBe(48 * 86400);
    expect(hatchCost("IC1", 1)).toBe(500);
    expect(hatchTime("IC8", 6)).toBe(2700);
    expect(hatchCost("IC8", 6)).toBe(1204000);
  });

  it("gives Gobbard (IC9, beta 12) to Moloch's Pit floor 10: no Strongbox price, level 1 only, Sabnox's room", () => {
    const gobbard = monsterEntry("IC9")!;
    expect(gobbard.pitFloor).toBe(10);
    expect([gobbard.resource, gobbard.time]).toEqual([0, 0]);
    expect(gobbard.trainingCosts).toEqual([]);
    expect(maxTrainingLevel("IC9")).toBe(1);
    expect(housingSpace("IC9", 1)).toBe(80);
    expect(hatchCost("IC9", 1)).toBe(90000);
    expect(hatchTime("IC9", 1)).toBe(1800);
    // Every other monster has no pit floor.
    expect(INFERNO_MONSTER_CATALOGUE.filter((entry) => entry.pitFloor !== undefined).map((entry) => entry.id)).toEqual(["IC9"]);
  });

  it("keeps Pokey's unlock price and time", () => {
    // `client/scripts/CREATURELOCKER.as:106-107`.
    const pokey = monsterEntry("C1");
    expect(pokey?.resource).toBe(4000);
    expect(pokey?.time).toBe(600);
    expect(pokey?.level).toBe(1);
    expect(pokey?.name).toBe("Pokey");
  });

  it("re-enables Vorg, Slimeattikus and Rezghul (D7)", () => {
    for (const id of ["C16", "C17", "C19"]) {
      expect(monsterEntry(id)?.blocked, id).toBe(false);
      expect(isListed(id), id).toBe(true);
    }
    expect(monsterEntry("C16")).toMatchObject({ resource: 384000, time: 36 * 3600, level: 2 });
    expect(monsterEntry("C17")).toMatchObject({ resource: 2048000, time: 36 * 3600, level: 3 });
    expect(monsterEntry("C19")).toMatchObject({ resource: 2048000, time: 36 * 3600, level: 3 });
    expect(monsterEntry("C19")).toMatchObject({ page: 4, order: 4 });
  });

  it("keeps Slimeattikus Mini hidden as C17's spawn", () => {
    expect(monsterEntry("C18")?.blocked).toBe(true);
    expect(monsterEntry("C18")?.spawnedBy).toBe("C17");
    expect(isListed("C18")).toBe(false);
    expect(ids(LISTED_MONSTERS)).not.toContain("C18");
    for (const one of MONSTER_CATALOGUE) {
      if (one.id !== "C18") expect(one.spawnedBy, one.id).toBeNull();
    }
  });

  it("lists eighteen monsters in hatchery order, C9 before C17", () => {
    const listed = ids(LISTED_MONSTERS);
    expect(listed).toHaveLength(18);
    expect(listed.slice(0, 11)).toEqual([
      "C1",
      "C2",
      "C3",
      "C4",
      "C5",
      "C6",
      "C7",
      "C8",
      "C16",
      "C9",
      "C17",
    ]);
    expect(listed.at(-1)).toBe("C19");
    expect([...LISTED_MONSTERS].sort(compareListOrder)).toEqual(LISTED_MONSTERS);
  });

  it("gives every listed monster its own locker slot", () => {
    const slots = LISTED_MONSTERS.map((one) => `${one.page}/${one.order}`);
    expect(new Set(slots).size).toBe(slots.length);
    for (const one of LISTED_MONSTERS) {
      expect(one.page, one.id).toBeGreaterThanOrEqual(1);
      expect(one.page, one.id).toBeLessThanOrEqual(4);
    }
  });

  it("has whole, positive numbers throughout", () => {
    for (const one of MONSTER_CATALOGUE) {
      for (const value of [one.resource, one.time, one.level]) {
        expect(Number.isInteger(value) && value > 0, one.id).toBe(true);
      }
      expect(one.trainingCosts.length, one.id).toBeGreaterThanOrEqual(4);
      for (const ladder of [one.cResource, one.cTime, one.cStorage, ...one.trainingCosts]) {
        expect(ladder.length, one.id).toBeGreaterThan(0);
        for (const value of ladder)
          expect(Number.isInteger(value) && value > 0, one.id).toBe(true);
      }
      expect(one.name.length, one.id).toBeGreaterThan(0);
    }
  });

  it("takes Rezghul's goo cost from beta 10's rebalance, not the source's written-out one", () => {
    // `"cResource": [3000000 / 3]`, `CREATURELOCKER.as:589`; beta 10 sets 600,000.
    expect(monsterEntry("C19")?.cResource).toEqual([600000]);
  });
});

describe("the lab table", () => {
  it("has Flash's ten rows in the lab's own order, and the revamp's five by price", () => {
    expect(LAB_ABILITIES).toHaveLength(15);
    expect(ids(LAB_ABILITIES)).toEqual([
      "C1",
      "C2",
      "C3",
      "C4",
      "C6",
      "C7",
      "C8",
      "C5",
      "C9",
      "C10",
      "C17",
      "C11",
      "C13",
      "C14",
      "C12",
    ]);
    expect(LAB_ABILITIES.map((one) => one.order)).toEqual(
      Array.from({ length: 15 }, (_, k) => k + 1),
    );
    for (const one of LAB_ABILITIES) {
      expect(one.costs, one.id).toHaveLength(3);
      expect(one.effect, one.id).toHaveLength(3);
      expect(isListed(one.id), one.id).toBe(true);
    }
  });

  it("carries the owner's prices and shares for the revamp's four (2 Nov 2026)", () => {
    expect(labAbility("C1")).toMatchObject({
      costs: [
        [24000, 86400],
        [36000, 86400],
        [54000, 86400],
      ],
      effect: [0.1, 0.2, 0.3],
    });
    expect(labAbility("C2")).toMatchObject({
      costs: [
        [32000, 86400],
        [48000, 86400],
        [72000, 86400],
      ],
      effect: [0.05, 0.1, 0.15],
    });
    expect(labAbility("C6")).toMatchObject({
      costs: [
        [500000, 108000],
        [750000, 108000],
        [1125000, 108000],
      ],
      // Beta 10 (owner, desk b10-numbers, 27 Nov 2026): Thorns 10/15/20% -> 7/10/13%.
      effect: [0.07, 0.1, 0.13],
    });
    expect(labAbility("C10")).toMatchObject({
      costs: [
        [5000000, 216000],
        [7500000, 216000],
        [11250000, 216000],
      ],
      effect: [0.1, 0.15, 0.2],
    });
  });

  it("carries the owner's prices and health shares for Slimeattikus's Split (6 Nov 2026)", () => {
    // Beta 7 grill item 31: ~6M / 9M / 13.5M putty, 2.5 days a rank;
    // copies at 25% / 35% / 35% of the original's health.
    expect(labAbility("C17")).toMatchObject({
      name: "Split",
      costs: [
        [6000000, 216000],
        [9000000, 216000],
        [13500000, 216000],
      ],
      effect: [0.25, 0.35, 0.35],
    });
  });

  it("carries Bolt's and D.A.V.E.'s numbers", () => {
    // `client/scripts/MONSTERLAB.as:78-88`, `:155-165`.
    expect(labAbility("C3")).toMatchObject({
      name: "Teleportation",
      effectLabel: "Blink Range",
      costs: [
        [48000, 86400],
        [72000, 86400],
        [108000, 86400],
      ],
      effect: [150, 300, 450],
    });
    expect(labStep("C12", 3)).toEqual([33750000, 144 * 3600]);
    expect(labAbility("C15")).toBeUndefined();
    expect(labStep("C3", 4)).toBeUndefined();
  });
});

describe("the level helpers", () => {
  it("clamps a ladder the way CREATURES.GetProperty does", () => {
    expect(atLevel([15, 16], 1)).toBe(15);
    expect(atLevel([15, 16], 2)).toBe(16);
    expect(atLevel([15, 16], 6)).toBe(16);
    expect(atLevel([15, 16], 0)).toBe(15);
  });

  it("prices hatching and housing by academy level", () => {
    expect(hatchCost("C1", 1)).toBe(250);
    expect(hatchCost("C1", 6)).toBe(1250);
    expect(hatchTime("C2", 5)).toBe(16);
    expect(housingSpace("C1", 4)).toBe(9);
    expect(hatchCost("C200", 1)).toBeUndefined();
  });

  it("walks the training ladder to its end", () => {
    expect(trainingStep("C1", 1)).toEqual([4000, 7200]);
    expect(trainingStep("C1", 5)).toEqual([22000, 43200]);
    expect(trainingStep("C1", 6)).toBeUndefined();
    expect(maxTrainingLevel("C1")).toBe(6);
    expect(maxTrainingLevel("C15")).toBe(5);
    expect(maxTrainingLevel("nope")).toBe(0);
  });
});

describe("the web and server copies", () => {
  it("are the same file", () => {
    expect(lf(SERVER), "run `npm run gen:monster-catalogue` from web/").toBe(lf(WEB));
  });
});

describe("the generator", () => {
  let scratch: string | null = null;

  afterEach(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
    scratch = null;
  });

  const run = (...args: string[]) =>
    spawnSync(process.execPath, [GENERATOR, "--check", ...args], { encoding: "utf8" });

  /** A copy of the two Flash sources with `edit` applied to one of them. */
  const mutated = (file: string, edit: (source: string) => string): string => {
    scratch = mkdtempSync(join(tmpdir(), "monster-catalogue-"));
    for (const name of ["CREATURELOCKER.as", "MONSTERLAB.as"]) {
      copyFileSync(join(SCRIPTS, name), join(scratch, name));
    }
    const target = join(scratch, file);
    const before = readFileSync(target, "utf8");
    const after = edit(before);
    expect(after, "the edit must change something").not.toBe(before);
    writeFileSync(target, after);
    return scratch;
  };

  it("finds both copies up to date with the Flash sources", () => {
    const result = run();
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  it("fails loudly when a monster loses a field", () => {
    const dir = mutated("CREATURELOCKER.as", (source) =>
      source.replace(`"resource": 4000,`, ""),
    );
    const result = run("--scripts", dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/CREATURELOCKER\.as:\d+: C1\.resource is not a whole number/);
  });

  it("fails loudly when a ladder holds something it cannot fold", () => {
    const dir = mutated("CREATURELOCKER.as", (source) =>
      source.replace(`"cResource": [250,`, `"cResource": [SOME_CONSTANT + 1,`),
    );
    const result = run("--scripts", dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/arithmetic on a non-number/);
  });

  it("fails loudly when the roster changes", () => {
    const dir = mutated("CREATURELOCKER.as", (source) =>
      source.replace(`"C200": {`, `"C20": {`),
    );
    const result = run("--scripts", dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/ids changed \(added C20; missing C200\)/);
  });

  it("fails loudly when D7 no longer matches the source", () => {
    const dir = mutated("CREATURELOCKER.as", (source) =>
      source.replace(/("C17": \{[\s\S]*?)"blocked": true,/, "$1"),
    );
    const result = run("--scripts", dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/C17 is no longer blocked in the source; revisit D7/);
  });

  it("fails loudly when a lab ability loses a rank", () => {
    const dir = mutated("MONSTERLAB.as", (source) =>
      source.replace(`"effect": [150, 300, 450]`, `"effect": [150, 300]`),
    );
    const result = run("--scripts", dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/MONSTERLAB\.as:\d+: C3\.effect is not three numbers/);
  });

  it("reports stale output rather than rewriting it under --check", () => {
    const dir = mutated("CREATURELOCKER.as", (source) =>
      source.replace(`"resource": 4000,`, `"resource": 4001,`),
    );
    const result = run("--scripts", dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/Stale monster catalogue/);
    expect(lf(WEB)).toContain("resource: 4000,");
  });
});
