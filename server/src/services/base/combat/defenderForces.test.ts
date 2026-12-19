import { describe, expect, mock, test } from "bun:test";

// A main yard's defence reads the row it is handed, and for an Inferno monster
// its owner's Inferno yard (and an outpost its owner's main yard), through a
// stand-in that says what each holds.
const lookups: unknown[] = [];
let rows: Record<string, unknown> = {};
mock.module("../../../server.js", () => ({
  postgres: {
    em: {
      findOne: async (_entity: unknown, where: { baseid?: string; type?: string }) => {
        lookups.push(where);
        return rows[where.baseid ?? where.type ?? ""] ?? null;
      },
    },
  },
}));

const { servedDefenderForces } = await import("./defenderForces.js");
const { createBattle, battleDefence, buildEngineYard, TICKS_PER_SECOND } = await import(
  "../../../game-rules/combat/index.js"
);

const NOW = 1_800_000_000;
const HOUR = 3_600;

/** A main yard whose level 1 Fomor was hurt to 1,200 when its owner last looked. */
const yard = (savetime: number) =>
  ({
    type: "main",
    buildingdata: {},
    academy: {},
    savetime,
    champion: [{ t: 3, l: 1, hp: 1_200, fd: 0, fb: 0, pl: 1, ft: NOW + HOUR, status: 0 }],
  }) as never;

describe("servedDefenderForces: the caged champion's health", () => {
  test("defends healed to now, not at the health stored at the owner's last visit", async () => {
    // Level 1 Fomor heals from empty to its full 15,000 in an hour.
    const forces = await servedDefenderForces(yard(NOW - HOUR), null, NOW);
    expect(forces.defenderChampions).toEqual([{ t: 3, l: 1, hp: 15_000, pl: 1, fb: 0 }]);
  });

  test("defends a food-bonus champion at its cage card's full health, with its food bonus", async () => {
    // Level 6 Fomor at food bonus 2, a week after its last defence: 40,000 + 2,200, as the card shows it.
    const fed = {
      type: "main",
      buildingdata: {},
      academy: {},
      savetime: NOW - 7 * 24 * HOUR,
      champion: [{ t: 3, l: 6, hp: 1_000, fd: 0, fb: 2, pl: 1, ft: NOW + HOUR, status: 0 }],
    } as never;
    const forces = await servedDefenderForces(fed, null, NOW);
    expect(forces.defenderChampions).toEqual([{ t: 3, l: 6, hp: 42_200, pl: 1, fb: 2 }]);
  });

  test("part way: int(15,000 × 5 / 3,600) = 20 for every 5 seconds since", async () => {
    const forces = await servedDefenderForces(yard(NOW - 60), null, NOW);
    expect(forces.defenderChampions[0]!.hp).toBe(1_200 + 20 * 12);
  });
});

describe("servedDefenderForces: an Inferno yard's Housing Bunkers", () => {
  /** An Inferno yard with one Housing Bunker (type 128) standing. */
  const inferno = (monsters: unknown) =>
    ({
      type: "inferno",
      buildingdata: { 5: { id: 5, t: 128, l: 1, X: 0, Y: 0 } },
      buildinghealthdata: {},
      academy: {},
      savetime: NOW,
      champion: [],
      monsters,
    }) as never;

  test("a player's yard defends with what it keeps under `housed`", async () => {
    const forces = await servedDefenderForces(inferno({ housed: { IC1: 6 } }), null, NOW);
    expect(forces.bunkers[5]).toEqual({ IC1: 6 });
  });

  test("a data-file yard's flat list still defends", async () => {
    const forces = await servedDefenderForces(inferno({ IC1: 10 }), null, NOW);
    expect(forces.bunkers[5]).toEqual({ IC1: 10 });
  });
});

