import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../../mikro-orm.config.js";

/**
 * The database's notices of Map Room 2 sight changes on a real Postgres
 * (server lag fix, 15 Dec 2026): the triggers of migration
 * `20261226_AddSightNotices` notice every write to what an alliance's sight is
 * built from, through the ORM, `nativeUpdate` or hand-run SQL alike, and only
 * those; the listener (`sightNotices.ts`) turns each into the union's mark,
 * and after a lost connection reconnects and has every alliance read whole.
 *
 * Opt-in: runs only when SIGHT_NOTICES_TEST_DB names a throwaway database
 * with every migration applied, and refuses the shared `bym`. Its rows belong
 * to users 997_301-997_303 and alliance 997_301.
 */
const dbName = process.env.SIGHT_NOTICES_TEST_DB;

type Mark = [kind: "member", alliance: number, userid: number, change: unknown] | [kind: "list", alliance: number];
const marks: Mark[] = [];
let forgotten = 0;
mock.module("./allianceSight.js", () => ({
  noteMemberChanged: (alliance: number, userid: number, change: unknown) => marks.push(["member", alliance, userid, change]),
  noteMembershipChanged: (alliance: number) => marks.push(["list", alliance]),
  forgetAllAllianceSights: () => {
    forgotten += 1;
  },
}));

const { startSightNotices } = await import("./sightNotices.js");
const { Save } = await import("../../../database/models/save.model.js");

const A = 997_301;
const B = 997_302;
const C = 997_303;
const USERS = [A, B, C];
const LIST = USERS.join(", ");
const ALLIANCE = 997_301;
const OTHER_ALLIANCE = 997_302;
const WORLD = "00000000-0000-4000-8000-000000997301";
const NOW = 1_900_000_000;

const flingerLayout = (level: number, countdown?: number) => ({
  "9": { id: 9, t: 5, l: level, X: 0, Y: 0, ...(countdown ? { cU: countdown, cL: 32_400 } : {}) },
  "10": { id: 10, t: 6, l: 1, X: 4, Y: 4 },
});

