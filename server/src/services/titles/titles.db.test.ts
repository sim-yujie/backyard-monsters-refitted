import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import { WINNER_TITLES } from "../../game-data/winnerTitles.js";
import ormConfig from "../../mikro-orm.config.js";
import { readProfile } from "../profile/profiles.js";
import { lockWasteland } from "../wasteland/wastelandStore.js";
import { TITLES } from "../../game-data/titles.js";
import { earnedTitles, founderSource, readTitleList, showTitle, workOutTitles } from "./titles.js";

/**
 * Player titles against a real Postgres (beta 12): every rule worked out from
 * the game's own tables, stored for good once seen, only an earned title can
 * be shown, profiles carry the shown one, and a new Frostmaw run keeps the
 * throne title.
 *
 * Opt-in, like the other database tests: runs only when DASHBOARD_TEST_DB
 * names a throwaway database with every migration applied (never `bym`).
 * Players are `titletest_*`, account numbers from 996301. Everything is
 * deleted afterwards.
 */

const dbName = process.env.DASHBOARD_TEST_DB;

const ALL_IN = 996301;
const NOBODY = 996302;
const FROSTY = 996303;
const ALL = [ALL_IN, NOBODY, FROSTY];
const LIST = ALL.join(",");
const NOW = new Date("2026-12-20T12:00:00Z");

