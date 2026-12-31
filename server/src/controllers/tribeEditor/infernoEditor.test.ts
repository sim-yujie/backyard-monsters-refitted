import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

mock.module("../../server.js", () => ({ postgres: {}, redis: {} }));

const {
  designedYardFrom,
  infernoEditorStatus,
  infernoEditorYard,
  infernoSources,
  parseInfernoSaveBody,
  saveInferno,
  sourceYard,
  writeDesignedYard,
} = await import("./infernoEditor.js");
const { designedYard, designedYards, forgetDesignedYards, ignoreShippedDesignedYards } = await import(
  "../../game-data/tribes/inferno/designedYards.js"
);
const { molochTribes } = await import("../../game-data/tribes/inferno/molochTribes.js");
const { levelsDir } = await import("./tribeEditor.js");

const dirs: string[] = [];
const tempDir = (name: string): string => {
  const dir = mkdtempSync(path.join(tmpdir(), name));
  dirs.push(dir);
  return dir;
};

// These checks start with nothing saved, whatever the data files ship.
beforeEach(() => ignoreShippedDesignedYards(true));
afterEach(() => {
  forgetDesignedYards();
  ignoreShippedDesignedYards(false);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const descent1 = molochTribes.find((yard) => yard.baseid === "201")!;

/** A save body as the editor sends it. */
const body = (extra: Record<string, unknown> = {}) => ({
  slot: "gauntlet",
  n: 1,
  label: "spiral",
  from: "descent:1",
  overwrite: false,
  buildingdata: {
    "0": { X: -80, Y: -80, t: 14, l: 6, id: 0 },
    "7": { X: 40, Y: 40, t: 128, l: 2, id: 7, cB: 99 },
  },
  monsters: { IC1: 12, IC3: 0 },
  academy: { IC1: { level: 3 } },
  lockerdata: { IC1: { t: 2 } },
  ...extra,
});

/** Runs the save route with this body; returns the context and a way to send the reply. */
const runSave = async (sent: Record<string, unknown>, root: string) => {
  const res = new EventEmitter();
  const ctx = { request: { body: sent }, res, status: 0, body: undefined as unknown };
  await saveInferno(ctx as never, root);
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

describe("Inferno yard editor: where a yard starts", () => {
  test("blank, the 13 Descent yards and the seven Moloch layouts", () => {
    const keys = infernoSources().map((one) => one.key);
    expect(keys[0]).toBe("blank");
    expect(keys.filter((key) => key.startsWith("descent:"))).toHaveLength(13);
    expect(keys.filter((key) => key.startsWith("moloch:"))).toEqual([
      "moloch:214",
      "moloch:217",
      "moloch:221",
      "moloch:223",
      "moloch:225",
      "moloch:228",
      "moloch:231",
    ]);
    expect(infernoSources().find((one) => one.key === "moloch:223")!.label).toBe("Moloch mid 2");
  });

  test("the blank yard holds an Under Hall alone", () => {
    expect(Object.values(sourceYard("blank")!.buildingdata as Record<string, { t: number }>).map((b) => b.t)).toEqual([14]);
    expect(sourceYard("descent:14")).toBeUndefined();
    expect(sourceYard("moloch:215")).toBeUndefined();
    expect(sourceYard("gauntlet:1")).toBeUndefined();
  });

  test("the editor's yard is an Inferno yard copy of its start, never the shared object", () => {
    const answer = infernoEditorYard("descent:1", 2503)!;
    expect(answer.yard).toMatchObject({ type: "inferno", baseid: "0", userid: 2503 });
    expect(answer.yard.buildingdata).toEqual(descent1.buildingdata as Record<string, unknown>);
    expect(answer.yard.buildingdata).not.toBe(descent1.buildingdata);
    expect(answer.fromLabel).toBe("Descent yard 1");
    expect(answer.slot).toBeNull();
    expect(infernoEditorYard("nowhere", 2503)).toBeNull();
  });

  test("the editor's yard stands on the largest Inferno plot: every Inferno More Yardage step (owner, 6 Dec 2026)", () => {
    expect(infernoEditorYard("descent:1", 2503)!.yard.storedata).toEqual({ ENL: { q: 5 } });
    expect(descent1.storedata).toEqual({});
  });
});

describe("Inferno yard editor: saving", () => {
  test("a save body names a kind, a number in range and a known start", () => {
    expect(parseInfernoSaveBody(body()).success).toBe(true);
    expect(parseInfernoSaveBody(body({ buildingdata: JSON.stringify(body().buildingdata) })).success).toBe(true);
    expect(parseInfernoSaveBody(body({ n: 301 })).success).toBe(false);
    expect(parseInfernoSaveBody(body({ slot: "molochTier", n: 61 })).success).toBe(true);
    expect(parseInfernoSaveBody(body({ n: 0 })).success).toBe(false);
    expect(parseInfernoSaveBody(body({ slot: "kozu" })).success).toBe(false);
    expect(parseInfernoSaveBody(body({ from: "descent:99" })).success).toBe(false);
  });

  test("the saved yard is its start's frame with the edits over it, shaped like a Moloch yard", () => {
    const parsed = parseInfernoSaveBody(body());
    const saved = designedYardFrom(parsed.data!, "2026-12-05T00:00:00.000Z");
    expect(saved).toMatchObject({ slot: "gauntlet", n: 1, label: "spiral", from: "descent:1" });
    expect(saved.yard).toMatchObject({ type: "iwm", baseid: "0", resources: descent1.resources });
    expect(saved.yard.buildingdata).toEqual({
      "0": { X: -80, Y: -80, t: 14, l: 6, id: 0 },
      "7": { X: 40, Y: 40, t: 128, l: 2, id: 7 },
    });
    expect(saved.yard.monsters).toEqual({ IC1: 12 });
    expect(saved.yard.academy).toEqual({ IC1: { level: 3 } });
    // Fought on the plot it was designed on: a Moloch yard's attack reads ENL.
    expect(saved.yard.storedata).toEqual({ ENL: { q: 5 } });
  });

  test("round trip: a Gauntlet yard and a Moloch tier yard save to their own files and load back", async () => {
    const root = tempDir("inferno-editor-");
    const gauntlet = designedYardFrom(parseInfernoSaveBody(body({ n: 3 })).data!, "2026-12-05T00:00:00.000Z");
    const tier = designedYardFrom(
      parseInfernoSaveBody(body({ slot: "molochTier", n: 12, label: "UH7 a", from: "moloch:231" })).data!,
      "2026-12-05T00:00:00.000Z",
    );
    const first = await writeDesignedYard(gauntlet, root);
    await writeDesignedYard(designedYardFrom(parseInfernoSaveBody(body({ n: 1 })).data!, "x"), root);
    const second = await writeDesignedYard(tier, root);
    expect(path.relative(root, first)).toBe(path.join("gauntlet", "yard-03.ts"));
    expect(path.relative(root, second)).toBe(path.join("moloch-tiers", "yard-12.ts"));

    const gauntletIndex = await import(path.join(root, "gauntlet", "index.ts"));
    expect(Object.keys(gauntletIndex.gauntletYards)).toEqual(["1", "3"]);
    expect(gauntletIndex.gauntletYards[3]).toEqual(JSON.parse(JSON.stringify(gauntlet)));
    const tierIndex = await import(path.join(root, "moloch-tiers", "index.ts"));
    expect(tierIndex.molochTierYards[12].label).toBe("UH7 a");
    expect(tierIndex.molochTierYards[12].yard.resources).toEqual(molochTribes.find((y) => y.baseid === "231")!.resources);
  });

  test("the save route answers first, writes after, and the yard opens again at once", async () => {
    const root = tempDir("inferno-editor-route-");
    await withEditorOn(async () => {
      const { ctx, finish } = await runSave(body(), root);
      expect(ctx.status).toBe(200);
      const file = path.join(root, "gauntlet", "yard-01.ts");
      expect(existsSync(file)).toBe(false);
      expect(designedYard("gauntlet", 1)?.label).toBe("spiral");
      expect(infernoEditorStatus().slots[0]!.saved.map((one) => [one.n, one.label])).toEqual([[1, "spiral"]]);
      expect(infernoEditorYard("gauntlet:1", 2503)!.slot).toEqual({ slot: "gauntlet", n: 1, label: "spiral" });

      finish();
      await waitFor(path.join(root, "gauntlet", "index.ts"));
      await waitFor(file);
      expect(readFileSync(file, "utf8")).toContain('"label": "spiral"');
    });
  });

  test("re-saving a number refuses until the owner confirms the overwrite", async () => {
    const root = tempDir("inferno-editor-overwrite-");
    await withEditorOn(async () => {
      (await runSave(body(), root)).finish();
      await waitFor(path.join(root, "gauntlet", "index.ts"));
      const again = await runSave(body({ label: "second go" }), root);
      expect(again.ctx.status).toBe(409);
      expect(designedYard("gauntlet", 1)?.label).toBe("spiral");
      const confirmed = await runSave(body({ label: "second go", overwrite: true }), root);
      expect(confirmed.ctx.status).toBe(200);
      expect(designedYard("gauntlet", 1)?.label).toBe("second go");
    });
  });

  test("the route refuses while the editor is off", async () => {
    const { ctx } = await runSave(body(), tempDir("inferno-editor-off-"));
    expect(ctx.status).toBe(404);
    expect(designedYard("gauntlet", 1)).toBeUndefined();
  });

  test("the Map Room 2 mode still saves into its own folder", () => {
    expect(levelsDir({}).replace(/\\/g, "/")).toMatch(/game-data\/tribes\/v2\/levels\/$/);
  });
});

describe("the shipped designed yards", () => {
  test("each file sits under its own kind and number, with an Under Hall", () => {
    ignoreShippedDesignedYards(false);
    for (const slot of ["gauntlet", "molochTier"] as const) {
      for (const [n, saved] of Object.entries(designedYards(slot))) {
        expect(saved.slot).toBe(slot);
        expect(saved.n).toBe(Number(n));
        const types = Object.values(saved.yard.buildingdata as Record<string, { t: number }>).map((b) => b.t);
        expect(types).toContain(14);
      }
    }
  });
});
