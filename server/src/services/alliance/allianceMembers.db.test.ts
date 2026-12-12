import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { memoryRedis } from "../../testing/memoryRedis.js";

/**
 * The alliance Members tab's "last seen" (owner, 25 Nov 2026 grilling, beta
 * 9) against a real Postgres: every member carries a step, a member who hides
 * their online status shows only 1-4 weeks or over a month, `last_seen_at`
 * itself is never sent, and the roster costs the same few reads at 60
 * members as at 3 (one query per list, built for 4,000-40,000 daily players).
 *
 * Opt-in, like the other `*.db.test.ts`: runs only when ALLIANCE_TEST_DB names
 * a throwaway copy of the `bym` schema, and refuses the shared `bym`. Rows use
 * ids 993_800 and up and are deleted after.
 */
const dbName = process.env.ALLIANCE_TEST_DB;
const enabled = Boolean(dbName) && dbName !== "bym";

let queries = 0;
const orm = enabled
  ? await MikroORM.init({
      ...ormConfig,
      dbName,
      debug: ["query"],
      logger: () => {
        queries += 1;
      },
      pool: { min: 0, max: 4 },
    })
  : null;

const redis = memoryRedis();
mock.module("../../server.js", () => ({
  postgres: {
    orm,
    get em() {
      if (!orm) throw new Error("ALLIANCE_TEST_DB is not set");
      return orm.em.fork();
    },
  },
  redis: { ...redis, publish: async () => 0 },
}));

const { getAllianceMembers } = await import("./allianceMembers.js");
const { myAllianceMembers } = await import("../../controllers/alliance/myAllianceMembers.js");
const { lastActionKey, lastSeenKey } = await import("../user/online.js");

const BASE = 993_800;
const ALLIANCE = BASE + 1;
const LEADER = BASE + 1;
const CROWD = 60;
const USERS = Array.from({ length: CROWD }, (_, i) => BASE + 1 + i);
const DAY = 24 * 60 * 60;

const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => orm!.em.fork().execute<R[]>(query, params);

