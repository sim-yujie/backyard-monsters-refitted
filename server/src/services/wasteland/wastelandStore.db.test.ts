import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

/**
 * The Wasteland's tables against a real Postgres: the migration (run
 * twice), a map made and started afresh per run, the landing's writes, a
 * helping friend's Shiny paid once, the throne's Krampus claimed once, and
 * the friends' calls.
 *
 * Opt-in: runs only when WASTELAND_TEST_DB names a throwaway database with
 * the `bym` schema and the migrations applied, and refuses the shared `bym`.
 * Players 996_201-996_203 (made and removed here). Redis is an in-memory
 * stand-in.
 */
const dbName = process.env.WASTELAND_TEST_DB;

const held = new Map<string, string>();
mock.module("../../server.js", () => ({
  postgres: {},
  redis: {
    set: async (key: string, value: string, ..._rest: unknown[]) => (held.has(key) ? null : (held.set(key, value), "OK")),
    get: async (key: string) => held.get(key) ?? null,
    del: async (key: string) => (held.delete(key) ? 1 : 0),
    expire: async () => 1,
  },
}));

const { Migration20261221_CreateFrostmawWasteland } = await import("../../database/migrations/20261221_CreateFrostmawWasteland.js");
const { THRONE_BASEID } = await import("../../game-data/events/wastelandMap.js");
const { default: ormConfig } = await import("../../mikro-orm.config.js");
const { landWastelandYard, wastelandAttackGate, wastelandViewGate, wastelandYardLockKey } = await import("./wastelandFight.js");
const { viewWastelandYard } = await import("../../controllers/wasteland/wastelandAttack.js");
const {
  friendCalls,
  helperPaidFacts,
  helpsPaidToday,
  helperThanks,
  lockWasteland,
  markHelpsSeen,
  markKrampusClaimed,
  markThanksSeen,
  paidHelps,
  readWasteland,
  recordUnpaidHelp,
  writeWasteland,
} = await import("./wastelandStore.js");
const { Migration20261231_AddWastelandHelpDamage } = await import("../../database/migrations/20261231_AddWastelandHelpDamage.js");
const { Migration20270101_AddWastelandHelpTotals } = await import("../../database/migrations/20270101_AddWastelandHelpTotals.js");
const { Migration20270121_PayThroneTrophy } = await import("../../database/migrations/20270121_PayThroneTrophy.js");
const { markFrostPrize, markFrostStep, readFrostChain, setFrostChainForTest } = await import("../raids/frostChainStore.js");

const OWNER = 996_201;
const FRIEND = 996_202;
const STRANGER = 996_203;
const PLAYERS = [OWNER, FRIEND, STRANGER];
const DAY = 86_400;
const RUN = 1_797_609_600;
const WINDOW = {
  startsAt: RUN,
  endsAt: RUN + 14 * DAY,
  chance: 50,
  gapHours: 23,
  ringDays: [5, 6, 7, 8, 9],
  lootEach: [3_000_000, 4_000_000, 5_000_000, 6_000_000, 8_000_000], lootGoo: [1_200_000, 1_600_000, 2_000_000, 2_400_000, 3_200_000],
  helperShiny: 5,
  helpsPerDay: 5,
  helperMinDamage: 20,
};
const NOW = RUN + 4 * DAY + 3600;
const NO_LOOT = { r1: 0, r2: 0, r3: 0, r4: 0 };

