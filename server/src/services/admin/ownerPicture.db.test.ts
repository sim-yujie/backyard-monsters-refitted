import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { ownerPictures } from "./ownerPicture.js";
import { playerPage } from "./playerPage.js";
import { searchPlayers } from "./shinyAwards.js";

/**
 * The picture the owner's dashboard shows for a player, against a real
 * Postgres: what the game shows, but never a photo that is hidden or waits
 * for the owner's decision.
 *
 * Opt-in, like the other database tests: runs only when DASHBOARD_TEST_DB
 * names a throwaway database with every migration applied (never `bym`).
 * Players are `ownpic_*`, account numbers from 996401. Everything is deleted
 * afterwards.
 */

const dbName = process.env.DASHBOARD_TEST_DB;

const PHOTO = 996401;
const HIDDEN = 996402;
const REPORTED = 996403;
const KEPT = 996404;
const CRITTER = 996405;
const DISCORD = 996406;
const ALL = [PHOTO, HIDDEN, REPORTED, KEPT, CRITTER, DISCORD];
const LIST = ALL.join(",");

describe.skipIf(!dbName)("a player's picture on the dashboard", () => {
  let orm: MikroORM;
  const sql = (query: string, params: unknown[] = []) => orm.em.fork().execute(query, params);
  const cleanUp = async () => {
    await sql(`DELETE FROM bym.photo_report WHERE reported_id IN (${LIST})`);
    await sql(`DELETE FROM bym.player_profile WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    await cleanUp();
    for (const userid of ALL) {
      const pic = userid === CRITTER ? "/avatars/owl.webp" : "https://cdn.discordapp.com/avatars/1/abc.png";
      await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users, pic_square) VALUES (?, ?, ?, 'x', '[]', ?)`, [userid, `ownpic_${userid}`, `ownpic_${userid}@test.invalid`, pic]);
    }
    for (const userid of [PHOTO, HIDDEN, REPORTED, KEPT]) {
      await sql(`INSERT INTO bym.player_profile (userid, bio, photo, photo_version, photo_at, photo_hidden, upload_blocked, updated_at) VALUES (?, '', ?, 3, now(), ?, false, now())`, [userid, Buffer.from([0xff, 0xd8]), userid === HIDDEN]);
    }
    await sql(`INSERT INTO bym.photo_report (reporter_id, reported_id, photo_version) VALUES (?, ?, 3)`, [CRITTER, REPORTED]);
    await sql(`INSERT INTO bym.photo_report (reporter_id, reported_id, photo_version, resolved_at, outcome) VALUES (?, ?, 3, now(), 'kept')`, [CRITTER, KEPT]);
  });
  afterAll(async () => {
    await cleanUp();
    await orm.close(true);
  });

  test("a hidden or reported photo is left out, a kept one is back, and a Discord address is never sent", async () => {
    const pictures = await ownerPictures(orm.em.fork(), ALL);
    expect(pictures.get(PHOTO)).toEqual({ pic: null, photo: 3 });
    expect(pictures.get(HIDDEN)).toEqual({ pic: null, photo: null });
    expect(pictures.get(REPORTED)).toEqual({ pic: null, photo: null });
    expect(pictures.get(KEPT)).toEqual({ pic: null, photo: 3 });
    expect(pictures.get(CRITTER)).toEqual({ pic: "/avatars/owl.webp", photo: null });
    expect(pictures.get(DISCORD)).toEqual({ pic: null, photo: null });
    expect((await ownerPictures(orm.em.fork(), [])).size).toBe(0);
  });

  test("the player's page and the search send it", async () => {
    const page = await playerPage(orm.em.fork(), { send: async () => 0 }, REPORTED, () => false);
    expect(page!.picture).toEqual({ pic: null, photo: null });
    expect((await searchPlayers(orm.em.fork(), `ownpic_${CRITTER}`))[0]!.picture).toEqual({ pic: "/avatars/owl.webp", photo: null });
  });
});
