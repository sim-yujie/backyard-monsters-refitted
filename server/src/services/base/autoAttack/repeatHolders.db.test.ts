import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../../mikro-orm.config.js";
import { Save } from "../../../database/models/save.model.js";
import { memoryRedis } from "../../../testing/memoryRedis.js";
import { storedNamesOf } from "../../yard/production.js";

/**
 * Repeat attack's holder query (`HOLDERS_SQL`, 17 Dec 2026) on a real
 * Postgres: over 400 outposts of many shapes, it names exactly the outposts
 * the old rule did (every other outpost's `monsters` blob read as an entity,
 * `JSON.stringify`'d and searched for a quoted id or legacy name), and only
 * the player's own.
 *
 * Opt-in: runs only when SAVE_TEST_DB names a throwaway database with every
 * migration applied (never `bym`). Rows belong to users 994_901 and 994_902
 * and are deleted afterwards.
 */
const dbName = process.env.SAVE_TEST_DB;

const OWNER = 994_901;
const OTHER = 994_902;

/** The rule before 17 Dec 2026, over a blob as the ORM handed it over. */
const oldMayHold = (monsters: unknown, ids: readonly string[]): boolean => {
  if (!monsters) return false;
  const text = JSON.stringify(monsters);
  return ids.some((id) => storedNamesOf(id).some((name) => text.includes(`"${name}"`)));
};

/** A blob for outpost `k`: housed, hatching, queued, legacy names, look-alikes, odd shapes. */
const blobOf = (k: number): unknown => {
  switch (k % 12) {
    case 0:
      return { housed: { C12: 20 } };
    case 1:
      return { housed: { C1: 5, C2: 3 } };
    case 2:
      return { h: [["C12", 30, [["C3", 4]], 1]], housed: {} };
    case 3:
      return { hcc: [["C2", 10, 1]], housed: { C120: 1 } }; // C120 is not C12
    case 4:
      return { housed: { C100: 2 } }; // a legacy name (read as C12)
    case 5:
      return null;
    case 6:
      return {};
    case 7:
      return [1, "C12x", { C1: 0 }];
    case 8:
      return { housed: { IC1: 4 }, note: 'say "C3" here' };
    case 9:
      return { housed: { C12: 0 } }; // named with none left still counts as "may hold"
    case 10:
      return { h: [["", 0, [], 1]], hcc: [], saved: 5 };
    default:
      return { housed: { C3: 1, C4: 9 } };
  }
};

describe.skipIf(!dbName)("Repeat attack's holder query on a real database", () => {
  let orm: MikroORM;
  let HOLDERS_SQL: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(query, params);
  const clear = () => sql(`DELETE FROM bym.save WHERE saveuserid IN (?, ?)`, [OWNER, OTHER]);
  const ids = Array.from({ length: 400 }, (_, k) => `99490${String(k).padStart(4, "0")}`);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("SAVE_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 2 } });
    mock.module("../../../server.js", () => ({ postgres: { em: orm.em }, redis: memoryRedis(new Map()) }));
    ({ HOLDERS_SQL } = await import("./repeatMoves.js"));
    await clear();
    for (const [k, baseid] of ids.entries()) {
      const blob = blobOf(k);
      await sql(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, mapversion, points, basevalue, createtime, savetime, name,
                               credits, attacks, outposts, buildingdata, monsters, takeover_date, created_at, lastupdate_at)
         VALUES (?, ?, ?, 'outpost', 2, '0', '0', 0, 0, 'zz_holders', 0, '[]', '[]', '{}', ?::jsonb, now(), now(), now())`,
        [k % 50 === 7 ? OTHER : OWNER, k % 50 === 7 ? OTHER : OWNER, baseid, blob === null ? null : JSON.stringify(blob)],
      );
    }
  });
  afterAll(async () => {
    if (!orm) return;
    await clear();
    await orm.close(true);
  });

  const compare = async (lacking: string[]) => {
    const names = [...new Set(lacking.flatMap((id) => storedNamesOf(id)))].map((name) => JSON.stringify(name));
    const now = await sql<{ baseid: string }>(HOLDERS_SQL, [JSON.stringify(ids), OWNER, JSON.stringify(names)]);
    const rows = await orm.em.fork().find(Save, { baseid: { $in: ids }, saveuserid: OWNER }, { fields: ["baseid", "monsters"] });
    const before = rows.filter((row) => oldMayHold(row.monsters, lacking)).map((row) => row.baseid);
    return { now: now.map((row) => String(row.baseid)).sort(), before: before.map(String).sort() };
  };

  test("names the same outposts as the old blob search, for each set of lacking monsters", async () => {
    const counts: number[] = [];
    for (const lacking of [["C12"], ["C1"], ["C3"], ["C2", "C4"], ["IC1"], ["C120"], ["C99"]]) {
      const { now, before } = await compare(lacking);
      expect({ lacking, names: now }).toEqual({ lacking, names: before });
      counts.push(now.length);
    }
    // Not trivially equal: most sets name some outposts, C99 none.
    expect(counts.filter((count) => count > 0).length).toBeGreaterThanOrEqual(6);
    expect(counts.at(-1)).toBe(0);
  });

  test("a legacy name and a look-alike: C12 finds C100 and C12, not C120 or C12x", async () => {
    const { now } = await compare(["C12"]);
    expect(now).toContain(ids[0]!); // housed C12
    expect(now).toContain(ids[2]!); // hatching C12
    expect(now).toContain(ids[4]!); // C100, the legacy name
    expect(now).not.toContain(ids[3]!); // C120 only
    expect(now).not.toContain(ids[7]!); // another player's
    expect(now).not.toContain(ids[19]!); // "C12x" in an array (k % 12 = 7)
  });
});