describe.skipIf(!dbName)("the Frozen Wasteland on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);
  const list = PLAYERS.join(", ");

  const cleanUp = async () => {
    await sql(`DELETE FROM bym.frostmaw_wasteland WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym.frostmaw_wasteland_help WHERE helper_userid IN (${list})`);
    await sql(`DELETE FROM bym.frostmaw_chain WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym.event_coin_log WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym.event_coins WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym.friend WHERE userid IN (${list}) OR friend_userid IN (${list})`);
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym.save WHERE userid IN (${list})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${list})`);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("WASTELAND_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
  });

  beforeEach(async () => {
    held.clear();
    await cleanUp();
    for (const id of PLAYERS) {
      await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]')`, [
        id,
        `wl${id}`,
        `wl${id}@test.invalid`,
      ]);
      const [save] = await sql<{ basesaveid: number }>(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                               takeover_date, created_at, lastupdate_at)
         VALUES (?, ?, ?, 'main', 0, '0', 0, 'yard', 100, '[]', now(), now(), now()) RETURNING basesaveid`,
        [id, id, `${id}00`]
      );
      await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [save!.basesaveid, id]);
    }
    await sql(`INSERT INTO bym.friend (userid, friend_userid, created_at) VALUES (?, ?, now()), (?, ?, now())`, [OWNER, FRIEND, FRIEND, OWNER]);
    // The owner's chain done in this run: the rift is open.
    await setFrostChainForTest(em(), OWNER, RUN, 4, RUN, false);
    await markFrostStep(em(), OWNER, RUN, 5, RUN + 4 * DAY, true);
  });

  afterAll(async () => {
    if (!orm) return;
    await cleanUp();
    await orm.close();
  });

  const credits = async (id: number) => Number((await sql<{ credits: number }>(`SELECT credits FROM bym.save WHERE userid = ?`, [id]))[0]!.credits);

  test("the migrations can run again", async () => {
    for (const Made of [Migration20261221_CreateFrostmawWasteland, Migration20261231_AddWastelandHelpDamage, Migration20270101_AddWastelandHelpTotals]) {
      const migration = new Made(orm.em.getDriver(), orm.config);
      await migration.up();
      for (const query of migration.getQueries()) await sql(String(query));
    }
  });

  test("a map is made on first use and starts afresh in a new run, keeping the Krampus claim", async () => {
    await em().transactional(async (tx) => {
      const made = await lockWasteland(tx, OWNER, RUN);
      expect(made.runStart).toBe(RUN);
      await writeWasteland(tx, OWNER, { ...made, cleared: { "301": NOW }, throneClearedAt: NOW });
    });
    expect(await markKrampusClaimed(em(), OWNER, RUN, NOW)).toBe(true);
    expect(await markKrampusClaimed(em(), OWNER, RUN, NOW + 1)).toBe(false);
    const next = await em().transactional((tx) => lockWasteland(tx, OWNER, RUN + 365 * DAY));
    expect(next).toMatchObject({ runStart: RUN + 365 * DAY, cleared: {}, throneClearedAt: null, krampusClaimedAt: NOW });
  });

  test("gate, then landing: damage stays, then the yard clears once", async () => {
    const grant = await wastelandAttackGate(em(), { attackerId: OWNER, ownerId: OWNER, baseid: "301", now: NOW, window: WINDOW });
    expect(grant.kept).toBeUndefined();
    expect(grant.yard.baseid).toBe("301");
    const land = (damage: number, health: Record<string, number>) =>
      em().transactional((tx) =>
        landWastelandYard(tx, { attackerId: OWNER, ownerId: OWNER, runStart: RUN, baseid: "301", damage, health, loot: { ...NO_LOOT, r1: 10 }, now: NOW })
      );
    expect(await land(50, { "3": 100 })).toEqual({ damage: 50, capped: false, cleared: false, throneCleared: false, mapCleared: false, helperShiny: 0, prize: { glimmers: 0, shiny: 0 }, decoration: null });
    const again = await wastelandAttackGate(em(), { attackerId: OWNER, ownerId: OWNER, baseid: "301", now: NOW, window: WINDOW });
    expect(again.kept).toEqual({ health: { "3": 100 }, looted: { r1: 10, r2: 0, r3: 0, r4: 0 }, damage: 50 });
    // The owner's own clear of a Drift yard pays its 10 Glimmers, once (owner, 11 Dec 2026).
    expect(await land(95, {})).toEqual({ damage: 95, capped: false, cleared: true, throneCleared: false, mapCleared: false, helperShiny: 0, prize: { glimmers: 10, shiny: 0 }, decoration: null });
    expect(await land(95, {})).toEqual({ damage: 95, capped: false, cleared: false, throneCleared: false, mapCleared: false, helperShiny: 0, prize: { glimmers: 0, shiny: 0 }, decoration: null });
    const coins = await sql<{ amount: number; award_key: string }>(`SELECT amount, award_key FROM bym.event_coin_log WHERE userid = ?`, [OWNER]);
    expect(coins).toEqual([{ amount: 10, award_key: `wasteland:${RUN}:301` }]);
    expect((await readWasteland(em(), OWNER)).cleared["301"]).toBe(NOW);
    await expect(wastelandAttackGate(em(), { attackerId: OWNER, ownerId: OWNER, baseid: "301", now: NOW, window: WINDOW })).rejects.toMatchObject({
      data: { reason: "cleared" },
    });
  });

  const trophies = async (id: number) =>
    Number((await sql<{ n: number }>(`SELECT COALESCE((researchdata->>'b237')::int, 0) AS n FROM bym.save WHERE userid = ?`, [id]))[0]!.n);
  const fellThrone = () =>
    em().transactional((tx) =>
      landWastelandYard(tx, { attackerId: OWNER, ownerId: OWNER, runStart: RUN, baseid: THRONE_BASEID, damage: 95, health: {}, loot: NO_LOOT, now: NOW })
    );

  test("the fallen Throne pays the Krampus Skull Shrine once (patch 12.6)", async () => {
    await sql(`UPDATE bym.save SET researchdata = '{"b12": 3}' WHERE userid = ?`, [OWNER]);
    expect(await fellThrone()).toMatchObject({ throneCleared: true, decoration: 237 });
    expect(await fellThrone()).toMatchObject({ throneCleared: false, decoration: null });
    expect(await trophies(OWNER)).toBe(1);
    expect((await sql(`SELECT researchdata FROM bym.save WHERE userid = ?`, [OWNER]))[0]).toEqual({ researchdata: { b12: 3, b237: 1 } });
    expect((await readFrostChain(em(), OWNER)).prizeAt).toBe(NOW);
  });

  test("a player who won the shrine in Krampus's raid gets no second from the Throne", async () => {
    await markFrostPrize(em(), OWNER, NOW - 10);
    expect(await fellThrone()).toMatchObject({ throneCleared: true, decoration: null });
    expect(await trophies(OWNER)).toBe(0);
  });

  test("the 12.6 migration pays past Throne winners without one, once, and nobody else", async () => {
    const migrate = async () => {
      const migration = new Migration20270121_PayThroneTrophy(orm.em.getDriver(), orm.config);
      await migration.up();
      for (const query of migration.getQueries()) await sql(String(query));
    };
    const throne = (id: number, at: number | null) =>
      em().transactional(async (tx) => writeWasteland(tx, id, { ...(await lockWasteland(tx, id, RUN)), throneClearedAt: at }));
    for (const id of [FRIEND, STRANGER]) await setFrostChainForTest(em(), id, RUN, 5, RUN, false);
    await throne(OWNER, NOW);
    await throne(FRIEND, NOW);
    await markFrostPrize(em(), FRIEND, NOW);
    await throne(STRANGER, null);
    await migrate();
    await migrate();
    expect([await trophies(OWNER), await trophies(FRIEND), await trophies(STRANGER)]).toEqual([1, 0, 0]);
  });

  test("one attack at a time on one yard", async () => {
    await em().transactional(async (tx) => {
      const record = await lockWasteland(tx, OWNER, RUN);
      await writeWasteland(tx, OWNER, { ...record, call: { baseid: "302", at: NOW } });
    });
    await wastelandAttackGate(em(), { attackerId: OWNER, ownerId: OWNER, baseid: "302", now: NOW, window: WINDOW });
    await expect(wastelandAttackGate(em(), { attackerId: FRIEND, ownerId: OWNER, baseid: "302", now: NOW, window: WINDOW })).rejects.toMatchObject({
      data: { reason: "busy" },
    });
  });

  test("Call for help: friends see it, a stranger may not attack; a friend's 92% is held at 89%, pays Shiny, and the caller clears it", async () => {
    await em().transactional(async (tx) => {
      const record = await lockWasteland(tx, OWNER, RUN);
      await writeWasteland(tx, OWNER, { ...record, call: { baseid: "304", at: NOW } });
    });
    expect(await friendCalls(em(), FRIEND, RUN)).toEqual([{ userid: OWNER, username: `wl${OWNER}`, baseid: "304", at: NOW }]);
    expect(await friendCalls(em(), STRANGER, RUN)).toEqual([]);
    await expect(wastelandAttackGate(em(), { attackerId: STRANGER, ownerId: OWNER, baseid: "304", now: NOW, window: WINDOW })).rejects.toMatchObject({
      data: { reason: "notFriend" },
    });

    await wastelandAttackGate(em(), { attackerId: FRIEND, ownerId: OWNER, baseid: "304", now: NOW, window: WINDOW });
    const before = await credits(FRIEND);
    const report = await em().transactional((tx) =>
      landWastelandYard(tx, { attackerId: FRIEND, ownerId: OWNER, runStart: RUN, baseid: "304", damage: 92, health: {}, loot: NO_LOOT, now: NOW })
    );
    // The helper's Shiny only (owner, 13 Dec 2026): the yard is held at 89%, nothing is cleared, no prize yet.
    expect(report).toEqual({ damage: 89, capped: true, cleared: false, throneCleared: false, mapCleared: false, helperShiny: 5, prize: { glimmers: 0, shiny: 0 }, decoration: null });
    expect(await sql(`SELECT 1 FROM bym.event_coin_log WHERE userid IN (${list})`)).toEqual([]);
    expect(await credits(FRIEND)).toBe(before + 5);
    const held = await readWasteland(em(), OWNER);
    expect(held.cleared["304"]).toBeUndefined();
    expect(held.yards["304"]?.damage).toBe(89);
    expect(held.call).toEqual({ baseid: "304", at: NOW });

    // The caller starts from the 89% and lands the final blow: the clear, its prize and the call's end are theirs.
    const grant = await wastelandAttackGate(em(), { attackerId: OWNER, ownerId: OWNER, baseid: "304", now: NOW, window: WINDOW });
    expect(grant.kept?.damage).toBe(89);
    const final = await em().transactional((tx) =>
      landWastelandYard(tx, { attackerId: OWNER, ownerId: OWNER, runStart: RUN, baseid: "304", damage: 90, health: {}, loot: NO_LOOT, now: NOW })
    );
    expect(final).toMatchObject({ damage: 90, capped: false, cleared: true, helperShiny: 0 });
    const after = await readWasteland(em(), OWNER);
    expect(after.cleared["304"]).toBe(NOW);
    expect(after.call).toBeNull();
    expect(await friendCalls(em(), FRIEND, RUN)).toEqual([]);
  });

  test("a helper is paid for 20 points of their own damage, judged from the yard's damage before and after, once per yard", async () => {
    // Yard 304 called for help, already 10% down from an earlier attack.
    await em().transactional(async (tx) => {
      const record = await lockWasteland(tx, OWNER, RUN);
      await writeWasteland(tx, OWNER, {
        ...record,
        yards: { "304": { health: {}, looted: NO_LOOT, damage: 10 } },
        call: { baseid: "304", at: NOW },
      });
    });
    const start = await credits(FRIEND);
    const land = async (damage: number) => {
      await wastelandAttackGate(em(), { attackerId: FRIEND, ownerId: OWNER, baseid: "304", now: NOW, window: WINDOW });
      return em().transactional((tx) =>
        landWastelandYard(tx, { attackerId: FRIEND, ownerId: OWNER, runStart: RUN, baseid: "304", damage, health: {}, loot: NO_LOOT, now: NOW })
      );
    };
    // 10% to 29%: 19 points of the friend's own (the yard's 29% total does not count).
    expect(await land(29)).toMatchObject({ cleared: false, helperShiny: 0 });
    expect(await credits(FRIEND)).toBe(start);
    expect((await readWasteland(em(), OWNER)).yards["304"]?.damage).toBe(29);
    // 29% to 49%: 20 points: paid, though the yard stands.
    expect(await land(49)).toMatchObject({ cleared: false, helperShiny: 5 });
    expect(await credits(FRIEND)).toBe(start + 5);
    // 49% to 95% in the fight: held at 89%, and this yard has paid this friend already.
    expect(await land(95)).toMatchObject({ damage: 89, capped: true, cleared: false, helperShiny: 0 });
    expect(await credits(FRIEND)).toBe(start + 5);
    // The points the friend's three attacks added (19, 20 and 46) are kept with the help, summed (patch 11.10); one Shiny.
    expect(await sql(`SELECT baseid, shiny, damage FROM bym.frostmaw_wasteland_help WHERE helper_userid = ?`, [FRIEND])).toEqual([
      { baseid: "304", shiny: 5, damage: 85 },
    ]);
  });

  test("who helped: the caller reads their paid helps with damage, newest first; the note's seen mark keeps later helps new", async () => {
    await em().transactional(async (tx) => {
      const record = await lockWasteland(tx, OWNER, RUN);
      await writeWasteland(tx, OWNER, { ...record, call: { baseid: "304", at: NOW } });
    });
    // A help paid before the patch: no damage kept, so it is left out (owner, 16 Dec 2026).
    await sql(
      `INSERT INTO bym.frostmaw_wasteland_help (helper_userid, owner_userid, run_start, baseid, shiny, at)
       VALUES (?, ?, to_timestamp(?), '301', 5, to_timestamp(?))`,
      [STRANGER, OWNER, RUN, NOW - 600]
    );
    const help = async (baseid: string, damage: number, now: number) => {
      await wastelandAttackGate(em(), { attackerId: FRIEND, ownerId: OWNER, baseid, now, window: WINDOW });
      return em().transactional((tx) =>
        landWastelandYard(tx, { attackerId: FRIEND, ownerId: OWNER, runStart: RUN, baseid, damage, health: {}, loot: NO_LOOT, now })
      );
    };
    // An unpaid help (0 to 12 points) is kept but under the bar, so not named; then a paid one, 12 to 46: 12 + 34 points.
    expect((await help("304", 12, NOW - 30)).helperShiny).toBe(0);
    expect(await paidHelps(em(), OWNER, RUN, 20)).toEqual([]);
    expect(await markHelpsSeen(em(), OWNER, RUN, NOW, 20)).toBe(0);
    expect((await help("304", 46, NOW)).helperShiny).toBe(5);
    expect(await paidHelps(em(), OWNER, RUN, 20)).toEqual([{ username: `wl${FRIEND}`, userid: FRIEND, baseid: "304", damage: 46, at: NOW, seen: false }]);
    expect(await paidHelps(em(), FRIEND, RUN, 20)).toEqual([]);
    expect(await paidHelps(em(), OWNER, RUN + 365 * DAY, 20)).toEqual([]);

    // The note showed helps up to NOW - 1: nothing marked; up to NOW: FRIEND's, once.
    expect(await markHelpsSeen(em(), OWNER, RUN, NOW - 1, 20)).toBe(0);
    expect(await markHelpsSeen(em(), OWNER, RUN, NOW, 20)).toBe(1);
    expect(await markHelpsSeen(em(), OWNER, RUN, NOW, 20)).toBe(0);
    expect(await paidHelps(em(), OWNER, RUN, 20)).toEqual([{ username: `wl${FRIEND}`, userid: FRIEND, baseid: "304", damage: 46, at: NOW, seen: true }]);
    // The pre-patch help stays unmarked and unshown.
    expect(await sql(`SELECT seen_at FROM bym.frostmaw_wasteland_help WHERE helper_userid = ?`, [STRANGER])).toEqual([{ seen_at: null }]);

    // A later paid help on another yard is new, and listed first.
    await em().transactional(async (tx) => {
      const record = await lockWasteland(tx, OWNER, RUN);
      await writeWasteland(tx, OWNER, { ...record, call: { baseid: "302", at: NOW + 60 } });
    });
    expect((await help("302", 100, NOW + 60)).helperShiny).toBe(5);
    expect(await paidHelps(em(), OWNER, RUN, 20)).toEqual([
      { username: `wl${FRIEND}`, userid: FRIEND, baseid: "302", damage: 100, at: NOW + 60, seen: false },
      { username: `wl${FRIEND}`, userid: FRIEND, baseid: "304", damage: 46, at: NOW, seen: true },
    ]);
    // The pre-patch help is never thanked either; FRIEND's two are, newest first.
    expect(await helperThanks(em(), STRANGER, RUN, 20)).toEqual([]);
    expect((await helperThanks(em(), FRIEND, RUN, 20)).map((one) => [one.baseid, one.damage, one.username])).toEqual([
      ["302", 100, `wl${OWNER}`],
      ["304", 46, `wl${OWNER}`],
    ]);
  });

  test("every friend's help is kept, paid or not: summed per yard, named at the bar, thanked once; the Shiny is unchanged", async () => {
    await em().transactional(async (tx) => {
      const record = await lockWasteland(tx, OWNER, RUN);
      await writeWasteland(tx, OWNER, { ...record, call: { baseid: "304", at: NOW } });
    });
    let yardDamage = 0;
    const help = async (added: number, now: number) => {
      yardDamage += added;
      await wastelandAttackGate(em(), { attackerId: FRIEND, ownerId: OWNER, baseid: "304", now, window: WINDOW });
      return em().transactional((tx) =>
        landWastelandYard(tx, { attackerId: FRIEND, ownerId: OWNER, runStart: RUN, baseid: "304", damage: yardDamage, health: {}, loot: NO_LOOT, now })
      );
    };
    // FRIEND was paid for 3 helps today on other maps (the run's helpsPerDay, 3 by default): this one cannot pay.
    for (const other of [1, 2, 3]) {
      await sql(
        `INSERT INTO bym.frostmaw_wasteland_help (helper_userid, owner_userid, run_start, baseid, shiny, at, damage, last_at)
         VALUES (?, ?, to_timestamp(?), '301', 5, to_timestamp(?), 30, to_timestamp(?))`,
        [FRIEND, 996_290 + other, RUN, NOW - 60 * other, NOW - 60 * other]
      );
    }
    await sql(`UPDATE bym.frostmaw_wasteland_help SET helper_seen_at = now() WHERE helper_userid = ?`, [FRIEND]);
    const start = await credits(FRIEND);
    // +15: past the day's paid helps, and under the bar: kept, unpaid, not named, not thanked.
    expect((await help(15, NOW)).helperShiny).toBe(0);
    expect(await paidHelps(em(), OWNER, RUN, 20)).toEqual([]);
    expect(await helperThanks(em(), FRIEND, RUN, 20)).toEqual([]);
    expect(await markThanksSeen(em(), FRIEND, RUN, NOW, 20)).toBe(0);
    // +12 more: 27 in all, still unpaid (the day is full), and now named and thanked, the same as a paid help.
    expect((await help(12, NOW + 30)).helperShiny).toBe(0);
    expect(await credits(FRIEND)).toBe(start);
    expect(await paidHelps(em(), OWNER, RUN, 20)).toEqual([{ username: `wl${FRIEND}`, userid: FRIEND, baseid: "304", damage: 27, at: NOW + 30, seen: false }]);
    expect(await helperThanks(em(), FRIEND, RUN, 20)).toEqual([{ username: `wl${OWNER}`, baseid: "304", damage: 27, at: NOW + 30, seen: false }]);
    expect(await sql(`SELECT shiny, damage FROM bym.frostmaw_wasteland_help WHERE helper_userid = ? AND owner_userid = ?`, [FRIEND, OWNER])).toEqual([
      { shiny: 0, damage: 27 },
    ]);
    // The unpaid help neither blocks this yard nor counts in the day's paid helps.
    expect(await helperPaidFacts(em(), FRIEND, OWNER, RUN, "304", NOW + 30)).toEqual({ paidForYard: false, paidToday: 3 });
    expect(await helpsPaidToday(em(), FRIEND, NOW + 30)).toBe(3);
    // Many unpaid helps on other maps today never fill the day.
    for (const other of [4, 5, 6, 7]) await recordUnpaidHelp(em(), FRIEND, 996_290 + other, RUN, "301", NOW, 40);
    expect(await helperPaidFacts(em(), FRIEND, OWNER, RUN, "304", NOW + 30)).toEqual({ paidForYard: false, paidToday: 3 });
    // The thank-you note shows once, on any device: marked up to the newest it showed (the four at NOW, then OWNER's).
    expect(await markThanksSeen(em(), FRIEND, RUN, NOW + 29, 20)).toBe(4);
    expect(await helperThanks(em(), FRIEND, RUN, 20)).toHaveLength(1);
    expect(await markThanksSeen(em(), FRIEND, RUN, NOW + 30, 20)).toBe(1);
    expect(await markThanksSeen(em(), FRIEND, RUN, NOW + 30, 20)).toBe(0);
    expect(await helperThanks(em(), FRIEND, RUN, 20)).toEqual([]);

    // Next day the paid helps are free again: +20 on the same yard pays, once (the unpaid help did not use the yard up).
    const nextDay = NOW + DAY;
    expect((await help(20, nextDay)).helperShiny).toBe(5);
    expect(await credits(FRIEND)).toBe(start + 5);
    // Paid now: `at` moves to the payment, so the day's count is right.
    expect(
      await sql(`SELECT shiny, damage, extract(epoch FROM at)::int AS at FROM bym.frostmaw_wasteland_help WHERE helper_userid = ? AND owner_userid = ?`, [FRIEND, OWNER])
    ).toEqual([{ shiny: 5, damage: 47, at: nextDay }]);
    expect(await helperPaidFacts(em(), FRIEND, OWNER, RUN, "304", nextDay)).toEqual({ paidForYard: true, paidToday: 1 });
    // Another +25 the same day: the yard paid already, so no Shiny; the total grows, the seen thank-you stays seen.
    expect((await help(25, nextDay + 60)).helperShiny).toBe(0);
    expect(await credits(FRIEND)).toBe(start + 5);
    expect(await helperPaidFacts(em(), FRIEND, OWNER, RUN, "304", nextDay + 60)).toEqual({ paidForYard: true, paidToday: 1 });
    expect(await paidHelps(em(), OWNER, RUN, 20)).toEqual([{ username: `wl${FRIEND}`, userid: FRIEND, baseid: "304", damage: 72, at: nextDay + 60, seen: false }]);
    // The paid help keeps when it was paid.
    expect(
      await sql(`SELECT extract(epoch FROM at)::int AS at FROM bym.frostmaw_wasteland_help WHERE helper_userid = ? AND owner_userid = ?`, [FRIEND, OWNER])
    ).toEqual([{ at: nextDay }]);
  });

  test("View: the own map's open and locked yards with their kept damage, a friend's called yard; nothing changes", async () => {
    // 301 open and 45% down; 319, a junction still waiting for its day, with a kept state written here to show it is served too.
    await em().transactional(async (tx) => {
      const record = await lockWasteland(tx, OWNER, RUN);
      await writeWasteland(tx, OWNER, {
        ...record,
        yards: { "301": { health: { "3": 0, "4": 120 }, looted: NO_LOOT, damage: 45 }, "319": { health: { "5": 0 }, looted: NO_LOOT, damage: 12 } },
        cleared: { "302": NOW },
        call: { baseid: "304", at: NOW },
      });
    });
    const before = await sql(`SELECT * FROM bym.frostmaw_wasteland WHERE userid = ?`, [OWNER]);
    const look = (viewerId: number, baseid: string) => wastelandViewGate(em(), { viewerId, ownerId: OWNER, baseid, now: NOW, window: WINDOW });

    const open = await look(OWNER, "301");
    expect(open.status).toBe("open");
    expect(open.kept).toEqual({ health: { "3": 0, "4": 120 }, looted: NO_LOOT, damage: 45 });
    // The very yard and kept state the attack's gate hands an attack starting now.
    const attack = await wastelandAttackGate(em(), { attackerId: OWNER, ownerId: OWNER, baseid: "301", now: NOW, window: WINDOW });
    expect({ yard: open.yard, kept: open.kept }).toEqual({ yard: attack.yard, kept: attack.kept });
    held.clear();

    const locked = await look(OWNER, "319");
    expect(locked.status).toBe("waiting");
    expect(locked.kept?.damage).toBe(12);
    await expect(wastelandAttackGate(em(), { attackerId: OWNER, ownerId: OWNER, baseid: "319", now: NOW, window: WINDOW })).rejects.toMatchObject({
      data: { reason: "waiting" },
    });
    // Later rings and the throne may be looked at too; a cleared yard kept nothing to show.
    expect((await look(OWNER, "343")).status).toBe("waiting");
    await expect(look(OWNER, "302")).rejects.toMatchObject({ data: { reason: "cleared" } });

    // A friend: only the yard the owner called for help on; a stranger nothing.
    expect((await look(FRIEND, "304")).status).toBe("open");
    await expect(look(FRIEND, "301")).rejects.toMatchObject({ data: { reason: "noCall" } });
    await expect(look(STRANGER, "304")).rejects.toMatchObject({ data: { reason: "notFriend" } });

    // The route's answer, through the real gate: the kept damage served, no bunker's contents.
    const user = { userid: OWNER, username: `wl${OWNER}` } as never;
    const answer = await viewWastelandYard(em(), user, { baseid: "301", ownerId: OWNER, now: NOW, window: WINDOW });
    expect(answer.damage).toBe(45);
    expect(answer.base.frostmaw).toBe(true);
    expect(answer.base.buildinghealthdata).toEqual({ "3": 0, "4": 120 });
    expect(JSON.stringify(answer.base)).not.toContain('"m":');

    // Looking wrote nothing and holds no yard's lock.
    expect(await sql(`SELECT * FROM bym.frostmaw_wasteland WHERE userid = ?`, [OWNER])).toEqual(before);
    for (const baseid of ["304", "319", "343"]) expect(held.has(wastelandYardLockKey(OWNER, baseid))).toBe(false);
  });

  test("the owner's clear of an inner yard pays Shiny to the main yard, once; the coin store is not touched", async () => {
    const before = await credits(OWNER);
    const land = (baseid: string) =>
      em().transactional((tx) =>
        landWastelandYard(tx, { attackerId: OWNER, ownerId: OWNER, runStart: RUN, baseid, damage: 100, health: {}, loot: NO_LOOT, now: NOW })
      );
    expect((await land("325")).prize).toEqual({ glimmers: 0, shiny: 1 }); // Hollow
    expect((await land("325")).prize).toEqual({ glimmers: 0, shiny: 0 });
    expect((await land("337")).prize).toEqual({ glimmers: 0, shiny: 3 }); // Keep
    expect(await credits(OWNER)).toBe(before + 4);
    expect(await sql(`SELECT 1 FROM bym.event_coin_log WHERE userid = ?`, [OWNER])).toEqual([]);
  });
});
