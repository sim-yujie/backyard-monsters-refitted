import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import type { BannerDef } from "../../game-data/banners.js";
import { readProfile } from "../profile/profiles.js";
import { recordWinners } from "../titles/winners/winnerStore.js";
import { equipBanner, grantBanner, ownsBanner, readBannerList } from "./banners.js";

/**
 * Player card banners against a real Postgres (beta 12): everyone owns the
 * starter without a row, only an owned banner can be equipped, a granted
 * banner is stored once, a banner that goes with a title or a win is owned
 * with it, and profiles carry the equipped one.
 *
 * Opt-in: runs only when DASHBOARD_TEST_DB names a throwaway database with
 * every migration applied (never `bym`). Players are `bannertest_*`, account
 * numbers from 996331. Everything is deleted afterwards.
 */

const dbName = process.env.DASHBOARD_TEST_DB;

const ME = 996331;
const OTHER = 996332;
const ALL = [ME, OTHER];
const LIST = ALL.join(",");
/** A settled event run of this test's own. */
const RUN = "bannertest-1";

/** The real starter and a beta-13-like event banner. */
const CATALOGUE: readonly BannerDef[] = [
  { id: "backyard", name: "The Backyard", how: "Every player's first banner", obtain: { kind: "starter" } },
  { id: "frost-throne", name: "Frost Throne", how: "Clear Frostmaw's throne", obtain: { kind: "granted", source: "event" } },
];

describe.skipIf(!dbName)("player card banners on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);

  const clean = async () => {
    for (const table of ["event_winner", "player_title", "player_banner", "player_profile"])
      await sql(`DELETE FROM bym.${table} WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.event_settled WHERE run_id = ?`, [RUN]);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    for (const userid of ALL) {
      const name = `bannertest_${userid}`;
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`,
        [userid, name, `${name}@test.invalid`],
      );
    }
  });

  beforeEach(clean);

  afterAll(async () => {
    if (!orm) return;
    await clean();
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
    await orm.close();
  });

  test("everyone owns the starter with no row, and shows it by default", async () => {
    const list = await readBannerList(em(), ME, CATALOGUE);
    expect(list.equipped).toBe("backyard");
    expect(list.banners).toEqual([
      { id: "backyard", name: "The Backyard", how: "Every player's first banner", owned: true },
      { id: "frost-throne", name: "Frost Throne", how: "Clear Frostmaw's throne", owned: false },
    ]);
    expect(await ownsBanner(em(), ME, "backyard", CATALOGUE)).toBe(true);
    expect((await sql(`SELECT 1 FROM bym.player_banner WHERE userid = ?`, [ME])).length).toBe(0);
    expect((await readProfile(em(), OTHER, ME))?.banner).toBe("backyard");
  });

  test("only an owned banner can be equipped", async () => {
    expect(await equipBanner(em(), ME, "nope", CATALOGUE)).toEqual({ outcome: "unknown" });
    expect(await equipBanner(em(), ME, "frost-throne", CATALOGUE)).toEqual({ outcome: "notOwned" });
    expect(await equipBanner(em(), ME, "backyard", CATALOGUE)).toEqual({ outcome: "equipped", equipped: "backyard" });
  });

  test("a granted banner is stored once, then can be equipped and shows to others", async () => {
    const at = new Date("2026-12-20T12:00:00Z");
    expect(await grantBanner(em(), ME, "frost-throne", at, CATALOGUE)).toBe(true);
    expect(await grantBanner(em(), ME, "frost-throne", at, CATALOGUE)).toBe(false);
    expect(await grantBanner(em(), ME, "backyard", at, CATALOGUE)).toBe(false);
    expect(await equipBanner(em(), ME, "frost-throne", CATALOGUE)).toEqual({ outcome: "equipped", equipped: "frost-throne" });
    const list = await readBannerList(em(), ME, CATALOGUE);
    expect(list.equipped).toBe("frost-throne");
    expect(list.banners[1]).toEqual({ id: "frost-throne", name: "Frost Throne", how: "Clear Frostmaw's throne", owned: true, obtainedAt: at.getTime() / 1000 });
    // The real catalogue has no such banner: profiles fall back to the default.
    expect((await readProfile(em(), OTHER, ME))?.banner).toBe("backyard");
  });

  test("equipping keeps the bio and the title", async () => {
    await sql(`INSERT INTO bym.player_profile (userid, bio, title) VALUES (?, 'hello', NULL)`, [ME]);
    await equipBanner(em(), ME, "backyard", CATALOGUE);
    const [row] = await sql(`SELECT bio, banner FROM bym.player_profile WHERE userid = ?`, [ME]);
    expect(row).toEqual({ bio: "hello", banner: "backyard" });
  });

  test("a banner that goes with a title is owned once the title is, without a row", async () => {
    expect(await ownsBanner(em(), ME, "heap-kings-hall")).toBe(false);
    expect(await equipBanner(em(), ME, "heap-kings-hall")).toEqual({ outcome: "notOwned" });
    const at = new Date("2026-12-20T12:00:00Z");
    await sql(`INSERT INTO bym.player_title (userid, title_id, earned_at) VALUES (?, 'top-of-the-heap', ?)`, [ME, at]);
    const entry = (await readBannerList(em(), ME)).banners.find((banner) => banner.id === "heap-kings-hall");
    expect(entry).toMatchObject({ owned: true, obtainedAt: at.getTime() / 1000 });
    expect(await equipBanner(em(), ME, "heap-kings-hall")).toEqual({ outcome: "equipped", equipped: "heap-kings-hall" });
    expect((await readProfile(em(), OTHER, ME))?.banner).toBe("heap-kings-hall");
    expect((await sql(`SELECT 1 FROM bym.player_banner WHERE userid = ?`, [ME])).length).toBe(0);
  });

  test("a winner's banner belongs to the event's winners only", async () => {
    await recordWinners(em(), { id: RUN, titleId: "warchief", label: "Brukkarg War", endedAt: 1_765_000_000 }, async () => [
      { userid: ME, place: 3, score: 10, reachedAt: null, proven: true },
    ]);
    const entry = (await readBannerList(em(), ME)).banners.find((banner) => banner.id === "warchief");
    expect(entry).toMatchObject({ owned: true, obtainedAt: 1_765_000_000 });
    expect(await ownsBanner(em(), ME, "madness-king")).toBe(false);
    expect(await ownsBanner(em(), OTHER, "warchief")).toBe(false);
  });

  test("the free banners are everyone's; one still waiting for its rule cannot be equipped", async () => {
    const owned = (await readBannerList(em(), OTHER)).banners.filter((banner) => banner.owned).map((banner) => banner.id);
    expect(owned).toEqual(["backyard", "moonlit-yard", "pokey-stampede"]);
    expect(await equipBanner(em(), OTHER, "dominion")).toEqual({ outcome: "unknown" });
  });
});
