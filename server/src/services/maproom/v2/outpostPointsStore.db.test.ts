import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../../mikro-orm.config.js";
import { Save } from "../../../database/models/save.model.js";
import { User } from "../../../database/models/user.model.js";
import { OUTPOST_LAYOUTS } from "../../../testing/outpostPointsFixtures.js";
import type { BuildingDataMap } from "../../../types/BuildingData.js";
import { BOARD_SQL, rankRows } from "../../leaderboard/empireBoard.js";
import { OUTPOST_POINTS_RULES, storedOutpostPoints, tallyOutposts } from "./outpostPoints.js";
import { FILL_BATCH, fillOutpostPoints, outpostTallies, outpostTallyOf } from "./outpostPointsStore.js";

/**
 * Stored outpost points against a real Postgres (patch 11.10): the `Save`
 * hook through real flushes, the lazy fill of rows written outside the ORM,
 * and the board, old way (every layout read and tallied) against new (the
 * stored column summed in SQL), on a seeded set of players.
 *
 * Opt-in, like `empireBoard.db.test.ts`: runs only when BOTS_TEST_DB names a
 * throwaway database with the migrations applied, and refuses the shared `bym`.
 */
const dbName = process.env.BOTS_TEST_DB;
const PREFIX = "optest_";

/** The board's outpost query before patch 11.10: every layout, read and tallied on the server. */
const OLD_OUTPOSTS_SQL = `SELECT o.userid, o.buildingdata, o.mainpointsearned FROM bym.save o WHERE o.type = 'outpost'`;

