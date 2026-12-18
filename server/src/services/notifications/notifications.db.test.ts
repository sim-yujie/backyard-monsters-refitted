import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import {
  JOIN_WINDOW_MS,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  NOTIFICATION_LIMIT,
  notifyAndCount,
  recordNotifications,
  unreadNotificationCount,
} from "./notifications.js";

/**
 * The notification list's SQL against a real Postgres (issue #257): the
 * migration's table, the 20-row and 7-day prune, the order, and that marking
 * read never reaches another player's rows.
 *
 * Opt-in: runs only when NOTIF_TEST_DB names a throwaway database with the
 * `bym` schema and the notification migration applied, and refuses the
 * shared `bym` database. Each test clears its two players' rows first.
 */
const dbName = process.env.NOTIF_TEST_DB;

const PLAYER = 992_001;
const OTHER = 992_002;
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const job = (kind: string, id: number) => ({ kind, id, t: 20, at: 100, detail: { level: 2 } });

describe.skipIf(!dbName)("the notification list on a real database (issue #257)", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();

  const clear = async () => {
    await em().getConnection().execute(`DELETE FROM bym.notification WHERE userid IN (?, ?)`, [PLAYER, OTHER]);
    await em().getConnection().execute(`UPDATE bym."user" SET notifications_off = '[]' WHERE userid IN (?, ?)`, [PLAYER, OTHER]);
  };
  const mute = (userid: number, categories: string[]) =>
    em().getConnection().execute(`UPDATE bym."user" SET notifications_off = ?::jsonb WHERE userid = ?`, [
      JSON.stringify(categories),
      userid,
    ]);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("NOTIF_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 2 } });
    for (const userid of [PLAYER, OTHER]) {
      await em().getConnection().execute(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users)
         VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`,
        [userid, `notif_${userid}`, `notif_${userid}@test.invalid`]
      );
    }
  });

  beforeEach(clear);

  afterAll(async () => {
    if (!orm) return;
    await clear();
    await em().getConnection().execute(`DELETE FROM bym."user" WHERE userid IN (?, ?)`, [PLAYER, OTHER]);
    await orm.close(true);
  });

  test("a live answer writes a row per kind, newest first, with the jobs as they were", async () => {
    const unread = await notifyAndCount(em(), PLAYER, null, "jobs", [job("upgrade", 1), job("build", 2), job("upgrade", 3)]);
    expect(unread).toBe(2);
    const list = await listNotifications(em(), PLAYER);
    // Written in one moment: the later row (the second kind) lists first.
    expect(list.map((one) => one.jobs)).toEqual([[job("build", 2)], [job("upgrade", 1), job("upgrade", 3)]]);
    expect(list.every((one) => one.kind === "jobs" && one.baseid === null && !one.read)).toBe(true);
    expect(list[0]!.id).toBeGreaterThan(list[1]!.id);
  });

  test("keeps the newest 20 and nothing older than 7 days", async () => {
    const now = new Date();
    await recordNotifications(em(), PLAYER, null, "away", [[job("upgrade", 99)]], new Date(now.getTime() - 8 * DAY));
    // Two hours apart, so none joins the one before (a row of the last hour would).
    for (let index = 0; index < 25; index++) {
      await recordNotifications(em(), PLAYER, "3511", "jobs", [[job("upgrade", index)]], new Date(now.getTime() - (25 - index) * 2 * HOUR));
    }
    const list = await listNotifications(em(), PLAYER);
    expect(list).toHaveLength(NOTIFICATION_LIMIT);
    expect(list.map((one) => (one.jobs[0] as { id: number }).id)).toEqual(
      Array.from({ length: 20 }, (_, index) => 24 - index)
    );
    const [{ count }] = await em().getConnection().execute(`SELECT count(*)::int AS count FROM bym.notification WHERE userid = ?`, [PLAYER]);
    expect(count).toBe(NOTIFICATION_LIMIT);
  });

  test("a row past 7 days is neither listed nor counted before the next write prunes it", async () => {
    await em().getConnection().execute(
      `INSERT INTO bym.notification (userid, kind, jobs, created_at) VALUES (?, 'jobs', '[]', now() - interval '8 days')`,
      [PLAYER]
    );
    expect(await listNotifications(em(), PLAYER)).toEqual([]);
    expect(await unreadNotificationCount(em(), PLAYER)).toBe(0);
  });

  test("marking read is the caller's alone", async () => {
    await notifyAndCount(em(), PLAYER, null, "jobs", [job("upgrade", 1), job("build", 2)]);
    await notifyAndCount(em(), OTHER, null, "jobs", [job("upgrade", 5)]);
    const [first] = await listNotifications(em(), PLAYER);
    const [theirs] = await listNotifications(em(), OTHER);

    // Another player's id marks nothing.
    await markNotificationRead(em(), PLAYER, theirs!.id);
    expect(await unreadNotificationCount(em(), OTHER)).toBe(1);

    await markNotificationRead(em(), PLAYER, first!.id);
    expect(await unreadNotificationCount(em(), PLAYER)).toBe(1);
    expect((await listNotifications(em(), PLAYER)).map((one) => one.read)).toEqual([true, false]);

    await markAllNotificationsRead(em(), PLAYER);
    expect(await unreadNotificationCount(em(), PLAYER)).toBe(0);
    expect(await unreadNotificationCount(em(), OTHER)).toBe(1);
  });

  test("a category turned off is stored but not shown or counted, and comes back when turned on", async () => {
    await mute(PLAYER, ["buildings"]);
    await notifyAndCount(em(), PLAYER, null, "away", [job("upgrade", 1), job("yardAttacked", 2)]);
    expect(await notifyAndCount(em(), PLAYER, null, "jobs", [job("upgrade", 3)])).toBe(1);
    const list = await listNotifications(em(), PLAYER);
    expect(list.map((one) => one.jobs)).toEqual([[job("yardAttacked", 2)]]);
    // Another player's choice is theirs: nothing muted for them.
    await notifyAndCount(em(), OTHER, null, "jobs", [job("upgrade", 5)]);
    expect(await unreadNotificationCount(em(), OTHER)).toBe(1);

    await mute(PLAYER, []);
    const back = await listNotifications(em(), PLAYER);
    expect(back.map((one) => [one.jobs, one.read])).toEqual([
      // Written while muted: already read, so it never lit the bell.
      [[job("upgrade", 3)], true],
      [[job("upgrade", 1), job("yardAttacked", 2)], false],
    ]);
  });

  test("a muted noisy category never pushes the shown rows out", async () => {
    await mute(PLAYER, ["buildings"]);
    const now = new Date();
    for (let index = 0; index < 5; index++) {
      await recordNotifications(em(), PLAYER, null, "jobs", [[job("train", index)]], new Date(now.getTime() - (6 - index) * 2 * HOUR));
    }
    for (let index = 0; index < 30; index++) {
      await recordNotifications(em(), PLAYER, null, "jobs", [[job("upgrade", index)]], new Date(now.getTime() - (30 - index) * 1000));
    }
    const list = await listNotifications(em(), PLAYER);
    expect(list.map((one) => (one.jobs[0] as { id: number }).id)).toEqual([4, 3, 2, 1, 0]);
    const [{ count }] = await em().getConnection().execute(`SELECT count(*)::int AS count FROM bym.notification WHERE userid = ?`, [PLAYER]);
    expect(count).toBe(5 + NOTIFICATION_LIMIT);
  });

  describe("joined rows (owner, desk 18 Dec 2026: Alerts C Digest)", () => {
    const at = (ago: number): Date => new Date(Date.now() - ago);
    const rows = async (userid = PLAYER) =>
      (await em().getConnection().execute(
        `SELECT id, baseid, jobs, read_at, created_at FROM bym.notification WHERE userid = ? ORDER BY created_at DESC, id DESC`,
        [userid],
      )) as { id: string; baseid: string | null; jobs: { kind: string; id: number }[]; read_at: Date | null; created_at: Date }[];

    test("a live batch joins the newest unread row of its kind on its yard from the last hour, which moves to now", async () => {
      await recordNotifications(em(), PLAYER, null, "jobs", [[job("repair", 1)]], at(50 * MINUTE));
      // Read, so the next repairs start a row of their own.
      const [first] = await rows();
      await markNotificationRead(em(), PLAYER, Number(first!.id));
      await recordNotifications(em(), PLAYER, null, "jobs", [[job("repair", 2), job("repair", 3)]], at(20 * MINUTE));
      await recordNotifications(em(), PLAYER, null, "jobs", [[job("build", 9)]], at(10 * MINUTE));
      const now = new Date();
      expect(await notifyAndCount(em(), PLAYER, null, "jobs", [job("repair", 4), job("build", 10)])).toBe(2);
      const after = await rows();
      // The newest repair row (20 min ago) took the repair and the build row the build, both moved to now
      // (the build row, written later, first); the read repair row of 50 min ago is left as it was.
      expect(after.map((one) => one.jobs.map((entry) => entry.id))).toEqual([[9, 10], [2, 3, 4], [1]]);
      for (const one of after.slice(0, 2)) expect(Math.abs(new Date(one.created_at).getTime() - now.getTime())).toBeLessThan(5_000);
      expect(Math.abs(new Date(after[2]!.created_at).getTime() - at(50 * MINUTE).getTime())).toBeLessThan(5_000);
    });

    test("a read row, another yard, another kind of job, or a row over an hour old gets a new row", async () => {
      await recordNotifications(em(), PLAYER, null, "jobs", [[job("upgrade", 1)]], at(10 * MINUTE));
      await markAllNotificationsRead(em(), PLAYER);
      await notifyAndCount(em(), PLAYER, null, "jobs", [job("upgrade", 2)]);
      expect(await rows()).toHaveLength(2);

      await notifyAndCount(em(), PLAYER, "3511", "jobs", [job("upgrade", 3)]);
      await notifyAndCount(em(), PLAYER, null, "jobs", [job("fortify", 4)]);
      expect((await rows()).map((one) => [one.baseid, one.jobs.map((entry) => entry.id)])).toEqual([
        [null, [4]],
        ["3511", [3]],
        [null, [2]],
        [null, [1]],
      ]);

      await recordNotifications(em(), OTHER, null, "jobs", [[job("repair", 5)]], at(JOIN_WINDOW_MS + MINUTE));
      await notifyAndCount(em(), OTHER, null, "jobs", [job("repair", 6)]);
      expect((await rows(OTHER)).map((one) => one.jobs.map((entry) => entry.id))).toEqual([[6], [5]]);
    });

    test("an attack, an away row and a muted batch never join", async () => {
      await notifyAndCount(em(), PLAYER, null, "jobs", [job("yardAttacked", 1)]);
      await notifyAndCount(em(), PLAYER, null, "jobs", [job("yardAttacked", 2)]);
      await notifyAndCount(em(), PLAYER, null, "away", [job("repair", 3)]);
      await notifyAndCount(em(), PLAYER, null, "away", [job("repair", 4)]);
      expect(await rows()).toHaveLength(4);

      await clear();
      await notifyAndCount(em(), PLAYER, null, "jobs", [job("repair", 5)]);
      await mute(PLAYER, ["buildings"]);
      await notifyAndCount(em(), PLAYER, null, "jobs", [job("repair", 6)]);
      const after = await rows();
      expect(after.map((one) => [one.jobs.map((entry) => entry.id), one.read_at === null])).toEqual([
        // Written already read (nothing it says is wanted), apart from the unread one.
        [[6], false],
        [[5], true],
      ]);
    });

    test("the 20-row limit no longer fills with near-identical rows", async () => {
      await recordNotifications(em(), PLAYER, null, "achievement", [[job("achievement", 1)]], at(2 * HOUR));
      for (let index = 0; index < 30; index++) {
        await recordNotifications(em(), PLAYER, null, "jobs", [[job("repair", 100 + index)]], at((30 - index) * MINUTE));
      }
      const list = await listNotifications(em(), PLAYER);
      expect(list.map((one) => one.kind)).toEqual(["jobs", "achievement"]);
      expect(list[0]!.jobs).toHaveLength(30);
      expect(await unreadNotificationCount(em(), PLAYER)).toBe(2);
    });
  });
});
