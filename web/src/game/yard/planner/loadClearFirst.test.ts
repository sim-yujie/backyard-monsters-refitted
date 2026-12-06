import { describe, expect, it } from "vitest";
import { LAYOUT_VERSION, type BaseLoadResponse, type Layout, type LayoutNode } from "@/api/types";
import fixture from "../../../../test/fixtures/baseload-sandbox-yard.json";
import { TROJAN_HORSE_TYPE } from "@/game/trojan/trojanHorse";
import { readYard } from "../yardModel";
import { MissReason, payloadFor, planLoad, type LoadResult } from "./layout";
import { Plan } from "./plan";
import { Occupancy } from "./placement";

/**
 * Loading a layout over a yard that changed since it was saved ("Clear
 * first", owner 6 Dec 2026, desk card planner-overlap).
 *
 * The saved layout loads exactly. A building it does not name that stands on
 * one of its spots goes into the drawer. A saved building whose spot is off
 * the plot or taken by something that cannot move stays where it stands if
 * those cells are free, else it goes into the drawer too. Never two buildings
 * on one spot.
 *
 * The small yard is expansion 0 (a 1000 x 800 plot, half sizes 500 x 400),
 * with Cannon Towers (type 20) spaced well apart.
 */

const yardOf = (buildings: Record<number, { t: number; X: number; Y: number }>): Plan =>
  Plan.fromYard(
    readYard({
      error: 0,
      currenttime: 1,
      savetime: 1,
      storedata: {},
      resources: { r1: 1e9, r2: 1e9, r3: 1e9, r4: 1e9 },
      buildinghealthdata: {},
      buildingdata: Object.fromEntries(
        Object.entries(buildings).map(([id, b]) => [id, { id: Number(id), l: 1, ...b }]),
      ),
    } as unknown as BaseLoadResponse),
  );

const layoutOf = (nodes: LayoutNode[], expansion = 0): Layout => ({
  slot: 1,
  name: "Saved",
  version: LAYOUT_VERSION,
  expansion,
  updatedAt: 1_700_000_000,
  nodes,
});

/** Lifts, then moves, then places: what `PlannerSession.load` does. */
const apply = (plan: Plan, result: LoadResult): void => {
  plan.setStored(result.lifts, false);
  plan.move(result.entries, false);
  plan.setStored(result.places, false);
};

/** How many buildings on the plot share a cell with one stamped before them. */
const overlaps = (plan: Plan): number => {
  const grid = new Occupancy();
  let count = 0;
  for (const node of plan.all()) if (grid.stamp(node) !== null) count++;
  return count;
};

const spot = (plan: Plan, id: number) => {
  const node = plan.get(id)!;
  return node.stored ? "stored" : { x: node.x, y: node.y };
};

describe("loading a layout over buildings built since (Clear first)", () => {
  it("loads the layout exactly and puts the new building on a saved spot in the drawer", () => {
    // Saved: tower 1 at (0, 0). Since then it moved to (200, 0) and tower 9 was built at (0, 0).
    const plan = yardOf({ 1: { t: 20, X: 200, Y: 0 }, 9: { t: 20, X: 0, Y: 0 } });
    const result = planLoad(plan, layoutOf([{ id: 1, t: 20, x: 0, y: 0 }]));

    expect(result.didNotFit).toEqual([]);
    expect(result.cleared).toEqual([{ id: 9, type: 20, reason: MissReason.NEW, stored: true }]);
    apply(plan, result);
    expect(spot(plan, 1)).toEqual({ x: 0, y: 0 });
    expect(spot(plan, 9)).toBe("stored");
    expect(overlaps(plan)).toBe(0);
  });

  it("leaves a new building that is not on a saved spot where it stands", () => {
    const plan = yardOf({ 1: { t: 20, X: 200, Y: 0 }, 9: { t: 20, X: -300, Y: 200 } });
    const result = planLoad(plan, layoutOf([{ id: 1, t: 20, x: 0, y: 0 }]));

    expect(result.cleared).toEqual([]);
    apply(plan, result);
    expect(spot(plan, 9)).toEqual({ x: -300, y: 200 });
  });

  it("follows a chain: each saved building takes its spot and the new one goes to the drawer", () => {
    // Saved: 1 at A, 2 at B, 3 at C. Now: 1 at B, 2 at C, 3 at D, new 9 at A.
    const A = { x: -300, y: 0 };
    const B = { x: -100, y: 0 };
    const C = { x: 100, y: 0 };
    const D = { x: 300, y: 0 };
    const plan = yardOf({
      1: { t: 20, X: B.x, Y: B.y },
      2: { t: 20, X: C.x, Y: C.y },
      3: { t: 20, X: D.x, Y: D.y },
      9: { t: 20, X: A.x, Y: A.y },
    });
    const result = planLoad(
      plan,
      layoutOf([
        { id: 1, t: 20, ...A },
        { id: 2, t: 20, ...B },
        { id: 3, t: 20, ...C },
      ]),
    );

    expect(result.didNotFit).toEqual([]);
    expect(result.cleared.map((miss) => miss.id)).toEqual([9]);
    apply(plan, result);
    expect([spot(plan, 1), spot(plan, 2), spot(plan, 3), spot(plan, 9)]).toEqual([A, B, C, "stored"]);
    expect(overlaps(plan)).toBe(0);
  });

  it("puts every new building on saved spots in the drawer, however many", () => {
    const plan = yardOf({
      1: { t: 20, X: 300, Y: 200 },
      9: { t: 20, X: 0, Y: 0 },
      10: { t: 20, X: 10, Y: 10 },
      11: { t: 20, X: -200, Y: -200 },
    });
    // 9 and 10 already overlap in this yard: the load must not keep that either.
    const result = planLoad(plan, layoutOf([{ id: 1, t: 20, x: 0, y: 0 }]));
    apply(plan, result);
    expect(spot(plan, 1)).toEqual({ x: 0, y: 0 });
    expect(spot(plan, 9)).toBe("stored");
    expect(spot(plan, 10)).toBe("stored");
    expect(spot(plan, 11)).toEqual({ x: -200, y: -200 });
    expect(overlaps(plan)).toBe(0);
  });
});

