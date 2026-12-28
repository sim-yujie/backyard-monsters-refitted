import { expect, mock, test } from "bun:test";
const calls: string[][] = [];
let data: any[] = [];
mock.module("../../server.js", () => ({ postgres: { em: {
  find: async (_entity: unknown, where: any, options: any) => {
    calls.push(options.fields);
    // Project fields like the real ORM, so an accidental full-row dependency fails.
    return data.filter((row) => where.baseid.$in.includes(row.baseid)).map((row) =>
      Object.fromEntries(options.fields.map((field: string) => [field, row[field]])));
  },
} } }));
const { flingerLevelsWithNextChange } = await import("./flingerLevelsNow.js");

const SLICE = ["baseid", "type", "flingerdata", "savetime", "flinger", "yardclock", "attackid", "attacks"];

test("valid slices read neither layout nor health; own, alliance and range share this loader", async () => {
  calls.length = 0;
  const now = Math.floor(Date.now() / 1000);
  data = [{ baseid: "a", flingerdata: { v: 2, b: { x: { id: 9, t: 5, l: 2, cU: 150 } }, h: {} }, savetime: now - 100, flinger: 2 }];
  const result = await flingerLevelsWithNextChange(["a", "a", null, ""], 300);
  expect(result.levels.get("a")).toBe(2);
  expect(result.nextChangeIn).toBeGreaterThanOrEqual(49);
  expect(result.nextChangeIn).toBeLessThanOrEqual(50);
  expect(calls).toEqual([SLICE]);
  for (const heavy of ["buildingdata", "buildinghealthdata"]) expect(SLICE).not.toContain(heavy);
});

test("missing, malformed and old slices fall back in one batch; absent rows stay absent", async () => {
  calls.length = 0;
  data = [null, { v: 0 }, { v: 2, b: null }, "broken"].map((flingerdata, i) => ({
    baseid: String(i), flingerdata, flinger: 3, buildingdata: {}, buildinghealthdata: {}, savetime: 0,
  }));
  const result = await flingerLevelsWithNextChange(["0", "1", "2", "3", "gone"], 300);
  expect([...result.levels.values()]).toEqual([3, 3, 3, 3]);
  expect(result.levels.has("gone")).toBe(false);
  expect(calls).toEqual([SLICE, ["baseid", "type", "flinger", "buildingdata", "buildinghealthdata", "savetime", "yardclock", "attackid", "attacks"]]);
});
