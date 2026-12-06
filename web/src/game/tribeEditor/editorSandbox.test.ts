import { afterEach, describe, expect, it } from "vitest";
import type { BaseLoadResponse, BuildingData, YardResponse } from "@/api/types";
import { PlacementGrid } from "@/game/yard/BuildPlacement";
import { buildOffer, type BuildContext } from "@/game/yard/buildCatalogue";
import { maxLevel } from "@/game/yard/buildingCosts";
import { plotSizeOf } from "@/game/yard/planner/placement";
import { lineBudgetOf } from "@/game/yard/wallLine";
import { wildYardSize, yardSize } from "@/game/yard/YardGrid";
import { readYard } from "@/game/yard/yardModel";
import { tileLine } from "@/ui/yard/BuildMenu";
import { upgradeOffer, type PanelContext } from "@/ui/yard/buildingActions";
import { endTribeEdit, startTribeEdit } from "./tribeEditSession";
import { TribeYardSim } from "./tribeYardSim";

/**
 * The tribe yard editor as a free sandbox (owner, 6 Dec 2026): no count limit
 * on towers, harvesters, silos or anything else, wall lines of any length,
 * upgrades free and at once whatever the Town Hall, and the largest plot.
 * Every check is made twice: in the editor, and in the normal game, which must
 * still hold the player to the Town Hall's limits.
 */

const TOWN_HALL = 14;
const SNAPPER = 1;
const SILO = 6;
const BLOCK = 17;
const CANNON = 20;
const SNIPER = 21;

const building = (id: number, t: number, l: number, x = 0, y = 0): BuildingData => ({ id, t, l, X: x, Y: y });

/** A Town Hall 2 yard with 30 Cannons, 8 Snappers and 6 Silos: far past what a hall 2 allows. */
const crowdedSave = (extra: Partial<BaseLoadResponse> = {}): BaseLoadResponse => {
  const buildings: BuildingData[] = [building(1, TOWN_HALL, 2, -65, -65)];
  let id = 2;
  for (let i = 0; i < 30; i++) buildings.push(building(id++, CANNON, 1, -400 + (i % 10) * 80, 200 + Math.floor(i / 10) * 80));
  for (let i = 0; i < 8; i++) buildings.push(building(id++, SNAPPER, 1, -400 + i * 80, -300));
  for (let i = 0; i < 6; i++) buildings.push(building(id++, SILO, 1, -400 + i * 80, -200));
  return {
    error: 0,
    currenttime: 1_000,
    savetime: 1_000,
    resources: { r1: 1e9, r2: 1e9, r3: 1e9, r4: 1e9 },
    credits: 1_000,
    buildingdata: Object.fromEntries(buildings.map((one) => [String(one.id), one])),
    buildinghealthdata: {},
    storedata: {},
    ...extra,
  } as unknown as BaseLoadResponse;
};

const contextOf = (save: BaseLoadResponse, wild = false): BuildContext & PanelContext => {
  const yard = readYard(save, wild ? { wild } : {});
  return {
    yard,
    save,
    resources: save.resources ?? {},
    credits: save.credits ?? 0,
    caps: { r1: 5e9, r2: 5e9, r3: 5e9, r4: 5e9 },
    workers: { total: 1, busy: 1 },
    now: () => 1_000,
  } as unknown as BuildContext & PanelContext;
};

const openEditor = (save: BaseLoadResponse) =>
  startTribeEdit({ error: 0, tribe: "kozu", name: "Kozu", level: 30, from: 29, saved: false, yard: save });

describe("the normal game keeps the Town Hall's limits", () => {
  it("refuses a 31st Cannon, a 9th Snapper and a 7th Silo at Town Hall 2", () => {
    const context = contextOf(crowdedSave());
    for (const type of [CANNON, SNAPPER, SILO]) {
      const offer = buildOffer(type, context)!;
      expect(offer.gate?.reason).toBe("limit");
      expect(Number.isFinite(offer.allowed)).toBe(true);
      expect(offer.status === "limit" || offer.status === "maxed").toBe(true);
    }
    // And a wall line has no room beyond the hall's Blocks.
    expect(lineBudgetOf(buildOffer(BLOCK, context), context.resources).room).toBeLessThan(1_000);
  });

  it("gates an upgrade past the hall and charges for it", () => {
    const context = contextOf(crowdedSave({ buildingdata: { "1": building(1, TOWN_HALL, 2), "2": building(2, SNIPER, 4, 200) } }));
    const offer = upgradeOffer(context.yard.buildings.find((one) => one.id === 2)!, context)!;
    expect(offer.gate?.reason).toBe("townHall");
    expect(offer.cost.r1).toBeGreaterThan(0);
  });

  it("places new buildings on the store's plot, not the wild one", () => {
    const yard = readYard(crowdedSave());
    expect(plotSizeOf(yard)).toEqual(yardSize(0));
    expect(new PlacementGrid(yard).check(CANNON, 600, 0).problem).toBe("outOfBounds");
  });
});

