import { describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse, Layout, YardResponse } from "@/api/types";
import type { YardApi } from "@/api/yard";
import { armTrapsAction, type ArmTrapsReport } from "@/api/yardTraps";
import { buildEngineYard } from "@/game/combat/rules/yard";
import { slotSave } from "./planner/compare";
import { Plan } from "./planner/plan";
import { BuildingCondition, readYard } from "./yardModel";
import { YardStore } from "./YardStore";
import { armOffer } from "./usedTraps";

const T0 = 2_000_000;
const USED = [
  { t: 24, X: 200, Y: 0, at: 1, id: 5 },
  { t: 117, X: 300, Y: 0, at: 2, id: 6 },
];
const save = (extra: Partial<BaseLoadResponse> = {}): BaseLoadResponse =>
  ({
    error: 0,
    currenttime: T0,
    savetime: T0,
    type: "main",
    resources: { r1: 1_000_000, r2: 1_000_000, r3: 1_000_000, r4: 1_000_000 },
    buildingdata: { "1": { id: 1, t: 14, X: 0, Y: 0, l: 5 }, "2": { id: 2, t: 24, X: 100, Y: 0 } },
    buildinghealthdata: { "5": 0, "6": 0 },
    firedtraps: USED,
    ...extra,
  }) as unknown as BaseLoadResponse;

const storeOf = (extra: Partial<BaseLoadResponse> = {}) =>
  new YardStore({
    save: save(extra),
    api: { state: vi.fn() } as unknown as YardApi,
    clock: () => T0,
    timers: { set: () => 0, clear: () => undefined },
  });

describe("reading used traps", () => {
  it("only the player's own yard has them, sprung and marked, with no health", () => {
    const yard = readYard(save(), { usedTraps: true });
    const booby = yard.buildings.find((one) => one.id === 5)!;
    expect(booby).toMatchObject({ used: true, type: 24, x: 200, hp: null, condition: BuildingCondition.DESTROYED });
    expect(yard.buildings.find((one) => one.id === 2)!.used).toBeUndefined();
  });

  it("no battle, test, replay or visit reads them: not by default, not for a foreign yard, not in the engine", () => {
    expect(readYard(save()).buildings.map((one) => one.id).sort()).toEqual([1, 2]);
    expect(readYard(save(), { foreign: true, usedTraps: true }).buildings.map((one) => one.id).sort()).toEqual([1, 2]);
    const { buildingdata, buildinghealthdata } = save();
    const engine = buildEngineYard({
      buildingdata: Object.values(buildingdata!) as never,
      buildinghealthdata: buildinghealthdata as never,
    });
    expect(engine.buildings.map((one) => one.id).sort()).toEqual([1, 2]);
  });

  it("the planner holds them as buildings, and a saved slot puts them at its spot, still used", () => {
    expect(Plan.fromYard(storeOf().yard).get(5)).toMatchObject({ type: 24, x: 200 });
    const slot = { nodes: [{ id: 1, t: 14, x: 0, y: 0 }, { id: 5, t: 24, x: 400, y: 0 }] } as unknown as Layout;
    const yard = readYard(slotSave(save(), slot), { usedTraps: true });
    expect(yard.buildings.map((one) => [one.id, one.x, one.used]).sort()).toEqual([
      [1, 0, undefined],
      [5, 400, true],
    ]);
  });
});

describe("the arming offer", () => {
  it("adds up every used trap's build price", () => {
    expect(armOffer(storeOf())).toEqual({ ids: [5, 6], cost: { r1: 51_000, r2: 51_000, r3: 51_000, r4: 0 }, short: false });
    expect(armOffer(storeOf(), [5])!.cost.r1).toBe(1_000);
  });

  it("is null with none used, and short when one resource is", () => {
    expect(armOffer(storeOf({ firedtraps: [] }))).toBeNull();
    expect(armOffer(storeOf({ resources: { r1: 51_000, r2: 51_000, r3: 50_999, r4: 0 } as never }))!.short).toBe(true);
  });
});

describe("arming", () => {
  it("a second tap sends nothing: the first answer already shows the trap armed", async () => {
    const store = storeOf();
    const answer = {
      error: 0,
      savetime: T0,
      currenttime: T0,
      completed: [],
      report: { armed: [5], cost: { r1: 0, r2: 0, r3: 0, r4: 0 }, points: 0 },
      buildingdata: { ...save().buildingdata, "5": { id: 5, t: 24, X: 200, Y: 0 } },
      firedtraps: [USED[1]],
    } as unknown as YardResponse<ArmTrapsReport>;
    const send = vi.fn(() => Promise.resolve(answer));
    const [first, second] = await Promise.all([armTrapsAction(store, [5], send), armTrapsAction(store, [5], send)]);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    expect(store.building(5)!.used).toBeUndefined();
    expect(store.building(6)!.used).toBe(true);
  });
});
