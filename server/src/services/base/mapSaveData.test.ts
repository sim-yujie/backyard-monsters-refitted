import { describe, expect, test } from "bun:test";

import { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { BaseType } from "../../enums/Base.js";
import { withClock } from "../../testing/clockSwitches.js";
import { watchedHour } from "../../testing/clockWatching.js";
import { buildSaveData } from "./mapSaveData.js";

/**
 * Who sees a yard's wild monster raid schedule (`aiattacks`, #302): only its
 * owner. Anyone else gets an empty one, so a bot's yard, whose schedule is
 * never filled, reads the same as a real player's (the bot leak audit, #245).
 */

const OWNER = 2503;
const VIEWER = 77;

const SCHEDULE = {
  v: 1,
  recent: [{ id: "raid-1", at: 1_700_000_000 }],
  lastattack: 1_700_000_000,
  nextAttack: 1_700_100_000,
  attackPreference: 1,
  sessionsSinceLastAttack: 3,
};

const userOf = (userid: number, save?: Save) => ({ userid, shiny_locked: false, save }) as unknown as User;

const yardOf = (type: BaseType) =>
  Object.assign(new Save(), { userid: OWNER, saveuserid: OWNER, type, aiattacks: SCHEDULE, resources: {} });

describe("buildSaveData aiattacks", () => {
  test("the owner gets their own raid schedule", () => {
    const yard = yardOf(BaseType.MAIN);
    expect(buildSaveData(yard, userOf(OWNER, yard), null).aiattacks).toEqual(SCHEDULE);
  });

  test("anyone else gets an empty one, on a main yard and an outpost alike", () => {
    for (const type of [BaseType.MAIN, BaseType.OUTPOST]) {
      const yard = yardOf(type);
      expect(buildSaveData(yard, userOf(VIEWER, new Save()), null).aiattacks).toEqual({});
      expect(yard.aiattacks).toEqual(SCHEDULE);
    }
  });
});

/**
 * A yard's saved Yard Planner layouts (`savetemplate`, trap spots included)
 * never ride along on a shaped save: not to a viewer, helper or attacker, and
 * not to the owner either, since only the planner's own routes read them.
 */
describe("buildSaveData savetemplate", () => {
  const LAYOUTS = [{ slot: 0, name: "Main yard", version: 2, nodes: "[{\"t\":24,\"x\":-85,\"y\":210,\"id\":506}]" }];

  const plannedYard = (type: BaseType) => Object.assign(yardOf(type), { savetemplate: LAYOUTS });

  test("the owner's own load leaves them out", () => {
    const yard = plannedYard(BaseType.MAIN);
    expect(buildSaveData(yard, userOf(OWNER, yard), null)).not.toHaveProperty("savetemplate");
    expect(yard.savetemplate).toEqual(LAYOUTS);
  });

  test("anyone else gets none either, on a main yard and an outpost alike", () => {
    for (const type of [BaseType.MAIN, BaseType.OUTPOST]) {
      const yard = plannedYard(type);
      expect(buildSaveData(yard, userOf(VIEWER, new Save()), null)).not.toHaveProperty("savetemplate");
      expect(yard.savetemplate).toEqual(LAYOUTS);
    }
  });
});

/**
 * Who sees a yard's used traps (`firedtraps`): only its owner, whose yard draws
 * them to be armed again. Anyone else would learn where traps stood.
 */
describe("buildSaveData firedtraps", () => {
  const FIRED = [{ t: 24, X: -85, Y: 210, at: 1_700_000_000, id: 7 }];

  const firedYard = (type: BaseType) => Object.assign(yardOf(type), { firedtraps: FIRED });

  test("the owner gets their own fired traps", () => {
    const yard = firedYard(BaseType.MAIN);
    expect(buildSaveData(yard, userOf(OWNER, yard), null).firedtraps).toEqual(FIRED);
  });

  test("anyone else gets none, on a main yard and an outpost alike", () => {
    for (const type of [BaseType.MAIN, BaseType.OUTPOST]) {
      const yard = firedYard(type);
      expect(buildSaveData(yard, userOf(VIEWER, new Save()), null).firedtraps).toEqual([]);
      expect(yard.firedtraps).toEqual(FIRED);
    }
  });

  test("an attacker's committed battle load names no used trap, its id or its spot", () => {
    for (const type of [BaseType.MAIN, BaseType.OUTPOST, BaseType.INFERNO]) {
      const yard = Object.assign(firedYard(type), {
        buildingdata: { "0": { id: 0, t: type === BaseType.OUTPOST ? 112 : 14, X: 0, Y: 0, l: 10 } },
        buildinghealthdata: { "0": 500, "7": 0 },
      });
      for (const options of [{}, { attack: true }]) {
        const sent = JSON.stringify(buildSaveData(yard, userOf(VIEWER, new Save()), null, options));
        expect(sent).not.toContain("210");
        expect(sent).not.toContain("1700000000");
        expect(JSON.parse(sent).buildinghealthdata).not.toHaveProperty("7");
        expect(JSON.parse(sent).buildinghealthdata).toHaveProperty("0");
      }
    }
  });
});

/**
 * The account's free −1 h / −2 h (owner, 9 Dec 2026): kept on the main yard,
 * shown on the owner's outposts too, never to anyone else.
 */
describe("buildSaveData free speed-ups", () => {
  const mainOf = (storedata: Record<string, unknown>) =>
    Object.assign(yardOf(BaseType.MAIN), { storedata });

  test("an own outpost shows the main yard's count in place of its own", () => {
    const main = mainOf({ BEW: { q: 4 }, FREESP2: { q: 3 }, FREESP3: { q: 1 } });
    const outpost = Object.assign(yardOf(BaseType.OUTPOST), { storedata: { FREESP2: { q: 9 }, ENL: { q: 2 } } });
    expect(buildSaveData(outpost, userOf(OWNER, main), null).storedata).toEqual({
      ENL: { q: 2 },
      FREESP2: { q: 3 },
      FREESP3: { q: 1 },
    });
    // Display only: the outpost's row is not changed.
    expect(outpost.storedata).toEqual({ FREESP2: { q: 9 }, ENL: { q: 2 } });
  });

  test("the main yard answers its own; a viewer of an outpost sees none of the owner's", () => {
    const main = mainOf({ FREESP2: { q: 3 } });
    expect(buildSaveData(main, userOf(OWNER, main), null).storedata).toEqual({ FREESP2: { q: 3 } });
    const outpost = Object.assign(yardOf(BaseType.OUTPOST), { storedata: {} });
    expect(buildSaveData(outpost, userOf(VIEWER, mainOf({ FREESP2: { q: 5 } })), null).storedata).toEqual({});
  });
});

describe("buildSaveData Inferno purse (desk outpost-juice1)", () => {
  const PURSE = { r1: 1, r2: 2, r3: 3, r4: 400, r4max: 5_000 };
  const mainWithPurse = () => Object.assign(yardOf(BaseType.MAIN), { iresources: PURSE });

  test("an own outpost shows the main row's purse, for the outpost Juicer's Magma", () => {
    const outpost = Object.assign(yardOf(BaseType.OUTPOST), { iresources: {} });
    expect(buildSaveData(outpost, userOf(OWNER, mainWithPurse()), null).iresources).toEqual(PURSE);
  });

  test("a viewer of an outpost does not get the owner's purse", () => {
    const outpost = Object.assign(yardOf(BaseType.OUTPOST), { iresources: {} });
    expect(buildSaveData(outpost, userOf(VIEWER, mainWithPurse()), null).iresources).toEqual({});
  });
});

describe("buildSaveData freemoveuntil (patch 13.1)", () => {
  const soon = Math.floor(Date.now() / 1000) + 3600;
  const mainWith = (freemoveuntil: number | null) => Object.assign(yardOf(BaseType.MAIN), { freemoveuntil });

  test("the owner is told when their free move ends, from the main yard and an outpost alike", () => {
    const main = mainWith(soon);
    expect(buildSaveData(main, userOf(OWNER, main), null).freemoveuntil).toBe(soon);
    expect(buildSaveData(yardOf(BaseType.OUTPOST), userOf(OWNER, main), null).freemoveuntil).toBe(soon);
  });

  test("null when it was used, never given, or has ended", () => {
    for (const until of [null, soon - 7200]) {
      const main = mainWith(until);
      expect(buildSaveData(main, userOf(OWNER, main), null).freemoveuntil).toBeNull();
    }
  });

  test("nobody else is told, and no client save can write it", () => {
    expect(buildSaveData(mainWith(soon), userOf(VIEWER, new Save()), null)).not.toHaveProperty("freemoveuntil");
    expect([...Save.saveKeys, ...Save.attackSaveKeys]).not.toContain("freemoveuntil");
  });
});

test("a visit is counted by the silent timer comparison, and answers the same with it on", async () => {
  const savetime = Math.floor(Date.now() / 1000) - 600;
  const yard = Object.assign(yardOf(BaseType.MAIN), {
    savetime,
    buildingdata: { "7": { id: 7, t: 20, X: 0, Y: 0, l: 1, cU: 60 }, "8": { id: 8, t: 20, X: 0, Y: 0, l: 1, cU: 60, hp: 1, rE: 1 } },
    buildinghealthdata: { "8": 1 },
  });
  const visit = () => buildSaveData(yard, userOf(VIEWER, new Save()), null);
  const off = visit();
  const { points } = await watchedHour(() => expect(visit()).toEqual(off));
  expect(points.visit).toMatchObject({ compared: 1, unexplained: 0, causes: { D4: 1 } });
});

// W8 of `docs/design/yard-clock.md`.
test("a visitor sees a tower that has been repaired and finished since, with YARD_CLOCK_VISITS on; never the stored clock", async () => {
  const savetime = Math.floor(Date.now() / 1000) - 5 * 3_600;
  const yard = Object.assign(yardOf(BaseType.MAIN), {
    savetime,
    buildingdata: { "8": { id: 8, t: 20, X: 0, Y: 0, l: 1, cU: 60, hp: 1, rE: 1 }, "9": { id: 9, t: 20, X: 0, Y: 0, l: 1, cU: 90_000 } },
    buildinghealthdata: { "8": 1 },
    yardclock: { v: 1, w: 1, next: savetime + 90_000, b: {} },
  });
  const visit = () => buildSaveData(yard, userOf(VIEWER, new Save()), null) as Record<string, any>;
  const off = await withClock([], visit);
  expect(off.buildingdata["8"]).toMatchObject({ cU: 60, rE: 1 });
  const on = await withClock(["visits"], visit);
  expect(on.buildingdata["8"].cU).toBeUndefined();
  expect(on.buildingdata["8"].rE).toBeUndefined();
  expect(on.buildinghealthdata["8"]).toBeUndefined();
  // Still running: only that it is busy, and nothing to count from (owner, 28 Dec 2026).
  expect(off.buildingdata["9"].cU).toBeGreaterThan(0);
  expect(on.buildingdata["9"]).toMatchObject({ busy: "upgrade" });
  expect(on.buildingdata["9"].cU).toBeUndefined();
  expect(on.savetime).toBeGreaterThan(savetime);
  for (const wire of [off, on, buildSaveData(yard, userOf(OWNER, yard as never), null)]) expect(wire).not.toHaveProperty("yardclock");
});
