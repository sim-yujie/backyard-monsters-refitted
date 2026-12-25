import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../mikro-orm.config.js";
import { DROP_OLD_USED_TRAPS_SQL } from "./migrations/20270204_DropTrapsUsedBeforeTakeover.js";

/**
 * Patch 13.2's clean-up of used traps from before a takeover (bug 125),
 * against a real Postgres. Opt-in, like the other database tests: runs only
 * when EVENTS_TEST_DB names a throwaway database (CI sets it). Its rows use
 * user id 995_321 and are deleted afterwards.
 */

const dbName = process.env.EVENTS_TEST_DB;
const USER = 995_321;
const TAKEN = 1_798_000_000;

const trap = (at: number, X: number, id?: number) => ({ t: 24, X, Y: 0, at, ...(id ? { id } : {}) });

describe.skipIf(!dbName)("the clean-up of used traps from before a takeover", () => {
  let orm: MikroORM;
  const sql = <R = Record<string, unknown>>(query: string, params: unknown[] = []) =>
    orm.em.fork().execute<R[]>(query, params);

  const clean = async () => {
    await sql(`DELETE FROM bym.save WHERE saveuserid = ${USER}`);
    await sql(`DELETE FROM bym."user" WHERE userid = ${USER}`);
  };

  const yards: Record<string, { type: string; traps: unknown[]; after: unknown[] }> = {
    "9953210": { type: "outpost", traps: [trap(TAKEN - 50, 10), trap(TAKEN, 20, 7)], after: [] },
    "9953211": {
      type: "outpost",
      traps: [trap(TAKEN - 1, 10), trap(TAKEN + 1, 30, 8), trap(TAKEN + 90, 20)],
      after: [trap(TAKEN + 1, 30, 8), trap(TAKEN + 90, 20)],
    },
    "9953212": { type: "main", traps: [trap(TAKEN - 50, 10)], after: [trap(TAKEN - 50, 10)] },
    "9953213": { type: "outpost", traps: [], after: [] },
  };
  const armed = { "5": { id: 5, t: 24, X: 100, Y: 100 } };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("EVENTS_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    await clean();
    await sql(
      `INSERT INTO bym."user" (userid, username, email, password, blocked_users)
       VALUES (?, 'zz_oldtraps', 'zz_oldtraps@test.invalid', 'x', '[]')`,
      [USER]
    );
    for (const [baseid, { type, traps }] of Object.entries(yards)) {
      await sql(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                               takeover_date, created_at, lastupdate_at, buildingdata, firedtraps)
         VALUES (?, ?, ?, ?, '0', '0', 0, 'yard', 0, '[]', to_timestamp(?), now(), now(), ?::jsonb, ?::jsonb)`,
        [USER, USER, baseid, type, TAKEN + 0.4, JSON.stringify(armed), JSON.stringify(traps)]
      );
    }
  });

  afterAll(async () => {
    if (!orm) return;
    await clean();
    await orm.close(true);
  });

  test("drops only an outpost's traps from before its takeover, and a second run changes nothing", async () => {
    for (let run = 0; run < 2; run++) {
      await sql(DROP_OLD_USED_TRAPS_SQL);
      const rows = await sql<{ baseid: string; firedtraps: unknown; buildingdata: unknown }>(
        `SELECT baseid::text, firedtraps, buildingdata FROM bym.save WHERE saveuserid = ?`,
        [USER]
      );
      expect(rows).toHaveLength(Object.keys(yards).length);
      for (const row of rows) {
        expect(row.firedtraps).toEqual(yards[row.baseid]!.after);
        expect(row.buildingdata).toEqual(armed);
      }
    }
  });
});
