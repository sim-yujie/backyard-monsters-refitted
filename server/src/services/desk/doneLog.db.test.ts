import { MikroORM } from "@mikro-orm/postgresql";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import ormConfig from "../../mikro-orm.config.js";
import { DONE_KINDS, parseCursor, readDone, type DoneRow } from "./doneLog.js";

/**
 * "Everything done" on a real Postgres: every record in one list, each row
 * once, page after page, also when many share the same moment.
 * Opt-in: DASHBOARD_TEST_DB names a throwaway database (never `bym`).
 */
const dbName = process.env.DASHBOARD_TEST_DB;
const PLAYER = 996_811;
const OWNER = 996_812;
/** Far ahead, so these rows come first whatever else the database holds. */
const AT = "2090-01-01T00:00:00.123456Z";

describe.skipIf(!dbName)("everything done", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = (query: string, params: unknown[] = []) => em().execute(query, params);
  const clean = async () => {
    for (const table of ["player_repair", "moderation_action", "shiny_award"]) await sql(`DELETE FROM bym.${table} WHERE userid = ?`, [PLAYER]);
    await sql(`DELETE FROM bym.bug_report WHERE userid = ?`, [PLAYER]);
    await sql(`DELETE FROM bym.alliance_admin_action WHERE created_at > '2089-01-01'`);
    await sql(`DELETE FROM bym.event_schedule_log WHERE at > '2089-01-01'`);
    await sql(`DELETE FROM bym.service_account_log WHERE at > '2089-01-01'`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (?, ?)`, [PLAYER, OWNER]);
  };

  beforeAll(async () => {
    orm = await MikroORM.init({ ...ormConfig, dbName: dbName!, debug: false });
    await clean();
    for (const [id, name] of [[PLAYER, "done_player"], [OWNER, "done_owner"]] as const) {
      await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]')`, [id, name, `${name}@test.invalid`]);
    }
    const [report] = await em().execute<{ id: string }[]>(
      `INSERT INTO bym.bug_report (userid, message) VALUES (?, 'x') RETURNING id`,
      [PLAYER]
    );
    for (let i = 0; i < 3; i++) {
      await sql(`INSERT INTO bym.moderation_action (userid, admin_id, action, reason, created_at) VALUES (?, ?, 'mute', ?, ?)`, [PLAYER, OWNER, `spam ${i}`, AT]);
      await sql(`INSERT INTO bym.service_account_log (at, actor, action, summary) VALUES (?, 'key', 'reply', ?)`, [AT, `answered ${i}`]);
    }
    for (const kind of ["shiny", "resources"]) {
      await sql(
        `INSERT INTO bym.player_repair (request_id, userid, username, kind, title, reason, repaired_by, repaired_at) VALUES (?, ?, 'done_player', ?, 'Gave back', 'lost', ?, ?)`,
        [`done-log-${kind}`, PLAYER, kind, OWNER, AT]
      );
    }
    await sql(`INSERT INTO bym.shiny_award (request_id, userid, amount, reason, awarded_by, awarded_at) VALUES ('done-log-shiny', ?, 50, 'lost', ?, ?)`, [PLAYER, OWNER, AT]);
    await sql(`INSERT INTO bym.bug_report_change (bug_report_id, changed_by, new_status, changed_at) VALUES (?, ?, 'fixed', ?)`, [report!.id, OWNER, AT]);
    await sql(`INSERT INTO bym.alliance_admin_action (alliance_id, alliance_name, admin_id, action, detail, created_at) VALUES (1, 'Old', ?, 'rename', 'Old -> New', ?)`, [OWNER, AT]);
    await sql(`INSERT INTO bym.event_schedule_log (at, by_user, action, summary, doc) VALUES (?, ?, 'cancel', 'Cancelled', '{}')`, [AT, OWNER]);
  });
  afterAll(async () => {
    await clean();
    await orm.close(true);
  });

  test("each record comes once, page after page, though all share one moment", async () => {
    const seen: DoneRow[] = [];
    let before = null as ReturnType<typeof parseCursor>;
    for (let i = 0; i < 6; i++) {
      const page = await readDone(em(), null, before, 2);
      seen.push(...page.rows.filter((row) => row.at.startsWith("2090")));
      before = parseCursor(page.next);
      if (page.next !== null) expect(before).not.toBeNull();
      if (!before) break;
    }
    expect(seen).toHaveLength(11);
    expect(new Set(seen.map((row) => `${row.kind}${row.id}`)).size).toBe(11);
    expect([...new Set(seen.map((row) => row.kind))]).toEqual([...DONE_KINDS]);
  });

  test("Shiny given back is shown once, with who and how much", async () => {
    const page = await readDone(em(), null, null, 12);
    const mine = page.rows.filter((row) => row.userid === PLAYER && row.text.includes("lost"));
    expect(mine.map((row) => row.kind)).toEqual(["repairs", "shiny"]);
    expect(mine[1]).toMatchObject({ amount: 50, byName: "done_owner", username: "done_player" });
  });

  test("one kind alone, by its time index", async () => {
    const page = await readDone(em(), "reports", null, 1);
    expect(page.rows[0]).toMatchObject({ kind: "reports", action: "fixed", userid: PLAYER });
    const plan = JSON.stringify(
      await em().transactional(async (tx) => {
        await tx.execute("SET LOCAL enable_seqscan = off");
        return tx.execute(`EXPLAIN SELECT id FROM bym.moderation_action t WHERE (t.created_at, t.id) < (?::timestamptz, 5) ORDER BY t.created_at DESC, t.id DESC LIMIT 41`, [AT]);
      })
    );
    expect(plan).toContain("moderation_action_by_time");
  });
});
