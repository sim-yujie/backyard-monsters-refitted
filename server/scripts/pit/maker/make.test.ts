import { describe, expect, mock, test } from "bun:test";
import { mkdtempSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gauntletYards } from "../../../src/game-data/tribes/inferno/gauntlet/index.js";
import { bandFor, BANDS, NEWCOMER, wantedFor } from "../plan.js";
import { clearFloor, effortOf } from "../player.js";
import { COMPOUND, fourArmsOneWay, HALL, LAST_FLOOR, levelCap, mapOf, problemsOf, TRAP, WALL, wallHoles, type PitBuilding, type PitYard } from "../yard.js";
import { build } from "./build.js";
import { fileSource, gameYard, indexSource, pitYardOf, savedIdea } from "./gameFile.js";
import { DESIGNS } from "./ideas/index.js";
import { LADDER, usualFor } from "./ladder.js";

mock.module("../../../src/server.js", () => ({ postgres: {}, redis: {} }));
const editor = await import("../../../src/controllers/tribeEditor/infernoEditor.js");

const saved = Object.values(gauntletYards).map(pitYardOf);

describe("the floors in the game", () => {
  test("floors 1 to 20 are there", () => {
    expect(saved.map((one) => one.floor).slice(0, 20)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  test.each(saved.map((one) => [one.floor, one] as const))("floor %i keeps the rules", (_, yard) => {
    expect(problemsOf(yard)).toEqual([]);
  });

  test("neighbours never share an idea", () => {
    for (const { floor } of saved.slice(1)) if (savedIdea(floor)) expect(savedIdea(floor)).not.toBe(savedIdea(floor - 1));
  });

  // One fight a floor here; the maker and `check.ts` fight three.
  test("floors 5, 10, 15 and 20 take the Under Hall 4 player ever more attacks, never more than six", () => {
    const attacks = [5, 10, 15, 20].map((floor) => clearFloor(saved[floor - 1]!, bandFor(floor).player).attacks ?? 99);
    expect(attacks).toEqual([...attacks].sort((a, b) => a - b));
    expect(attacks[3]!).toBeGreaterThan(attacks[0]! + 1);
    expect(attacks[3]!).toBeLessThanOrEqual(6);
  }, 120_000);

  test.each([8, 10, 12, 15, 17, 20])("floor %i is no dead end for a player without Balthazar", (floor) => {
    expect(clearFloor(saved[floor - 1]!, bandFor(floor).plain).attacks).not.toBeNull();
  }, 60_000);

  test("floor 5, the first milestone, falls to a player who has just opened the pit", () => {
    expect(clearFloor(saved[4]!, NEWCOMER).attacks ?? 99).toBeLessThanOrEqual(4);
  }, 60_000);

  test("their files read like the editor's own, and the editor opens them", () => {
    const yard = gameYard(saved[0]!, "bait/fangs", "2026-12-29T00:00:00.000Z");
    expect(fileSource(yard)).toBe(editor.designedYardSource(yard));
    expect(indexSource([1, 2, 11])).toBe(editor.designedIndexSource("gauntlet", [1, 2, 11]));
    const { label, buildings, monsters, academy } = { label: yard.label, buildings: yard.yard.buildingdata, monsters: yard.yard.monsters, academy: yard.yard.academy };
    const body = editor.parseInfernoSaveBody({ slot: "gauntlet", n: 1, label, from: "blank", overwrite: true, buildingdata: buildings, monsters, academy, lockerdata: {} });
    expect(editor.designedYardFrom(body.data!, yard.savedAt)).toEqual(yard);
    for (const { floor } of saved) expect(Object.keys(editor.infernoEditorYard(`gauntlet:${floor}`, 1)!.yard.buildingdata).length).toBe(saved[floor - 1]!.buildings.length);
  });
});

describe("the maker", () => {
  test.each([...DESIGNS.keys()])("%s draws a sound yard on every size of floor, for every seed tried", (name) => {
    const named = DESIGNS.get(name)!;
    for (const floor of [1, 2, 3, 6, 7, 11, 12, 17, 18, 20, 30, LAST_FLOOR])
      if (floor >= (named.design.from ?? 1))
        for (const seed of [1, 2, 3])
          for (const [power, ground] of [[0, 1], [0.6, 1], [1, 1], [0.8, 0.5], [1, 0]] as const) {
            const { yard, faults } = build(named, floor, seed, power, ground);
            expect({ floor, seed, power, ground, wrong: [...faults, ...problemsOf(yard)] }).toEqual({ floor, seed, power, ground, wrong: [] });
          }
  });

  test("the same request makes the same yard, the one in the game; another seed another one", () => {
    // Floor 1 with the power the tuning found; finding it again takes a minute of battles.
    const { yard } = build(DESIGNS.get("bait/fangs")!, 1, 1, 17 / 32);
    expect(yard.buildings).toEqual(saved[0]!.buildings);
    expect(yard.monsters).toEqual(saved[0]!.monsters);
    expect(build(DESIGNS.get("bait/fangs")!, 1, 4, 17 / 32).yard.buildings).not.toEqual(yard.buildings);
  });

  test("floors nobody asked an idea for never get a neighbour's", () => {
    for (let floor = 2; floor <= LAST_FLOOR; floor++) expect(usualFor(floor).idea.split("/")[0]).not.toBe(usualFor(floor - 1).idea.split("/")[0]);
    expect(LADDER.map((one) => one.floor)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  test("a wrong request ends with exit code 1, a reason and no file", () => {
    const dir = mkdtempSync(join(tmpdir(), "pit-"));
    try {
      const out = join(dir, "floor.json");
      for (const args of [["--floor", "0"], ["--floor", "41"], ["--floor", "3", "--idea", "nothing"], ["--floor", "1", "--idea", "maze"], ["--floor", "3", "--harder", "3"], ["--floor", "3x"], ["--what"], []]) {
        const run = Bun.spawnSync([process.execPath, join(import.meta.dir, "make.ts"), ...args, "--out", out]);
        expect([args, run.exitCode, run.stderr.length > 0, existsSync(out)]).toEqual([args, 1, true, false]);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe("the plan", () => {
  test("has twenty floors for each Under Hall from 4 up, and never asks for less from one floor to the next of a band", () => {
    expect(BANDS.map(({ from, to, hall }) => [from, to, hall])).toEqual([[1, 20, 4], [21, 40, 5], [41, 60, 6], [61, 80, 7], [81, 100, 8]]);
    for (let floor = 2; floor <= 100; floor++) {
      const [before, now] = [wantedFor(floor - 1), wantedFor(floor)];
      if (before.player === now.player) expect([floor, now.effort > before.effort]).toEqual([floor, true]);
    }
    for (const { player, plain } of BANDS) expect(Object.keys(player.levels).filter((id) => !plain.levels[id])).toEqual(["IC5"]);
  });

  test("a stronger player needs less of their army", () => {
    const yard = saved[4]!;
    expect(effortOf(yard, BANDS[0]!.player, 1.1, 1)).toBeLessThan(effortOf(yard, NEWCOMER, 1.1, 1));
  }, 60_000);

  test("fewer guns against walkers only: Magma Towers and Sharpshooters stand in their place", () => {
    const named = DESIGNS.get("cross/citadel")!;
    const kinds = (ground: number) => {
      const { yard } = build(named, 20, 1, 0.8, ground);
      const n = (...types: number[]) => yard.buildings.filter(([t]) => types.includes(t)).length;
      return { walkers: n(129, 130), all: n(21, 129, 130, 132), walls: n(WALL) };
    };
    const [drawn, none] = [kinds(1), kinds(0)];
    expect(drawn.walkers).toBeGreaterThan(5);
    expect(none).toEqual({ ...drawn, walkers: 0 });
  });
});

describe("the checker", () => {
  const good = build(DESIGNS.get("bait/fangs")!, 3, 1, 0.5).yard;
  const wrong = (change: Partial<PitYard>) => problemsOf({ ...good, ...change }).join("\n");
  const without = (type: number) => good.buildings.filter(([t]) => t !== type);

  test("asks for a Compound with defenders and a full town, and no Map Room", () => {
    expect(problemsOf(good)).toEqual([]);
    expect(wrong({ buildings: without(COMPOUND) })).toContain("0 Compounds");
    expect(wrong({ monsters: {}, academy: {} })).toContain("a quarter full");
    expect(wrong({ buildings: without(12) })).toContain("no General Store");
    expect(wrong({ buildings: [...good.buildings, [11, 1, 600, 500]] })).toContain("not used in the pit");
  });

  test("knows what an Under Hall does not allow yet", () => {
    expect(levelCap(129, 2)).toBe(0);
    expect(levelCap(129, 3)).toBe(1);
    const early = build(DESIGNS.get("bait/fangs")!, 1, 1, 0.5).yard;
    expect(problemsOf({ ...early, buildings: early.buildings.map((one): PitBuilding => (one[0] === 130 ? [129, 1, one[2], one[3]] : one)) }).join()).toContain("does not allow it yet");
  });

  test("checks the defenders' numbers and levels", () => {
    expect(wrong({ monsters: { ...good.monsters, IC2: 1.5 } })).toContain("whole number");
    expect(wrong({ monsters: { ...good.monsters, IC2: 500 } })).toContain("the Compounds hold");
    expect(wrong({ academy: { ...good.academy, IC2: 6 } })).toContain("allows 1 to 2");
  });

  test("sees a gap a loose block would pay for, and a building on its own", () => {
    const line: PitBuilding[] = [[HALL, 3, 0, 100], [WALL, 1, 0, 0], [WALL, 1, 40, 0], [WALL, 1, 400, 300], [TRAP, 1, 700, 500]];
    expect(wallHoles(line).map(([, , x, y]) => [x, y])).toEqual([[20, 0]]);
    expect(wrong({ buildings: [...good.buildings, [WALL, 1, 740, 580]] })).toContain("stands alone");
  });

  test("refuses four arms bent the same way, however they are bent, and lets a mirrored cross pass", () => {
    const line = (points: [number, number][]) => points.slice(1).flatMap(([x, y], i) => {
      const [fx, fy] = points[i]!;
      const steps = Math.max(Math.abs(x - fx), Math.abs(y - fy));
      return Array.from({ length: steps + 1 }, (_, k) => [fx + ((x - fx) * k) / steps, fy + ((y - fy) * k) / steps] as const);
    });
    const turned = (arm: [number, number][]) => [0, 1, 2, 3].flatMap((n) => line(arm).map(([x, y]): PitBuilding => {
      let at = [x, y];
      for (let i = 0; i < n; i++) at = [-at[1]!, at[0]!];
      return [WALL, 1, at[0]! * 20, at[1]! * 20];
    }));
    expect(fourArmsOneWay(turned([[0, 0], [0, 10], [10, 10]]))).toBe(true);
    expect(fourArmsOneWay(turned([[0, 0], [0, 10], [-6, 10]]))).toBe(true);
    expect(fourArmsOneWay(turned([[5, -5], [5, 16], [-1, 16], [-1, 14]]))).toBe(true);
    expect(fourArmsOneWay(turned([[11, -11], [22, -11], [22, 6]]))).toBe(true);
    expect(fourArmsOneWay(turned([[0, 0], [0, 10]]))).toBe(false);
    expect(fourArmsOneWay(turned([[-5, 10], [5, 10]]))).toBe(false);
    expect(wrong({ buildings: [...without(WALL), ...turned([[5, -5], [5, 16], [-1, 16], [-1, 14]])] })).toContain("bent the same way");
  });

  test("draws the map in true size", () => {
    expect(mapOf({ ...good, buildings: [[21, 1, 10, 10]] }).split("\n").filter((row) => row.includes("S")).map((row) => row.trim().replaceAll(".", ""))).toEqual(["SSS", "SSS", "SSS"]);
  });
});
