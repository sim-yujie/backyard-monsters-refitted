import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { readStuckCounts, runTutorialStuckCheck, STUCK_RULES, TUTORIAL_STUCK_JOB, stuckPeriod } from "./tutorialStuck.js";

/**
 * The stuck-step alarm on a real Postgres: who is counted (real new players
 * shown the guide; bots, `zz_` accounts, test emails, old sign-ups, players
 * still inside their first two hours and legacy yards left out), at which
 * step and on which device, and that a run records one dashboard row per
 * alarmed step, once per six-hour slot.
 *
 * Opt-in, like the other database tests: runs only when DASHBOARD_TEST_DB
 * names a throwaway database with every migration applied (never `bym`).
 * Players are `tutstuck_*`, account numbers from 996601; deleted afterwards.
 */

const dbName = process.env.DASHBOARD_TEST_DB;
const NOW = new Date("2026-12-14T12:30:00Z");
const H = 3_600_000;
const BASE = 996601;

interface Player {
  readonly name: string;
  readonly email?: string;
  /** Hours before NOW the account signed up. */
  readonly joined: number;
  /** Hours before NOW it last did anything. */
  readonly idle: number;
  readonly guide: Record<string, unknown> | null;
  readonly device?: string;
  readonly bot?: boolean;
}

const at = (step: string) => ({ state: "active", step });
const PLAYERS: readonly Player[] = [
  // Counted: stuck at the practice attack on phones.
  ...Array.from({ length: 6 }, (_, i): Player => ({ name: `phone${i}`, joined: 20, idle: 19, guide: at("attack"), device: "phone" })),
  // Counted: finished, on PC.
  ...Array.from({ length: 4 }, (_, i): Player => ({ name: `done${i}`, joined: 30, idle: 25, guide: { state: "done" }, device: "pc" })),
  // Counted: never pressed Bob's welcome, no device known.
  { name: "pending", joined: 10, idle: 9, guide: { state: "pending" } },
  // Counted, not stuck: still playing the guide right now.
  { name: "playing", joined: 5, idle: 0.2, guide: at("raid"), device: "pc" },
  // Left out: a bot, a test account, a test email, signed up 3 days ago, within its first 2 h, a legacy yard.
  { name: "bot", joined: 20, idle: 19, guide: at("attack"), device: "phone", bot: true },
  { name: "zz_test", joined: 20, idle: 19, guide: at("attack"), device: "phone" },
  { name: "mailtest", email: "mailtest@game.invalid", joined: 20, idle: 19, guide: at("attack"), device: "phone" },
  { name: "old", joined: 72, idle: 70, guide: at("attack"), device: "phone" },
  { name: "fresh", joined: 1, idle: 1, guide: at("attack"), device: "phone" },
  { name: "legacy", joined: 20, idle: 19, guide: { state: "legacy" }, device: "phone" },
];
const IDS = PLAYERS.map((_, i) => BASE + i);
const LIST = IDS.join(",");

describe.skipIf(!dbName)("the tutorial stuck-step alarm on a real database", () => {
  let orm: MikroORM;
  const sql = (query: string, params: unknown[] = []) => orm.em.fork().execute(query, params);

  const clean = async () => {
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.job_run WHERE job = ?`, [TUTORIAL_STUCK_JOB]);
    await sql(`DELETE FROM bym.app_error WHERE place LIKE 'tutorial/%'`);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 2 } });
    await clean();
    for (const [i, p] of PLAYERS.entries()) {
      const userid = IDS[i]!;
      const username = p.name.startsWith("zz_") ? `zz_tutstuck_${i}` : `tutstuck_${p.name}`;
      const joined = new Date(NOW.getTime() - p.joined * H);
      const last = new Date(NOW.getTime() - p.idle * H);
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users, terms_accepted_at, last_seen_at)
         VALUES (?, ?, ?, 'x', '[]', ?, ?)`,
        [userid, username, p.email ?? `${username}@players.test`, joined, last],
      );
      await sql(
        `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                               takeover_date, created_at, lastupdate_at, savetime, onboarding)
         VALUES (?, ?, ?, 'main', '0', '0', 0, 'yard', 0, '[]', now(), ?, now(), ?, ?::jsonb)`,
        [userid, userid, `${userid}00`, joined, Math.floor(last.getTime() / 1000), p.guide ? JSON.stringify({ guide: p.guide }) : null],
      );
      if (p.device) {
        await sql(
          `INSERT INTO bym.play_link (day, userid, net, dev, device, logins) VALUES (?, ?, 'n', 'd', ?, 3)`,
          [NOW.toISOString().slice(0, 10), userid, p.device],
        );
      }
      if (p.bot) {
        await sql(`INSERT INTO bym.bot (userid, seed, persona, level, level_since) VALUES (?, 1, 'towers', 10, now())`, [userid]);
      }
    }
  });

  afterAll(async () => {
    if (!orm) return;
    await sql(`DELETE FROM bym.bot WHERE userid IN (${LIST})`);
    await clean();
    await orm.close();
  });

  test("counts only real new players shown the guide, by step and device", async () => {
    const rows = await readStuckCounts(orm.em.fork(), NOW, STUCK_RULES);
    const sorted = rows.map((r) => `${r.device}/${r.step ?? "-"}=${r.players}`).sort();
    expect(sorted).toEqual(["pc/-=5", "phone/attack=6", "unknown/welcome=1"]);
  });

  test("a run records one alarm row for the step, and runs once per slot", async () => {
    const said: string[] = [];
    const send = async (text: string) => {
      said.push(text);
      return { sent: true as const };
    };
    const report = await runTutorialStuckCheck(orm.em.fork(), { now: NOW, rules: STUCK_RULES, send });
    expect(report?.alarms.map((a) => `${a.step}/${a.device}`)).toEqual(["attack/all", "attack/phone"]);
    const rows = await sql(`SELECT message, place, source, count FROM bym.app_error WHERE place LIKE 'tutorial/%'`);
    expect(rows).toEqual([
      {
        message: "Tutorial: stuck at attack: all devices 6 of 12 new players (50%); phone 6 of 6 new players (100%)",
        place: "tutorial/attack",
        source: "server",
        count: 1,
      },
    ]);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("Tutorial: stuck at attack");

    // The same slot again (another server): nothing.
    expect(await runTutorialStuckCheck(orm.em.fork(), { now: new Date(NOW.getTime() + H), send })).toBeNull();
    // The next slot counts on the same row.
    const later = new Date(NOW.getTime() + 6 * H);
    expect(stuckPeriod(later)).not.toBe(stuckPeriod(NOW));
    await runTutorialStuckCheck(orm.em.fork(), { now: later, rules: { ...STUCK_RULES, windowHours: 60 }, send });
    const [again] = await sql(`SELECT count FROM bym.app_error WHERE place = 'tutorial/attack'`);
    expect(again?.count).toBe(2);
  });
});
