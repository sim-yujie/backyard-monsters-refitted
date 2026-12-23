import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { AllianceType } from "../../enums/Alliance.js";
import { memoryRedis } from "../../testing/memoryRedis.js";

/**
 * Alliance points, goals, stars and territory against a real Postgres
 * (`allianceProgress.ts`). Opt-in: runs only when ALLIANCE_TEST_DB names a
 * throwaway copy with the 20261124 migration run; refuses `bym`. Rows use
 * ids 993_900 and up and are deleted after.
 */
const dbName = process.env.ALLIANCE_TEST_DB;
const enabled = Boolean(dbName) && dbName !== "bym";

const orm = enabled ? await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 5 } }) : null;

mock.module("../../server.js", () => ({
  postgres: {
    orm,
    get em() {
      if (!orm) throw new Error("ALLIANCE_TEST_DB is not set");
      return orm.em.fork();
    },
  },
  redis: { ...memoryRedis(), publish: async () => 0 },
}));

const progress = await import("./allianceProgress.js");
const { productionScheduleOfUser } = await import("./productionHistory.js");
const { getAllianceMessages } = await import("./allianceMessages.js");
const { autobankOwner } = await import("../maproom/v2/autobank.js");

const BASE = 993_900;
const LEADER = BASE + 1;
const MEMBER = BASE + 2;
const OUTSIDER = BASE + 3;
const USERS = [LEADER, MEMBER, OUTSIDER];
const ALLIANCE = BASE + 1;
const OUTPOST = BASE * 10 + 7;
// A Wednesday, so the week has begun (Monday 2026-11-09).
const NOW = Date.parse("2026-11-11T12:00:00Z") / 1000;

const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) =>
  orm!.em.fork().execute<R[]>(query, params);
const em = () => orm!.em.fork();

const clear = async () => {
  await sql(`DELETE FROM bym.alliance_message WHERE alliance_id = ?`, [ALLIANCE]);
  await sql(`DELETE FROM bym.alliance WHERE id = ?`, [ALLIANCE]);
  await sql(`DELETE FROM bym.save WHERE saveuserid IN (${USERS.join(",")})`);
  await sql(`DELETE FROM bym."user" WHERE userid IN (${USERS.join(",")})`);
  await sql(`DELETE FROM bym.job_run WHERE job = ?`, [progress.TERRITORY_JOB]);
  await sql(`DELETE FROM bym.alliance_defence_credit WHERE outpost IN (?, ?)`, [OUTPOST, OUTPOST + 1]);
};

const alliance = async () =>
  (await sql<{ points: number; points_spent: number; stars: Record<string, number> }>(
    `SELECT points, points_spent, stars FROM bym.alliance WHERE id = ?`,
    [ALLIANCE]
  ))[0]!;

