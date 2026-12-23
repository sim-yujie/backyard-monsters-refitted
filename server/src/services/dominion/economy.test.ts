import { describe, expect, test } from "bun:test";
import { KRALLEN_TYPE } from "../../game-data/events/eventRewards.js";
import { hatchCost, hatchTime, housingSpace, maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { maxHp } from "../../game-rules/combat/stats.js";
import type { BuildingData } from "../../types/BuildingData.js";
import { harvesterRates } from "../base/economy/production.js";
import { catchUpRepairs } from "../yard/catchUpRepairs.js";
import { repairRate } from "../yard/repair.js";
import { kitBuildings, starterKit } from "../yard/starterKit.js";
import { armyView, createEconomy, hatch, hourlyIncome, orderAtHome, settle, switchChampion } from "./economy.js";
import type { Economy } from "./economy.js";
import type { Preset } from "../yard/hccPresets.js";

const START = 1_800_000_000;
const DAVE = "C12";
const DAVE_LEVEL = maxTrainingLevel(DAVE);
const DAVE_COST = hatchCost(DAVE, DAVE_LEVEL)!;
const DAVE_SECONDS = Math.ceil(hatchTime(DAVE, DAVE_LEVEL)! / 10);
const building = (id: number, t: number, l: number, rE?: number): BuildingData => ({ id, t, l, x: 0, y: 0, rE });
const empty = () => ({ r1: 0, r2: 0, r3: 0, r4: 0 });

const saveHatchPreset = (e: Economy, slot: number, stacks: Preset) => orderAtHome(e, { kind: "hatch-preset-save", slot, stacks });
const sendHatchPreset = (e: Economy, slot: number) => orderAtHome(e, { kind: "hatch-preset-send", slot }).hatchPresetResult;
const clearHatching = (e: Economy) => orderAtHome(e, { kind: "hatch-clear" }).hatchClearResult;

describe("Monster Dominion practice economy", () => {
  test("starts empty with enough housing for the seven D.A.V.E. preset", () => {
    const e = createEconomy(START);
    expect(e.resources.r4).toBe(23_050_000);
    expect(e.housed).toEqual({});
    expect(armyView(e).capacity).toBeGreaterThanOrEqual(7 * housingSpace(DAVE, DAVE_LEVEL)!);
  });

  test("pays Goo on queueing and hatches five monsters in parallel", () => {
    const e = createEconomy(START);
    hatch(e, DAVE, 7, START);
    expect(e.resources.r4).toBe(23_050_000 - 7 * DAVE_COST);
    expect(armyView(e).queue.filter(({ readyAt }) => readyAt === START + DAVE_SECONDS)).toHaveLength(5);
    expect(armyView(e).hatcheries).toEqual([40, 41, 42, 43, 44].map(id => ({ id, working: true, occupied: true })));
    expect(armyView(e).queue.at(-1)).toEqual({ id: DAVE, count: 2, readyAt: 0 });

    settle(e, START + DAVE_SECONDS - 1);
    expect(e.housed).toEqual({});
    settle(e, START + DAVE_SECONDS);
    expect(e.housed).toEqual({ C12: 5 });
    settle(e, START + DAVE_SECONDS * 2);
    expect(e.housed).toEqual({ C12: 7 });
    expect(armyView(e).queue).toEqual([]);
  });

  test("the hourly income shown is what an hour pays, main yard and outposts together", () => {
    const outpost = { buildingdata: { 1: building(1, 1, 5), 2: building(2, 4, 3) }, height: 125 };
    const half = Math.floor(maxHp(2, 10) * 0.7);
    for (const sources of [
      { main: {}, outposts: [] },
      { main: {}, outposts: [outpost] },
      { main: { buildingdata: { 1: building(1, 1, 10), 2: building(2, 2, 10) }, buildinghealthdata: { 2: half } }, outposts: [outpost] },
    ]) {
      const e = createEconomy(START);
      e.resources = empty();
      const shown = hourlyIncome(sources);
      settle(e, START + 3_600, sources);
      expect(shown.r1).toBeGreaterThan(0);
      for (const key of ["r1", "r2", "r3", "r4"] as const) {
        // A main harvester pays whole cycles, so an hour can be one short.
        expect(e.resources[key]).toBeLessThanOrEqual(shown[key] + 1);
        expect(e.resources[key]).toBeGreaterThanOrEqual(shown[key] * 0.97 - 1);
      }
    }
  });

  test("a harvester under half health or still being built shows no income", () => {
    const main = (one: BuildingData, health?: number) => hourlyIncome({
      main: { buildingdata: { 1: one }, ...(health !== undefined && { buildinghealthdata: { 1: health } }) }, outposts: [],
    });
    expect(main(building(1, 1, 10)).r1).toBeGreaterThan(0);
    expect(main(building(1, 1, 10), Math.floor(maxHp(1, 10) * 0.4))).toEqual(empty());
    expect(main({ ...building(1, 1, 10), cB: 60 } as BuildingData)).toEqual(empty());
  });

  test("refuses to hatch Inferno monsters, alone or in a preset", () => {
    const e = createEconomy(START);
    const goo = e.resources.r4;
    expect(() => hatch(e, "IC1", 1, START)).toThrow("Inferno monsters can't be hatched");
    expect(() => saveHatchPreset(e, 0, [["C1", 1], ["IC5", 1]])).toThrow("Inferno monsters can't be hatched");
    expect(e.resources.r4).toBe(goo);
    expect(armyView(e).queue).toEqual([]);
  });

  test("a preset saved with Inferno monsters shows and sends its surface monsters", () => {
    const e = createEconomy(START);
    e.hatchPresets = [[["IC5", 2], ["C1", 3]], [["IC7", 4]]];
    expect(armyView(e).hatchPresets).toEqual([[["C1", 3]], []]);
    expect(sendHatchPreset(e, 0)).toMatchObject({ added: 3, requested: 3, stoppedBy: null });
    expect(armyView(e).queue.every(({ id }) => id === "C1")).toBe(true);
    expect(() => sendHatchPreset(e, 1)).toThrow("That preset is empty.");
    saveHatchPreset(e, 2, [["C2", 1]]);
    expect(e.hatchPresets.slice(0, 3)).toEqual([[["C1", 3]], [], [["C2", 1]]]);
  });

  test("Inferno monsters already queued or housed in a stored world finish, count and refund", () => {
    const e = createEconomy(START);
    e.housed = { IC5: 2 };
    hatch(e, "C1", 1, START);
    // The same production record the game writes, with the monster swapped for a stored Inferno one.
    e.monsters = JSON.parse(JSON.stringify(e.monsters).replaceAll('"C1"', '"IC1"'));
    expect(armyView(e).used).toBe(2 * housingSpace("IC5", maxTrainingLevel("IC5"))!);
    expect(armyView(e).queue.some(({ id }) => id === "IC1")).toBe(true);
    settle(e, START + 86_400);
    expect(e.housed.IC1).toBeGreaterThan(0);
    expect(e.housed.IC5).toBe(2);
  });

  test("uses the event's Goo and the trained catalogue time for every breed", () => {
    const e = createEconomy(START);
    const id = "C14";
    const level = maxTrainingLevel(id);
    hatch(e, id, 1, START);
    expect(e.resources.r4).toBe(23_050_000 - hatchCost(id, level)!);
    const ready = START + Math.max(1, Math.ceil(hatchTime(id, level)! / 10));
    expect(armyView(e).queue).toEqual([{ id, count: 1, readyAt: ready }]);
    settle(e, ready);
    expect(e.housed).toEqual({ C14: 1 });
  });

  test("stalls a paid hatch at normal housing capacity until the army has room", () => {
    const e = createEconomy(START);
    const pokeySpace = housingSpace("C1", maxTrainingLevel("C1"))!;
    e.housed.C1 = Math.floor(armyView(e).capacity / pokeySpace);
    hatch(e, DAVE, 1, START);
    const ready = START + DAVE_SECONDS;
    settle(e, ready);
    expect(e.housed.C12).toBeUndefined();
    expect(armyView(e).queue).toEqual([{ id: DAVE, count: 1, readyAt: ready }]);
    e.housed.C1 -= Math.ceil(housingSpace(DAVE, DAVE_LEVEL)! / pokeySpace);
    settle(e, ready);
    expect(e.housed.C12).toBe(1);
  });

  test("refuses invalid, unfunded, and overfull batches without charging", () => {
    const e = createEconomy(START);
    expect(() => hatch(e, "constructor", 1, START)).toThrow("Choose a monster");
    expect(() => hatch(e, DAVE, 1.5, START)).toThrow("whole number");
    expect(() => hatch(e, DAVE, 100, START)).toThrow("more Goo");
    expect(() => hatch(e, "C1", 400, START)).toThrow("queue is full");
    expect(e.resources.r4).toBe(23_050_000);
    expect(armyView(e).queue).toEqual([]);
  });

  test("partial orders stop at available Goo and clearing never exceeds the event storage cap", () => {
    const e = createEconomy(START);
    const cap = e.resources.r4;
    e.resources.r4 = DAVE_COST * 6;
    const partial = hatch(e, DAVE, 7, START, undefined, true);
    expect(partial).toMatchObject({ added: 6, requested: 7, cost: { r4: DAVE_COST * 6 }, stoppedBy: "goo" });
    expect(e.resources.r4).toBe(0);
    e.resources.r4 = cap - 1;
    expect(clearHatching(e)).toMatchObject({ removed: { C12: 1 }, refund: { r4: 1 } });
    expect(e.resources.r4).toBe(cap);
    expect(e.points).toBe(0);
    expect(armyView(e).queue).toHaveLength(5);
  });

  test("event presets preserve order and stop at the first stack that cannot be bought", () => {
    const e = createEconomy(START);
    e.resources.r4 = DAVE_COST * 2;
    const pokeyCost = hatchCost("C1", maxTrainingLevel("C1"))!;
    expect(() => saveHatchPreset(e, 0, [[DAVE, 301]])).toThrow("at most");
    saveHatchPreset(e, 0, [[DAVE, 1], ["C1", 3], [DAVE, 1]]);
    expect(sendHatchPreset(e, 0)).toMatchObject({ added: 4, requested: 5, stoppedBy: "goo" });
    expect(armyView(e).queue.map(row => row.id)).toEqual([DAVE, "C1", "C1", "C1"]);
    expect(e.resources.r4).toBe(DAVE_COST - pokeyCost * 3);
  });

  test("collects actual production at 5× and distinguishes built kits from bare outposts", () => {
    const e = createEconomy(START);
    e.resources = { r1: 0, r2: 0, r3: 0, r4: 0 };
    const { buildingdata } = kitBuildings(starterKit(1)!, "shiny", {});
    settle(e, START + 10, { main: {}, outposts: [{ buildingdata, height: 125 }] });
    // Six maxed main harvesters and two level-eight Regular harvesters.
    expect(e.resources.r1).toBe((6 * 56 + 2 * 37) * 5);
    const firstPoints = e.points;
    const bareOutpost = { main: {}, outposts: [{ buildingdata: {}, height: 125 }] };
    settle(e, START + 19, bareOutpost);
    expect(e.points).toBe(firstPoints);
    settle(e, START + 20, bareOutpost);
    expect(e.resources.r1).toBe((6 * 56 * 2 + 2 * 37) * 5);
  });

  test("ruined main harvesters pay nothing and half-health harvesters take longer to finish a cycle", () => {
    const e = createEconomy(START);
    e.resources = empty();
    const sources = {
      main: {
        buildingdata: { 1: building(1, 1, 10), 2: building(2, 2, 10) },
        buildinghealthdata: { 1: 0, 2: Math.ceil(maxHp(2, 10) / 2) },
      },
      outposts: [],
    };
    settle(e, START + 29, sources);
    expect(e.resources).toEqual(empty());
    settle(e, START + 30, sources);
    expect(e.resources).toEqual({ ...empty(), r2: 280 });
  });

  test("a main harvester starts at half health with no backfill and keeps its cycle across refreshes", () => {
    const max = maxHp(1, 10);
    const rate = repairRate(1, 10, max);
    const ready = Math.ceil((max / 2) / rate);
    const cycle = harvesterRates(1, 10, ready * rate, max)!.cycle;
    const from = START;
    const firstPayout = START + ready + cycle;
    const [whole, split] = [createEconomy(START), createEconomy(START)];
    whole!.resources = empty();
    split!.resources = empty();
    const main = { buildingdata: { 1: building(1, 1, 10, 1) }, buildinghealthdata: { 1: 0 } };
    settle(whole!, firstPayout, { main, outposts: [] });
    const before = structuredClone(main);
    settle(split!, firstPayout - 1, { main: before, outposts: [] });
    expect(split!.resources.r1).toBe(0);
    catchUpRepairs(before, from, firstPayout - 1);
    settle(split!, firstPayout, { main: before, outposts: [] });
    expect(split!.resources.r1).toBe(280);
    expect(split!.resources).toEqual(whole!.resources);
    expect(split!.harvestCycles).toEqual(whole!.harvestCycles);
  });

  test("outpost location multiplies output and a ruined harvester must start repair before income resumes", () => {
    const e = createEconomy(START);
    e.resources = empty();
    const post = {
      buildingdata: { 1: building(1, 1, 8), 2: building(2, 1, 8), 3: building(3, 2, 8) },
      buildinghealthdata: { 2: 0 },
      height: 100,
      land: "forest" as const,
    };
    const sources = { main: { buildingdata: {} }, outposts: [post] };
    settle(e, START + 10, sources);
    expect(e.resources).toEqual({ ...empty(), r1: 57 * 5, r2: 46 * 5 });
    post.buildingdata[2].rE = 1;
    settle(e, START + 20, sources);
    expect(e.resources).toEqual({ ...empty(), r1: (57 + 2 * 57) * 5, r2: 2 * 46 * 5 });
  });

  test("reports whether the home Control Center can dispatch the next batch", () => {
    const e = createEconomy(START);
    const main = { buildingdata: { 1: building(1, 16, 3) }, buildinghealthdata: { 1: 10 } };
    expect(armyView(e, { main, outposts: [] }).hccWorking).toBe(false);
    main.buildinghealthdata[1] = 11;
    expect(armyView(e, { main, outposts: [] }).hccWorking).toBe(true);
  });

  test("a disabled hatchery pauses its paid queue until the repair restores half health", () => {
    const e = createEconomy(START);
    const main = {
      buildingdata: { 3: building(3, 13, 3), 7: building(7, 15, 6), 9: building(9, 16, 3) },
      buildinghealthdata: { 3: 0 },
    };
    const sources = { main, outposts: [] };
    hatch(e, DAVE, 1, START, { ...sources, main: { buildingdata: main.buildingdata } });
    settle(e, START + DAVE_SECONDS, sources);
    expect(e.housed).toEqual({});
    expect(armyView(e, sources).queue).toEqual([{ id: DAVE, count: 1, readyAt: 0 }]);
    expect(armyView(e, sources).hatcheries?.[0]).toEqual({ id: 3, working: false, occupied: true });

    main.buildingdata[3].rE = 1;
    const max = maxHp(13, 3);
    const ready = Math.ceil((max / 2) / repairRate(13, 3, max));
    const finishedAt = START + DAVE_SECONDS * 2 + ready;
    settle(e, finishedAt, sources);
    expect(e.housed).toEqual({ C12: 1 });
  });

  test("an outpost's Housing holds nothing for home, and a stalled hatch resumes when the home Housing is repaired", () => {
    const e = createEconomy(START);
    const main = {
      buildingdata: { 1: building(1, 13, 3), 2: building(2, 15, 2), 3: building(3, 16, 3) }, buildinghealthdata: { 2: 0 },
    };
    const post = { buildingdata: { 2: building(2, 15, 6) }, height: 125 };
    const sources = { main, outposts: [post] };
    hatch(e, DAVE, 1, START, sources);
    const stalledAt = START + DAVE_SECONDS;
    settle(e, stalledAt, sources);
    expect(e.housed).toEqual({});
    expect(armyView(e, sources).capacity).toBe(0);

    main.buildingdata[2].rE = 1;
    const now = stalledAt + Math.ceil(11 / repairRate(15, 2, maxHp(15, 2)));
    settle(e, now - 1, sources);
    expect(e.housed).toEqual({});
    settle(e, now, sources);
    expect(e.housed).toEqual({ C12: 1 });
  });

  test("keeps Krallen active and heals the selected pair on the event clock", () => {
    const e = createEconomy(START);
    const first = e.champion.find(({ t }) => t === 1)!;
    const krallen = e.champion.find(({ t }) => t === KRALLEN_TYPE)!;
    first.hp = 0;
    krallen.hp = 0;
    expect(() => switchChampion(e, KRALLEN_TYPE)).toThrow("Krallen is already available");
    switchChampion(e, 2);
    expect(armyView(e).champions.filter(({ active }) => active).map(({ t }) => t)).toEqual([2, KRALLEN_TYPE]);
    settle(e, START + 3_600);
    const view = armyView(e);
    expect(view.champions.find(({ t }) => t === 1)?.hp).toBe(0);
    expect(view.champions.find(({ t }) => t === KRALLEN_TYPE)?.hp)
      .toBe(view.champions.find(({ t }) => t === KRALLEN_TYPE)?.maxHp);
  });
});