const clear = async () => {
  await sql(`DELETE FROM bym.alliance WHERE id = ?`, [ALLIANCE]);
  await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${USERS.join(",")})`);
  await sql(`DELETE FROM bym.save WHERE userid IN (${USERS.join(",")})`);
  await sql(`DELETE FROM bym."user" WHERE userid IN (${USERS.join(",")})`);
};

/** A member with a main yard, last seen `days` ago (null: never). */
const addMember = async (userid: number, days: number | null, hidden = false) => {
  const now = Math.floor(Date.now() / 1000);
  await sql(
    `INSERT INTO bym."user" (userid, username, email, password, blocked_users, last_seen_at, hide_online, alliance_id, alliance_role)
     VALUES (?, ?, ?, 'x', '[]', ?, ?, ?, ?)`,
    [
      userid,
      `zz_ls_${userid}`,
      `zz_ls_${userid}@test.invalid`,
      days === null ? null : new Date((now - days * DAY) * 1000),
      hidden,
      ALLIANCE,
      userid === LEADER ? "leader" : "member",
    ]
  );
  const [save] = await sql<{ basesaveid: number }>(
    `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                           takeover_date, created_at, lastupdate_at, worldid, mapversion, mr2upgraded, buildingdata)
     VALUES (?, ?, ?, 'main', 0, '0', 0, 'main', 0, '[]', now(), now(), now(), 'w', 2, true, '{}'::jsonb)
     RETURNING basesaveid`,
    [userid, userid, String(userid)]
  );
  await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [save!.basesaveid, userid]);
};

const markOnline = async (userid: number) => {
  const now = Math.floor(Date.now() / 1000);
  await redis.setex(lastSeenKey(userid), 120, String(now));
  await redis.setex(lastActionKey(userid), 600, String(now));
};

// Once, after both blocks: leaves no test rows behind.
afterAll(async () => {
  if (!orm) return;
  await clear();
  await orm.close(true);
});

describe.skipIf(!enabled)("the alliance Members tab's last seen", () => {
  beforeEach(async () => {
    await clear();
    await sql(
      `INSERT INTO bym.alliance (id, name, leader_userid, leader_name, world_id, created_at) VALUES (?, 'zz_ls_alliance', ?, ?, 'w', now())`,
      [ALLIANCE, LEADER, `zz_ls_${LEADER}`]
    );
  });

  const seenBy = async () => Object.fromEntries((await getAllianceMembers(ALLIANCE)).map((m) => [m.user_id, m.seen]));

  test("each member's step; hidden shows only 1-4 weeks and over a month; last_seen_at never sent", async () => {
    const [online, today, week, weeks, month, never, hidden3, hidden10, hidden40, hiddenOnline] = USERS;
    await addMember(online!, 40);
    await addMember(today!, 0.1);
    await addMember(week!, 3);
    await addMember(weeks!, 10);
    await addMember(month!, 40);
    await addMember(never!, null);
    await addMember(hidden3!, 3, true);
    await addMember(hidden10!, 10, true);
    await addMember(hidden40!, 40, true);
    await addMember(hiddenOnline!, 40, true);
    await markOnline(online!);
    await markOnline(hiddenOnline!);

    expect(await seenBy()).toEqual({
      [online!]: "online",
      [today!]: "today",
      [week!]: "week",
      [weeks!]: "weeks",
      [month!]: "month",
      [never!]: "month",
      [hidden3!]: null,
      [hidden10!]: "weeks",
      [hidden40!]: "month",
      [hiddenOnline!]: null,
    });

    const body = JSON.stringify(await getAllianceMembers(ALLIANCE));
    expect(body).not.toContain("last_seen");
    expect(body).not.toContain("hide_online");
    // The online flag the row's dot reads is unchanged.
    const members = await getAllianceMembers(ALLIANCE);
    expect(members.find((m) => m.user_id === online)?.status.online).toBe(true);
  });

  test("the same number of database reads for 3 members as for 60", async () => {
    for (const userid of USERS.slice(0, 3)) await addMember(userid, 2);
    queries = 0;
    await getAllianceMembers(ALLIANCE);
    const few = queries;

    for (const userid of USERS.slice(3)) await addMember(userid, 12);
    queries = 0;
    const roster = await getAllianceMembers(ALLIANCE);
    expect(roster).toHaveLength(CROWD);
    expect(queries).toBe(few);
    expect(few).toBeGreaterThan(0);
    expect(few).toBeLessThanOrEqual(3);
  });
});

/**
 * The Leader's and Officers' member activity (owner, 9 Dec 2026): helped today
 * (UTC day) and the outposts each member holds, sent to those two ranks only.
 */
describe.skipIf(!enabled)("the alliance Members tab's activity", () => {
  const [leader, officer, member, idle] = USERS as [number, number, number, number];

  /** Gives a member a rank and `count` outposts on their main yard's list. */
  const setUp = async (userid: number, role: string, count: number) => {
    await addMember(userid, 0.1);
    const outposts = Array.from({ length: count }, (_, i) => [100 + i, 200 + i, `op_${userid}_${i}`]);
    await sql(`UPDATE bym."user" SET alliance_role = ? WHERE userid = ?`, [role, userid]);
    await sql(`UPDATE bym.save SET outposts = ?::jsonb WHERE userid = ? AND type = 'main'`, [JSON.stringify(outposts), userid]);
  };

  const helped = (userid: number, day: string, quests: number, helps: number) =>
    sql(
      `INSERT INTO bym.alliance_contribution (alliance_id, userid, day, quest_points, goal_helps) VALUES (?, ?, ?::date, ?, ?)`,
      [ALLIANCE, userid, day, quests, helps]
    );

  /** The Members tab as the given player asks for it, through the route's controller. */
  const askAs = async (userid: number, role: string) => {
    const ctx = { authUser: { userid, alliance_id: ALLIANCE, alliance_role: role }, status: 0, body: null as any };
    await myAllianceMembers(ctx as any, async () => {});
    return ctx.body.members as Record<string, any>[];
  };

  beforeEach(async () => {
    await clear();
    await sql(
      `INSERT INTO bym.alliance (id, name, leader_userid, leader_name, world_id, created_at) VALUES (?, 'zz_ls_alliance', ?, ?, 'w', now())`,
      [ALLIANCE, LEADER, `zz_ls_${LEADER}`]
    );
    await setUp(leader, "leader", 4);
    await setUp(officer, "officer", 1);
    await setUp(member, "member", 0);
    await setUp(idle, "member", 7);
  });

  test("a plain Member never receives activity or outposts", async () => {
    const today = new Date().toISOString().slice(0, 10);
    await helped(officer, today, 2, 0);
    const members = await askAs(member, "member");
    expect(members).toHaveLength(4);
    for (const row of members) expect(row.activity).toBeUndefined();
    const body = JSON.stringify(members);
    expect(body).not.toContain("activity");
    expect(body).not.toContain("outpost");
    expect(body).not.toContain("helped");
  });

  test("an Officer and the Leader receive it, with the right counts", async () => {
    const today = new Date().toISOString().slice(0, 10);
    await helped(officer, today, 2, 0);
    // 35% of one goal (1,000,000 units a goal), and a tiny share that still shows as 1%.
    await helped(member, today, 0, 350_000);
    await helped(leader, today, 0, 40);

    for (const [viewer, role] of [
      [officer, "officer"],
      [leader, "leader"],
    ] as const) {
      const byId = Object.fromEntries((await askAs(viewer, role)).map((m) => [m.user_id, m.activity]));
      expect(byId[leader]).toEqual({ helped_today: true, quests_today: 0, goal_share_today: 1, outposts: 4 });
      expect(byId[officer]).toEqual({ helped_today: true, quests_today: 2, goal_share_today: 0, outposts: 1 });
      expect(byId[member]).toEqual({ helped_today: true, quests_today: 0, goal_share_today: 35, outposts: 0 });
      expect(byId[idle]).toEqual({ helped_today: false, quests_today: 0, goal_share_today: 0, outposts: 7 });
    }
    // The count only: the outposts' places are never sent.
    const body = JSON.stringify(await askAs(leader, "leader"));
    expect(body).not.toContain("op_");
    expect(body).not.toContain('"outposts":[');
  });

  test("today is the UTC day, whatever the hour", async () => {
    await helped(officer, "2026-12-09", 1, 0);
    await helped(member, "2026-12-10", 1, 0);
    const helpedAt = async (iso: string) => {
      const now = Math.floor(Date.parse(iso) / 1000);
      const roster = await getAllianceMembers(ALLIANCE, { activity: true, now });
      return roster.filter((m) => m.activity?.helped_today).map((m) => m.user_id);
    };
    // 23:59:59 UTC on the 9th (already the 10th in Asia): the 9th's help.
    expect(await helpedAt("2026-12-09T23:59:59Z")).toEqual([officer]);
    // 00:00:00 UTC on the 10th (still the 9th in America): the 10th's.
    expect(await helpedAt("2026-12-10T00:00:00Z")).toEqual([member]);
    // A day with no help: nobody.
    expect(await helpedAt("2026-12-11T12:00:00Z")).toEqual([]);
  });

  test("activity costs one read more, however many members", async () => {
    queries = 0;
    await getAllianceMembers(ALLIANCE);
    const plain = queries;
    queries = 0;
    await getAllianceMembers(ALLIANCE, { activity: true });
    expect(queries).toBe(plain + 1);
  });
});
