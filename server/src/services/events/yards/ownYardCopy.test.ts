import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { COSTS } from "../../../game-data/buildingCosts.js";
import { FOOTPRINTS, footprintOf } from "../../../game-data/buildingFootprints.js";
import { EVENT_COPY_YARDS } from "../../../game-data/tribes/events/index.js";
import { defenderForcesOf, ROOT_TOWER_TYPE, replayAttack, rootTowerLevelFor } from "../../../game-rules/combat/index.js";
import { BUILDABLE_TYPES, INFERNO_YARD_BUILDABLE_TYPES, OUTPOST_BUILDABLE_TYPES } from "../../yard/build.js";
import { entryOf, maxHealthOf } from "../../yard/champion.js";
import { yardSize } from "../../yardplanner/layoutGeometry.js";
import { COPY_YARD_LOOT, SCRAMBLED, copyOfOwnYard } from "./ownYardCopy.js";

/** Brukkarg War's fifth yard, the player's own scrambled (owner, 23 Dec 2026, beta 13). */

type Building = Record<string, unknown> & { t: number; X: number; Y: number; l?: number; id?: number };
type Yard = Record<string, Building>;

const copy = (save: Record<string, unknown>) => copyOfOwnYard(EVENT_COPY_YARDS.brukwar!, save) as Record<string, unknown>;
const buildingsOf = (save: Record<string, unknown>): Yard => copy(save).buildingdata as Yard;
const rootsOf = (yard: Yard): Building[] => Object.values(yard).filter((one) => one.t === ROOT_TOWER_TYPE);
const yardOf = (list: Building[]): Yard => Object.fromEntries(list.map((one, id) => [String(id), { ...one, id }]));
const at = (t: number, l: number, X: number, Y: number, more: object = {}): Building => ({ t, l, X, Y, ...more });

const overlapsOf = (yard: Yard, of: Building[]): string[] => {
  const hits: string[] = [];
  for (const a of of) {
    for (const b of Object.values(yard)) {
      if (a === b) continue;
      const [p, q] = [footprintOf(a.t), footprintOf(b.t)];
      if (a.X < b.X + q.w && b.X < a.X + p.w && a.Y < b.Y + q.h && b.Y < a.Y + p.h) hits.push(`${a.id} on ${b.t}#${b.id}`);
    }
  }
  return hits;
};

const inPlot = (one: Building, expansion: number): boolean => {
  const [w, h] = yardSize(expansion);
  return one.X >= -w / 2 && one.Y >= -h / 2 && one.X + 70 <= w / 2 && one.Y + 70 <= h / 2;
};

const SANDBOX = JSON.parse(
  readFileSync(new URL("../../../../../web/test/fixtures/baseload-sandbox-yard.json", import.meta.url), "utf8")
) as Record<string, unknown> & { buildingdata: Yard };

