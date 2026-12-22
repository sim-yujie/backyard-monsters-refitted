import { describe, expect, test } from "bun:test";
import { costOf, fortifyStepsOf } from "../../game-data/buildingCosts.js";
import { RESOURCE_KEYS, stepAmounts } from "../base/economy/resourceBudget.js";
import { outpostPoints } from "../maproom/v2/outpostPoints.js";
import { construct, drawWalls, type ConstructionAction } from "./construction.js";
import { HOME, newWorld, STARTER, type Site } from "./world.js";

const NOW = 1_800_000_000;
const CANNON = 20;
const CANNON_STEPS = costOf(CANNON, "outpost")!.costs;

const fixture = () => {
  const world = newWorld(NOW);
  const site: Site = {
    ...world.sites[STARTER]!,
    owner: 0,
    kind: "outpost",
    kit: 0,
    buildings: { "1": { id: 1, t: 112, l: 1, X: -65, Y: -65, x: -65, y: -65 } },
  };
  world.sites[site.id] = site;
  const economy = world.seats[0]!.economy;
  const run = (action: Omit<Extract<ConstructionAction, { kind: "build" }>, "cell"> |
    Omit<Exclude<ConstructionAction, { kind: "build" }>, "cell">) =>
    construct(world, 0, site, { ...action, cell: site.id });
  return { world, site, economy, run };
};

describe("Dominion outpost construction", () => {
  test("builds, upgrades and fortifies immediately at MR2 resource prices", () => {
    const { site, economy, run } = fixture();
    const before = { ...economy.resources };
    const fortify = fortifyStepsOf(CANNON, "outpost")[0]!;
    const score = outpostPoints(site.buildings);

    expect(run({ kind: "build", type: CANNON, x: 100, y: 100 })).toBe("Cannon Tower built.");
    expect(site.buildings?.["2"]).toMatchObject({ id: 2, t: CANNON, l: 1, X: 100, Y: 100, x: 100, y: 100 });
    expect(run({ kind: "upgrade", id: 2 })).toBe("Cannon Tower upgraded to level 2.");
    expect(run({ kind: "fortify", id: 2 })).toBe("Cannon Tower fortified to level 1.");

    const tower = site.buildings?.["2"];
    expect(tower).toMatchObject({ l: 2, fort: 1 });
    for (const timer of ["cB", "cU", "cF", "cL"]) expect(tower).not.toHaveProperty(timer);
    const costs = [CANNON_STEPS[0]!, CANNON_STEPS[1]!, fortify].map(stepAmounts);
    for (const key of RESOURCE_KEYS) {
      expect(economy.resources[key]).toBe(before[key] - costs.reduce((total, step) => total + step[key], 0));
    }
    expect(outpostPoints(site.buildings)).toBeGreaterThan(score);
    expect(economy.points).toBe(0);
  });

  test("uses normal placement, prerequisite and quantity checks and leaves refusals untouched", () => {
    const { world, run } = fixture();
    const initial = structuredClone(world);
    expect(() => run({ kind: "build", type: CANNON, x: 100.5, y: 100 })).toThrow("five-unit yard grid");
    expect(() => run({ kind: "build", type: CANNON, x: 500, y: 390 })).toThrow("outside your yard");
    expect(() => run({ kind: "build", type: CANNON, x: -65, y: -65 })).toThrow("already built there");
    expect(() => run({ kind: "build", type: 22, x: 100, y: 100 })).toThrow("needs other buildings");
    expect(() => run({ kind: "build", type: 10, x: 100, y: 100 })).toThrow("cannot be built here");
    expect(world).toEqual(initial);
    run({ kind: "build", type: 15, x: 100, y: 100 });
    const withHousing = structuredClone(world);
    expect(() => run({ kind: "build", type: 15, x: 210, y: 100 })).toThrow();
    expect(world).toEqual(withHousing);
  });

  test("draws a line of Blocks as one order, skipping taken spots and stopping when resources run out", () => {
    const { world, site, economy } = fixture();
    const step = stepAmounts(costOf(17, "outpost")!.costs[0]!);
    const paid = RESOURCE_KEYS.find(key => step[key] > 0)!;
    const draw = (cells: { x: number; y: number }[], type = 17) => drawWalls(world, 0, site, { cell: site.id, type, cells });
    const before = { ...economy.resources };
    const row = Array.from({ length: 5 }, (_, i) => ({ x: 200 + 20 * i, y: 100 }));
    expect(draw(row)).toBe("Built 5.");
    expect(Object.values(site.buildings!).filter(b => b.t === 17)).toHaveLength(5);
    expect(site.buildings!["2"]).toMatchObject({ id: 2, t: 17, l: 1, X: 200, Y: 100, x: 200, y: 100 });
    expect(economy.resources[paid]).toBe(before[paid] - 5 * step[paid]);

    expect(draw([{ x: 180, y: 100 }, row[0]!])).toBe("Built 1. 1 left out: the spot is taken or outside the yard.");

    economy.resources[paid] = 2 * step[paid];
    expect(draw(Array.from({ length: 4 }, (_, i) => ({ x: 200 + 20 * i, y: 200 })))).toBe("Built 2. 2 left out: you need more resources.");
    expect(economy.resources[paid]).toBe(0);

    const settled = structuredClone(world);
    expect(() => draw([{ x: 300, y: 200 }])).toThrow("enough resources");
    expect(() => draw([{ x: 1.5, y: 200 }])).toThrow("five-unit yard grid");
    expect(() => draw([{ x: 300, y: 200 }], CANNON)).toThrow("Only walls");
    site.owner = 1;
    expect(() => draw(row)).toThrow("Choose your own outpost");
    site.owner = 0;
    expect(world).toEqual(settled);
  });

  test("refuses an unaffordable improvement and a damaged tower without charging", () => {
    const { site, economy, run } = fixture();
    run({ kind: "build", type: CANNON, x: 100, y: 100 });
    economy.resources.r1 = 0;
    const before = structuredClone(economy.resources);
    expect(() => run({ kind: "upgrade", id: 2 })).toThrow("enough resources");
    expect(economy.resources).toEqual(before);
    expect(site.buildings?.["2"]?.l).toBe(1);

    site.health["2"] = 1;
    expect(() => run({ kind: "upgrade", id: 2 })).toThrow("Repair");
    expect(() => run({ kind: "fortify", id: 2 })).toThrow("Repair");
    expect(economy.resources).toEqual(before);
    expect(site.buildings?.["2"]?.fort).toBeUndefined();
    expect(site.health["2"]).toBe(1);
  });

  test("keeps main yards, other players' yards and live takeover grants outside construction", () => {
    const { world, site, run } = fixture();
    const action = { kind: "build", cell: HOME, type: CANNON, x: 100, y: 100 } as const;
    expect(() => construct(world, 0, world.sites[HOME]!, action)).toThrow("Choose your own outpost");
    site.owner = 1;
    expect(() => run(action)).toThrow("Choose your own outpost");
    site.owner = 0;
    site.grant = 1;
    site.damage = 95;
    site.lastHit = NOW - 1;
    const before = structuredClone(world);
    expect(() => run(action)).toThrow("open for takeover");
    expect(world).toEqual(before);
  });
});
