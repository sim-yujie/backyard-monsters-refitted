import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { buildingClass } from "../game-rules/combat/yard.js";
import { costOf } from "./buildingCosts.js";
import { footprintOf, isDecoration } from "./buildingFootprints.js";
import { REVAMP_DECORATIONS, revampDecoration } from "./revampDecorations.js";

/** This project's own decorations (owner, 10 Nov 2026: the six autumn ones). */
describe("REVAMP_DECORATIONS", () => {
  test("types 201 to 245: the autumn six priced 25 to 75 event coins, the new ones of 24 Nov 2026, the winter four, Frostmaw's trophy, the landmarks", () => {
    expect(REVAMP_DECORATIONS.slice(0, 6).map((one) => [one.type, one.name, one.price])).toEqual([
      [201, "Leaf Pile and Rake", 25],
      [202, "Apple Barrel", 30],
      [203, "Pie on a Tree Stump", 35],
      [204, "Harvest Barrow", 50],
      [205, "Turkey Topiary", 60],
      [206, "Autumn Maple Tree", 75],
    ]);
    expect(REVAMP_DECORATIONS.map((one) => one.type)).toEqual(Array.from({ length: 45 }, (_, i) => 201 + i));
    for (const one of REVAMP_DECORATIONS) expect(one.price, `${one.type}`).toBeGreaterThan(0);
    // The nine wonders stand on the Statue of Liberty's 70 spot (prices are placeholders until the owner's card).
    for (const one of REVAMP_DECORATIONS.filter((d) => d.type >= 214 && d.type <= 222)) expect(one.size).toBe(70);
    // The Glimmer landmarks (beta 12): the wide Colosseum and Angkor Wat on 90, the Wonders' 70, Stonehenge 60,
    // Pisa's one tower 40.
    expect(REVAMP_DECORATIONS.filter((d) => d.type >= 238).map((d) => [d.type, d.size, d.price])).toEqual([
      [238, 90, 750], [239, 60, 500], [240, 70, 600], [241, 90, 750],
      [242, 40, 500], [243, 70, 600], [244, 70, 650], [245, 70, 600],
    ]);
    expect(revampDecoration(69)).toBeUndefined();
  });

  test("each is a decoration like Flash's: free uncapped cost row, square footprint, never a battle target", () => {
    for (const { type, size } of REVAMP_DECORATIONS) {
      const row = costOf(type);
      expect(row, `${type}`).toMatchObject({ kind: "decoration", group: 4, quantity: [0] });
      expect(row!.costs).toEqual([[0, 0, 0, 0, 0, []]]);
      expect(costOf(type, "outpost")).toBeUndefined();
      expect(costOf(type, "inferno")).toBeUndefined();
      expect(footprintOf(type)).toEqual({ w: size, h: size, decoration: true });
      expect(isDecoration(type)).toBe(true);
      expect(buildingClass(type)).toBe("decoration");
    }
  });

  test("the web's copy names the same types, names and footprints", () => {
    const web = readFileSync(new URL("../../../web/src/game/yard/revampDecorations.ts", import.meta.url), "utf8");
    const rows = [...web.matchAll(/^\s*\[(\d+), "([^"]+)", "[^"]+", \[[\s\S]*?\], \[100\], (\d+)\],$/gm)].map((m) => [
      Number(m[1]),
      m[2],
      Number(m[3]),
    ]);
    expect(rows).toEqual(REVAMP_DECORATIONS.map((one) => [one.type, one.name, one.size]));
  });
});
