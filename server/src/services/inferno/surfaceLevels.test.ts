import { describe, expect, mock, test } from "bun:test";

// The Inferno yard is read through a stand-in, so each test says what it holds.
const lookups: unknown[] = [];
let infernoAcademy: unknown = null;
mock.module("../../server.js", () => ({
  postgres: {
    em: {
      findOne: async (_entity: unknown, where: unknown) => {
        lookups.push(where);
        return infernoAcademy === undefined ? null : { academy: infernoAcademy };
      },
    },
  },
}));

const {
  infernoMonstersAcademy,
  infernoRanksOf,
  surfaceAcademy,
  surfaceArmy,
  surfaceArmyLevels,
  withInfernoDefence,
  withInfernoLevels,
  withInfernoRanks,
} = await import("./surfaceLevels.js");

const MAIN = { C6: { level: 4, powerup: 2 }, C2: { level: 3 } };
const INFERNO = { IC2: { level: 3, powerup: 1 }, IC1: { level: 2 }, C6: { level: 6 } };

describe("withInfernoLevels: an Inferno monster on the surface fights at its Inferno level (beta 10)", () => {
  test("takes Inferno monsters' levels from the Inferno Academy and the rest from the main one", () => {
    expect(withInfernoLevels(MAIN, INFERNO)).toEqual({ C6: 4, C2: 3, IC2: 3, IC1: 2 });
  });

  test("never lets the Inferno yard change a surface monster's level", () => {
    expect(withInfernoLevels(MAIN, { C6: { level: 6 } })).toEqual({ C6: 4, C2: 3 });
  });

  test("leaves the main Academy as it was without an Inferno yard", () => {
    expect(withInfernoLevels(MAIN, null)).toEqual({ C6: 4, C2: 3 });
  });
});

describe("surfaceArmyLevels: an attack start's levels", () => {
  const attacker = { academy: MAIN, baseid_inferno: 7001 } as never;

  test("reads the Inferno yard when the army can fling an Inferno monster", async () => {
    lookups.length = 0;
    infernoAcademy = INFERNO;
    const levels = await surfaceArmyLevels(attacker, { "1001": { C6: 10, IC2: 12 } });
    expect(levels).toEqual({ C6: 4, C2: 3, IC2: 3, IC1: 2 });
    expect(lookups).toEqual([{ baseid: "7001" }]);
  });

  test("reads nothing more for an army without one, nor for a player with no Inferno yard", async () => {
    lookups.length = 0;
    infernoAcademy = INFERNO;
    expect(await surfaceArmyLevels(attacker, { "1001": { C6: 10, IC2: 0 } })).toEqual({ C6: 4, C2: 3 });
    expect(await surfaceArmyLevels({ academy: MAIN, baseid_inferno: 0 } as never, { "1001": { IC2: 3 } })).toEqual({
      C6: 4,
      C2: 3,
    });
    expect(lookups).toEqual([]);
  });

  test("an Inferno monster held in an outpost counts too", async () => {
    lookups.length = 0;
    infernoAcademy = INFERNO;
    const levels = await surfaceArmyLevels(attacker, { "1001": { C6: 10 }, "2002": { IC1: 4 } });
    expect(levels.IC1).toBe(2);
  });
});

describe("surfaceAcademy: the academy Repeat's plan check reads", () => {
  test("lays each Inferno monster's Inferno level and Infernal Lab rank over the main academy when the plan flings one", async () => {
    lookups.length = 0;
    infernoAcademy = INFERNO;
    const attacker = { academy: MAIN, baseid_inferno: 7001 } as never;
    expect(await surfaceAcademy(attacker, true)).toEqual({ ...MAIN, IC2: { level: 3, powerup: 1 }, IC1: { level: 2 } });
    expect(await surfaceAcademy(attacker, false)).toBe(MAIN);
    expect(lookups).toEqual([{ baseid: "7001" }]);
  });
});

describe("withInfernoDefence: a main yard's Inferno defenders at their Inferno level (beta 12)", () => {
  const forces = { bunkers: { 1: { IC2: 3, C6: 2 } }, defenderLevels: { C6: 4 }, defenderChampions: [] };

  test("lays the Inferno Academy's levels over the defence's, Inferno monsters only", () => {
    expect(withInfernoDefence(forces, INFERNO).defenderLevels).toEqual({ C6: 4, IC2: 3, IC1: 2 });
  });

  test("hands back the same defence when nothing changes", () => {
    expect(withInfernoDefence(forces, null)).toBe(forces);
    expect(withInfernoDefence(forces, { C6: { level: 6 } })).toBe(forces);
    const levelled = { ...forces, defenderLevels: { C6: 4, IC2: 3 } };
    expect(withInfernoDefence(levelled, { IC2: { level: 3 } })).toBe(levelled);
  });
});