describe("the tribe yard editor is a free sandbox (owner, 6 Dec 2026)", () => {
  afterEach(() => endTribeEdit());

  it("has no count limit on towers, harvesters or silos", () => {
    const save = crowdedSave();
    const context = contextOf(save, true);
    openEditor(save);
    for (const type of [CANNON, SNAPPER, SILO, SNIPER]) {
      const offer = buildOffer(type, context)!;
      expect(offer).toMatchObject({ gate: null, status: "ready", seconds: 0, cost: { r1: 0, r2: 0, r3: 0, r4: 0 } });
      expect(offer.allowed).toBe(Number.POSITIVE_INFINITY);
      expect(tileLine(offer)).toMatch(/^\d+ built$/);
    }
    expect(tileLine(buildOffer(CANNON, context)!)).toBe("30 built");
  });

  it("draws a wall line of any length, and the sim builds every Block of it at once", async () => {
    const save = crowdedSave();
    const context = contextOf(save, true);
    const edit = openEditor(save);
    const budget = lineBudgetOf(buildOffer(BLOCK, context), context.resources);
    expect(budget.room).toBe(Number.POSITIVE_INFINITY);
    const cells = Array.from({ length: 120 }, (_, i) => [-600 + i * 10, 600]);
    const answer = (await edit.sim.handle("POST", "/api/:apiVersion/bm/yard/build/walls", {
      type: BLOCK,
      cells: JSON.stringify(cells),
    })) as YardResponse<{ built: unknown[]; refused: unknown[] }>;
    expect(answer.report.built).toHaveLength(120);
    expect(answer.report.refused).toEqual([]);
    expect(Object.values(edit.sim.buildings()).filter((one) => one.t === BLOCK)).toHaveLength(120);
  });

  it("upgrades free and at once past the Town Hall, workers busy", async () => {
    const save = crowdedSave({ buildingdata: { "1": building(1, TOWN_HALL, 2), "2": building(2, SNIPER, 4, 200) } });
    const context = contextOf(save, true);
    const edit = openEditor(save);
    const offer = upgradeOffer(context.yard.buildings.find((one) => one.id === 2)!, context)!;
    expect(offer).toMatchObject({ from: 4, to: 5, gate: null, instantGate: null, seconds: 0, cost: { r1: 0, r2: 0, r3: 0, r4: 0 } });
    await edit.sim.handle("POST", "/api/:apiVersion/bm/yard/upgrade", { id: 2 });
    expect(edit.sim.building(2)?.l).toBe(5);
    // Or straight to the top.
    expect(edit.sim.setLevel(2, 99)).toBe(maxLevel(SNIPER));
  });

  it("stands a camp on the largest plot, and places on all of it", () => {
    // The server opens a camp with every More Yardage step (`campPlot.ts`).
    const save = crowdedSave({ storedata: { ENL: { q: 6 } } });
    const yard = readYard(save, { wild: true });
    expect(plotSizeOf(yard)).toEqual(wildYardSize(6));
    expect(wildYardSize(6)).toEqual([3200, 2580]);
    const grid = new PlacementGrid(yard);
    expect(grid.check(CANNON, 1500, 1200).problem).toBeNull();
    expect(grid.check(CANNON, 1600, 0).problem).toBe("outOfBounds");
  });

  it("draws the plot edge on the editor's yard only", () => {
    const save = crowdedSave({ storedata: { ENL: { q: 6 } } });
    expect(readYard(save, { wild: true, plotEdge: true })).toMatchObject({ foreign: true, plotEdge: true });
    expect(readYard(save, { foreign: true, wild: true })).not.toHaveProperty("plotEdge");
    expect(readYard({ ...save, type: "tribe" } as BaseLoadResponse)).not.toHaveProperty("plotEdge");
  });

  it("stands an Inferno yard on the largest Inferno plot", () => {
    const save = { ...crowdedSave(), type: "inferno", storedata: { ENL: { q: 5 } } } as unknown as BaseLoadResponse;
    expect(new TribeYardSim(save).kind).toBe("inferno");
    expect(plotSizeOf(readYard(save, { wild: true }))).toEqual(wildYardSize(5));
    // Fought as a Moloch yard: its save says `iwm`, so only ENL counts, and the plot is the same.
    const fought = { ...save, type: "iwm" } as unknown as BaseLoadResponse;
    expect(plotSizeOf(readYard(fought, { foreign: true, wild: true }))).toEqual(wildYardSize(5));
  });
});
