import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";

/**
 * The attack gate (`validateAttack.ts`) and payloads no page builds (B10-33):
 * the wrong shape, or an id only an object's prototype knows, is refused as a
 * changed client, never a server error.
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

/** What a page sends for these monsters and champions (`buildAttackData`): the server's own numbers. */
const pagePayload = (monsters: string[], champions: string[] = []): Payload =>
  structuredClone({
    monsters: monsters.map((id) => ({ id, count: 5, stats: { ...monsterStats[id]!.props } })),
    champions: champions.map((type) => ({ type, stats: { ...championStats[type]!.props } })),
  });

const newUser = () => ({ userid: 1, username: "tester", banned: false });

/** The outcome of an attack start: "ok", "banned", or the error that escaped (a server error). */
const outcome = async (payload: unknown, user = newUser()): Promise<string> => {
  try {
    await validateAttack(user as never, payload as never);
    return user.banned ? "banned?" : "ok";
  } catch (err) {
    if (user.banned) return "banned";
    return String(err);
  }
};

beforeEach(() => {
  banned.length = 0;
  logAttackViolation.mockClear();
});

describe("a page's own payload", () => {
  test("passes", async () => {
    expect(await outcome(pagePayload(["C1", "C2"], ["G1"]))).toBe("ok");
    expect(logAttackViolation).not.toHaveBeenCalled();
  });

  test("a stat changed by hand still bans", async () => {
    const page = pagePayload(["C1"]);
    const [key] = Object.keys(page.monsters[0]!.stats);
    page.monsters[0]!.stats[key!] = [999];
    expect(await outcome(page)).toBe("banned");
    expect(banned[0]).toContain("was modified");
  });
});

describe("a payload of the wrong shape (B10-33)", () => {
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

  test("an entry with no stats, or stats that are not numbers, is a mismatch, not a crash", async () => {
    const noStats = pagePayload(["C1"]);
    delete (noStats.monsters[0] as { stats?: unknown }).stats;
    expect(await outcome(noStats)).toBe("banned");

    const words = pagePayload(["C1"]);
    for (const key of Object.keys(words.monsters[0]!.stats)) words.monsters[0]!.stats[key] = ["a"];
    expect(await outcome(words)).toBe("banned");

    const champion = pagePayload([], ["G1"]);
    for (const key of Object.keys(champion.champions[0]!.stats)) champion.champions[0]!.stats[key] = [{}];
    expect(await outcome(champion)).toBe("banned");
  });
});
