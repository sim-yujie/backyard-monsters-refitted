import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { completeSnapshots, listChatCases } from "../admin/chatCases.js";
import { messageChannel, reportMessage } from "./messageReports.js";

/**
 * Reports of private messages against a real Postgres (beta 13): only the
 * player a message was written to can report it, and the staff get that
 * message and the few lines around it, never the whole conversation.
 *
 * Opt-in: runs only when DASHBOARD_TEST_DB names a throwaway database with
 * every migration applied (never `bym`). Players are `msgreport_*`, account
 * numbers from 997501; everything is deleted afterwards.
 */

const dbName = process.env.DASHBOARD_TEST_DB;

const ME = 997501;
const RUDE = 997502;
const THIRD = 997503;
const LIST = [ME, RUDE, THIRD].join(",");
const T0 = Date.parse("2026-12-20T10:00:00.250Z");

describe.skipIf(!dbName)("reports of private messages on a real database", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork() as never as Parameters<typeof reportMessage>[0];
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(query, params);

  const cleanUp = async () => {
    await sql(`DELETE FROM bym.chat_report WHERE reporter_id IN (${LIST}) OR reported_id IN (${LIST})`);
    await sql(`DELETE FROM bym.chat_case_message WHERE reported_id IN (${LIST})`);
    await sql(`DELETE FROM bym.chat_case WHERE reported_id IN (${LIST})`);
    await sql(`DELETE FROM bym.message WHERE userid IN (${LIST}) OR targetid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
  };

  /** A message said `minute` minutes after T0. */
  const say = async (from: number, to: number, text: string, minute: number, type = "message", thread = 997501) => {
    const id = `msgreport-${from}-${to}-${minute}`;
    const at = new Date(T0 + minute * 60_000);
    await sql(
      `INSERT INTO bym.message (id, threadid, updatetime, userid, targetid, messagetype, user_unread, target_unread, subject, message, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 1, 'No subject', ?, ?)`,
      [id, thread, Math.floor(at.getTime() / 1000), from, to, type, text, at],
    );
    return id;
  };
  const reports = () => sql(`SELECT reporter_id, reported_id, channel, message, verified FROM bym.chat_report WHERE reported_id IN (${LIST})`);
  const caseOf = async (userid: number) => (await listChatCases(em(), { status: "open", limit: 200 } as never)).cases.find((one) => one.reported.userid === userid);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
  });
  beforeEach(async () => {
    await cleanUp();
    for (const userid of [ME, RUDE, THIRD]) {
      await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]')`, [
        userid, `msgreport_${userid}`, `msgreport_${userid}@test.invalid`,
      ]);
    }
  });
  afterAll(async () => {
    if (!orm) return;
    await cleanUp();
    await orm.close();
  });

  test("the staff see the message and the few lines around it, not the conversation", async () => {
    for (let i = 0; i < 20; i++) await say(i % 2 ? RUDE : ME, i % 2 ? ME : RUDE, `line ${i}`, i, "message", 997501 + (i % 3));
    await say(THIRD, ME, "somebody else's words", 10.5);
    await say(0, ME, "RUDE attacked your yard", 10.6, "yardattacked");
    const result = await reportMessage(em(), ME, `msgreport-${RUDE}-${ME}-11`);
    expect(result).toEqual({ stored: true, verified: true, reported: RUDE, channel: messageChannel(RUDE, ME), text: "line 11" });

    const lines = async () => (await caseOf(RUDE))!.messages[0]!.snapshot.lines;
    const seen = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((i) => `line ${i}`);
    expect((await lines()).map((line) => line.text)).toEqual(seen);
    expect((await lines()).filter((line) => line.reported).map((line) => line.text)).toEqual(["line 11"]);
    // Opened later, the case is not filled up with what was said since.
    await say(RUDE, ME, "said later", 30);
    await completeSnapshots(em(), [(await caseOf(RUDE))!.id]);
    expect((await lines()).map((line) => line.text)).toEqual(seen);
  });

  test("nobody but the player it was written to can report it", async () => {
    const id = await say(RUDE, ME, "rude words", 1);
    expect(await reportMessage(em(), THIRD, id)).toBeNull();
    expect(await reportMessage(em(), RUDE, id)).toBeNull();
    expect(await reportMessage(em(), ME, "no-such-message")).toBeNull();
    expect(await reports()).toEqual([]);
  });

  test("the game's notices and an alliance invite's set words are no player's to report", async () => {
    expect(await reportMessage(em(), ME, await say(0, ME, "Welcome", 1))).toBeNull();
    expect(await reportMessage(em(), ME, await say(-1, ME, "Thanks for the report", 2))).toBeNull();
    expect(await reportMessage(em(), ME, await say(RUDE, ME, "Join us", 3, "allianceinvite"))).toBeNull();
    expect(await reports()).toEqual([]);
  });

  test("a truce request's words can be reported, a long message is kept whole, a second report changes nothing", async () => {
    const long = "x".repeat(580);
    const id = await say(RUDE, ME, long, 1, "trucerequest");
    expect((await reportMessage(em(), ME, id))!.stored).toBe(true);
    expect((await reportMessage(em(), ME, id))!.stored).toBe(false);
    expect(await reports()).toEqual([
      { reporter_id: ME, reported_id: RUDE, channel: `mail:${ME}-${RUDE}`, message: long, verified: true },
    ]);
  });
});