describe("servedDefenderForces: Inferno monsters in a main yard's Monster Bunker (beta 12)", () => {
  /** A main yard with a level 1 Monster Bunker (type 22) holding `garrison`, and a harvester to defend. */
  const mainYard = (garrison: Record<string, number>, extra: Record<string, unknown> = {}) =>
    ({
      type: "main",
      saveuserid: 2503,
      baseid_inferno: 7001,
      buildingdata: {
        1: { id: 1, t: 22, l: 1, X: 0, Y: 0, m: garrison },
        2: { id: 2, t: 1, l: 1, X: 160, Y: 160 },
      },
      buildinghealthdata: {},
      academy: { C6: { level: 4, powerup: 1 } },
      savetime: NOW,
      champion: [],
      ...extra,
    }) as never;

  /** The owner's Inferno yard: Spurtz trained to 4, Zafreeti to 3; a surface id it cannot change. */
  const INFERNO_ROW = { academy: { IC1: { level: 4, powerup: 2 }, IC2: { level: 3 }, C6: { level: 6 } } };

  test("defends at the owner's Inferno Academy level, not the main Academy's level 1", async () => {
    rows = { "7001": INFERNO_ROW };
    lookups.length = 0;
    const forces = await servedDefenderForces(mainYard({ IC1: 4, C6: 2 }), null, NOW);
    expect(forces.bunkers[1]).toEqual({ IC1: 4, C6: 2 });
    expect(forces.defenderLevels).toEqual({ C6: 4, IC1: 4, IC2: 3 });
    // And its Infernal Lab rank (desk inferno-ranks1); the main monster keeps its main rank.
    expect(forces.defenderRanks).toEqual({ C6: 1, IC1: 2 });
    expect(lookups).toEqual([{ baseid: "7001" }]);
  });

  test("the bunker's Spurtz come out of it at level 4, with a level 4 Spurtz's health", async () => {
    rows = { "7001": INFERNO_ROW };
    const forces = await servedDefenderForces(mainYard({ IC1: 4 }), null, NOW);
    const level = (levels: Record<string, number>) => {
      const yard = buildEngineYard({
        buildingdata: (mainYard({ IC1: 4 }) as { buildingdata: never }).buildingdata,
        buildinghealthdata: {},
        resources: { r1: 100_000, r2: 0, r3: 0, r4: 0 },
      });
      const battle = createBattle(yard, { seed: 3, ...battleDefence({ ...forces, defenderLevels: levels }) });
      battle.apply({ kind: "fling", t: 0, x: 160, y: 160, r: 0, monsters: { C1: 10 } });
      for (let tick = 0; tick < 30 * TICKS_PER_SECOND && !battle.over(); tick += 1) {
        battle.step();
        const spurtz = battle.creeps().find((creep) => creep.friendly && creep.monsterId === "IC1");
        if (spurtz) return spurtz;
      }
      throw new Error("no Spurtz came out of the bunker");
    };
    const inferno = level(forces.defenderLevels as Record<string, number>);
    const before = level({});
    expect(inferno.level).toBe(4);
    expect(before.level).toBe(1);
    expect(inferno.maxHp).toBeGreaterThan(before.maxHp);
  });

  test("an outpost's bunker reads its owner's main yard, then that player's Inferno yard", async () => {
    rows = { main: { academy: { C6: { level: 2 } }, baseid_inferno: 7001 }, "7001": INFERNO_ROW };
    lookups.length = 0;
    const outpost = mainYard({ IC2: 2 }, { type: "outpost", academy: {}, baseid_inferno: 0 });
    const forces = await servedDefenderForces(outpost, null, NOW);
    expect(forces.defenderLevels).toEqual({ C6: 2, IC1: 4, IC2: 3 });
    expect(forces.defenderRanks).toEqual({ IC1: 2 });
    expect(lookups).toEqual([{ saveuserid: 2503, type: "main" }, { baseid: "7001" }]);
  });

  test("a player with no Inferno yard defends as before, reading nothing more", async () => {
    rows = { "7001": INFERNO_ROW };
    lookups.length = 0;
    const forces = await servedDefenderForces(mainYard({ IC1: 4 }, { baseid_inferno: 0 }), null, NOW);
    expect(forces.defenderLevels).toEqual({ C6: 4 });
    expect(forces.defenderRanks).toEqual({ C6: 1 });
    expect(lookups).toEqual([]);
  });

  test("an Inferno monster's rank in the bunker turns on its Infernal Lab ability in the fight", async () => {
    rows = { "7001": INFERNO_ROW };
    const forces = await servedDefenderForces(mainYard({ IC1: 4 }), null, NOW);
    // What the battle is handed: the defence's own ranks, the Inferno one among them.
    expect(battleDefence(forces).defenderRanks).toEqual({ C6: 1, IC1: 2 });
  });

  test("the Inferno yard itself still defends at its own Academy", async () => {
    rows = { "7001": { academy: { IC1: { level: 6 } } } };
    lookups.length = 0;
    const inferno = mainYard({}, { type: "inferno", academy: { IC1: { level: 2 } } });
    const forces = await servedDefenderForces(inferno, null, NOW);
    expect(forces.defenderLevels).toEqual({ IC1: 2 });
    expect(lookups).toEqual([]);
  });
});
