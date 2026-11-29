import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";

/**
 * The attack gate refuses a payload no page builds as a changed client
 * (logged, then the load fails), never with a server error (B10-33).
 */

// The gate does nothing on a local server: play a deployed one, for this file only.
const envBefore = process.env.ENV;
beforeAll(() => {
  process.env.ENV = "test";
});
afterAll(() => {
  if (envBefore === undefined) delete process.env.ENV;
  else process.env.ENV = envBefore;
});

const banned: string[] = [];
const logAttackViolation = mock(async (user: { banned?: boolean }, message: string) => {
  user.banned = true;
  banned.push(message);
});
mock.module("../base/reportManager.js", () => ({ logAttackViolation }));

const { validateAttack } = await import("./validateAttack.js");
const { monsterStats } = await import("../../game-data/stats/monsterStats.js");
const { championStats } = await import("../../game-data/stats/championStats.js");

type Payload = {
  monsters: { id: string; count: number; stats: Record<string, unknown> }[];
  champions: { type: string; stats: Record<string, unknown> }[];
};

/** What a page holding today's table sends for these monsters and champions (`buildAttackData`). */
const pagePayload = (monsters: string[], champions: string[] = []): Payload =>
  structuredClone({
    monsters: monsters.map((id) => ({ id, count: 5, stats: { ...monsterStats[id]!.props } })),
    champions: champions.map((type) => ({ type, stats: { ...championStats[type]!.props } })),
  });

const newUser = () => ({ userid: 1, username: "tester", banned: false });

/**
 * The outcome of an attack start: "ok", "banned" (the violation was logged and
 * the load refused with the gate's own error), or the error that escaped.
 */
const outcome = async (payload: unknown, user = newUser()): Promise<string> => {
  try {
    await validateAttack(user as never, payload as never, 2 as never);
    return user.banned ? "banned?" : "ok";
  } catch (err) {
    const refused = (err as Error).message === "We could not load the requested data";
    if (user.banned && refused) return "banned";
    return String(err);
  }
};

beforeEach(() => {
  banned.length = 0;
  logAttackViolation.mockClear();
});

describe("a page's own payload", () => {
  test("passes", async () => {
    expect(await outcome(pagePayload(["C1"], ["G1"]))).toBe("ok");
    expect(logAttackViolation).not.toHaveBeenCalled();
  });
});

describe("a payload of the wrong shape (B10-33)", () => {
  /** The gate's answer to a payload no page builds: refused as a changed client, never a server error. */
  const shapes: [string, unknown][] = [
    ["monsters as an object", { monsters: { C1: 5 }, champions: [] }],
    ["champions as text", { monsters: [], champions: "G1" }],
    ["a null monster", { monsters: [null], champions: [] }],
    ["a null champion", { monsters: [], champions: [null] }],
    ["a monster id as a list", { monsters: [{ id: ["C1"], count: 1, stats: {} }], champions: [] }],
    ["a champion type as a number", { monsters: [], champions: [{ type: 1, stats: {} }] }],
  ];

  for (const [name, payload] of shapes) {
    test(`${name}: refused as a changed client, not a crash`, async () => {
      expect(await outcome(payload)).toBe("banned");
      expect(banned[0]).toContain("structure changed");
    });
  }

  test("an id only an object's prototype knows is no monster or champion", async () => {
    for (const id of ["toString", "constructor", "__proto__", "hasOwnProperty"]) {
      const page = pagePayload(["C1"]);
      page.monsters.push({ id, count: 1, stats: {} });
      expect(await outcome(page)).toBe("banned");

      const champions = pagePayload([], ["G1"]);
      champions.champions.push({ type: id, stats: {} });
      expect(await outcome(champions)).toBe("banned");
    }
  });
});

describe("stats of the wrong shape (B10-33, live only)", () => {
  /** A stat a page never sends that way: the stat counts as changed, never a server error. */
  const cases: [string, () => Payload][] = [
    ["a monster with no stats", () => ({ monsters: [{ id: "C1", count: 1 } as never], champions: [] })],
    ["a monster with null stats", () => ({ monsters: [{ id: "C1", count: 1, stats: null as never }], champions: [] })],
    ["a champion with no stats", () => ({ monsters: [], champions: [{ type: "G1" } as never] })],
    [
      "a monster ladder in words",
      () => {
        const page = pagePayload(["C1"]);
        const key = Object.keys(page.monsters[0]!.stats)[0]!;
        page.monsters[0]!.stats[key] = (page.monsters[0]!.stats[key] as unknown[]).map(() => "a");
        return page;
      },
    ],
    [
      "a champion number ladder with words in it",
      () => {
        const page = pagePayload([], ["G1"]);
        const stats = page.champions[0]!.stats;
        const key = Object.keys(stats).find((k) => Array.isArray(stats[k]) && typeof (stats[k] as unknown[])[0] === "number")!;
        stats[key] = [1, ...(stats[key] as unknown[]).slice(1).map(() => "a")];
        return page;
      },
    ],
  ];

  for (const [name, payload] of cases) {
    test(`${name}: refused as a changed stat, not a crash`, async () => {
      expect(await outcome(payload())).toBe("banned");
      expect(banned[0]).toContain("was modified");
    });
  }
});
