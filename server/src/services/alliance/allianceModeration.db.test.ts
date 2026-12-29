import { MikroORM } from "@mikro-orm/postgresql";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import ormConfig from "../../mikro-orm.config.js";
import { listAllianceReports } from "./allianceModeration.js";

/**
 * The open alliance reports the dashboard lists, on a real Postgres.
 * Opt-in: DASHBOARD_TEST_DB names a throwaway database (never `bym`).
 */
const dbName = process.env.DASHBOARD_TEST_DB;
const PLAYER = 996_821;
const [ONE, OTHER, CLOSED] = [996_801, 996_802, 996_803];

describe.skipIf(!dbName || dbName === "bym")("alliance reports", () => {
  let orm: MikroORM;
  const sql = (query: string, params: unknown[] = []) => orm.em.fork().execute(query, params);
  const clean = async () => {
    await sql(`DELETE FROM bym.alliance_report WHERE alliance_id IN (?, ?, ?)`, [ONE, OTHER, CLOSED]);
    await sql(`DELETE FROM bym."user" WHERE userid = ?`, [PLAYER]);
  };

  beforeAll(async () => {
    orm = await MikroORM.init({ ...ormConfig, dbName: dbName!, debug: false });
    await clean();
    await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, 'ally_reporter', 'ally_reporter@test.invalid', 'x', '[]')`, [PLAYER]);
    for (const [id, name, closed] of [[ONE, "One", null], [OTHER, "Other", null], [CLOSED, "Closed", "2026-12-01"]] as const) {
      await sql(`INSERT INTO bym.alliance_report (alliance_id, alliance_name, alliance_desc, reporter_id, reason, closed_at) VALUES (?, ?, 'words', ?, 'rude', ?)`, [id, name, PLAYER, closed]);
    }
  });
  afterAll(async () => {
    await clean();
    await orm.close(true);
  });

  test("one alliance alone, though it is deleted since; a closed one is not listed", async () => {
    const of = async (alliance?: number) => (await listAllianceReports(orm.em.fork(), { alliance, limit: 200 })).map((row) => row.alliance_id);
    expect(await of(ONE)).toEqual([ONE]);
    expect(await of(CLOSED)).toEqual([]);
    expect(await of()).toEqual(expect.arrayContaining([ONE, OTHER]));
    expect(await of()).not.toContain(CLOSED);
    const [row] = await listAllianceReports(orm.em.fork(), { alliance: ONE });
    expect(row).toMatchObject({ name: null, reported_name: "One", reports: 1, reasons: ["rude"] });
  });
});