describe.skipIf(!dbName)("the sight notices on a real database", () => {
  let orm: MikroORM;
  let notices: ReturnType<typeof startSightNotices>;
  let listened = 0;

  const sql = <R = Record<string, unknown>>(query: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(query, params);

  /** Waits until the marks stop arriving (a notice is sent at commit, heard a moment later). */
  const settle = async (): Promise<Mark[]> => {
    // A round trip on the listener's own server after the write: Postgres has sent the notices by then.
    await sql(`SELECT pg_sleep(0.05)`);
    await Bun.sleep(30);
    const seen = marks.splice(0);
    return seen;
  };

  const reset = async () => {
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL, alliance_id = NULL WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.alliance WHERE id IN (?, ?)`, [ALLIANCE, OTHER_ALLIANCE]);
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST}) OR saveuserid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.world WHERE uuid = ?`, [WORLD]);
  };

  const yard = (userid: number, baseid: string, type: "main" | "outpost", level: number, countdown?: number) =>
    sql(
      `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, savetime, name, credits, attacks,
                             takeover_date, created_at, lastupdate_at, worldid, mapversion, mr2upgraded, outposts, homebase,
                             buildingdata, buildinghealthdata, flinger, buildingresources, resources)
       VALUES (?, ?, ?, ?, 1234, '99', 0, ?, 'zz_sight', 5, '[]', now(), now(), now(), ?, 2, true, '[]', '["5","5"]',
               ?::jsonb, '{}', ?, '{}', '{"r1": 77}')`,
      [userid, userid, baseid, type, NOW, WORLD, JSON.stringify(flingerLayout(level, countdown)), level],
    );

  /** A, B in the alliance, C outside; each with a main yard, A and C an outpost each (A's counting down). */
  const world = async () => {
    for (const userid of USERS) {
      await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]')`, [
        userid,
        `zz_sight_${userid}`,
        `zz_sight_${userid}@test.invalid`,
      ]);
    }
    await sql(
      `INSERT INTO bym.world (uuid, name, player_count, map_version, created_at, lastupdate_at) VALUES (?, 'zz_sight', 3, 2, now(), now())`,
      [WORLD],
    );
    for (const id of [ALLIANCE, OTHER_ALLIANCE]) {
      await sql(
        `INSERT INTO bym.alliance (id, name, leader_userid, leader_name, world_id, created_at) VALUES (?, ?, ?, ?, ?, now())`,
        [id, `zz_sight_${id}`, A, `zz_sight_${A}`, WORLD],
      );
    }
    await yard(A, "997301", "main", 2);
    await yard(A, "997301001", "outpost", 3, 600);
    await yard(B, "997302", "main", 1);
    await yard(C, "997303", "main", 4);
    await yard(C, "997303001", "outpost", 1);
    await sql(`UPDATE bym."user" SET alliance_id = ? WHERE userid IN (?, ?)`, [ALLIANCE, A, B]);
    await settle();
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("SIGHT_NOTICES_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    notices = startSightNotices(
      {
        host: ormConfig.host,
        port: ormConfig.port,
        user: ormConfig.user,
        password: typeof ormConfig.password === "string" ? ormConfig.password : undefined,
        database: dbName,
      },
      () => {
        listened += 1;
      },
    );
    for (let i = 0; i < 100 && !notices.listening(); i++) await Bun.sleep(20);
    expect(notices.listening()).toBe(true);
  });

  beforeEach(async () => {
    await reset();
    await world();
    marks.length = 0;
  });

  afterAll(async () => {
    await notices?.stop();
    if (orm) {
      await reset();
      await orm.close();
    }
  });

  const member = (userid: number, baseid: string): Mark => ["member", ALLIANCE, userid, { yards: [baseid] }];

  test("a write through the ORM's flush", async () => {
    const em = orm.em.fork();
    const save = await em.findOneOrFail(Save, { baseid: "997301" });
    save.outposts = [[10, 10, "997301001"]];
    await em.flush();
    expect(await settle()).toEqual([member(A, "997301")]);
  });

  test("a nativeUpdate", async () => {
    await orm.em.fork().nativeUpdate(Save, { baseid: "997302" }, { flinger: 3 });
    expect(await settle()).toEqual([member(B, "997302")]);
  });

  test("hand-run SQL: a move, a Flinger layout, a world change", async () => {
    await sql(`UPDATE bym.save SET homebase = '["9","9"]' WHERE baseid = '997302'`);
    expect(await settle()).toEqual([member(B, "997302")]);
    await sql(`UPDATE bym.save SET buildingdata = ?::jsonb WHERE baseid = '997301001'`, [JSON.stringify(flingerLayout(4))]);
    expect(await settle()).toEqual([member(A, "997301001")]);
    await sql(`UPDATE bym.save SET worldid = 'elsewhere' WHERE baseid = '997301'`);
    expect(await settle()).toEqual([member(A, "997301")]);
  });

  test("a takeover tells both owners; an outsider's yard tells nobody", async () => {
    await sql(`UPDATE bym.save SET userid = ? WHERE baseid = '997303001'`, [B]);
    expect(await settle()).toEqual([member(B, "997303001")]);
    await sql(`UPDATE bym.save SET userid = ? WHERE baseid = '997301001'`, [C]);
    expect(await settle()).toEqual([member(A, "997301001")]);
    await sql(`UPDATE bym.save SET flinger = 9, outposts = '[[1,1,"x"]]' WHERE baseid = '997303'`);
    expect(await settle()).toEqual([]);
  });

  test("a savetime alone counts only while a Flinger counts down", async () => {
    await sql(`UPDATE bym.save SET savetime = savetime + 60 WHERE baseid = '997302'`);
    expect(await settle()).toEqual([]);
    await sql(`UPDATE bym.save SET savetime = savetime + 60 WHERE baseid = '997301001'`);
    expect(await settle()).toEqual([member(A, "997301001")]);
  });

  test("writes the sight does not read send nothing: resources, a non-Flinger building, a rolled-back write", async () => {
    await sql(`UPDATE bym.save SET resources = '{"r1": 1}', credits = 9 WHERE baseid = '997301'`);
    const layout = flingerLayout(2) as Record<string, Record<string, number>>;
    layout["10"]!.l = 5;
    await sql(`UPDATE bym.save SET buildingdata = ?::jsonb WHERE baseid = '997301'`, [JSON.stringify(layout)]);
    const em = orm.em.fork();
    await em
      .transactional(async (tx) => {
        await tx.nativeUpdate(Save, { baseid: "997301" }, { flinger: 7 });
        throw new Error("rolled back");
      })
      .catch(() => undefined);
    expect(await settle()).toEqual([]);
  });

  test("an outpost row made and deleted", async () => {
    await yard(B, "997302001", "outpost", 2);
    expect(await settle()).toEqual([member(B, "997302001")]);
    await sql(`DELETE FROM bym.save WHERE baseid = '997302001'`);
    expect(await settle()).toEqual([member(B, "997302001")]);
  });

  test("joining, leaving, moving alliance and account deletion tell the member lists", async () => {
    await sql(`UPDATE bym."user" SET alliance_id = ? WHERE userid = ?`, [ALLIANCE, C]);
    expect(await settle()).toEqual([["list", ALLIANCE]]);
    await sql(`UPDATE bym."user" SET alliance_id = ? WHERE userid = ?`, [OTHER_ALLIANCE, C]);
    expect(await settle()).toEqual([["list", ALLIANCE], ["list", OTHER_ALLIANCE]]);
    await sql(`UPDATE bym."user" SET alliance_id = NULL WHERE userid = ?`, [C]);
    expect(await settle()).toEqual([["list", OTHER_ALLIANCE]]);
    // Account deletion: saves, then the player row (one transaction).
    await orm.em.fork().transactional(async (tx) => {
      await tx.execute(`DELETE FROM bym.save WHERE userid = ?`, [B]);
      await tx.execute(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid = ?`, [B]);
      await tx.execute(`DELETE FROM bym."user" WHERE userid = ?`, [B]);
    });
    expect(await settle()).toEqual([member(B, "997302"), ["list", ALLIANCE]]);
  });

  test("a lost connection reconnects and has every alliance read whole", async () => {
    const before = listened;
    const forgottenBefore = forgotten;
    await sql(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'bym-sight-notices' AND datname = ?`, [
      dbName,
    ]);
    for (let i = 0; i < 200 && listened === before; i++) await Bun.sleep(20);
    expect(listened).toBe(before + 1);
    expect(forgotten).toBe(forgottenBefore + 1);
    // And it hears again.
    await orm.em.fork().nativeUpdate(Save, { baseid: "997302" }, { flinger: 2 });
    expect(await settle()).toEqual([member(B, "997302")]);
  });
});