describe.skipIf(!enabled)("alliance progress", () => {
  beforeEach(async () => {
    await clear();
    for (const userid of USERS) {
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users, last_seen_at)
         VALUES (?, ?, ?, 'x', '[]', now())`,
        [userid, `zz_ap_${userid}`, `zz_ap_${userid}@test.invalid`]
      );
    }
    await sql(
      `INSERT INTO bym.alliance (id, name, leader_userid, leader_name, world_id, created_at, type)
       VALUES (?, ?, ?, ?, 'w', now(), ?)`,
      [ALLIANCE, `zz_ap_${ALLIANCE}`, LEADER, `zz_ap_${LEADER}`, AllianceType.MIDAS]
    );
    await sql(`UPDATE bym."user" SET alliance_id = ?, alliance_role = 'leader' WHERE userid = ?`, [ALLIANCE, LEADER]);
    await sql(`UPDATE bym."user" SET alliance_id = ?, alliance_role = 'member' WHERE userid = ?`, [ALLIANCE, MEMBER]);
  });

  afterAll(async () => {
    await clear();
    await orm?.close();
  });

  test("daily quests pay no points; each counts 1 towards Finish daily quests and marks the member as helping", async () => {
    await progress.setGoal(em(), LEADER, "dailyQuests", "easy", NOW);
    for (let i = 0; i < 4; i++) await progress.creditDailyQuest(em(), MEMBER, NOW);
    expect(Number((await alliance()).points)).toBe(0);
    const view = await progress.progressView(em(), ALLIANCE, AllianceType.MIDAS, NOW);
    expect(view.today).toMatchObject({ contributed: 1, members: 2, points_today: 0 });
    expect(view.goals[0]).toMatchObject({ kind: "dailyQuests", progress: 4, target: 100, points: 15 });
    expect(view.top_helpers[0]).toMatchObject({ userid: MEMBER, quests: 4 });
  });

  test("a feed line naming the leader goes through while their goal waits for the alliance row (deadlock, live 30 Nov and 7 Dec)", async () => {
    // Live: one transaction held the alliance row and wrote a feed line by the leader; the
    // leader's goal had locked their user row and waited for the alliance row. The line's foreign
    // key check waited on the user row lock: each waited on the other.
    let goal: Promise<unknown> | undefined;
    await em().transactional(async (tx) => {
      await tx.execute(`SELECT id FROM bym.alliance WHERE id = ? FOR UPDATE`, [ALLIANCE]);
      goal = progress.setGoal(em(), LEADER, "tribeDestroy", "easy", NOW);
      goal.catch(() => {});
      // Until the goal waits for the alliance row (it has the leader's row by then).
      for (let i = 0; i < 100; i++) {
        const [row] = await sql<{ n: number }>(
          `SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE '%FROM bym.alliance WHERE id%FOR UPDATE%'`
        );
        if (Number(row?.n) > 0) break;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await tx.execute(`SET LOCAL lock_timeout = '3s'`);
      await tx.execute(
        `INSERT INTO bym.alliance_message (alliance_id, user_id, body, message_type, created_at) VALUES (?, ?, '{}', 'goal_set', now())`,
        [ALLIANCE, LEADER]
      );
    });
    await goal;
    const [set] = await sql(`SELECT count(*)::int AS n FROM bym.alliance_goal WHERE alliance_id = ?`, [ALLIANCE]);
    expect(Number(set!.n)).toBe(1);
  });

  test("a goal pays once when reached; members cannot set goals; the menu gives each tier's target and points", async () => {
    await expect(progress.setGoal(em(), MEMBER, "tribeDestroy", "easy", NOW)).rejects.toThrow("Leader and Officers");
    await progress.setGoal(em(), LEADER, "tribeDestroy", "easy", NOW);
    await expect(progress.setGoal(em(), LEADER, "tribeDestroy", "hard", NOW)).rejects.toThrow("already set");
    await progress.addGoalProgress(em(), MEMBER, { tribeDestroy: 100 }, NOW);
    expect(Number((await alliance()).points)).toBe(0);
    await progress.addGoalProgress(em(), MEMBER, { tribeDestroy: 60 }, NOW);
    await progress.addGoalProgress(em(), MEMBER, { tribeDestroy: 60 }, NOW);
    expect(Number((await alliance()).points)).toBe(15);
    const view = await progress.progressView(em(), ALLIANCE, AllianceType.MIDAS, NOW);
    expect(view.goals[0]).toMatchObject({ kind: "tribeDestroy", progress: 200, done: true, removable: false });
    expect(view.top_helpers[0]).toMatchObject({ userid: MEMBER });
    // Paid today by the clock (`done_at` is the database's now()).
    const today = await progress.progressView(em(), ALLIANCE, AllianceType.MIDAS, Math.floor(Date.now() / 1000));
    expect(today.today.points_today).toBe(15);
    const tribes = view.goal_menu.find((g) => g.kind === "tribeDestroy")!;
    expect(tribes.tiers.map((t) => [t.target, t.points])).toEqual([
      [200, 15],
      [2_750, 37],
      [4_000, 70],
    ]);
  });

  test("a goal set at an older target keeps its stored target; only goals set after a change use the new ones", async () => {
    // Set this week at the 24 Nov Hard target (10,000 tribe yards), before the 19 Dec sizes.
    await sql(
      `INSERT INTO bym.alliance_goal (alliance_id, week, kind, tier, target, points, set_by)
       VALUES (?, ?::date, 'tribeDestroy', 'hard', 10000, 70, ?)`,
      [ALLIANCE, progress.weekOf(NOW), LEADER]
    );
    await progress.addGoalProgress(em(), MEMBER, { tribeDestroy: 4_000 }, NOW);
    expect(Number((await alliance()).points)).toBe(0);
    await progress.addGoalProgress(em(), MEMBER, { tribeDestroy: 6_000 }, NOW);
    expect(Number((await alliance()).points)).toBe(70);
    const view = await progress.progressView(em(), ALLIANCE, AllianceType.MIDAS, NOW);
    expect(view.goals[0]).toMatchObject({ kind: "tribeDestroy", tier: "hard", target: 10_000, progress: 10_000, done: true });
    // The menu offers the new numbers for the next one.
    const tribes = view.goal_menu.find((g) => g.kind === "tribeDestroy")!;
    expect(tribes.tiers.find((t) => t.tier === "hard")!.target).toBe(4_000);
    await progress.setGoal(em(), LEADER, "loot", "hard", NOW);
    const [loot] = await sql<{ target: string }>(`SELECT target FROM bym.alliance_goal WHERE alliance_id = ? AND kind = 'loot'`, [ALLIANCE]);
    expect(Number(loot!.target)).toBe(45_000_000_000);
  });

  test("one tribe yard on a Hard goal (4,000) still counts the member as helping", async () => {
    await progress.setGoal(em(), LEADER, "tribeDestroy", "hard", NOW);
    await progress.addGoalProgress(em(), MEMBER, { tribeDestroy: 1 }, NOW);
    const view = await progress.progressView(em(), ALLIANCE, AllianceType.MIDAS, NOW);
    expect(view.today.contributed).toBe(1);
    expect(view.today.helped_ids).toEqual([MEMBER]);
    expect(view.top_helpers[0]).toMatchObject({ userid: MEMBER, goal_share: 0 });
    // Shares are per million of a goal: half the 4,000 is 50% of a goal.
    await progress.addGoalProgress(em(), MEMBER, { tribeDestroy: 1_999 }, NOW);
    const half = await progress.progressView(em(), ALLIANCE, AllianceType.MIDAS, NOW);
    expect(half.top_helpers[0]).toMatchObject({ userid: MEMBER, goal_share: 50 });
  });

  test("an old Hatch monsters goal (off the menu since 12 Nov) is ignored: cannot be set, gains nothing, not shown, takes no slot", async () => {
    const week = progress.weekOf(NOW);
    await sql(
      `INSERT INTO bym.alliance_goal (alliance_id, week, kind, tier, target, points, set_by, progress)
       VALUES (?, ?::date, 'hatch', 'easy', 18000, 15, ?, 500)`,
      [ALLIANCE, week, LEADER]
    );
    await sql(
      `INSERT INTO bym.alliance_message (alliance_id, user_id, body, message_type, created_at)
       VALUES (?, ?, ?, 'goal_set', now()), (?, ?, ?, 'goal_set', now())`,
      [
        ALLIANCE, LEADER, JSON.stringify({ kind: "hatch", tier: "easy" }),
        ALLIANCE, LEADER, JSON.stringify({ kind: "loot", tier: "easy" }),
      ]
    );
    await expect(progress.setGoal(em(), LEADER, "hatch", "easy", NOW)).rejects.toThrow("not on your menu");
    // Hatching adds nothing to it, even fed straight in.
    progress.noteAllianceEvents(MEMBER, { hatch: 5, "hatch:C1": 5 });
    expect(progress.pendingAllianceEvents(MEMBER)?.hatch ?? 0).toBe(0);
    await progress.addGoalProgress(em(), MEMBER, { hatch: 20_000 }, NOW);
    const [stored] = await sql<{ progress: number; done_at: Date | null }>(
      `SELECT progress, done_at FROM bym.alliance_goal WHERE alliance_id = ? AND kind = 'hatch'`,
      [ALLIANCE]
    );
    expect(Number(stored!.progress)).toBe(500);
    expect(stored!.done_at).toBeNull();
    expect(Number((await alliance()).points)).toBe(0);
    // Not shown, not on the menu.
    const view = await progress.progressView(em(), ALLIANCE, AllianceType.MIDAS, NOW);
    expect(view.goals).toEqual([]);
    expect(view.goal_menu.some((g) => g.kind === "hatch")).toBe(false);
    // It takes no slot: all five can still be set.
    for (const kind of ["tribeDestroy", "takeover", "attackWin", "loot", "upgrade"]) {
      await progress.setGoal(em(), LEADER, kind, "easy", NOW);
    }
    await expect(progress.setGoal(em(), LEADER, "catapultHit", "easy", NOW)).rejects.toThrow("Up to 5");
    expect((await progress.progressView(em(), ALLIANCE, AllianceType.MIDAS, NOW)).goals).toHaveLength(5);
    // Its old "goal set" line is left out of the feed; the loot one stays.
    const feed = await getAllianceMessages(ALLIANCE, em());
    const goalLines = feed.filter((m) => String(m.messageType) === "goal_set").map((m) => m.body);
    expect(goalLines).toEqual([expect.stringContaining("Loot resources (Easy)")]);
  });

  test("a cancelled upgrade takes its count back, never below 0, and never off a goal already done", async () => {
    await progress.setGoal(em(), LEADER, "upgrade", "easy", NOW);
    const goal = async () => (await progress.progressView(em(), ALLIANCE, AllianceType.MIDAS, NOW)).goals[0]!;
    await progress.addGoalProgress(em(), MEMBER, { upgrade: 2 }, NOW);
    await progress.addGoalProgress(em(), MEMBER, { upgrade: -1 }, NOW);
    expect((await goal()).progress).toBe(1);
    await progress.addGoalProgress(em(), MEMBER, { upgrade: -5 }, NOW);
    expect((await goal()).progress).toBe(0);
    // Only upgrades go back.
    await progress.setGoal(em(), LEADER, "catapultHit", "easy", NOW);
    await progress.addGoalProgress(em(), MEMBER, { catapultHit: 3 }, NOW);
    await progress.addGoalProgress(em(), MEMBER, { catapultHit: -3 }, NOW);
    const hits = (await progress.progressView(em(), ALLIANCE, AllianceType.MIDAS, NOW)).goals[1]!;
    expect(hits.progress).toBe(3);
    await progress.addGoalProgress(em(), MEMBER, { upgrade: 90 }, NOW);
    await progress.addGoalProgress(em(), MEMBER, { upgrade: -1 }, NOW);
    expect(await goal()).toMatchObject({ progress: 90, done: true });
    expect(Number((await alliance()).points)).toBe(15);
  });

  test("lighting a star spends points and records the members' old factor", async () => {
    await expect(progress.lightStar(em(), LEADER, "wormzer", NOW)).rejects.toThrow("more points");
    await sql(`UPDATE bym.alliance SET points = 100 WHERE id = ?`, [ALLIANCE]);
    await expect(progress.lightStar(em(), MEMBER, "wormzer", NOW)).rejects.toThrow("Leader and Officers");
    await expect(progress.lightStar(em(), LEADER, "fang", NOW)).rejects.toThrow("not your alliance");
    const before = (await productionScheduleOfUser(em(), MEMBER)).current;
    await progress.lightStar(em(), LEADER, "wormzer", NOW);
    const after = await alliance();
    expect(Number(after.points_spent)).toBe(20);
    expect(after.stars).toEqual({ wormzer: 1 });
    const schedule = await productionScheduleOfUser(em(), MEMBER);
    expect(schedule.past).toEqual([{ until: NOW, factor: before }]);
    expect(schedule.current).toBeGreaterThan(before);
  });

  test("the Leader or an Officer removes any unfinished goal; its slot frees and its kind can be set again from zero", async () => {
    await progress.setGoal(em(), LEADER, "tribeDestroy", "easy", NOW);
    await progress.setGoal(em(), LEADER, "loot", "easy", NOW);
    await progress.setGoal(em(), LEADER, "hold", "easy", NOW);
    await progress.addGoalProgress(em(), MEMBER, { tribeDestroy: 50 }, NOW);
    const goals = async () => (await progress.progressView(em(), ALLIANCE, AllianceType.MIDAS, NOW)).goals;
    const id = (kind: string) => async () => (await goals()).find((g) => g.kind === kind)!.id;
    expect(await goals()).toEqual([
      expect.objectContaining({ kind: "tribeDestroy", progress: 50, removable: true }),
      expect.objectContaining({ kind: "loot", progress: 0, removable: true }),
      expect.objectContaining({ kind: "hold", removable: true }),
    ]);
    // A member cannot remove one; the role is checked on the server.
    const tribes = await id("tribeDestroy")();
    await expect(progress.removeGoal(em(), MEMBER, tribes, NOW)).rejects.toThrow("Leader and Officers");
    // An Officer can, even with progress on it (the progress is lost).
    await sql(`UPDATE bym."user" SET alliance_role = 'officer' WHERE userid = ?`, [MEMBER]);
    await progress.removeGoal(em(), MEMBER, tribes, NOW);
    await progress.removeGoal(em(), LEADER, await id("hold")(), NOW);
    expect((await goals()).map((g) => g.kind)).toEqual(["loot"]);
    // Removed again: gone.
    await expect(progress.removeGoal(em(), LEADER, tribes, NOW)).rejects.toThrow("no longer set");
    // A removed goal gains nothing.
    await progress.addGoalProgress(em(), MEMBER, { tribeDestroy: 500 }, NOW);
    expect(Number((await alliance()).points)).toBe(0);
    // Its kind is free again on the menu, and starts from zero under a new id.
    const used = async () =>
      (await progress.progressView(em(), ALLIANCE, AllianceType.MIDAS, NOW)).goal_menu.filter((g) => g.used).map((g) => g.kind).sort();
    expect(await used()).toEqual(["loot"]);
    await progress.setGoal(em(), LEADER, "tribeDestroy", "medium", NOW);
    const again = (await goals()).find((g) => g.kind === "tribeDestroy")!;
    expect(again).toMatchObject({ tier: "medium", progress: 0, done: false });
    expect(again.id).not.toBe(tribes);
    expect(await used()).toEqual(["loot", "tribeDestroy"]);
    // One that is set cannot be set twice.
    await expect(progress.setGoal(em(), LEADER, "tribeDestroy", "easy", NOW)).rejects.toThrow("already set this week");
    await progress.removeGoal(em(), LEADER, again.id, NOW);
    for (const kind of ["takeover", "attackWin", "defenceWin", "upgrade"]) await progress.setGoal(em(), LEADER, kind, "easy", NOW);
    expect(await goals()).toHaveLength(5);
    await expect(progress.setGoal(em(), LEADER, "catapultHit", "easy", NOW)).rejects.toThrow("Up to 5");
    // A finished goal stays.
    await progress.addGoalProgress(em(), MEMBER, { loot: 450_000_000 }, NOW);
    const loot = (await goals()).find((g) => g.kind === "loot")!;
    expect(loot).toMatchObject({ done: true, removable: false });
    await expect(progress.removeGoal(em(), LEADER, loot.id, NOW)).rejects.toThrow("finished goal stays");
    // And is never paid twice in a week.
    await expect(progress.setGoal(em(), LEADER, "loot", "easy", NOW)).rejects.toThrow("already set this week");
    // Next week every kind is free again.
    const nextWeek = NOW + 7 * 86_400;
    await progress.setGoal(em(), LEADER, "tribeDestroy", "easy", nextWeek);
    expect((await progress.progressView(em(), ALLIANCE, AllianceType.MIDAS, nextWeek)).goal_menu.find((g) => g.kind === "tribeDestroy")!.used).toBe(true);
    expect((await progress.progressView(em(), ALLIANCE, AllianceType.MIDAS, nextWeek)).goal_menu.find((g) => g.kind === "loot")!.used).toBe(false);
  });

  test("a removed Hold goal is not settled by the Monday tally", async () => {
    await progress.setGoal(em(), LEADER, "hold", "easy", NOW);
    const [goal] = (await progress.progressView(em(), ALLIANCE, AllianceType.MIDAS, NOW)).goals;
    await progress.removeGoal(em(), LEADER, goal!.id, NOW);
    await sql(`UPDATE bym.alliance_goal SET target = 0 WHERE id = ?`, [goal!.id]);
    const monday = Date.parse("2026-11-16T01:00:00Z") / 1000;
    await progress.runTerritoryTally(em(), monday);
    const [row] = await sql<{ done_at: Date | null }>(`SELECT done_at FROM bym.alliance_goal WHERE id = ?`, [goal!.id]);
    expect(row!.done_at).toBeNull();
    expect(Number((await alliance()).points)).toBe(0);
  });

  test("the territory tally counts members' outposts once a day; the board ranks them", async () => {
    await sql(
      `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                             takeover_date, created_at, lastupdate_at, worldid, mapversion, mr2upgraded)
       VALUES (?, ?, ?, 'outpost', 0, '0', 0, 'o', 0, '[]', now(), now(), now(), 'w', 2, true)`,
      [MEMBER, MEMBER, String(BASE * 10 + 1)]
    );
    expect(await progress.runTerritoryTally(em(), NOW)).toBeGreaterThan(0);
    expect(await progress.runTerritoryTally(em(), NOW)).toBeNull();
    const board = await progress.territoryBoard(em(), AllianceType.MIDAS, NOW, 1000);
    expect(board.find((r) => r.alliance_id === ALLIANCE)).toMatchObject({ month: 1, all_time: 1 });
    await sql(`DELETE FROM bym.save WHERE saveuserid = ?`, [MEMBER]);
  });

  test("a banned member is on no board: their outposts do not count and they are not a top helper (29 Nov 2026)", async () => {
    for (let i = 0; i < 2; i++) {
      await sql(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                               takeover_date, created_at, lastupdate_at, worldid, mapversion, mr2upgraded)
         VALUES (?, ?, ?, 'outpost', 0, '0', 0, 'o', 0, '[]', now(), now(), now(), 'w', 2, true)`,
        [MEMBER, MEMBER, String(BASE * 10 + 50 + i)]
      );
    }
    for (let i = 0; i < 3; i++) await progress.creditDailyQuest(em(), MEMBER, NOW);
    await progress.creditDailyQuest(em(), LEADER, NOW);
    expect(await progress.heldOutposts(em(), ALLIANCE)).toBe(2);

    await sql(`UPDATE bym."user" SET banned = true WHERE userid = ?`, [MEMBER]);
    expect(await progress.heldOutposts(em(), ALLIANCE)).toBe(0);
    const view = await progress.progressView(em(), ALLIANCE, AllianceType.MIDAS, NOW);
    expect(view.top_helpers.map((h: { userid: number }) => h.userid)).toEqual([LEADER]);
    expect(await progress.runTerritoryTally(em(), NOW)).toBeGreaterThan(0);
    const board = await progress.territoryBoard(em(), AllianceType.MIDAS, NOW, 1000);
    expect(board.find((r) => r.alliance_id === ALLIANCE)).toMatchObject({ month: 0, all_time: 0 });
    await sql(`DELETE FROM bym.save WHERE saveuserid = ?`, [MEMBER]);
  });

  test("an outpost defence counts once per attacker per outpost per day, only if it held, never from a mate", async () => {
    const queued = () => progress.pendingAllianceEvents(MEMBER)?.outpostDefended ?? 0;
    const start = queued();
    const defend = (attacker: number, damage: number, outpost = OUTPOST, now = NOW) =>
      progress.noteOutpostDefended(em(), { userid: MEMBER, outpost }, attacker, damage, now);
    // Lost (the outpost was wrecked): nothing.
    expect(await defend(OUTSIDER, 100)).toBe(false);
    // A mate attacking: nothing.
    expect(await defend(LEADER, 0)).toBe(false);
    expect(queued()).toBe(start);
    // Held against an outsider: once.
    expect(await defend(OUTSIDER, 0)).toBe(true);
    expect(queued()).toBe(start + 1);
    // The same attacker on the same outpost the same day: nothing more.
    expect(await defend(OUTSIDER, 0)).toBe(false);
    expect(queued()).toBe(start + 1);
    // Another outpost, or the next day: counts again.
    expect(await defend(OUTSIDER, 0, OUTPOST + 1)).toBe(true);
    expect(await defend(OUTSIDER, 0, OUTPOST, NOW + 86_400)).toBe(true);
    expect(queued()).toBe(start + 3);
  });

  test("stars 5-10 cost double the launch price; stars already lit stay (19 Nov 2026)", async () => {
    await sql(`UPDATE bym.alliance SET points = 1000, stars = '{"wormzer": 4}'::jsonb, points_spent = 120 WHERE id = ?`, [
      ALLIANCE,
    ]);
    const lit = await progress.lightStar(em(), LEADER, "wormzer", NOW);
    expect(lit.price).toBe(120);
    const after = await alliance();
    expect(Number(after.points_spent)).toBe(240);
    expect(after.stars).toEqual({ wormzer: 5 });
  });

  test("Hold outposts cannot be set at a target the alliance already holds (19 Nov 2026)", async () => {
    const outposts = async (n: number) => {
      for (let i = 0; i < n; i++) {
        await sql(
          `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                                 takeover_date, created_at, lastupdate_at, worldid, mapversion, mr2upgraded)
           VALUES (?, ?, ?, 'outpost', 0, '0', 0, 'o', 0, '[]', now(), now(), now(), 'w', 2, true)`,
          [MEMBER, MEMBER, String(BASE * 10 + 100 + i)]
        );
      }
    };
    // Midas Easy is 90 outposts.
    await outposts(90);
    expect(await progress.heldOutposts(em(), ALLIANCE)).toBe(90);
    await expect(progress.setGoal(em(), LEADER, "hold", "easy", NOW)).rejects.toThrow("already holds 90 outposts");
    // Medium (1,200 since 24 Nov) is still to reach: allowed.
    await progress.setGoal(em(), LEADER, "hold", "medium", NOW);
    // Removed and set again, it still cannot drop to a target already met.
    const [goal] = await sql<{ id: number }>(`SELECT id FROM bym.alliance_goal WHERE alliance_id = ? AND kind = 'hold'`, [
      ALLIANCE,
    ]);
    await progress.removeGoal(em(), LEADER, Number(goal!.id), NOW);
    // (revamp's rule, a kind removed this week cannot be set again, refuses it too.)
    await expect(progress.setGoal(em(), LEADER, "hold", "easy", NOW)).rejects.toThrow(/already holds|used this week/);
    await sql(`DELETE FROM bym.save WHERE saveuserid = ?`, [MEMBER]);
  });

  test("a takeover counts for the goal, except one taken from an alliance mate (19 Nov 2026)", async () => {
    const queued = () => progress.pendingAllianceEvents(LEADER)?.takeover ?? 0;
    const start = queued();
    // From a mate: nothing.
    expect(await progress.noteTakeover(em(), LEADER, MEMBER)).toBe(false);
    expect(queued()).toBe(start);
    // From an outsider, and a wild camp (no previous owner): each counts.
    expect(await progress.noteTakeover(em(), LEADER, OUTSIDER)).toBe(true);
    expect(await progress.noteTakeover(em(), LEADER, undefined)).toBe(true);
    expect(queued()).toBe(start + 2);
    // A taker in no alliance counts as before (their goal-less events are dropped at the flush).
    expect(await progress.noteTakeover(em(), OUTSIDER, MEMBER)).toBe(true);
  });

  test("goal progress noted in a rolled-back transaction is dropped; a committed one is queued", async () => {
    const tribes = () => progress.pendingAllianceEvents(MEMBER)?.tribeDestroy ?? 0;
    const start = tribes();
    await expect(
      progress.countAfterCommit(() =>
        em().transactional(async () => {
          progress.noteAllianceEvents(MEMBER, { tribeDestroy: 5 });
          throw new Error("refused");
        })
      )
    ).rejects.toThrow("refused");
    expect(tribes()).toBe(start);
    await progress.countAfterCommit(() =>
      em().transactional(async () => {
        progress.noteAllianceEvents(MEMBER, { tribeDestroy: 5 });
      })
    );
    expect(tribes()).toBe(start + 5);
  });

  test("outpost auto-banking counts towards a Midas member's Harvest resources goal: what landed in the pool (19 Dec 2026)", async () => {
    // Whatever earlier tests left queued goes first.
    await progress.flushAllianceEvents(em(), NOW);
    await progress.setGoal(em(), LEADER, "harvest", "easy", NOW);
    const outpostBaseid = String(BASE * 10 + 200);
    const harvesters = Object.fromEntries(
      [1, 2, 3, 4].map((t) => [String(t), { id: t, t, X: 0, Y: 0, l: 10 }])
    );
    const insertSave = (baseid: string, type: string, extra: { outposts?: unknown; buildingdata?: unknown; buildingresources?: unknown }) =>
      sql(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, mapversion, points, basevalue, createtime, savetime, name,
                               credits, attacks, outposts, buildingdata, buildingresources, resources, takeover_date, created_at, lastupdate_at)
         VALUES (?, ?, ?, ?, 2, '0', '0', 0, ?, 'zz_ap', 0, '[]', ?::jsonb, ?::jsonb, ?::jsonb, ?::jsonb, now(), now(), now())`,
        [
          MEMBER,
          MEMBER,
          baseid,
          type,
          Math.floor(Date.now() / 1000),
          JSON.stringify(extra.outposts ?? []),
          JSON.stringify(extra.buildingdata ?? {}),
          JSON.stringify(extra.buildingresources ?? {}),
          JSON.stringify({ r1: 0, r2: 0, r3: 0, r4: 0 }),
        ]
      );
    await insertSave(outpostBaseid, "outpost", { buildingdata: harvesters });
    await insertSave(String(BASE * 10 + 201), "main", {
      outposts: [[0, 0, outpostBaseid]],
      buildingresources: { t: Math.floor(Date.now() / 1000) - 3600 },
    });

    const report = await autobankOwner(em(), MEMBER);
    const paid = report!.paid.r1 + report!.paid.r2 + report!.paid.r3 + report!.paid.r4;
    expect(paid).toBeGreaterThan(0);
    const [main] = await sql<{ resources: Record<string, number> }>(
      `SELECT resources FROM bym.save WHERE saveuserid = ? AND type = 'main'`,
      [MEMBER]
    );
    const r = main!.resources;
    expect(r.r1 + r.r2 + r.r3 + r.r4).toBe(paid);

    await progress.flushAllianceEvents(em(), NOW);
    const view = await progress.progressView(em(), ALLIANCE, AllianceType.MIDAS, NOW);
    expect(view.goals.find((g) => g.kind === "harvest")).toMatchObject({ progress: paid, done: false });
    expect(view.today.helped_ids).toEqual([MEMBER]);
  });
});
