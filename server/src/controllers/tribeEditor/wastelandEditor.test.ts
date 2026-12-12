import { afterEach, describe, expect, mock, test } from "bun:test";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

mock.module("../../server.js", () => ({ postgres: {}, redis: {} }));

const { parseWastelandSaveBody, saveWasteland, wastelandEditorStatus, wastelandEditorYard, wastelandYardFrom } =
  await import("./wastelandEditor.js");
const { forgetWastelandYards, wastelandYard } = await import("../../game-data/events/wastelandYards.js");
const { writeWastelandYard, wastelandDataDir } = await import("../../services/wasteland/wastelandYardFiles.js");
const { wastelandLayoutFor } = await import("../../services/wasteland/wastelandLayouts.js");

const dirs: string[] = [];
const tempDir = (name: string): string => {
  const dir = mkdtempSync(path.join(tmpdir(), name));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  forgetWastelandYards();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A save body as the editor sends it. */
const body = (extra: Record<string, unknown> = {}) => ({
  n: 38,
  label: "ice moat",
  buildingdata: {
    "0": { X: -60, Y: -60, t: 14, l: 6, fort: 3, id: 0, cB: 99 },
    "3": { X: 40, Y: 40, t: 163, l: 2, id: 3, m: { C1: 4 } },
    "4": { X: 100, Y: 40, t: 165, l: 1, id: 4 },
  },
  ...extra,
});

const runSave = async (sent: Record<string, unknown>, root: string) => {
  const res = new EventEmitter();
  const ctx = { request: { body: sent }, res, status: 0, body: undefined as unknown };
  await saveWasteland(ctx as never, root);
  return { ctx, finish: () => res.emit("finish") };
};

const waitFor = async (file: string) => {
  for (let i = 0; i < 100 && !existsSync(file); i++) await Bun.sleep(10);
};

const withEditorOn = async (run: () => Promise<void>) => {
  const keys = ["TRIBE_EDITOR", "ENV"] as const;
  const before = keys.map((key) => process.env[key]);
  Object.assign(process.env, { TRIBE_EDITOR: "on", ENV: "local" });
  try {
    await run();
  } finally {
    keys.forEach((key, i) => {
      if (before[i] === undefined) delete process.env[key];
      else process.env[key] = before[i];
    });
  }
};

describe("Wasteland yard editor", () => {
  test("the picker lists all 43 yards with their rings: Keeps and the Throne saved, the rest drawn from pools", () => {
    const { yards } = wastelandEditorStatus();
    expect(yards).toHaveLength(43);
    expect(yards[0]).toMatchObject({ n: 1, baseid: "301", ring: 0, toughness: 1, name: "Drift 1, arm 1", saved: false });
    expect(yards[0]!.from).toMatch(/^drawn per player from \d+ live TH6 yards$/);
    expect(yards[18]).toMatchObject({ n: 19, ring: 1, toughness: 2, name: "Gate, arm 1", saved: false });
    expect(yards[24]).toMatchObject({ n: 25, ring: 2, toughness: 3, name: "Hollow 1, arm 1", saved: false });
    expect(yards[24]!.from).toMatch(/TH8\/9\/10/);
    expect(yards[36]).toMatchObject({ n: 37, ring: 3, toughness: 4, name: "Keep, arm 1", saved: true });
    expect(yards[42]).toMatchObject({ n: 43, baseid: "343", ring: 4, toughness: 5, name: "Ice Throne", saved: true });
  });

  test("a pooled yard opens to view: the editor's own draw, or any pool yard by its number", () => {
    const own = wastelandEditorYard(5, 2503)!;
    expect(own.viewOnly).toBe(true);
    expect(own.pool!.size).toBeGreaterThan(18);
    const picked = wastelandEditorYard(5, 2503, 0)!;
    expect(picked.pool!.pick).toBe(0);
    const last = wastelandEditorYard(5, 2503, 9999)!;
    expect(last.pool!.pick).toBe(own.pool!.size - 1);
    expect(picked.yard.name).toContain("view only");
    expect(Object.values(picked.yard.buildingdata as Record<string, { t: number }>).filter((one) => one.t === 14)).toHaveLength(1);
  });

  test("a pooled yard cannot be saved", async () => {
    await withEditorOn(async () => {
      const { ctx } = await runSave(body({ n: 5 }), tempDir("wasteland-editor-pool-"));
      expect(ctx.status).toBe(400);
      expect(wastelandYard(5)).toBeUndefined();
    });
  });

  test("a yard opens as a Frostmaw main yard on the largest plot, with no defenders", () => {
    const answer = wastelandEditorYard(43, 2503)!;
    expect(answer.yard.type).toBe("main");
    expect(answer.yard.frostmaw).toBe(true);
    expect(answer.yard.baseid).toBe("0");
    expect(((answer.yard as Record<string, unknown>).storedata as { ENL: { q: number } }).ENL.q).toBe(6);
    expect(answer.yard.monsters).toEqual({});
    expect(answer.yard.buildingdata).toEqual(wastelandLayoutFor("frost:43").buildingdata as Record<string, unknown>);
    expect(wastelandEditorYard(44, 2503)).toBeNull();
    // The build menu's frost towers: all five on the throne, the arm's two elsewhere.
    expect(answer.frostTowers).toEqual([160, 161, 162, 163, 164]);
    expect(wastelandEditorYard(38, 2503)!.frostTowers).toEqual([161, 162]);
    expect(wastelandEditorYard(42, 2503)!.frostTowers).toEqual([164, 161]);
    // The bar's level line: each tower group's numbers in the yard's ring (owner, 11 Dec 2026).
    expect(answer.towerLevels).toEqual([
      { name: "Cannon/Sniper", level: 8, fort: 4 },
      { name: "Tesla/Laser/Aerial/Railgun", level: 8, fort: 4 },
      { name: "Quake/Magma", level: 6, fort: 0 },
      { name: "Bunker", level: 5, fort: 0 },
      { name: "harvesters/silos", level: 10, fort: 4 },
    ]);
    expect(wastelandEditorYard(1, 2503)!.towerLevels.map(({ level, fort }) => [level, fort])).toEqual([[4, 0], [4, 0], [2, 0], [1, 0], [6, 0]]);
  });

  test("a save keeps only position, type, level, fortification and id, and says it was edited", () => {
    const saved = wastelandYardFrom(parseWastelandSaveBody(body()).data!, "2026-12-09T00:00:00.000Z");
    expect(saved.buildingdata).toEqual({
      "0": { X: -60, Y: -60, t: 14, l: 6, fort: 3, id: 0 },
      // Yard 38 is the Keep on arm 2 (Beacon + Lance): a Mortar is saved as the Cannon it stands as, at the Keep's level.
      "3": { X: 40, Y: 40, t: 20, l: 7, fort: 3, id: 3 },
      "4": { X: 100, Y: 40, t: 165, id: 4 },
    });
    expect(saved.from).toMatch(/^live TH\d+ yard, edited$/);
    expect(wastelandYardFrom(parseWastelandSaveBody(body({ label: "" })).data!).label).toBe("Keep, arm 2");
    expect(parseWastelandSaveBody(body({ n: 44 })).success).toBe(false);
  });

  test("round trip: a saved file loads back as it was written", async () => {
    const root = tempDir("wasteland-editor-");
    const saved = wastelandYardFrom(parseWastelandSaveBody(body()).data!, "2026-12-09T00:00:00.000Z");
    const file = await writeWastelandYard(saved, root);
    expect(path.relative(root, file)).toBe(path.join("wasteland-yards", "yard-38.ts"));
    const index = await import(path.join(root, "wasteland-yards", "index.ts"));
    expect(Object.keys(index.wastelandYardFiles)).toEqual(["38"]);
    expect(index.wastelandYardFiles[38]).toEqual(JSON.parse(JSON.stringify(saved)));
  });

  test("every fixed yard opens, saves unchanged and loads back, its Champion Cage included", async () => {
    const root = tempDir("wasteland-editor-all-");
    for (let n = 37; n <= 43; n++) {
      const opened = wastelandEditorYard(n, 2503)!;
      const buildings = opened.yard.buildingdata as Record<string, { t: number }>;
      expect(Object.values(buildings).filter((one) => one.t === 114)).toHaveLength(1);
      expect(Object.values(buildings).filter((one) => one.t === 14)).toHaveLength(1);
      // The editor sends back what it opened; the save keeps every building as it was.
      const parsed = parseWastelandSaveBody({ n, label: "", buildingdata: JSON.stringify(buildings) });
      expect(parsed.success).toBe(true);
      const saved = wastelandYardFrom(parsed.data!, "2026-12-11T00:00:00.000Z");
      expect(saved.buildingdata).toEqual(buildings as never);
      expect(saved.from).toMatch(/^live TH\d+ yard, edited$/);
      await writeWastelandYard(saved, root);
    }
    const index = await import(path.join(root, "wasteland-yards", "index.ts"));
    expect(Object.keys(index.wastelandYardFiles)).toHaveLength(7);
    expect(index.wastelandYardFiles[43].buildingdata).toEqual(wastelandEditorYard(43, 2503)!.yard.buildingdata);
  });

  test("the save route answers first, writes after, and the yard is fought as saved at once", async () => {
    const root = tempDir("wasteland-editor-route-");
    await withEditorOn(async () => {
      const { ctx, finish } = await runSave(body(), root);
      expect(ctx.status).toBe(200);
      const file = path.join(root, "wasteland-yards", "yard-38.ts");
      expect(existsSync(file)).toBe(false);
      expect(wastelandYard(38)?.label).toBe("ice moat");
      expect(Object.keys(wastelandLayoutFor("frost:38").buildingdata ?? {})).toEqual(["0", "3", "4"]);
      finish();
      await waitFor(path.join(root, "wasteland-yards", "index.ts"));
      await waitFor(file);
      expect(readFileSync(file, "utf8")).toContain('label: "ice moat"');
    });
  });

  test("the route refuses while the editor is off", async () => {
    const before = wastelandYard(38);
    const { ctx } = await runSave(body(), tempDir("wasteland-editor-off-"));
    expect(ctx.status).toBe(404);
    expect(wastelandYard(38)).toEqual(before);
  });

  test("saves go into game-data/events/wasteland-yards", () => {
    expect(wastelandDataDir({}).replace(/\\/g, "/")).toMatch(/game-data\/events\/$/);
  });
});