describe("a saved building that cannot go to its saved spot (two-pass fallback)", () => {
  it("off the plot: stays where it stands when that is free", () => {
    const plan = yardOf({ 1: { t: 20, X: 0, Y: 0 } });
    const result = planLoad(plan, layoutOf([{ id: 1, t: 20, x: 2000, y: 0 }]));

    expect(result.didNotFit).toEqual([{ id: 1, type: 20, reason: MissReason.BOUNDS, stored: false }]);
    apply(plan, result);
    expect(spot(plan, 1)).toEqual({ x: 0, y: 0 });
  });

  it("off the plot: goes to the drawer when another saved building took its cells", () => {
    // 2 is saved where 1 stands now; 1 is saved off the plot.
    const plan = yardOf({ 1: { t: 20, X: 0, Y: 0 }, 2: { t: 20, X: 300, Y: 0 } });
    const result = planLoad(
      plan,
      layoutOf([
        { id: 1, t: 20, x: 2000, y: 0 },
        { id: 2, t: 20, x: 0, y: 0 },
      ]),
    );

    expect(result.didNotFit).toEqual([{ id: 1, type: 20, reason: MissReason.BOUNDS, stored: true }]);
    apply(plan, result);
    expect(spot(plan, 1)).toBe("stored");
    expect(spot(plan, 2)).toEqual({ x: 0, y: 0 });
    expect(overlaps(plan)).toBe(0);
  });

  it("on the Trojan Horse: stays where it stands, or goes to the drawer if that is taken", () => {
    const plan = yardOf({
      1: { t: 20, X: 0, Y: 0 },
      2: { t: 20, X: 300, Y: 0 },
      5: { t: TROJAN_HORSE_TYPE, X: -300, Y: -200 },
    });
    const horse = plan.get(5)!;
    expect(horse.fixed).toBe(true);
    // 1 wants the horse's spot; 2 wants 1's spot.
    const result = planLoad(
      plan,
      layoutOf([
        { id: 1, t: 20, x: horse.x, y: horse.y },
        { id: 2, t: 20, x: 0, y: 0 },
      ]),
    );
    expect(result.didNotFit).toEqual([{ id: 1, type: 20, reason: MissReason.BLOCKED, stored: true }]);
    apply(plan, result);
    expect(spot(plan, 5)).toEqual({ x: horse.x, y: horse.y });
    expect(spot(plan, 2)).toEqual({ x: 0, y: 0 });
    expect(overlaps(plan)).toBe(0);
  });

  it("gives a building named twice its first spot", () => {
    const plan = yardOf({ 1: { t: 20, X: 300, Y: 0 } });
    const result = planLoad(
      plan,
      layoutOf([
        { id: 1, t: 20, x: 0, y: 0 },
        { id: 1, t: 20, x: -200, y: 0 },
      ]),
    );
    apply(plan, result);
    expect(spot(plan, 1)).toEqual({ x: 0, y: 0 });
    expect(overlaps(plan)).toBe(0);
  });
});

describe("never two buildings on one spot after a load", () => {
  /** A small seeded generator, so a failure can be replayed. */
  const random = (seed: number) => () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed / 2_147_483_648;
  };

  it("holds for scrambled layouts of the full 575-building sandbox yard", () => {
    const yard = readYard(fixture as unknown as BaseLoadResponse);
    const saved = payloadFor(Plan.fromYard(yard)).nodes;

    for (let round = 0; round < 25; round++) {
      const next = random(round + 1);
      // Keep a random share of the buildings, shift some and drop the rest, so
      // the yard has buildings the layout never saw and saved spots that clash.
      const nodes = saved
        .filter(() => next() < 0.7)
        .map((node) =>
          next() < 0.4
            ? { ...node, x: node.x + Math.round((next() - 0.5) * 400), y: node.y + Math.round((next() - 0.5) * 400) }
            : node,
        );
      const plan = Plan.fromYard(yard);
      const result = planLoad(plan, layoutOf(nodes, yard.expansionLevel));
      apply(plan, result);
      expect(overlaps(plan)).toBe(0);
    }
  });
});
