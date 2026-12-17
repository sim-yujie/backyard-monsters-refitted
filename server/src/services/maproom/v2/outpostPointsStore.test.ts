import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { Save } from "../../../database/models/save.model.js";
import { BaseType } from "../../../enums/Base.js";
import { OUTPOST_LAYOUTS } from "../../../testing/outpostPointsFixtures.js";
import type { BuildingDataMap } from "../../../types/BuildingData.js";
import { OUTPOST_POINTS_RULES, outpostPoints, storedOutpostPoints, tallyOutposts } from "./outpostPoints.js";

/**
 * Stored outpost points (patch 11.10): the `Save` hook that keeps
 * `outpostpoints` in step with `buildingdata`, the rules fingerprint, and a
 * guard that no code writes an outpost's layout behind the hook's back.
 */

const make = (fields: Partial<Save>) => Object.assign(Object.create(Save.prototype), fields) as Save;

describe("storedOutpostPoints", () => {
  for (const [name, layout] of Object.entries(OUTPOST_LAYOUTS)) {
    test(`${name}: the stored number is what the board read from the layout`, () => {
      // The board used to tally the layouts themselves (`tallyOutposts`), parsing a double-encoded one.
      const fromLayout = tallyOutposts([{ userid: 1, buildingdata: layout, mainpointsearned: 0 }]).get(1)!.points;
      expect(storedOutpostPoints(layout)).toBe(fromLayout);
    });
  }

  test("the kits keep their known points", () => {
    expect(storedOutpostPoints(OUTPOST_LAYOUTS.regularKit)).toBe(12_823_091);
    expect(storedOutpostPoints(OUTPOST_LAYOUTS.megaKit)).toBe(65_947_149);
    expect(storedOutpostPoints(OUTPOST_LAYOUTS.ultraKit)).toBe(299_272_162);
    expect(storedOutpostPoints(OUTPOST_LAYOUTS.ultraKitCountingDown)).toBe(299_272_162);
  });

  test("a double-encoded layout counts as the layout inside it; a string that is not JSON is 0", () => {
    const inside = JSON.parse(OUTPOST_LAYOUTS.doubleEncoded as string) as BuildingDataMap;
    expect(storedOutpostPoints(OUTPOST_LAYOUTS.doubleEncoded)).toBe(outpostPoints(inside));
    expect(storedOutpostPoints(OUTPOST_LAYOUTS.doubleEncoded)).toBeGreaterThan(0);
    expect(storedOutpostPoints("{not json")).toBe(0);
  });
});

describe("OUTPOST_POINTS_RULES", () => {
  test("is a whole 32-bit number, the same on every load (a Postgres integer)", () => {
    expect(Number.isInteger(OUTPOST_POINTS_RULES)).toBe(true);
    expect(OUTPOST_POINTS_RULES).toBeGreaterThanOrEqual(-(2 ** 31));
    expect(OUTPOST_POINTS_RULES).toBeLessThan(2 ** 31);
  });
});