describe.skipIf(!dbName)("stored outpost points (patch 11.10)", () => {
  let orm: MikroORM;
  let nextBase = 0;

  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(query, params);

  const removePlayers = async () => {
    const users = await sql<{ userid: number }>(`SELECT userid FROM bym."user" WHERE username LIKE ?`, [`${PREFIX}%`]);
    for (const { userid } of users) {
      await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid = ?`, [userid]);
      await sql(`DELETE FROM bym.save WHERE userid = ?`, [userid]);
      await sql(`DELETE FROM bym."user" WHERE userid = ?`, [userid]);
    }
  };

  /** A player with a main yard on `points`; returns their user id. */
  const player = async (name: string, points = "100"): Promise<number> => {
    const em = orm.em.fork();
    const user = em.create(User, { username: `${PREFIX}${name}`, email: `${PREFIX}${name}@test.com`, password: "x" });
    await em.flush();
    const save = await Save.createMainSave(em, user);
    save.points = points;
    await em.flush();
    return user.userid;
  };

  /**
   * An outpost row for `id` written with raw SQL, as a release finds every
   * outpost: `outpostpoints` NULL. Returns its basesaveid.
   */
  const rawOutpost = async (id: number, buildingdata: unknown, mainpointsearned = 0): Promise<number> => {
    const [main] = await sql<{ basesaveid: number }>(`SELECT basesaveid FROM bym.save WHERE userid = ? AND type = 'main'`, [id]);
    const [row] = await sql<{ basesaveid: number }>(
      `INSERT INTO bym.save (baseid, userid, saveuserid, type, createtime, name, credits, attacks, takeover_date,
                            created_at, lastupdate_at, points, basevalue, empirepoints, buildingdata, mainpointsearned)
       SELECT ?, userid, saveuserid, 'outpost', createtime, name, credits, attacks, takeover_date,
              created_at, lastupdate_at, '0', '0', 0, ?::jsonb, ?
         FROM bym.save WHERE basesaveid = ?
       RETURNING basesaveid`,
      [String(800000000 + nextBase++), JSON.stringify(buildingdata), mainpointsearned, main!.basesaveid],
    );
    return row!.basesaveid;
  };

  /** Writes `buildingdata` on an existing row through the ORM, as every game path does. */
  const writeLayout = async (basesaveid: number, buildingdata: unknown) => {
    const em = orm.em.fork();
    const save = await em.findOneOrFail(Save, { basesaveid });
    save.buildingdata = buildingdata as BuildingDataMap;
    await em.flush();
  };

  const stored = async (basesaveid: number) => {
    const [row] = await sql<{ outpostpoints: string | null; outpostpointsrules: number | null; buildingdata: unknown }>(
      `SELECT outpostpoints, outpostpointsrules, buildingdata FROM bym.save WHERE basesaveid = ?`,
      [basesaveid],
    );
    return {
      points: row!.outpostpoints === null ? null : Number(row!.outpostpoints),
      rules: row!.outpostpointsrules,
      /** What the board used to read from this row's layout. */
      fromLayout: storedOutpostPoints(row!.buildingdata as BuildingDataMap | string | null),
    };
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("BOTS_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
  });

  beforeEach(removePlayers);

  afterAll(async () => {
    if (!orm) return;
    await removePlayers();
    await orm.close(true);
  });

  test("every kind of layout written through the ORM stores exactly the points the board read from it", async () => {
    const id = await player("kinds");
    for (const [name, layout] of Object.entries(OUTPOST_LAYOUTS)) {
      const basesaveid = await rawOutpost(id, { "1": { id: 1, t: 112, l: 1, x: 0, y: 0 } });
      await writeLayout(basesaveid, layout);
      const row = await stored(basesaveid);
      expect({ name, points: row.points, rules: row.rules }).toEqual({ name, points: row.fromLayout, rules: OUTPOST_POINTS_RULES });
    }
  });

  test("an upgrade made in place on the stored layout is counted at the flush", async () => {
    const id = await player("upgrade");
    const basesaveid = await rawOutpost(id, {});
    await writeLayout(basesaveid, structuredClone(OUTPOST_LAYOUTS.fortified));
    const em = orm.em.fork();
    const save = await em.findOneOrFail(Save, { basesaveid });
    (save.buildingdata!["2"] as { l: number }).l = 7;
    (save.buildingdata!["3"] as { fort: number }).fort = 2;
    await em.flush();
    const row = await stored(basesaveid);
    expect(row.points).toBe(row.fromLayout);
    expect(row.points).toBeGreaterThan(storedOutpostPoints(OUTPOST_LAYOUTS.fortified));
  });

  test("two flushes from copies loaded together leave the points of the layout that was written last", async () => {
    const id = await player("race");
    const basesaveid = await rawOutpost(id, {});
    await writeLayout(basesaveid, OUTPOST_LAYOUTS.regularKit);
    const first = orm.em.fork();
    const second = orm.em.fork();
    const a = await first.findOneOrFail(Save, { basesaveid });
    const b = await second.findOneOrFail(Save, { basesaveid });
    a.buildingdata = OUTPOST_LAYOUTS.ultraKit as BuildingDataMap;
    await first.flush();
    // The same points as b's copy started with (one building moved), so the
    // ORM alone would leave the column out of the SET.
    const moved = structuredClone(OUTPOST_LAYOUTS.regularKit) as BuildingDataMap;
    const [key] = Object.keys(moved);
    (moved[key!] as { x: number }).x += 10;
    b.buildingdata = moved;
    await second.flush();
    const row = await stored(basesaveid);
    expect(row.points).toBe(12_823_091);
    expect(row.points).toBe(row.fromLayout);
  });

  test("rows written outside the ORM are worked out at the next read, batch by batch, and only once", async () => {
    const id = await player("lazy");
    const layouts = Object.values(OUTPOST_LAYOUTS);
    const ids: number[] = [];
    for (let i = 0; i < FILL_BATCH + 7; i++) ids.push(await rawOutpost(id, layouts[i % layouts.length]));
    expect((await stored(ids[0]!)).points).toBeNull();

    expect(await fillOutpostPoints(orm.em.fork(), id)).toBe(ids.length);
    for (const basesaveid of ids) {
      const row = await stored(basesaveid);
      expect(row.points).toBe(row.fromLayout);
      expect(row.rules).toBe(OUTPOST_POINTS_RULES);
    }
    expect(await fillOutpostPoints(orm.em.fork(), id)).toBe(0);
  });

  test("points worked out under other rules (an outpost cost changed) are worked out again", async () => {
    const id = await player("rules");
    const basesaveid = await rawOutpost(id, OUTPOST_LAYOUTS.megaKit);
    await sql(`UPDATE bym.save SET outpostpoints = 1, outpostpointsrules = ? WHERE basesaveid = ?`, [OUTPOST_POINTS_RULES + 1, basesaveid]);
    expect((await outpostTallyOf(orm.em.fork(), id))?.points).toBe(65_947_149);
    expect(await stored(basesaveid)).toMatchObject({ points: 65_947_149, rules: OUTPOST_POINTS_RULES });
  });

  test("a taken-over outpost's points go with it to the new owner", async () => {
    const before = await player("loser");
    const after = await player("taker");
    const basesaveid = await rawOutpost(before, {});
    await writeLayout(basesaveid, OUTPOST_LAYOUTS.megaKit);
    const em = orm.em.fork();
    const save = await em.findOneOrFail(Save, { basesaveid });
    save.userid = after;
    save.saveuserid = after;
    save.mainpointsearned = 0;
    await em.flush();
    expect(await outpostTallyOf(orm.em.fork(), before)).toBeUndefined();
    expect(await outpostTallyOf(orm.em.fork(), after)).toEqual({ count: 1, points: 65_947_149 });
  });

  test("the board is the same, old way and new, on a seeded set of players", async () => {
    // Players with every kind of outpost, some written by the ORM and some
    // left NULL, main points already paid below, at and above the outposts'
    // points, ties on score, and players with no outpost.
    const layouts = Object.values(OUTPOST_LAYOUTS);
    const players: number[] = [];
    for (let p = 0; p < 12; p++) {
      const id = await player(`seed${p}`, String(p % 4 === 0 ? 5_000_000 : 1_000 * (p + 1)));
      players.push(id);
      for (let o = 0; o < p % 5; o++) {
        const layout = layouts[(p * 3 + o) % layouts.length];
        const paid = [0, 1_000, 13_000_000, 400_000_000][(p + o) % 4]!;
        const basesaveid = await rawOutpost(id, o % 2 === 0 ? {} : layout, paid);
        if (o % 2 === 0) await writeLayout(basesaveid, layout);
      }
    }
    // Two players on the same total and time: the lower id first, both ways.
    await sql(`UPDATE bym.save SET empirepointsat = 1000 WHERE userid IN (?, ?) AND type = 'main'`, [players[0], players[4]]);

    const boardPlayers = await sql<Parameters<typeof rankRows>[0][number]>(BOARD_SQL);
    const oldTally = tallyOutposts(await sql(OLD_OUTPOSTS_SQL));
    const newTally = await outpostTallies(orm.em.fork());
    expect(rankRows(boardPlayers, newTally)).toEqual(rankRows(boardPlayers, oldTally));

    for (const id of players) expect(await outpostTallyOf(orm.em.fork(), id)).toEqual(oldTally.get(id));
    const ours = rankRows(boardPlayers, newTally).filter((row) => row.name.startsWith(PREFIX));
    expect(ours.some((row) => row.outposts > 0 && row.outpostPoints > 0)).toBe(true);
    expect(ours.some((row) => row.outposts > 0 && row.outpostPoints === 0)).toBe(true);
  });

  test("the board stays the same, old way and new, after takeovers, lost outposts, an emptied one and a deleted yard", async () => {
    const layouts = Object.values(OUTPOST_LAYOUTS);
    const ids: number[] = [];
    const outposts: number[][] = [];
    for (let p = 0; p < 6; p++) {
      const id = await player(`moves${p}`, String(2_000 * (p + 1)));
      ids.push(id);
      const held: number[] = [];
      for (let o = 0; o < 3; o++) {
        const basesaveid = await rawOutpost(id, {}, [0, 1_000, 13_000_000][o]!);
        await writeLayout(basesaveid, layouts[(p + o) % layouts.length]);
        held.push(basesaveid);
      }
      outposts.push(held);
    }
    const board = async () => {
      const players = await sql<Parameters<typeof rankRows>[0][number]>(BOARD_SQL);
      const oldBoard = rankRows(players, tallyOutposts(await sql(OLD_OUTPOSTS_SQL)));
      expect(rankRows(players, await outpostTallies(orm.em.fork()))).toEqual(oldBoard);
      return oldBoard.filter((row) => row.name.startsWith(PREFIX));
    };
    const before = await board();

    // Taken over, as takeoverCell.ts does it: the row changes owner, its
    // layout stays, the main points it paid stay with the old owner.
    const takeOver = async (basesaveid: number, taker: number) => {
      const em = orm.em.fork();
      const save = await em.findOneOrFail(Save, { basesaveid });
      save.userid = taker;
      save.saveuserid = taker;
      save.mainpointsearned = 0;
      await em.flush();
    };
    await takeOver(outposts[0]![0]!, ids[1]!);
    await takeOver(outposts[0]![1]!, ids[2]!);
    await takeOver(outposts[3]![2]!, ids[1]!);
    // Lost outright: the row is gone (released, left the world, a random move).
    await sql(`DELETE FROM bym.save WHERE basesaveid IN (?, ?)`, [outposts[2]![0], outposts[4]![1]]);
    // Emptied: the layout written as nothing, through the ORM like every game path.
    await writeLayout(outposts[5]![0]!, {});
    // A player whose yard is deleted leaves the board; the outposts they still hold count for nobody.
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid = ?`, [ids[4]]);
    await sql(`DELETE FROM bym.save WHERE userid = ? AND type = 'main'`, [ids[4]]);

    const after = await board();
    const row = (rows: typeof after, id: number) => rows.find((r) => r.userId === id);
    expect(row(after, ids[0]!)!.outposts).toBe(1);
    expect(row(after, ids[1]!)!.outposts).toBe(5);
    expect(row(after, ids[1]!)!.outpostPoints).toBeGreaterThan(row(before, ids[1]!)!.outpostPoints);
    expect(row(after, ids[2]!)!.outposts).toBe(3);
    expect(row(after, ids[4]!)).toBeUndefined();
    expect(row(after, ids[5]!)!.outpostPoints).toBeLessThan(row(before, ids[5]!)!.outpostPoints);
  });
});
