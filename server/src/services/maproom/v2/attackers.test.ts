import { describe, expect, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/postgresql";
import { attackersAmongLike } from "../../../testing/attackerBases.js";
import { attackersAmong } from "./attackers.js";

const emWith = (logs: { defender_userid: number; attacker_userid: number }[]) => {
  const calls: { sql: string; params: unknown[] }[] = [];
  const em = {
    execute: async (sql: string, params: unknown[]) => {
      calls.push({ sql, params });
      return attackersAmongLike(logs, params);
    },
  } as unknown as EntityManager;
  return { em, calls };
};

describe("attackersAmong", () => {
  test("returns the owners who have ever attacked the viewer, however long ago, and no others", async () => {
    const { em } = emWith([
      { defender_userid: 1, attacker_userid: 2 },
      { defender_userid: 1, attacker_userid: 2 },
      { defender_userid: 3, attacker_userid: 4 },
    ]);
    expect([...(await attackersAmong(em, 1, [2, 4, 5]))]).toEqual([2]);
  });

  test("one DISTINCT query, each owner asked about once", async () => {
    const { em, calls } = emWith([{ defender_userid: 1, attacker_userid: 2 }]);
    await attackersAmong(em, 1, [2, 2, 4, 1]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.sql).toContain("SELECT DISTINCT attacker_userid");
    expect(calls[0]!.params).toEqual([1, 2, 4]);
  });

  test("asks nothing when there are no owners but the viewer", async () => {
    const { em, calls } = emWith([]);
    expect((await attackersAmong(em, 1, [1])).size).toBe(0);
    expect(calls).toHaveLength(0);
  });
});
