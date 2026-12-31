import { describe, expect, mock, test } from "bun:test";
import { mkdtempSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gauntletYards } from "../../../src/game-data/tribes/inferno/gauntlet/index.js";
import { bandFor, BANDS, NEWCOMER, wantedFor } from "../plan.js";
import { clearFloor, effortOf } from "../player.js";
import { COMPOUND, fourArmsOneWay, HALL, HARVESTERS, levelCap, mapOf, problemsOf, TOWERS, TRAP, WALL, wallHoles, type PitBuilding, type PitYard } from "../yard.js";
import { COMPOUND_ROOM, hallFor, HEALTHY, HEALTHY_FLOORS, LAST_FLOOR, roomOf, rowFor, TABLE } from "../table.js";
import { build } from "./build.js";
import { fileSource, gameYard, indexSource, pitYardOf, savedIdea } from "./gameFile.js";
import { DESIGNS } from "./ideas/index.js";
import { LADDER, usualFor } from "./ladder.js";

mock.module("../../../src/server.js", () => ({ postgres: {}, redis: {} }));
const editor = await import("../../../src/controllers/tribeEditor/infernoEditor.js");

const saved = Object.values(gauntletYards).map(pitYardOf);

describe("the floors in the game", () => {
  test("every floor of the table is there, and no other", () => {
    expect(saved.map((one) => one.floor)).toEqual(Array.from({ length: LAST_FLOOR }, (_, i) => i + 1));
  });

  test.each(saved.map((one) => [one.floor, one] as const))("floor %i is exactly its row of the table", (floor, yard) => {
    const row = rowFor(floor);
    const levels = (type: number) => yard.buildings.filter(([t]) => t === type).map(([, l]) => l);
    expect(TOWERS.filter((type) => levels(type).length)).toEqual(TOWERS.filter((type) => row.towers.includes(type)));
    expect(new Set(TOWERS.flatMap(levels))).toEqual(new Set([row.towerLevel]));
    expect(levels(COMPOUND).sort((a, b) => b - a)).toEqual([...row.compounds]);
    expect(new Set(Object.values(yard.academy))).toEqual(new Set([row.monsterLevel]));
    expect(Object.keys(yard.academy).sort()).toEqual(Object.keys(yard.monsters).sort());
  });

  test.each(saved.map((one) => [one.floor, one] as const))("floor %i keeps the rules", (_, yard) => {
    expect(problemsOf(yard)).toEqual([]);
  });

  test.each(saved.filter(({ floor }) => HEALTHY_FLOORS.includes(floor)).map((one) => [one.floor, one] as const))("floor %i has a healthy mix: fewer towers than resource buildings, and no type over its share", (floor, yard) => {
    const count = (type: number) => yard.buildings.filter(([t]) => t === type).length;
    const [towers, resources] = [TOWERS, HARVESTERS].map((types) => types.reduce((sum, type) => sum + count(type), 0)) as [number, number];
    const { mix, towers: types } = rowFor(floor);
    expect(towers).toBeLessThan(resources);
    expect(towers).toBeLessThanOrEqual(mix!.towers);
    expect(resources).toBe(mix!.resources);
    expect(Math.max(...HARVESTERS.map(count)) - Math.min(...HARVESTERS.map(count))).toBeLessThanOrEqual(1);
    // Two types can only share evenly.
    if (types.length > 2) for (const type of TOWERS) expect([type, count(type) <= Math.ceil(towers * 0.4)]).toEqual([type, true]);
    expect(count(132)).toBeLessThanOrEqual(Math.ceil(towers * 0.25));
  });

  test("neighbours never share an idea", () => {
    for (const { floor } of saved.slice(1)) if (savedIdea(floor)) expect(savedIdea(floor)).not.toBe(savedIdea(floor - 1));
  });

  // One fight a floor here; the maker and `check.ts` fight three.
  test("floors 10, 20, 30 and 40 take the Under Hall 4 player ever more attacks, never more than eight", () => {
    const attacks = [10, 20, 30, 40].map((floor) => clearFloor(saved[floor - 1]!, bandFor(floor).player).attacks ?? 99);
    expect(attacks).toEqual([...attacks].sort((a, b) => a - b));
    expect(attacks[3]!).toBeGreaterThan(attacks[0]! + 1);
    expect(attacks[3]!).toBeLessThanOrEqual(8);
  }, 240_000);

  test.each([8, 10, 12, 15, 17, 20, 25, 30, 35, 40])("floor %i is no dead end for a player without Balthazar", (floor) => {
    expect(clearFloor(saved[floor - 1]!, bandFor(floor).plain).attacks).not.toBeNull();
  }, 120_000);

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
            const { yard, faults } = build(named, floor, seed, { power, ground, magma: ground < 1 });
            expect({ floor, seed, power, ground, wrong: [...faults, ...problemsOf(yard)] }).toEqual({ floor, seed, power, ground, wrong: [] });
          }
  });

  test("the same request makes the same yard, the one in the game; another seed another one", () => {
    // Floor 1 with the knobs the tuning found; finding them again takes a minute of battles.
    const FIRST_KNOBS = { ground: 1, power: 10 / 32, walls: 3 };
    const { yard } = build(DESIGNS.get("bait/fangs")!, 1, 1, FIRST_KNOBS);
    expect(yard.buildings).toEqual(saved[0]!.buildings);
    expect(yard.monsters).toEqual(saved[0]!.monsters);
    expect(build(DESIGNS.get("bait/fangs")!, 1, 4, FIRST_KNOBS).yard.buildings).not.toEqual(yard.buildings);
  });

  test("floors nobody asked an idea for never get a neighbour's", () => {
    for (let floor = 2; floor <= LAST_FLOOR; floor++) expect(usualFor(floor).idea.split("/")[0]).not.toBe(usualFor(floor - 1).idea.split("/")[0]);
    expect(LADDER.map((one) => one.floor)).toEqual(Array.from({ length: LAST_FLOOR }, (_, i) => i + 1));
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

describe("the table", () => {
  test.each([["old", TABLE], ["healthy", HEALTHY]] as const)("%s: has one row for every floor, and no column ever goes down", (_, table) => {
    expect(table[0]!.from).toBe(1);
    expect(table.at(-1)!.to).toBe(LAST_FLOOR);
    for (const [i, now] of table.entries()) {
      expect(now.to).toBeGreaterThanOrEqual(now.from);
      const before = table[i - 1];
      if (!before) continue;
      expect(now.from).toBe(before.to + 1);
      for (const column of ["towerLevel", "rune", "monsterLevel", "lab"] as const) expect([now.from, column, now[column] >= before[column]]).toEqual([now.from, column, true]);
      expect(before.towers.filter((type) => !now.towers.includes(type))).toEqual([]);
      expect(now.compounds.length).toBeGreaterThanOrEqual(before.compounds.length);
      expect(roomOf(now.compounds)).toBeGreaterThanOrEqual(roomOf(before.compounds));
      expect(hallFor(now.from)).toBeGreaterThanOrEqual(hallFor(before.to));
      if (now.mix && before.mix) expect([now.mix.towers >= before.mix.towers, now.mix.resources >= before.mix.resources, now.mix.towers < now.mix.resources]).toEqual([true, true, true]);
    }
  });

  test("is the one the owner agreed to on 31 Dec 2026", () => {
    expect(COMPOUND_ROOM).toEqual([200, 300, 520, 640, 900, 1200]);
    expect(TABLE.map((row) => [row.from, row.to, row.towerLevel, row.towers.length, row.compounds.length, roomOf(row.compounds), row.monsterLevel, row.lab, row.rune])).toEqual([
      [1, 5, 1, 2, 1, 300, 1, 0, 0], [6, 10, 2, 3, 1, 520, 1, 0, 0], [11, 15, 2, 4, 1, 640, 1, 0, 0], [16, 20, 3, 4, 2, 1040, 1, 0, 0],
      [21, 25, 3, 4, 2, 1040, 2, 0, 0], [26, 30, 4, 4, 2, 1040, 2, 0, 0], [31, 35, 4, 4, 2, 1160, 2, 0, 0], [36, 40, 4, 4, 2, 1280, 2, 0, 0],
    ]);
  });

  test("asks nothing its Under Hall does not allow", () => {
    for (let floor = 1; floor <= LAST_FLOOR; floor++) for (const row of [TABLE, HEALTHY].map((table) => table.find(({ to }) => floor <= to)!)) {
      for (const type of row.towers) expect([floor, type, levelCap(type, hallFor(floor)) >= row.towerLevel]).toEqual([floor, type, true]);
      expect([floor, levelCap(COMPOUND, hallFor(floor)) >= row.compounds[0]!]).toEqual([floor, true]);
    }
  });
});

describe("the plan", () => {
  test("has forty floors for each Under Hall from 4 to 10, and never asks for less from one floor to the next of a band", () => {
    expect(BANDS.map(({ from, to, hall }) => [from, to, hall])).toEqual([[1, 40, 4], [41, 80, 5], [81, 120, 6], [121, 160, 7], [161, 200, 8], [201, 240, 9], [241, 280, 10]]);
    for (let floor = 2; floor <= 280; floor++) {
      const [before, now] = [wantedFor(floor - 1), wantedFor(floor)];
      if (before.player === now.player) expect([floor, now.effort > before.effort]).toEqual([floor, true]);
    }
    for (const { player, plain } of BANDS) expect(Object.keys(player.levels).filter((id) => !plain.levels[id])).toEqual(["IC5"]);
  });

  test("a stronger player needs less of their army", () => {
    const yard = saved[4]!;
    expect(effortOf(yard, BANDS[0]!.player, 1.1, 1)).toBeLessThan(effortOf(yard, NEWCOMER, 1.1, 1));
  }, 60_000);

  test("fewer guns against walkers only: Magma Towers and Sharpshooters stand in their place, but no type goes missing", () => {
    const named = DESIGNS.get("keep/moat")!;
    const kinds = (ground: number) => {
      const { yard } = build(named, 18, 1, { power: 0.8, ground });
      const n = (...types: number[]) => yard.buildings.filter(([t]) => types.includes(t)).length;
      return { walkers: n(129, 130), all: n(21, 129, 130, 132), walls: n(WALL) };
    };
    const [drawn, none] = [kinds(1), kinds(0)];
    expect(drawn.walkers).toBeGreaterThan(8);
    expect(none.walkers).toBeLessThan(drawn.walkers / 2);
    expect(none).toEqual({ ...drawn, walkers: none.walkers });
  });
});

describe("the checker", () => {
  const good = build(DESIGNS.get("bait/fangs")!, 3, 1, { power: 0.5 }).yard;
  const wrong = (change: Partial<PitYard>) => problemsOf({ ...good, ...change }).join("\n");
  const without = (type: number) => good.buildings.filter(([t]) => t !== type);

  test("asks for a Compound with defenders and a full town, and no Map Room", () => {
    expect(problemsOf(good)).toEqual([]);
    expect(wrong({ buildings: without(COMPOUND) })).toContain("Compounds of level none, the table says 2");
    expect(wrong({ monsters: {}, academy: {} })).toContain("a quarter full");
    expect(wrong({ buildings: without(12) })).toContain("no General Store");
    expect(wrong({ buildings: [...good.buildings, [11, 1, 600, 500]] })).toContain("not used in the pit");
  });

  test("names every way a yard is not its row of the table", () => {
    const level = (type: number, to: number) => good.buildings.map((one): PitBuilding => (one[0] === type ? [type, to, one[2], one[3]] : one));
    expect(wrong({ buildings: level(21, 2) })).toContain("towers of level 2, the table says 1");
    expect(wrong({ buildings: level(COMPOUND, 3) })).toContain("Compounds of level 3, the table says 2");
    expect(wrong({ buildings: without(130) })).toContain("no Blast Tower, the table says at least one");
    expect(wrong({ buildings: good.buildings.map((one): PitBuilding => (one[0] === 130 ? [132, 1, one[2], one[3]] : one)) })).toContain("a Magma Tower, the table says none");
  });

  test("refuses too many towers, too few resource buildings and too many of one tower", () => {
    const mixed = build(DESIGNS.get("palace/throne")!, 20, 3, { power: 1 }).yard;
    const change = (from: number, to: number, n: number) => mixed.buildings.map((one): PitBuilding => (one[0] === from && n-- > 0 ? [to, one[1], one[2], one[3]] : one));
    expect(problemsOf(mixed)).toEqual([]);
    expect(problemsOf({ ...mixed, buildings: change(130, 132, 4) }).join("\n")).toContain("towers are Magma Towers, at most 25%");
    expect(problemsOf({ ...mixed, buildings: change(2, 1, 3) }).join("\n")).toContain("spread them evenly");
    const bare = problemsOf({ ...mixed, buildings: mixed.buildings.filter(([t]) => t !== 1 && t !== 2) }).join("\n");
    expect(bare).toContain("there must be fewer towers");
    expect(bare).toContain("12 resource buildings, the table says 24");
  });

  test("knows what an Under Hall does not allow yet", () => {
    expect(levelCap(129, 2)).toBe(0);
    expect(levelCap(129, 3)).toBe(1);
    const early = build(DESIGNS.get("bait/fangs")!, 1, 1, { power: 0.5 }).yard;
    expect(problemsOf({ ...early, buildings: early.buildings.map((one): PitBuilding => (one[0] === 130 ? [129, 1, one[2], one[3]] : one)) }).join()).toContain("does not allow it yet");
  });

  test("checks the defenders' numbers and levels", () => {
    expect(wrong({ monsters: { ...good.monsters, IC2: 1.5 } })).toContain("whole number");
    expect(wrong({ monsters: { ...good.monsters, IC2: 500 } })).toContain("the Compounds hold");
    expect(wrong({ academy: { ...good.academy, IC2: 6 } })).toContain("defenders of level 6, the table says 1");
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