describe("the scramble", () => {
  test("towers trade places and the harvesters turn one round, on their own spots", () => {
    const types = [25, 23, 115, 118, 20, 21, 4, 3, 2, 1, 129, 132, 22, 15, 17];
    const save = { buildingdata: yardOf([at(14, 6, -65, -65), ...types.map((t, i) => at(t, 2, -400 + (i % 5) * 160, i < 5 ? -300 : i < 10 ? 100 : 240))]) };
    const out = buildingsOf(save);
    const now = types.map((_, i) => out[String(i + 1)]!);
    expect(now.map((one) => one.t)).toEqual([23, 25, 118, 115, 21, 20, 3, 2, 1, 4, 129, 132, 22, 15, 17]);
    now.forEach((one, i) => {
      const was = save.buildingdata[String(i + 1)]!;
      expect([one.X, one.Y]).toEqual([was.X, was.Y]);
    });
    // Defensive towers, the bunker among them, a level up; harvesters, housing and walls as they were.
    expect(now.map((one) => one.l)).toEqual([3, 3, 3, 3, 3, 3, 2, 2, 2, 2, 3, 3, 3, 2, 2]);
    expect(out["0"]!.l).toBe(7);
  });

  test("every swap is between towers or harvesters of one size, and a full turn", () => {
    for (const [from, to] of Object.entries(SCRAMBLED)) {
      expect(footprintOf(Number(from))).toEqual(footprintOf(to));
      expect(COSTS[to]!.kind).toBe(COSTS[Number(from)]!.kind);
    }
    expect(Object.values(SCRAMBLED).sort()).toEqual(Object.keys(SCRAMBLED).map(Number).sort());
  });

  test("nothing goes past its type's last level, and a level-1 building may have no level stored", () => {
    const save = {
      buildingdata: yardOf([
        at(14, 10, -65, -65),
        ...[25, 23, 115, 118, 20, 21, 129, 132, 22, 136].map((t, i) => at(t, COSTS[t]!.costs.length, -400 + (i % 5) * 160, i < 5 ? -300 : 100)),
        { t: 20, X: 300, Y: 300 },
      ]),
    };
    const out = Object.values(buildingsOf(save));
    for (const one of out) if (one.t !== ROOT_TOWER_TYPE) expect(one.l).toBeLessThanOrEqual(COSTS[one.t]!.costs.length);
    expect(out.find((one) => one.t === 14)!.l).toBe(10);
    expect(out.filter((one) => one.t === 21).map((one) => one.l)).toEqual([10, 2]);
  });

  test("a building being built, upgraded, fortified or repaired stands whole and idle", () => {
    const save = {
      buildingdata: yardOf([
        at(14, 5, -65, -65, { cU: 9_000, cL: 10_000 }),
        { t: 20, X: 100, Y: 100, cB: 500, cL: 600 },
        at(25, 3, 200, 100, { cU: 50 }),
        at(23, 3, 300, 100, { cF: 50, fort: 1 }),
        at(21, 3, 300, 200, { hp: 12, rE: 1 }),
        { t: 15, X: -300, Y: 100, l: 0, cB: 40 },
        at(1, 4, -300, -300, { st: 9_000, rCP: 30, cP: 20 }),
      ]),
    };
    const out = buildingsOf(save);
    for (const one of Object.values(out)) {
      for (const field of ["cB", "cU", "cF", "cL", "cP", "hp", "rE", "rCP", "st"]) expect(one[field]).toBeUndefined();
    }
    expect(["0", "1", "2", "3", "4", "5", "6"].map((id) => [out[id]!.t, out[id]!.l])).toEqual([
      [14, 6], [21, 1], [23, 4], [25, 4], [20, 4], [15, 1], [4, 4],
    ]);
    expect(out["3"]!.fort).toBe(1);
  });
});

describe("what the copy does not take over", () => {
  test("a champion's wounds: hurt or beaten, it stands in the copy at full health", () => {
    const champion = [{ t: 1, l: 6, hp: 100, fb: 0, status: 0 }, { t: 3, l: 2, hp: 0, fb: 1, status: 0 }];
    const champs = copy({ buildingdata: yardOf([at(14, 6, -65, -65)]), champion }).champion as { t: number; hp: number }[];
    expect(champs.map((one) => one.hp)).toEqual(champion.map((one) => maxHealthOf(one as never, entryOf(one as never)!)));
    expect(champs.every((one) => one.hp > 10_000)).toBe(true);
    expect(champion[0]!.hp).toBe(100);
  });

  test("the Trojan Horse and the Christmas present", () => {
    const yard = buildingsOf({ buildingdata: yardOf([at(14, 6, -65, -65), at(27, 1, 300, 0), at(171, 1, -300, 0)]) });
    expect(Object.values(yard).some((one) => one.t === 27 || one.t === 171)).toBe(false);
  });
});