describe.skipIf(!dbName)("player titles on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);

  const clean = async () => {
    await sql(`DELETE FROM bym.chat_moderator WHERE userid IN (${LIST})`);
    for (const table of ["player_title", "player_profile", "event_clear", "event_progress", "inferno_progress", "frostmaw_wasteland"]) {
      await sql(`DELETE FROM bym.${table} WHERE userid IN (${LIST})`);
    }
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    for (const userid of ALL) {
      const name = `titletest_${userid}`;
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`,
        [userid, name, `${name}@test.invalid`],
      );
      const [existing] = await sql(`SELECT basesaveid FROM bym.save WHERE userid = ? AND type = 'main'`, [userid]);
      const [row] = existing
        ? [existing]
        : await sql(
            `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                                   takeover_date, created_at, lastupdate_at)
             VALUES (?, ?, ?, 'main', '0', '0', 0, 'yard', 0, '[]', now(), now(), now()) RETURNING basesaveid`,
            [userid, userid, `${userid}00`],
          );
      await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [row!.basesaveid, userid]);
    }
  });

  beforeEach(async () => {
    await clean();
    await sql(`UPDATE bym.save SET achievements = NULL WHERE userid IN (${LIST})`);
  });

  afterAll(async () => {
    if (!orm) return;
    await clean();
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
    await orm.close();
  });

  /** Gives ALL_IN the data behind every title but the Pit's floor 10 and Christmas. */
  const earnMost = async () => {
    const u = ALL_IN;
    await sql(`INSERT INTO bym.event_clear (userid, run_id, event_key, cleared_at) VALUES (?, 'wmi1-1', 'wmi1', 1), (?, 'brukwar-1', 'brukwar', 1)`, [u, u]);
    await sql(
      `INSERT INTO bym.event_progress (userid, event_id, counter, claimed_tiers) VALUES
         (?, 'wmi2-1796428800', 31, '[]'), (?, 'halloween-2026', 100, '[]'), (?, 'thanksgiving-2026', 199, '[]'),
         (?, 'krallen-2026-11', 5, '[0]'), (?, 'christmas-2026', 50, '[]')`,
      [u, u, u, u, u],
    );
    await sql(
      `INSERT INTO bym.inferno_progress (userid, descent_passed_at, pit_destroyed) VALUES (?, now(), '[1,1,1,1,1,1,1,1,1]')`,
      [u],
    );
    await sql(`INSERT INTO bym.frostmaw_wasteland (userid, run_start, throne_cleared_at) VALUES (?, to_timestamp(1000), now())`, [u]);
    const achievements = { v: 1, s: {}, c: { "4": { at: 1, shiny: 15 }, "22": { at: 2, shiny: 25 } }, backfilledAt: 1 };
    await sql(`UPDATE bym.save SET achievements = ?::jsonb WHERE userid = ? AND type = 'main'`, [JSON.stringify(achievements), u]);
  };

  test("each rule reads its own data; near misses do not count", async () => {
    await earnMost();
    const found = await workOutTitles(em(), ALL_IN, NOW);
    expect(found.sort()).toEqual(
      [
        "wave-breaker", // wmi1 clear
        "overtimer", // wmi2 run, 31 waves beaten
        "brukkarg-breaker",
        "frostmaw-slayer",
        "pumpkin-king", // 100 pumpkins
        "krallen-keeper", // tier 0 claimed
        "deep-diver",
        "monster-mentor", // achievement 4
        "top-of-the-heap", // achievement 22
        "founder", // everybody until 1.0
      ].sort(),
    );
    // Not: Bonus 2 (31 < 32), turkeys (199 < 200), presents (50), Pit floor 10 (9 floors), Madness.
    expect(await workOutTitles(em(), NOBODY, NOW)).toEqual(["founder"]);
  });

  test("the Pit title needs floor 10 cleared (INFERNO_NEXT on, as the test preload sets it)", async () => {
    await sql(`INSERT INTO bym.inferno_progress (userid, pit_destroyed) VALUES (?, '[1,1,1,1,1,1,1,1,1,1]')`, [NOBODY]);
    expect(await workOutTitles(em(), NOBODY, NOW)).toEqual(["pit-boss", "founder"]);
    expect((await readTitleList(em(), NOBODY, NOW)).titles.some((title) => title.id === "pit-boss")).toBe(true);
  });

  test("INFERNO_NEXT off: the Pit title is not listed or earned, but a holder keeps it", async () => {
    const before = process.env.INFERNO_NEXT;
    process.env.INFERNO_NEXT = "off";
    try {
      await pitTitleHiddenButKept();
    } finally {
      process.env.INFERNO_NEXT = before;
    }
  });

  const pitTitleHiddenButKept = async () => {
    await sql(`INSERT INTO bym.inferno_progress (userid, pit_destroyed) VALUES (?, '[1,1,1,1,1,1,1,1,1,1]')`, [NOBODY]);
    expect(await workOutTitles(em(), NOBODY, NOW)).toEqual(["founder"]);
    expect((await earnedTitles(em(), NOBODY, NOW)).has("pit-boss")).toBe(false);
    const list = await readTitleList(em(), NOBODY, NOW);
    expect(list.titles.some((title) => title.id === "pit-boss")).toBe(false);
    expect(list.titles).toHaveLength(WINNER_TITLES.length + 37);
    expect(await showTitle(em(), NOBODY, "pit-boss", NOW)).toEqual({ outcome: "notEarned" });

    // One stored before the switch went off stays: listed as earned, and it can still be shown.
    await sql(`INSERT INTO bym.player_title (userid, title_id) VALUES (?, 'pit-boss')`, [NOBODY]);
    const kept = await readTitleList(em(), NOBODY, NOW);
    expect(kept.titles.find((title) => title.id === "pit-boss")).toMatchObject({ earned: true });
    expect(kept.titles).toHaveLength(WINNER_TITLES.length + 38);
    expect(await showTitle(em(), NOBODY, "pit-boss", NOW)).toEqual({ outcome: "shown", shown: "pit-boss" });
  };

  test("titles found are stored for good, so a reset source cannot take one away", async () => {
    await earnMost();
    const first = await earnedTitles(em(), ALL_IN, NOW);
    expect(first.has("deep-diver")).toBe(true);
    expect(first.get("deep-diver")).toBe(Math.floor(NOW.getTime() / 1000));
    await sql(`DELETE FROM bym.inferno_progress WHERE userid = ?`, [ALL_IN]);
    const later = await earnedTitles(em(), ALL_IN, new Date(NOW.getTime() + 86_400_000));
    expect(later.has("deep-diver")).toBe(true);
    // Its first-seen time stays.
    expect(later.get("deep-diver")).toBe(first.get("deep-diver"));
    const [{ n }] = await sql<{ n: string }>(`SELECT count(*) AS n FROM bym.player_title WHERE userid = ?`, [ALL_IN]);
    expect(Number(n)).toBe(first.size);
  });

  test("the list holds every title in play in order, earned ones marked, and the shown one", async () => {
    await earnMost();
    const list = await readTitleList(em(), ALL_IN, NOW);
    expect(list.titles).toHaveLength(WINNER_TITLES.length + 38);
    expect(list.titles.slice(0, WINNER_TITLES.length).every((title) => title.rarity === "winner" && !title.earned)).toBe(true);
    expect(list.titles[WINNER_TITLES.length]).toMatchObject({ id: "wave-breaker", name: "Wave Breaker", earned: true, group: "event" });
    expect(list.titles.find((title) => title.id === "beastmaster")).toMatchObject({ earned: false });
    expect(list.titles.find((title) => title.id === "beastmaster")!.earnedAt).toBeUndefined();
    expect(list.shown).toBeNull();
  });

  test("only an earned title can be shown; null shows none", async () => {
    await earnMost();
    expect(await showTitle(em(), ALL_IN, "beastmaster", NOW)).toEqual({ outcome: "notEarned" });
    expect(await showTitle(em(), ALL_IN, "gm", NOW)).toEqual({ outcome: "unknown" });
    expect(await showTitle(em(), ALL_IN, "deep-diver", NOW)).toEqual({ outcome: "shown", shown: "deep-diver" });
    expect((await readTitleList(em(), ALL_IN, NOW)).shown).toBe("deep-diver");

    // Others see it on the profile; a player with no profile row yet gets one.
    const seen = await readProfile(em(), NOBODY, ALL_IN, NOW);
    expect(seen?.title).toEqual({ id: "deep-diver", name: "Fireproof", rarity: expect.any(String) });

    expect(await showTitle(em(), ALL_IN, null, NOW)).toEqual({ outcome: "shown", shown: null });
    expect((await readProfile(em(), NOBODY, ALL_IN, NOW))?.title).toBeNull();
  });

  test("setting a title keeps the bio", async () => {
    await earnMost();
    await sql(`INSERT INTO bym.player_profile (userid, bio) VALUES (?, 'hello')`, [ALL_IN]);
    await showTitle(em(), ALL_IN, "pumpkin-king", NOW);
    const profile = await readProfile(em(), ALL_IN, ALL_IN, NOW);
    expect(profile?.bio).toBe("hello");
    expect(profile?.title?.name).toBe("Pumpkin King");
  });

  test("a stored title no longer in the catalogue is not shown", async () => {
    await sql(`INSERT INTO bym.player_profile (userid, bio, title) VALUES (?, '', 'old-title')`, [NOBODY]);
    await sql(`INSERT INTO bym.player_title (userid, title_id) VALUES (?, 'old-title')`, [NOBODY]);
    expect((await readProfile(em(), ALL_IN, NOBODY, NOW))?.title).toBeNull();
    const list = await readTitleList(em(), NOBODY, NOW);
    expect(list.shown).toBeNull();
    expect(list.titles.some((title) => title.id === "old-title")).toBe(false);
  });

  test("a new Frostmaw run clears the throne but keeps its title", async () => {
    await sql(`INSERT INTO bym.frostmaw_wasteland (userid, run_start, throne_cleared_at) VALUES (?, to_timestamp(1000), now())`, [FROSTY]);
    // The same run: nothing stored, nothing reset.
    await em().transactional((tx) => lockWasteland(tx, FROSTY, 1000));
    expect((await sql(`SELECT 1 FROM bym.player_title WHERE userid = ?`, [FROSTY])).length).toBe(0);
    // A new run: the throne is cleared, the title stored first.
    const record = await em().transactional((tx) => lockWasteland(tx, FROSTY, 5000));
    expect(record.throneClearedAt).toBeNull();
    expect(await workOutTitles(em(), FROSTY, NOW)).toEqual(["founder"]);
    expect((await earnedTitles(em(), FROSTY, NOW)).has("frostmaw-slayer")).toBe(true);
  });

  test("beta 13: each achievement title is earned with its achievement, and only then", async () => {
    const titles = TITLES.filter((title) => title.rule.kind === "achievement").slice(-14);
    expect(titles.map((title) => title.id)).toContain("nosy");
    for (const title of titles) {
      const id = (title.rule as { id: number }).id;
      const c = Object.fromEntries(titles.map((one) => [(one.rule as { id: number }).id, { at: 1, shiny: 5 }]));
      const others = Object.fromEntries(Object.entries(c).filter(([key]) => Number(key) !== id));
      const store = (record: object) =>
        sql(`UPDATE bym.save SET achievements = ?::jsonb WHERE userid = ?`, [JSON.stringify({ v: 1, s: {}, c: record, backfilledAt: 1, rev: 13 }), NOBODY]);
      await store(others);
      expect(await workOutTitles(em(), NOBODY, NOW, [title])).toEqual([]);
      await store({ [id]: { at: 1, shiny: 5 } });
      expect(await workOutTitles(em(), NOBODY, NOW, [title])).toEqual([title.id]);
    }
  });

  test("Founder with 1.0's date set: a main yard made before it, not after", async () => {
    const [{ created_at }] = await sql<{ created_at: string }>(`SELECT created_at FROM bym.save WHERE userid = ?`, [NOBODY]);
    const joined = new Date(created_at).getTime();
    const holds = async (cutOff: number) => {
      const source = founderSource(new Date(cutOff).toISOString());
      const [row] = await sql<{ holds: boolean }>(`SELECT EXISTS (SELECT 1 FROM ${source.table} WHERE userid = ? AND ${source.where}) AS holds`, [
        NOBODY,
        ...source.params,
      ]);
      return row!.holds;
    };
    expect(await holds(joined + 60_000)).toBe(true);
    expect(await holds(joined - 60_000)).toBe(false);
  });

  test("Warden: held while on the moderators list, gone from the list and the card with the role, never stored", async () => {
    // Without the role nobody hears of it.
    expect((await readTitleList(em(), NOBODY, NOW)).titles.some((title) => title.group === "staff")).toBe(false);
    expect(await showTitle(em(), NOBODY, "warden", NOW)).toEqual({ outcome: "unknown" });

    await sql(`INSERT INTO bym.chat_moderator (userid, added_by) VALUES (?, ?)`, [NOBODY, ALL_IN]);
    const list = await readTitleList(em(), NOBODY, NOW);
    expect(list.titles[0]).toEqual({ id: "warden", name: "Warden", how: "Moderator", group: "staff", rarity: "staff", earned: true });
    expect(list.titles.some((title) => title.id === "architect")).toBe(false);
    expect(await showTitle(em(), NOBODY, "warden", NOW)).toEqual({ outcome: "shown", shown: "warden" });
    expect((await readTitleList(em(), NOBODY, NOW)).shown).toBe("warden");
    expect((await readProfile(em(), ALL_IN, NOBODY, NOW))?.title).toEqual({ id: "warden", name: "Warden", rarity: "staff" });

    await sql(`DELETE FROM bym.chat_moderator WHERE userid = ?`, [NOBODY]);
    expect((await readProfile(em(), ALL_IN, NOBODY, NOW))?.title).toBeNull();
    expect((await readTitleList(em(), NOBODY, NOW)).shown).toBeNull();
    expect(await sql(`SELECT 1 FROM bym.player_title WHERE userid = ? AND title_id = 'warden'`, [NOBODY])).toEqual([]);
  });

  test("The Architect: the one account ARCHITECT_USER_ID names, gone when it names another", async () => {
    const before = process.env.ARCHITECT_USER_ID;
    try {
      delete process.env.ARCHITECT_USER_ID;
      expect(await showTitle(em(), NOBODY, "architect", NOW)).toEqual({ outcome: "unknown" });
      process.env.ARCHITECT_USER_ID = String(NOBODY);
      expect(await showTitle(em(), NOBODY, "architect", NOW)).toEqual({ outcome: "shown", shown: "architect" });
      expect((await readProfile(em(), ALL_IN, NOBODY, NOW))?.title).toEqual({ id: "architect", name: "The Architect", rarity: "staff" });
      expect((await readTitleList(em(), ALL_IN, NOW)).titles.some((title) => title.group === "staff")).toBe(false);
      process.env.ARCHITECT_USER_ID = String(FROSTY);
      expect((await readProfile(em(), ALL_IN, NOBODY, NOW))?.title).toBeNull();
    } finally {
      if (before === undefined) delete process.env.ARCHITECT_USER_ID;
      else process.env.ARCHITECT_USER_ID = before;
    }
  });

  test("Winter's Wrath: only who GIVEN_TITLES names hears of it, can show it, and keeps it while named", async () => {
    const before = process.env.GIVEN_TITLES;
    try {
      delete process.env.GIVEN_TITLES;
      expect(await showTitle(em(), NOBODY, "winters-wrath", NOW)).toEqual({ outcome: "unknown" });
      process.env.GIVEN_TITLES = `winters-wrath:${NOBODY}`;
      const mine = (await readTitleList(em(), NOBODY, NOW)).titles.find((title) => title.id === "winters-wrath");
      expect(mine).toMatchObject({ name: "Winter's Wrath", rarity: "legendary", earned: true });
      expect((await readTitleList(em(), ALL_IN, NOW)).titles.some((title) => title.id === "winters-wrath")).toBe(false);
      expect(await showTitle(em(), ALL_IN, "winters-wrath", NOW)).toEqual({ outcome: "unknown" });
      expect(await showTitle(em(), NOBODY, "winters-wrath", NOW)).toEqual({ outcome: "shown", shown: "winters-wrath" });
      expect((await readTitleList(em(), NOBODY, NOW)).shown).toBe("winters-wrath");
      expect((await readProfile(em(), ALL_IN, NOBODY, NOW))?.title).toEqual({ id: "winters-wrath", name: "Winter's Wrath", rarity: "legendary" });
      delete process.env.GIVEN_TITLES;
      expect((await readProfile(em(), ALL_IN, NOBODY, NOW))?.title).toBeNull();
    } finally {
      if (before === undefined) delete process.env.GIVEN_TITLES;
      else process.env.GIVEN_TITLES = before;
    }
  });
});
