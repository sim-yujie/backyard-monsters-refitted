import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import {
  DEFAULT_SWITCHES,
  SETTING_KEY,
  botCheckSwitches,
  loadBotCheckSwitches,
  saveBotCheckSwitches,
  setBotCheckSwitches,
} from "./botCheckSettings.js";

/**
 * The bot checks' switches in `bym.game_setting` (owner, 12 Dec 2026,
 * decision 11): saved and read back, a save keeps another check's key in the
 * same row (the mouse check's), and no row means both on.
 *
 * Opt-in, like the other database tests: runs only when DASHBOARD_TEST_DB
 * names a throwaway database with every migration applied (never `bym`).
 */

const dbName = process.env.DASHBOARD_TEST_DB;

describe.skipIf(!dbName)("the bot check switches on a real database", () => {
  let orm: MikroORM;
  const sql = <R = Record<string, unknown>>(text: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(text, params);
  let before: unknown = null;

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 2 } });
    const [row] = await sql<{ value: unknown }>(`SELECT value FROM bym.game_setting WHERE key = ?`, [SETTING_KEY]);
    before = row?.value ?? null;
    await sql(`DELETE FROM bym.game_setting WHERE key = ?`, [SETTING_KEY]);
  });

  afterAll(async () => {
    if (!orm) return;
    await sql(`DELETE FROM bym.game_setting WHERE key = ?`, [SETTING_KEY]);
    if (before !== null) {
      await sql(`INSERT INTO bym.game_setting (key, value, updated_at) VALUES (?, ?::jsonb, now())`, [SETTING_KEY, JSON.stringify(before)]);
    }
    setBotCheckSwitches(DEFAULT_SWITCHES);
    await orm.close(true);
  });

  test("no row: both on", async () => {
    setBotCheckSwitches({ scriptFlagBlock: false, longDayChecks: false, turnstile: false });
    expect(await loadBotCheckSwitches(orm.em.fork())).toEqual(DEFAULT_SWITCHES);
  });

  test("a change is saved, read back, and keeps another check's key", async () => {
    await sql(`INSERT INTO bym.game_setting (key, value, updated_at) VALUES (?, ?::jsonb, now())`, [
      SETTING_KEY,
      JSON.stringify({ mouseCheck: true }),
    ]);
    const after = await saveBotCheckSwitches(orm.em.fork(), { longDayChecks: false }, 2503);
    expect(after).toEqual({ scriptFlagBlock: true, longDayChecks: false, turnstile: true });
    expect(botCheckSwitches()).toEqual(after);
    await saveBotCheckSwitches(orm.em.fork(), { scriptFlagBlock: false }, 2503);
    const [row] = await sql<{ value: Record<string, unknown>; updated_by: number }>(
      `SELECT value, updated_by FROM bym.game_setting WHERE key = ?`,
      [SETTING_KEY]
    );
    expect(row?.value).toEqual({ mouseCheck: true, longDayChecks: false, scriptFlagBlock: false });
    expect(row?.updated_by).toBe(2503);
    setBotCheckSwitches(DEFAULT_SWITCHES);
    expect(await loadBotCheckSwitches(orm.em.fork())).toEqual({ scriptFlagBlock: false, longDayChecks: false, turnstile: true });
  });
});