describe("its Root Towers", () => {
  test("four on free ground among the towers, at the copy's Town Hall, the same every time", () => {
    const before = JSON.stringify(SANDBOX.buildingdata);
    const yard = buildingsOf(SANDBOX);
    const roots = rootsOf(yard);
    expect(roots).toHaveLength(4);
    const hall = Object.values(yard).find((one) => one.t === 14)!.l!;
    for (const one of roots) {
      expect(one.l).toBe(rootTowerLevelFor(hall));
      expect(SANDBOX.buildingdata[String(one.id)]).toBeUndefined();
    }
    expect(overlapsOf(yard, roots)).toEqual([]);
    expect(buildingsOf(SANDBOX)).toEqual(yard);
    // The player's own yard is read, never written.
    expect(JSON.stringify(SANDBOX.buildingdata)).toBe(before);
  });

  test("apart from each other, a second round of them too", () => {
    const yard = buildingsOf({ buildingdata: yardOf([at(14, 6, -65, -65), at(21, 6, 200, 0), at(20, 6, -250, 0)]) });
    const roots = rootsOf(yard);
    expect(roots).toHaveLength(4);
    for (const a of roots) {
      for (const b of roots) if (a !== b) expect(Math.max(Math.abs(a.X - b.X), Math.abs(a.Y - b.Y))).toBeGreaterThanOrEqual(140);
    }
  });

  test("in a Town Hall 1 yard with one tower, or none, or nothing at all", () => {
    for (const list of [[at(14, 1, -65, -65), at(21, 1, 200, 0)], [at(14, 1, -65, -65)], []]) {
      const yard = buildingsOf({ buildingdata: yardOf(list) });
      const roots = rootsOf(yard);
      expect(roots).toHaveLength(4);
      for (const one of roots) {
        expect(one.l).toBe(1);
        expect(inPlot(one, 0)).toBe(true);
        // Near the tower or the Town Hall, not off in a corner.
        if (list.length > 0) expect(Math.hypot(one.X + 35, one.Y + 35)).toBeLessThan(400);
      }
      expect(overlapsOf(yard, roots)).toEqual([]);
    }
  });

  test("in a yard with no free ground: over decorations and traps first, then over walls, never over a building", () => {
    const fill = (type: number, side: number): Building[] => {
      const out: Building[] = [];
      for (let X = -500; X < 500; X += side) for (let Y = -400; Y < 400; Y += side) out.push(at(type, 1, X, Y));
      return out;
    };
    const hall = at(14, 4, -60, -60);
    const clear = (list: Building[]) =>
      list.filter((one) => {
        const { w, h } = footprintOf(one.t);
        return !(one.X < 70 && one.X + w > -60 && one.Y < 70 && one.Y + h > -60);
      });
    for (const type of [24, 28, 17]) {
      const save = { buildingdata: yardOf([hall, ...clear(fill(type, 20))]) };
      const yard = buildingsOf(save);
      expect(rootsOf(yard)).toHaveLength(4);
      expect(overlapsOf(yard, rootsOf(yard))).toEqual([]);
      expect(Object.values(yard).some((one) => one.t === 14)).toBe(true);
    }
    // Decorations go before walls do.
    const mixed = { buildingdata: yardOf([hall, ...clear(fill(17, 20)).map((one) => (one.X >= 300 ? { ...one, t: 28 } : one))]) };
    const walls = Object.values(mixed.buildingdata).filter((one) => one.t === 17).length;
    expect(Object.values(buildingsOf(mixed)).filter((one) => one.t === 17)).toHaveLength(walls);
    // Buildings wall to wall: none fits, and the copy is still made.
    const full = { buildingdata: yardOf([hall, ...clear(fill(20, 70))]) };
    expect(rootsOf(buildingsOf(full))).toEqual([]);
  });

  test("the copy fights, defenders and all, and gives its own loot", () => {
    const yard = copy(SANDBOX);
    const forces = defenderForcesOf({ buildingdata: yard.buildingdata, academy: yard.academy, champion: yard.champion } as never);
    const out = replayAttack({
      buildingdata: yard.buildingdata as never,
      resources: yard.resources as never,
      kind: "tribe",
      levels: { C5: 6 },
      playerLevel: 40,
      bunkers: forces.bunkers,
      defenderLevels: forces.defenderLevels,
      defenderChampions: forces.defenderChampions,
      brukkarg: { twinTesla: true, burningLaser: true, rootTraps: true, mist: 0.025 },
      log: { v: 1, seed: 7, events: [{ kind: "fling", t: 0, x: 700, y: 0, r: 100, monsters: { C5: 40 } }] },
    });
    expect(out.ticks).toBeGreaterThan(0);
    expect((yard.resources as Record<string, number>).r1).toBe(COPY_YARD_LOOT.r1);
  });
});

describe("a player never gets a Root Tower", () => {
  test("no build menu offers it, and it has no price: nothing can build, upgrade or plan one", () => {
    for (const menu of [BUILDABLE_TYPES, INFERNO_YARD_BUILDABLE_TYPES, OUTPOST_BUILDABLE_TYPES]) {
      expect(menu.has(ROOT_TOWER_TYPE)).toBe(false);
    }
    expect(COSTS[ROOT_TOWER_TYPE]).toBeUndefined();
    expect(FOOTPRINTS[ROOT_TOWER_TYPE]).toEqual({ w: 70, h: 70, decoration: false });
  });
});