describe("Save.syncOutpostPoints", () => {
  test("an insert of an outpost stores its points and the rules", () => {
    const save = make({ type: BaseType.OUTPOST, buildingdata: OUTPOST_LAYOUTS.megaKit as BuildingDataMap });
    save.syncOutpostPoints();
    expect(save.outpostpoints).toBe(65_947_149);
    expect(save.outpostpointsrules).toBe(OUTPOST_POINTS_RULES);
  });

  test("an insert of any other yard stores NULL", () => {
    for (const type of [BaseType.MAIN, BaseType.INFERNO]) {
      const save = make({ type, buildingdata: OUTPOST_LAYOUTS.megaKit as BuildingDataMap });
      save.syncOutpostPoints({ changeSet: { payload: { type, buildingdata: {} } } });
      expect(save.outpostpoints).toBeNull();
      expect(save.outpostpointsrules).toBeNull();
    }
  });

  test("an update that writes the layout works the points out again, and always puts both in the SET", () => {
    const save = make({
      type: BaseType.OUTPOST,
      buildingdata: OUTPOST_LAYOUTS.regularKit as BuildingDataMap,
      outpostpoints: 12_823_091,
      outpostpointsrules: OUTPOST_POINTS_RULES,
    });
    // Same points as before (a building moved): still written, so they belong to this layout.
    const payload: Record<string, unknown> = { buildingdata: save.buildingdata };
    save.syncOutpostPoints({ changeSet: { payload } });
    expect(payload).toEqual({ buildingdata: save.buildingdata, outpostpoints: 12_823_091, outpostpointsrules: OUTPOST_POINTS_RULES });

    save.buildingdata = OUTPOST_LAYOUTS.ultraKit as BuildingDataMap;
    const next: Record<string, unknown> = { buildingdata: save.buildingdata };
    save.syncOutpostPoints({ changeSet: { payload: next } });
    expect(save.outpostpoints).toBe(299_272_162);
    expect(next.outpostpoints).toBe(299_272_162);
  });

  test("an update that leaves the layout and the type alone touches nothing", () => {
    const save = make({ type: BaseType.OUTPOST, buildingdata: {}, outpostpoints: 77, outpostpointsrules: 5 });
    const payload: Record<string, unknown> = { resources: {} };
    save.syncOutpostPoints({ changeSet: { payload } });
    expect(save.outpostpoints).toBe(77);
    expect(save.outpostpointsrules).toBe(5);
    expect(payload).toEqual({ resources: {} });
  });

  test("an update that makes a yard an outpost without writing its layout leaves the points to the next read", () => {
    const save = make({ type: BaseType.OUTPOST, outpostpoints: 9, outpostpointsrules: OUTPOST_POINTS_RULES });
    const payload: Record<string, unknown> = { type: BaseType.OUTPOST };
    save.syncOutpostPoints({ changeSet: { payload } });
    expect(save.outpostpoints).toBeNull();
    expect(payload.outpostpoints).toBeNull();
    expect(payload.outpostpointsrules).toBeNull();
  });

  test("a row whose type was not loaded is worked out as an outpost", () => {
    const save = make({ buildingdata: OUTPOST_LAYOUTS.fortified as BuildingDataMap });
    save.syncOutpostPoints({ changeSet: { payload: { buildingdata: save.buildingdata } } });
    expect(save.outpostpoints).toBe(outpostPoints(OUTPOST_LAYOUTS.fortified as BuildingDataMap));
  });
});

/**
 * Every server file (tests and test tools aside). The hook only sees writes
 * through the ORM's unit of work, so a raw `UPDATE`/`INSERT` of
 * `bym.save.buildingdata`, or an ORM bulk write of `Save`, would leave
 * `outpostpoints` stale. Such a write must set the points too (`NULL` is
 * enough: the next read works them out), and say so by naming `outpostpoints`.
 */
const SRC = path.join(import.meta.dirname, "../../..");
const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "testing" || name === "node_modules" ? [] : sourceFiles(full);
    return name.endsWith(".ts") && !name.endsWith(".test.ts") ? [full] : [];
  });

describe("no write of an outpost layout goes around the hook", () => {
  test("no raw SQL or ORM bulk write of bym.save.buildingdata leaves outpostpoints out", () => {
    const offenders: string[] = [];
    const rawWrite = /(UPDATE\s+("?bym"?\.)?"?save"?\b[\s\S]*\bSET\b[\s\S]*\bbuildingdata\b)|(INSERT\s+INTO\s+("?bym"?\.)?"?save"?\b[\s\S]*\bbuildingdata\b)/i;
    const bulkWrite = /\b(nativeUpdate|nativeInsert|insert|insertMany|upsert|upsertMany)\(\s*Save\b[^;]*\bbuildingdata\b/;
    for (const file of sourceFiles(SRC)) {
      const text = readFileSync(file, "utf8");
      for (const literal of text.match(/`[^`]*`/g) ?? []) {
        if (rawWrite.test(literal) && !literal.includes("outpostpoints")) offenders.push(`${path.relative(SRC, file)}: ${literal.slice(0, 80)}`);
      }
      if (bulkWrite.test(text) && !text.includes("outpostpoints")) offenders.push(`${path.relative(SRC, file)}: ORM bulk write of Save.buildingdata`);
    }
    expect(offenders).toEqual([]);
  });

  test("the guard does catch a raw write", () => {
    const rawWrite = /(UPDATE\s+("?bym"?\.)?"?save"?\b[\s\S]*\bSET\b[\s\S]*\bbuildingdata\b)/i;
    expect(rawWrite.test("UPDATE bym.save SET buildingdata = ?::jsonb WHERE basesaveid = ?")).toBe(true);
    expect(rawWrite.test(`UPDATE "bym"."save" s SET credits = 1, buildingdata = '{}'`)).toBe(true);
    expect(rawWrite.test("UPDATE bym.save SET credits = credits + ? WHERE userid = ?")).toBe(false);
  });
});
