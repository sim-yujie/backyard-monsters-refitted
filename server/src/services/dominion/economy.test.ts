import { describe, expect, test } from "bun:test";
import { KRALLEN_TYPE } from "../../game-data/events/eventRewards.js";
import { hatchCost, hatchTime, housingSpace, maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { maxHp } from "../../game-rules/combat/stats.js";
import type { BuildingData } from "../../types/BuildingData.js";
import { harvesterRates } from "../base/economy/production.js";
import { catchUpRepairs } from "../yard/catchUpRepairs.js";
import { repairRate } from "../yard/repair.js";
import { kitBuildings, starterKit } from "../yard/starterKit.js";
import { armyView, clearHatching, createEconomy, hatch, saveHatchPreset, sendHatchPreset, settle, switchChampion } from "./economy.js";

const START = 1_800_000_000;
const DAVE = "C12";
const DAVE_LEVEL = maxTrainingLevel(DAVE);
const DAVE_COST = hatchCost(DAVE, DAVE_LEVEL)!;
const DAVE_SECONDS = Math.ceil(hatchTime(DAVE, DAVE_LEVEL)! / 10);
const building = (id: number, t: number, l: number, rE?: number): BuildingData => ({ id, t, l, x: 0, y: 0, rE });
const empty = () => ({ r1: 0, r2: 0, r3: 0, r4: 0 });

describe("Monster Dominion practice economy", () => {
  test("starts empty with enough housing for the seven D.A.V.E. preset", () => {
    const e = createEconomy(START);
    expect(e.resources.r4).toBe(23_050_000);
    expect(e.housed).toEqual({});
    expect(armyView(e, 0).capacity).toBeGreaterThanOrEqual(7 * housingSpace(DAVE, DAVE_LEVEL)!);
  });

  test("pays Goo on queueing and hatches five monsters in parallel", () => {
    const e = createEconomy(START);
    hatch(e, DAVE, 7, START, 0);
    expect(e.resources.r4).toBe(23_050_000 - 7 * DAVE_COST);
    expect(armyView(e, 0).queue.filter(({ readyAt }) => readyAt === START + DAVE_SECONDS)).toHaveLength(5);
    expect(armyView(e, 0).hatcheries).toEqual(Array(5).fill({ working: true, occupied: true }));
    expect(armyView(e, 0).queue.at(-1)).toEqual({ id: DAVE, count: 2, readyAt: 0 });

    settle(e, START + DAVE_SECONDS - 1, 0);
    expect(e.housed).toEqual({});
    settle(e, START + DAVE_SECONDS, 0);
    expect(e.housed).toEqual({ C12: 5 });
    settle(e, START + DAVE_SECONDS * 2, 0);
    expect(e.housed).toEqual({ C12: 7 });
    expect(armyView(e, 0).queue).toEqual([]);
  });

  test("refuses to hatch Inferno monsters, alone or in a preset", () => {
    const e = createEconomy(START);
    const goo = e.resources.r4;
    expect(() => hatch(e, "IC1", 1, START, 0)).toThrow("Inferno monsters can't be hatched");
    expect(() => saveHatchPreset(e, 0, [["C1", 1], ["IC5", 1]])).toThrow("Inferno monsters can't be hatched");
    expect(e.resources.r4).toBe(goo);
    expect(armyView(e, 0).queue).toEqual([]);
  });

  test("a preset saved with Inferno monsters shows and sends its surface monsters", () => {
    const e = createEconomy(START);
    e.hatchPresets = [[["IC5", 2], ["C1", 3]], [["IC7", 4]]];
    expect(armyView(e, 0).hatchPresets).toEqual([[["C1", 3]], []]);
    expect(sendHatchPreset(e, 0)).toMatchObject({ added: 3, requested: 3, stoppedBy: null });
    expect(armyView(e, 0).queue.every(({ id }) => id === "C1")).toBe(true);
    expect(() => sendHatchPreset(e, 1)).toThrow("That preset is empty.");
    saveHatchPreset(e, 2, [["C2", 1]]);
    expect(e.hatchPresets.slice(0, 3)).toEqual([[["C1", 3]], [], [["C2", 1]]]);
  });

  test("Inferno monsters already queued or housed in a stored world finish, count and refund", () => {
    const e = createEconomy(START);
    e.housed = { IC5: 2 };
    hatch(e, "C1", 1, START, 0);
    // The same production record the game writes, with the monster swapped for a stored Inferno one.
    e.monsters = JSON.parse(JSON.stringify(e.monsters).replaceAll('"C1"', '"IC1"'));
    expect(armyView(e, 0).used).toBe(2 * housingSpace("IC5", maxTrainingLevel("IC5"))!);
    expect(armyView(e, 0).queue.some(({ id }) => id === "IC1")).toBe(true);
    settle(e, START + 86_400, 0);
    expect(e.housed.IC1).toBeGreaterThan(0);
    expect(e.housed.IC5).toBe(2);
  });

  test("uses the event's Goo and the trained catalogue time for every breed", () => {
    const e = createEconomy(START);
    const id = "C14";
    const level = maxTrainingLevel(id);
    hatch(e, id, 1, START, 0);
    expect(e.resources.r4).toBe(23_050_000 - hatchCost(id, level)!);
    const ready = START + Math.max(1, Math.ceil(hatchTime(id, level)! / 10));
    expect(armyView(e, 0).queue).toEqual([{ id, count: 1, readyAt: ready }]);
    settle(e, ready, 0);
    expect(e.housed).toEqual({ C14: 1 });
  });

  test("stalls a paid hatch at normal housing capacity until the army has room", () => {
    const e = createEconomy(START);
    const pokeySpace = housingSpace("C1", maxTrainingLevel("C1"))!;
    e.housed.C1 = Math.floor(armyView(e, 0).capacity / pokeySpace);
    hatch(e, DAVE, 1, START, 0);
    const ready = START + DAVE_SECONDS;
    settle(e, ready, 0);
    expect(e.housed.C12).toBeUndefined();
    expect(armyView(e, 0).queue).toEqual([{ id: DAVE, count: 1, readyAt: ready }]);
    e.housed.C1 -= Math.ceil(housingSpace(DAVE, DAVE_LEVEL)! / pokeySpace);
    settle(e, ready, 0);
    expect(e.housed.C12).toBe(1);
  });

  test("refuses invalid, unfunded, and overfull batches without charging", () => {
    const e = createEconomy(START);
    expect(() => hatch(e, "constructor", 1, START, 0)).toThrow("Choose a monster");
    expect(() => hatch(e, DAVE, 1.5, START, 0)).toThrow("Choose between");
    expect(() => hatch(e, DAVE, 100, START, 0)).toThrow("more Goo");
    expect(() => hatch(e, "C1", 400, START, 0)).toThrow("queue is full");
    expect(e.resources.r4).toBe(23_050_000);
    expect(armyView(e, 0).queue).toEqual([]);
  });

  test("partial orders stop at available Goo and clearing never exceeds the event storage cap", () => {
    const e = createEconomy(START);
    const cap = e.resources.r4;
    e.resources.r4 = DAVE_COST * 6;
    const partial = hatch(e, DAVE, 7, START, 0, [], undefined, true);
    expect(partial).toMatchObject({ added: 6, requested: 7, cost: { r4: DAVE_COST * 6 }, stoppedBy: "goo" });
    expect(e.resources.r4).toBe(0);
    e.resources.r4 = cap - 1;
    expect(clearHatching(e, 0)).toMatchObject({ removed: { C12: 1 }, refund: { r4: 1 } });
    expect(e.resources.r4).toBe(cap);
    expect(e.points).toBe(0);
    expect(armyView(e, 0).queue).toHaveLength(5);
  });

  test("event presets preserve order and stop at the first stack that cannot be bought", () => {
    const e = createEconomy(START);
    e.resources.r4 = DAVE_COST * 2;
    const pokeyCost = hatchCost("C1", maxTrainingLevel("C1"))!;
    expect(() => saveHatchPreset(e, 0, [[DAVE, 301]])).toThrow("at most");
    saveHatchPreset(e, 0, [[DAVE, 1], ["C1", 3], [DAVE, 1]]);
    expect(sendHatchPreset(e, 0)).toMatchObject({ added: 4, requested: 5, stoppedBy: "goo" });
    expect(armyView(e, 0).queue.map(row => row.id)).toEqual([DAVE, "C1", "C1", "C1"]);
    expect(e.resources.r4).toBe(DAVE_COST - pokeyCost * 3);
  });

  test("collects actual production at 5× and distinguishes built kits from bare outposts", () => {
    const e = createEconomy(START);
    e.resources = { r1: 0, r2: 0, r3: 0, r4: 0 };
    const { buildingdata } = kitBuildings(starterKit(1)!, "shiny", {});
    settle(e, START + 10, 1, [1], { main: {}, outposts: [{ buildingdata, height: 125 }] });
    // Six maxed main harvesters and two level-eight Regular harvesters.
    expect(e.resources.r1).toBe((6 * 56 + 2 * 37) * 5);
    expect(armyView(e, 1, [1]).capacity).toBeGreaterThan(armyView(e, 1, [0]).capacity);
    expect(armyView(e, 1, [0]).capacity).toBe(armyView(e, 0).capacity);
    const firstPoints = e.points;
    const bareOutpost = { main: {}, outposts: [{ buildingdata: {}, height: 125 }] };
    settle(e, START + 19, 1, [0], bareOutpost);
    expect(e.points).toBe(firstPoints);
    settle(e, START + 20, 1, [0], bareOutpost);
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
    settle(e, START + 29, 0, [], sources);
    expect(e.resources).toEqual(empty());
    settle(e, START + 30, 0, [], sources);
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
    settle(whole!, firstPayout, 0, [], { main, outposts: [] });
    const before = structuredClone(main);
    settle(split!, firstPayout - 1, 0, [], { main: before, outposts: [] });
    expect(split!.resources.r1).toBe(0);
    catchUpRepairs(before, from, firstPayout - 1);
    settle(split!, firstPayout, 0, [], { main: before, outposts: [] });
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
    settle(e, START + 10, 1, [1], sources);
    expect(e.resources).toEqual({ ...empty(), r1: 57 * 5, r2: 46 * 5 });
    post.buildingdata[2].rE = 1;
    settle(e, START + 20, 1, [1], sources);
    expect(e.resources).toEqual({ ...empty(), r1: (57 + 2 * 57) * 5, r2: 2 * 46 * 5 });
  });

  test("reports whether the home Control Center can dispatch the next batch", () => {
    const e = createEconomy(START);
    const main = { buildingdata: { 1: building(1, 16, 3) }, buildinghealthdata: { 1: 10 } };
    expect(armyView(e, 0, [], { main, outposts: [] }).hccWorking).toBe(false);
    main.buildinghealthdata[1] = 11;
    expect(armyView(e, 0, [], { main, outposts: [] }).hccWorking).toBe(true);
  });

  test("a disabled hatchery pauses its paid queue until the repair restores half health", () => {
    const e = createEconomy(START);
    const main = {
      buildingdata: { 3: building(3, 13, 3), 7: building(7, 15, 6) },
      buildinghealthdata: { 3: 0 },
    };
    const sources = { main, outposts: [] };
    hatch(e, DAVE, 1, START, 0, [], { ...sources, main: { buildingdata: main.buildingdata } });
    settle(e, START + DAVE_SECONDS, 0, [], sources);
    expect(e.housed).toEqual({});
    expect(armyView(e, 0, [], sources).queue).toEqual([{ id: DAVE, count: 1, readyAt: 0 }]);
    expect(armyView(e, 0, [], sources).hatcheries?.[0]).toEqual({ id: 3, working: false, occupied: true });

    main.buildingdata[3].rE = 1;
    const max = maxHp(13, 3);
    const ready = Math.ceil((max / 2) / repairRate(13, 3, max));
    const finishedAt = START + DAVE_SECONDS * 2 + ready;
    settle(e, finishedAt, 0, [], sources);
    expect(e.housed).toEqual({ C12: 1 });
  });

  test("pooled housing uses standing buildings and releases a stalled hatch when an outpost repairs", () => {
    const e = createEconomy(START);
    const post = {
      buildingdata: { 2: building(2, 15, 2) },
      buildinghealthdata: { 2: 0 },
      height: 125,
    };
    const sources = { main: { buildingdata: { 1: building(1, 13, 3) } }, outposts: [post] };
    hatch(e, DAVE, 1, START, 1, [1], sources);
    const stalledAt = START + DAVE_SECONDS;
    settle(e, stalledAt, 1, [1], sources);
    expect(e.housed).toEqual({});
    expect(armyView(e, 1, [1], sources).capacity).toBe(0);

    post.buildingdata[2].rE = 1;
    const max = maxHp(15, 2, "outpost");
    const now = stalledAt + Math.ceil(11 / repairRate(15, 2, max, "outpost"));
    settle(e, now, 1, [1], sources);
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
    expect(armyView(e, 0).champions.filter(({ active }) => active).map(({ t }) => t)).toEqual([2, KRALLEN_TYPE]);
    settle(e, START + 3_600, 0);
    const view = armyView(e, 0);
    expect(view.champions.find(({ t }) => t === 1)?.hp).toBe(0);
    expect(view.champions.find(({ t }) => t === KRALLEN_TYPE)?.hp)
      .toBe(view.champions.find(({ t }) => t === KRALLEN_TYPE)?.maxHp);
  });
});