describe("withInfernoRanks: an Inferno monster on the surface brings its Infernal Lab rank (inferno-ranks1)", () => {
  test("takes Inferno monsters' ranks from the Inferno yard's Lab and the rest from the main one", () => {
    expect(withInfernoRanks(MAIN, INFERNO)).toEqual({ C6: 2, IC2: 1 });
  });

  test("never lets the Inferno yard change a surface monster's rank", () => {
    expect(withInfernoRanks(MAIN, { C6: { level: 6, powerup: 3 } })).toEqual({ C6: 2 });
    expect(infernoRanksOf({ C6: { powerup: 3 }, IC5: { level: 3, powerup: 2 } })).toEqual({ IC5: 2 });
  });

  test("leaves the main Lab as it was without an Inferno yard", () => {
    expect(withInfernoRanks(MAIN, null)).toEqual({ C6: 2 });
  });
});

describe("surfaceArmy: an attack start's levels and ranks, as the session freezes them", () => {
  const attacker = { academy: MAIN, baseid_inferno: 7001 } as never;

  test("an Inferno monster in the army brings its Inferno level and rank; a main monster keeps its own", async () => {
    lookups.length = 0;
    infernoAcademy = { IC2: { level: 4, powerup: 3 }, C6: { level: 6, powerup: 3 } };
    expect(await surfaceArmy(attacker, { "1001": { C6: 10, IC2: 12 } })).toEqual({
      levels: { C6: 4, C2: 3, IC2: 4 },
      ranks: { C6: 2, IC2: 3 },
    });
    expect(lookups).toEqual([{ baseid: "7001" }]);
  });

  test("an army without one, or a player with no Inferno yard, reads only the main Academy and Lab", async () => {
    lookups.length = 0;
    infernoAcademy = INFERNO;
    const mainOnly = { levels: { C6: 4, C2: 3 }, ranks: { C6: 2 } };
    expect(await surfaceArmy(attacker, { "1001": { C6: 10 } })).toEqual(mainOnly);
    expect(await surfaceArmy({ academy: MAIN, baseid_inferno: 0 } as never, { "1001": { IC2: 3 } })).toEqual(mainOnly);
    expect(lookups).toEqual([]);
  });
});

describe("withInfernoDefence: a main yard's Inferno defenders bring their Infernal Lab ranks (inferno-ranks1)", () => {
  const forces = {
    bunkers: { 1: { IC2: 3, C6: 2 } },
    defenderLevels: { C6: 4 },
    defenderRanks: { C6: 2 },
    defenderChampions: [],
  };

  test("lays the Inferno yard's ranks over the defence's, Inferno monsters only", () => {
    const defended = withInfernoDefence(forces, { ...INFERNO, C6: { level: 6, powerup: 3 } });
    expect(defended.defenderRanks).toEqual({ C6: 2, IC2: 1 });
    expect(defended.defenderLevels).toEqual({ C6: 4, IC2: 3, IC1: 2 });
  });

  test("gives a defence with no main ranks its Inferno ranks alone", () => {
    const unranked = { bunkers: {}, defenderLevels: {}, defenderChampions: [] };
    expect(withInfernoDefence(unranked, { IC2: { level: 3, powerup: 2 } }).defenderRanks).toEqual({ IC2: 2 });
  });

  test("leaves the ranks as they were with no Inferno yard or no Infernal Lab research", () => {
    expect(withInfernoDefence(forces, null)).toBe(forces);
    const levelled = withInfernoDefence(forces, { IC1: { level: 2 } });
    expect(levelled.defenderRanks).toEqual({ C6: 2 });
    const { defenderRanks: _none, ...unranked } = forces;
    expect(withInfernoDefence(unranked, { IC1: { level: 2 } }).defenderRanks).toBeUndefined();
  });
});

describe("infernoMonstersAcademy: what the owner's surface load sends as `infernoacademy`", () => {
  test("the Inferno monsters' levels and ranks only", () => {
    expect(infernoMonstersAcademy(INFERNO)).toEqual({ IC2: { level: 3, powerup: 1 }, IC1: { level: 2 } });
  });

  test("nothing with no Inferno yard or nothing trained", () => {
    expect(infernoMonstersAcademy(null)).toBeNull();
    expect(infernoMonstersAcademy({ C6: { level: 6, powerup: 3 } })).toBeNull();
  });
});
