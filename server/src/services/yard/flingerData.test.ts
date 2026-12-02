import { describe, expect, test } from "bun:test";
import { flingerDataSave } from "./flingerData.js";
import { flingerLevelAt, secondsUntilFlingerLevelChanges } from "./derivedLevels.js";

const now = 1000;
const snapshot = (b: unknown, h: unknown = {}) => ({ v: 2, b, h });

describe("Flinger snapshot validation", () => {
  test("missing, invalid and old snapshots request whole-row fallback", () => {
    for (const value of [undefined, null, "{}", {}, { ...snapshot({}), v: 0 },
       { v: 1, b: {}, h: {} }, snapshot([]), snapshot({}, []), snapshot({ a: { t: 1 } })]) {
      expect(flingerDataSave(value, { savetime: 900, flinger: 2 })).toBeUndefined();
    }
  });
  test("whole entries, multiple Flingers, numeric strings, damage by id, prefab and blueprint clocks agree", () => {
    for (const entry of [
      { id: "9", t: "5", l: 2, cU: 150, cL: 1000, hl: 1, wd: 1 },
      { id: 9, t: 5, l: 1, cB: 90, prefab: 4 },
      { id: 9, t: 5, l: 0, cB: 150, blueprint: 1 },
      { id: 9, t: 5, l: 2, cU: 90, hp: 0 },
      { id: 9, t: 5, l: 2, cU: 90, rE: 1 },
    ]) for (const health of [{}, { "9": 0 }, { "9": null }]) {
      const b = { layoutKey: entry, second: { id: 20, t: 5, l: 1 } };
      const full = { buildingdata: { ...b, wall: { id: 8, t: 21, l: 1 } }, buildinghealthdata: health, savetime: 900, flinger: 2 } as any;
      const sliced = flingerDataSave(snapshot(b, health), full)!;
      expect(sliced.buildingdata!.layoutKey as unknown).toEqual(entry);
      const level = flingerLevelAt(full, now);
      expect(flingerLevelAt(sliced, now)).toBe(level);
      expect(secondsUntilFlingerLevelChanges(sliced, now, level, 300)).toBe(secondsUntilFlingerLevelChanges(full, now, level, 300));
    }
  });
  test("no Flinger uses stored fallback and savetime anchors the countdown", () => {
    expect(flingerLevelAt(flingerDataSave(snapshot({}), { savetime: 900, flinger: 2 })!, now)).toBe(2);
    const data = snapshot({ a: { id: 9, t: 5, l: 2, cU: 90 } });
    expect(flingerLevelAt(flingerDataSave(data, { savetime: 900, flinger: 2 })!, now)).toBe(3);
    expect(flingerLevelAt(flingerDataSave(data, { savetime: 990, flinger: 2 })!, now)).toBe(2);
  });
});
