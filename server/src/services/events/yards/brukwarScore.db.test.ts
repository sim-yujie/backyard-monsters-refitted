import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../../mikro-orm.config.js";
import { brukwarBoard, clearBrukwarBoards } from "./brukwarScore.js";

/**
 * Brukkarg War's board (beta 12) against a real Postgres: waves from
 * `event_progress.counter`, yards from `event_yard.destroyed`, the run's own
 * rows only, banned players left out, the asker's row found below the top.
 *
 * Opt-in: runs only when EVENTS_TEST_DB names a throwaway database (never
 * `bym`). Its players are user ids 995_201 to 995_204.
 */
const dbName = process.env.EVENTS_TEST_DB;
const IDS = [995_201, 995_202, 995_203, 995_204];
const RUN = "zz-brukwar-board-1";

describe.skipIf(!dbName)("Brukkarg War's board on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = (query: string, params: unknown[] = []) => em().execute(query, params);

  const clear = async () => {
    await sql(`DELETE FROM bym.event_yard WHERE userid = ANY(?::int[])`, [`{${IDS.join(",")}}`]);
    await sql(`DELETE FROM bym.event_progress WHERE userid = ANY(?::int[])`, [`{${IDS.join(",")}}`]);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("EVENTS_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    for (const id of IDS) {
      await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`, [
        id,
        `zz_board_${id}`,
        `zz_board_${id}@test.invalid`,
      ]);
    }
    await sql(`UPDATE bym."user" SET banned = (userid = ?) WHERE userid = ANY(?::int[])`, [IDS[3], `{${IDS.join(",")}}`]);
    await clear();
    // 201: 12 waves, 2 yards; 202: 25 waves, all 8 yards; 203: 3 waves; 204 banned; another run's row for 203.
    for (const [id, waves] of [[IDS[0], 12], [IDS[1], 25], [IDS[2], 3], [IDS[3], 25]] as const) {
      await sql(`INSERT INTO bym.event_progress (userid, event_id, counter, data) VALUES (?, ?, ?, '{}')`, [id, RUN, waves]);
    }
    await sql(`INSERT INTO bym.event_progress (userid, event_id, counter, data) VALUES (?, 'zz-other-run', 25, '{}')`, [IDS[2]]);
    const wreck = (id: number, baseid: string, destroyed = true) =>
      sql(
        `INSERT INTO bym.event_yard (userid, run_id, baseid, health, destroyed, damage, first_attacked_at, looted) VALUES (?, ?, ?, '{}', ?, 100, 0, '{}')`,
        [id, RUN, baseid, destroyed]
      );
    await wreck(IDS[0], "901");
    await wreck(IDS[0], "902");
    await wreck(IDS[0], "903", false);
    for (const baseid of ["901", "902", "903", "904", "905", "916", "917", "918"]) await wreck(IDS[1], baseid);
  });

  afterAll(async () => {
    if (!orm) return;
    await clear();
    await sql(`DELETE FROM bym.event_progress WHERE userid = ANY(?::int[])`, [`{${IDS.join(",")}}`]);
    await sql(`DELETE FROM bym."user" WHERE userid = ANY(?::int[])`, [`{${IDS.join(",")}}`]);
    await orm.close();
  });

  test("ranks the run's players by Flash's score; banned players and other runs left out", async () => {
    clearBrukwarBoards();
    const board = await brukwarBoard(em(), IDS[2], RUN, 25, 1_000);
    const ours = board.top.filter((row) => IDS.includes(row.userId));
    expect(ours.map((row) => [row.userId, row.score, row.waves, row.yards])).toEqual([
      [IDS[1], 8_025, 25, 8],
      [IDS[0], 2_012, 12, 2],
      [IDS[2], 3, 3, 0],
    ]);
    expect(board.you).toMatchObject({ userId: IDS[2], score: 3 });
  });
});
