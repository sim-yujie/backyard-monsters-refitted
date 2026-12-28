import { describe, expect, test } from "bun:test";

import { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { BaseType } from "../../enums/Base.js";
import { maxHp } from "../../game-rules/combat/index.js";
import { artLevelOf } from "../../game-data/buildingArtLevels.js";
import { buildSaveData } from "./mapSaveData.js";
import { maskBuilding, maskedHp } from "./viewMask.js";
import { withClock } from "../../testing/clockSwitches.js";
import { previewHelp } from "../friends/helpRules.js";

/**
 * What a player who only looks at someone else's yard is sent (owner report
 * 2026-10-22, `viewMask.ts`): no traps, no building levels beyond what the art
 * shows, health that keeps its look but not its number, and no Shiny count.
 * The owner, and the attacker of a committed attack, get the yard as it is.
 */

const OWNER = 2503;
const VIEWER = 77;

const TWIG_SNAPPER = 1;
const CANNON = 20;
const SNIPER = 21;
const BOOBY_TRAP = 24;
const HEAVY_TRAP = 117;

const BUILDINGS = {
  "1": { id: 1, t: 14, x: 0, y: 0, l: 7 },
  "2": { id: 2, t: CANNON, x: 100, y: 40, l: 8, cU: 3_600, cL: 86_400 },
  "3": { id: 3, t: SNIPER, x: 120, y: 40, l: 9, hp: 30_000 },
  "4": { id: 4, t: TWIG_SNAPPER, x: -60, y: 20, l: 8 },
  "5": { id: 5, t: BOOBY_TRAP, x: -85, y: 210 },
  "6": { id: 6, t: HEAVY_TRAP, x: -95, y: 230, l: 1 },
  "7": { id: 7, t: CANNON, x: 140, y: 40, l: 4, cB: 120 },
};

/** Sniper hurt to under half; a booby trap hit; trap 99 fired and gone. */
const HEALTH = { "3": 30_000, "2": 80_000, "5": 4, "99": 0 };

const userOf = (userid: number, save?: Save) => ({ userid, shiny_locked: false, save }) as unknown as User;

const yardOf = (type: BaseType) =>
  Object.assign(new Save(), {
    userid: OWNER,
    saveuserid: OWNER,
    type,
    credits: 5_000,
    resources: {},
    buildingdata: structuredClone(BUILDINGS),
    buildinghealthdata: structuredClone(HEALTH),
    buildingkeydata: { "5": "k" },
  });

const asViewer = (yard: Save, options = {}) => buildSaveData(yard, userOf(VIEWER, new Save()), null, options);

type Wire = Record<string, Record<string, unknown>>;

describe("someone else's yard, only looked at", () => {
  for (const type of [BaseType.MAIN, BaseType.OUTPOST, BaseType.INFERNO]) {
    test(`a ${type} yard comes with no trap at all`, () => {
      const sent = asViewer(yardOf(type));
      const buildings = Object.values(sent.buildingdata as Wire);

      expect(buildings.map((one) => one.t)).not.toContain(BOOBY_TRAP);
      expect(buildings.map((one) => one.t)).not.toContain(HEAVY_TRAP);
      expect(Object.keys(sent.buildingdata as Wire)).toEqual(["1", "2", "3", "4", "7"]);
      // Neither the trap that was hit nor the one that already fired.
      expect(Object.keys(sent.buildinghealthdata as unknown as Wire).sort()).toEqual(["2", "3"]);
      expect(sent.buildingkeydata).toEqual({});
    });
  }

  test("each building carries the level its picture needs, not its own", async () => {
    const sent = (await withClock([], () => asViewer(yardOf(BaseType.MAIN)).buildingdata)) as Wire;

    // The 3D Cannon and Sniper change at levels 4 and 7, so 8 and 9 show 7's.
    expect(sent["2"]!.l).toBe(7);
    expect(sent["3"]!.l).toBe(7);
    // A Twig Snapper's picture changes at 1, 3, 6 and 10; level 8 shows 6's.
    expect(sent["4"]!.l).toBe(6);
    // The Town Hall's picture is its level: nothing more is given away.
    expect(sent["1"]!.l).toBe(7);
    // A foundation still building keeps its countdown and says nothing more.
    expect(sent["7"]!.cB).toBe(120);
  });

  test("an Inferno yard's Bone Cruncher carries its own 3D tier, from levels 3 and 7", () => {
    // The same type as the Twig Snapper, whose picture changes at 6: in the Inferno, level 8 shows 7's.
    const sent = asViewer(yardOf(BaseType.INFERNO)).buildingdata as Wire;
    expect(sent["4"]!.l).toBe(7);
    expect(artLevelOf(TWIG_SNAPPER, 6, true, "inferno")).toBe(3);
    expect(artLevelOf(TWIG_SNAPPER, 2, true, "inferno")).toBe(1);
    expect(artLevelOf(TWIG_SNAPPER, 10, true, "inferno")).toBe(7);
    // The Magma Pump (type 4, the Goo Factory's) splits the same way in the Inferno.
    expect(artLevelOf(4, 6, true, "inferno")).toBe(3);
    expect(artLevelOf(4, 8, true, "inferno")).toBe(7);
    expect(artLevelOf(4, 8, true, "main")).toBe(6);
    // The main yard's Twig Snapper, and the Flash steps alone, are as they were.
    expect(artLevelOf(TWIG_SNAPPER, 8, true, "main")).toBe(6);
    expect(artLevelOf(TWIG_SNAPPER, 8, false, "inferno")).toBe(6);
  });

  test("the painted towers read their tier, never their level", () => {
    const TESLA = 25;
    const BUNKER = 22;
    const AERIAL = 115;
    const RAILGUN = 118;
    expect(artLevelOf(TESLA, 8)).toBe(7);
    expect(artLevelOf(TESLA, 6)).toBe(4);
    expect(artLevelOf(BUNKER, 2)).toBe(1);
    expect(artLevelOf(BUNKER, 4)).toBe(3);
    expect(artLevelOf(BUNKER, 5)).toBe(5);
    expect(artLevelOf(AERIAL, 9)).toBe(7);
    expect(artLevelOf(RAILGUN, 3)).toBe(1);
    // Without the tiers, the Flash steps alone: a tower has one picture.
    expect(artLevelOf(CANNON, 8, false)).toBe(1);
  });

  test("with YARD_CLOCK_VISITS on, nothing sent tells when a job ends, only that a building is busy", async () => {
    const yard = (left: number, end: number) => {
      const row = yardOf(BaseType.MAIN);
      Object.assign(row, {
        savetime: Math.floor(Date.now() / 1000) - 30,
        lockerdata: { C1: { t: 2 }, C2: { t: 1, s: end - 9_000, e: end } },
        academy: { C1: { level: 2, time: end, duration: 5_000 }, C3: { level: 4 } },
      });
      const jobs = {
        "2": { cU: left, cL: 86_400, wd: 20 },
        "7": { cB: left, prefab: 4, l: 4 },
        "4": { cF: left, fort: 1 },
        "3": { rE: 1 },
      };
      for (const [id, job] of Object.entries(jobs)) Object.assign((row.buildingdata as Wire)[id]!, job);
      Object.assign(row.buildingdata as Wire, {
        "20": { id: 20, t: 116, x: 0, y: 0, l: 1, upg: "C2", upt: end },
        "21": { id: 21, t: 134, x: 0, y: 0, l: 1, unlockingWeapons: { jars: end } },
      });
      return row;
    };
    await withClock(["visits"], () => {
      const at = Math.floor(Date.now() / 1000);
      const sent = asViewer(yard(3_600, at + 3_600));
      const buildings = sent.buildingdata as Wire;
      expect(["2", "7", "4", "3", "1"].map((id) => buildings[id]!.busy)).toEqual(["upgrade", "build", "fortify", "repair", undefined]);
      expect(buildings["7"]!.l).toBe(0);
      // The same yard with other ends is the same answer, to the letter.
      const steady = (yardSent: object) => JSON.stringify(yardSent).replaceAll(/\b1[789]\d{8}\b/g, (n) => String(Math.round((Number(n) - at) / 60)));
      expect(steady(asViewer(yard(50_000, at + 50_000)))).toBe(steady(sent));
      // The owner and the attacker still get it all.
      expect((asViewer(yard(3_600, at), { attack: true }).buildingdata as Wire)["2"]!.cU).toBe(3_600);
    });
  });

  test("a running upgrade keeps its countdown but not its length, which names the level", async () => {
    const sent = (await withClock([], () => asViewer(yardOf(BaseType.MAIN)).buildingdata)) as Wire;

    expect(sent["2"]!.cU).toBe(3_600);
    expect(sent["2"]).not.toHaveProperty("cL");
  });

  test("health keeps its look against the art level's full health, not the real number", () => {
    const sent = asViewer(yardOf(BaseType.MAIN));
    const buildings = sent.buildingdata as Wire;
    const health = sent.buildinghealthdata as Record<string, number>;
    const shown = maxHp(SNIPER, 7);

    // 30,000 of a level 9 Sniper's 75,500: damaged, under half.
    expect(buildings["3"]!.hp).toBeLessThan(shown / 2);
    expect(buildings["3"]!.hp).toBeGreaterThan(0);
    expect(health["3"]).toBe(buildings["3"]!.hp as number);
    // 80,000 is over a level 8 Cannon's 58,000: full health of the art level.
    expect(health["2"]).toBe(maxHp(CANNON, 7));
  });

  test("the owner's Shiny count is not sent", () => {
    expect(asViewer(yardOf(BaseType.MAIN)).credits).toBe(0);
  });

  test("the row itself is left as it was", () => {
    const yard = yardOf(BaseType.MAIN);
    asViewer(yard);

    expect(yard.buildingdata).toEqual(BUILDINGS);
    expect(yard.buildinghealthdata).toEqual(HEALTH);
  });
});

describe("who still gets the whole yard", () => {
  test("its owner", () => {
    const yard = yardOf(BaseType.MAIN);
    const sent = buildSaveData(yard, userOf(OWNER, yard), null);

    expect(sent.buildingdata).toEqual(BUILDINGS);
    expect(sent.buildinghealthdata).toEqual(HEALTH);
  });

  test("its attacker, once the attack is committed", () => {
    const sent = asViewer(yardOf(BaseType.MAIN), { attack: true });

    expect(sent.buildingdata).toEqual(BUILDINGS);
    // All but trap 99: it went off, and its id would tell it still stands there used.
    const { "99": _fired, ...listed } = HEALTH;
    expect(sent.buildinghealthdata).toEqual(listed);
  });

  test("anyone, on a wild monster camp", () => {
    const camp = Object.assign(yardOf(BaseType.TRIBE), { userid: 0, saveuserid: 0 });

    expect(asViewer(camp).buildingdata).toEqual(BUILDINGS);
  });
});

describe("the Hatchery Control Center's 3D levels", () => {
  test("a viewer gets the level its Modern look shows, in the main yard and an outpost; the Inferno's one look reads 1", () => {
    for (const level of [1, 2, 3]) {
      expect(maskBuilding({ t: 16, l: level } as never, "main").l).toBe(level);
      expect(maskBuilding({ t: 16, l: level } as never, "outpost").l).toBe(level);
      expect(maskBuilding({ t: 16, l: level } as never, "inferno").l).toBe(1);
    }
    expect(artLevelOf(16, 3, false)).toBe(1);
  });
});

describe("maskedHp", () => {
  test("keeps a building's look on both sides of the half-health line", () => {
    for (const [level, tiers] of [2, 5, 9, 10].flatMap((level) => [[level, false], [level, true]] as const)) {
      const real = maxHp(CANNON, level);
      const art = artLevelOf(CANNON, level, tiers);
      const shown = maxHp(CANNON, art);
      for (const share of [0.01, 0.25, 0.4999, 0.5, 0.75, 0.999]) {
        const hp = Math.floor(real * share) || 1;
        const masked = maskedHp(hp, CANNON, level, art, "main");
        expect(masked < shown / 2).toBe(hp < real / 2);
        expect(masked).toBeGreaterThan(0);
        expect(masked).toBeLessThan(shown);
      }
    }
  });

  test("destroyed stays destroyed and full stays full", () => {
    expect(maskedHp(0, CANNON, 9, 1, "main")).toBe(0);
    expect(maskedHp(maxHp(CANNON, 9), CANNON, 9, 1, "main")).toBe(maxHp(CANNON, 1));
  });

  test("an outpost reads its own health table", () => {
    const real = maxHp(CANNON, 5, "outpost");
    expect(maskedHp(real, CANNON, 5, 1, "outpost")).toBe(maxHp(CANNON, 1, "outpost"));
  });
});

describe("a friend's help offers", () => {
  test("never name a trap, even one being built", () => {
    const now = 1_700_000_000;
    const save = {
      type: BaseType.MAIN,
      savetime: now,
      buildingdata: {
        "5": { id: 5, t: BOOBY_TRAP, x: 0, y: 0, X: -85, Y: 210, cB: 600, cL: 600 },
        "2": { id: 2, t: CANNON, x: 0, y: 0, X: 100, Y: 40, l: 3, cU: 600, cL: 600 },
      },
      buildinghealthdata: {},
    };

    const offers = previewHelp(save as never, VIEWER, now, null);

    expect(Object.keys(offers)).toEqual(["2"]);
  });
});
