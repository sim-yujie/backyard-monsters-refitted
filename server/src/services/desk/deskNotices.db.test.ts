import { MikroORM } from "@mikro-orm/postgresql";
import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";

import ormConfig from "../../mikro-orm.config.js";
import type { SocketData } from "../../chat/chatState.js";
import { listenForNotices } from "../../utils/pgNotices.js";
import type { DeskTicket } from "./deskTicket.js";

mock.module("../../server.js", () => ({ postgres: {}, redis: { publish: async () => 0, send: async () => null, del: async () => 0 } }));

const { closeDesk, initDeskGateway, routeDesk } = await import("../../chat/deskGateway.js");
const { getBugReport, updateBugReportTicket } = await import("../admin/bugReportsAdmin.js");
const { moderate } = await import("../admin/moderation.js");
const { giveShiny } = await import("../admin/shinyAwards.js");
const { replyToReport } = await import("../admin/supportMail.js");
const { sqlBugReportStore } = await import("../bugReports/bugReports.js");
const { recordChatFlag } = await import("../chat/chatFlags.js");
const { recordChatReport } = await import("../chat/chatReports.js");
const { setCritical, setFinding } = await import("../discordBot/critical.js");
const discord = await import("../discordBot/store.js");
const { keyTicket } = await import("../serviceAccount/reportActions.js");
const { setMode } = await import("../serviceAccount/account.js");

/**
 * Every source of a change, written by the code that really writes it, heard
 * by the live line's own gateway on a real Postgres: the game, the player's
 * answer, the old dashboard, the service account, the Discord bot, the lead's
 * key and hand-run SQL.
 *
 * Opt-in like the dashboard's other database tests: DASHBOARD_TEST_DB names a
 * throwaway database with every migration applied (never `bym`).
 */

type ServerWebSocket<T> = import("bun").ServerWebSocket<T>;

const dbName = process.env.DASHBOARD_TEST_DB;
const PLAYER = 996_801;
const OTHER = 996_802;
const OWNER = 996_803;
const LIST = [PLAYER, OTHER, OWNER].join(", ");
const TICKET = "996801000000000001";
const POST = "996801000000000002";

const effects = { endSessions: async () => undefined, kickFromChat: async () => undefined, muteInChat: async () => undefined, nudge: async () => undefined };

describe.skipIf(!dbName)("what reaches the new dashboard's live line", () => {
  let orm: MikroORM;
  let ws: ServerWebSocket<SocketData>;
  let sent: { type: string; t?: string[] }[] = [];
  let closed: number | null = null;
  const em = () => orm.em.fork();
  const sql = <R = Record<string, unknown>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);

  const until = async (done: () => boolean, what: string): Promise<void> => {
    for (let i = 0; i < 200; i++) {
      if (done()) return;
      await Bun.sleep(10);
    }
    throw new Error(`Waited too long for ${what}`);
  };
  const open = async (): Promise<void> => {
    sent = [];
    closed = null;
    ws = {
      data: { userId: null, displayName: "", lastMsgAt: 0 } as SocketData,
      readyState: 1,
      send: (text: string) => void sent.push(JSON.parse(text)),
      close: (code: number) => void (closed = code),
    } as unknown as ServerWebSocket<SocketData>;
    await routeDesk(ws, '{"type":"desk.auth","ticket":"any-ticket"}');
    await until(() => sent.some((m) => m.type === "desk.ok"), "the line");
  };
  /** The parts pushed by what `run` writes. */
  const heard = async (run: () => Promise<unknown>): Promise<string[]> => {
    await Bun.sleep(260);
    sent = [];
    await run();
    await Bun.sleep(260);
    return [...new Set(sent.flatMap((m) => m.t ?? []))].sort();
  };

  const clean = async () => {
    await sql(`DELETE FROM bym.discord_ticket_critical WHERE channel_id = ?`, [TICKET]);
    await sql(`DELETE FROM bym.discord_ticket WHERE channel_id = ?`, [TICKET]);
    await sql(`DELETE FROM bym.discord_suggestion WHERE thread_id = ?`, [POST]);
    await sql(`DELETE FROM bym.discord_suggestion_group g WHERE NOT EXISTS (SELECT 1 FROM bym.discord_suggestion s WHERE s.group_id = g.id)`);
    await sql(`DELETE FROM bym.shiny_award WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.bug_report WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.chat_report WHERE reported_id IN (${LIST})`);
    await sql(`DELETE FROM bym.chat_case_message WHERE reported_id IN (${LIST})`);
    await sql(`DELETE FROM bym.chat_case WHERE reported_id IN (${LIST})`);
    await sql(`DELETE FROM bym.chat_flag WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.photo_report WHERE reported_id IN (${LIST})`);
    await sql(`DELETE FROM bym.moderation_action WHERE userid IN (${LIST})`);
    await sql(`UPDATE bym.thread SET last_message_id = NULL WHERE userid IN (${LIST}) OR targetid IN (${LIST})`);
    await sql(`DELETE FROM bym.message WHERE userid IN (${LIST}) OR targetid IN (${LIST})`);
    await sql(`DELETE FROM bym.thread WHERE userid IN (${LIST}) OR targetid IN (${LIST})`);
    await sql(`UPDATE bym."user" SET save_basesaveid = NULL WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
  };

  const report = () =>
    sqlBugReportStore.insert(em(), {
      userid: PLAYER,
      username: "desk_player",
      contactEmail: null,
      ipHash: null,
      message: "My yard is gone",
      gameVersion: "x",
      screen: "yard",
      device: "computer",
      userAgent: "",
      screenSize: "",
      errors: [],
      screenshot: null,
      picture: null,
    });

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 6 } });
    const config = {
      host: ormConfig.host,
      port: ormConfig.port,
      user: ormConfig.user,
      password: typeof ormConfig.password === "string" ? ormConfig.password : undefined,
      database: dbName,
    };
    initDeskGateway({
      redeem: async (): Promise<DeskTicket> => ({ admin: OWNER, session: "s", hash: "h" }),
      allowed: async () => true,
      listen: ({ notice, listening, lost }) =>
        listenForNotices({ config, channel: "bym_desk", name: "Desk test", onNotice: notice, onListening: listening, onLost: lost }),
      looking: () => undefined,
      warn: () => undefined,
    });
  });

  beforeEach(async () => {
    if (ws) closeDesk(ws);
    await clean();
    for (const userid of [PLAYER, OTHER, OWNER]) {
      await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]')`, [userid, `desk_${userid}`, `desk_${userid}@test.invalid`]);
    }
    const [save] = await sql<{ basesaveid: number }>(
      `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks, takeover_date, created_at, lastupdate_at)
       VALUES (?, ?, ?, 'main', '0', '0', 0, 'yard', 5, '[]', now(), now(), now()) RETURNING basesaveid`,
      [PLAYER, PLAYER, `${PLAYER}00`]
    );
    await sql(`UPDATE bym."user" SET save_basesaveid = ? WHERE userid = ?`, [save!.basesaveid, PLAYER]);
    await open();
  });

  afterAll(async () => {
    if (!orm) return;
    closeDesk(ws);
    initDeskGateway(null);
    await clean();
    await orm.close(true);
  });

  test("a report from the game, the owner's reply and status from any dashboard, the player's answer", async () => {
    let id = 0;
    expect(await heard(async () => (id = await report()))).toEqual(["reports"]);
    expect(await heard(() => updateBugReportTicket(em(), id, { status: "working" }, OWNER))).toEqual(["reports"]);
    expect(await heard(() => replyToReport(em(), id, "Looking at it", OWNER, 1_900_000_000))).toEqual(["reports"]);
    const [thread] = await sql<{ mail_thread_id: number }>(`SELECT mail_thread_id FROM bym.bug_report WHERE id = ?`, [id]);
    const answer = () =>
      sql(
        `INSERT INTO bym.message (id, threadid, userid, targetid, messagetype, message, subject, updatetime, target_unread, user_unread, created_at)
         SELECT 'desk-answer', threadid, ?, -1, 'message', 'thanks', subject, 1900000100, 1, 0, now() FROM bym.message WHERE threadid = ? LIMIT 1`,
        [PLAYER, thread!.mail_thread_id]
      );
    expect(await heard(answer)).toEqual(["reports"]);
    // Reading it by itself leaves it unread and says nothing; the owner's own look marks it, once.
    expect(await heard(() => getBugReport(em(), id, false))).toEqual([]);
    expect(await heard(() => getBugReport(em(), id))).toEqual(["reports"]);
    expect(await heard(() => getBugReport(em(), id))).toEqual([]);
  });

  test("the service account's ticket, and Shiny given", async () => {
    const id = await report();
    await setMode(em(), "on", Date.now());
    expect(await heard(() => keyTicket(em(), id, { status: "working", note: "Seen" }, Date.now()))).toEqual(["reports", "service"]);
    await setMode(em(), "off", Date.now());
    const award = { userid: PLAYER, amount: 5, reason: "Sorry", bugReportId: null, requestId: crypto.randomUUID() };
    expect(await heard(() => giveShiny(em(), award, OWNER, 1_900_000_000))).toContain("shiny");
  });

  test("the Discord bot's ticket, the lead's critical mark and finding; opening its report does not ask for another read", async () => {
    expect(await heard(() => discord.saveTicket(em(), TICKET, new Date(), false, new Date()))).toEqual(["tickets"]);
    expect(await heard(() => em().transactional((tx) => setCritical(tx, TICKET, { state: "open", reason: "cannot_play" }, Date.now())))).toEqual(["tickets"]);
    expect(await heard(() => em().transactional((tx) => setFinding(tx, TICKET, "It is the save", Date.now())))).toEqual(["tickets"]);
    const id = await report();
    await sql(`UPDATE bym.bug_report SET source = 'discord' WHERE id = ?`, [id]);
    await sql(`UPDATE bym.discord_ticket SET bug_report_id = ? WHERE channel_id = ?`, [id, TICKET]);
    expect(await heard(() => getBugReport(em(), id))).toEqual([]);
  });

  test("a suggestion, a caught chat line, a chat report, a photo report and a warning", async () => {
    const facts = { threadId: POST, title: "More maps", authorId: "1", postedAt: new Date(), category: "", status: null, done: false, archived: false, quiet: false };
    expect(await heard(() => discord.saveSuggestion(em(), facts))).toEqual(["suggestions"]);
    // The bot goes through the list again and finds nothing new.
    expect(await heard(() => discord.saveSuggestion(em(), facts))).toEqual([]);
    expect(await heard(() => discord.saveOwnerStatus(em(), POST, "planned", false))).toEqual(["suggestions"]);
    expect(
      await heard(() => recordChatFlag(em(), { userid: PLAYER, channel: "global", message: "x", shown: "*", words: ["x"], severity: "swear", rule: "word", ts: Date.now() }))
    ).toEqual(["chat"]);
    expect(await heard(() => recordChatReport(em(), { reporter: OTHER, reported: PLAYER, channel: "global", message: "x", ts: Date.now() }, []))).toEqual(["chat"]);
    expect(await heard(() => sql(`INSERT INTO bym.photo_report (reporter_id, reported_id, photo_version, created_at) VALUES (?, ?, 1, now())`, [OTHER, PLAYER]))).toEqual(["photos"]);
    expect(await heard(() => moderate(em(), PLAYER, { kind: "warn", reason: "Be kind", length: null, chatReportId: null }, OWNER, effects))).toContain("moderation");
  });

  test("each page under More hears its own table, and a write that changes nothing is silent", async () => {
    const writes: [topic: string, write: string, undo: string][] = [
      ["announcements", `INSERT INTO bym.announcement (title, body) VALUES ('desk test', 'x')`, `DELETE FROM bym.announcement WHERE title = 'desk test'`],
      ["settings", `INSERT INTO bym.game_setting (key, value) VALUES ('desk_test', '{"on": true}')`, `DELETE FROM bym.game_setting WHERE key = 'desk_test'`],
      ["words", `INSERT INTO bym.chat_watch_word (word, kind) VALUES ('desktest', 'watch')`, `DELETE FROM bym.chat_watch_word WHERE word = 'desktest'`],
      ["moderators", `INSERT INTO bym.chat_moderator (userid, added_by) VALUES (${OTHER}, ${OWNER})`, `DELETE FROM bym.chat_moderator WHERE userid = ${OTHER}`],
      ["watches", `INSERT INTO bym.player_watch (userid, started_by) VALUES (${PLAYER}, ${OWNER})`, `DELETE FROM bym.player_watch WHERE userid = ${PLAYER}`],
      [
        "scans",
        `INSERT INTO bym.suspicious_scan (day, partial, kind, ran_at, took_ms, result) VALUES ('2001-01-01', true, 'manual', '2001-01-01', 1, '{}')`,
        `DELETE FROM bym.suspicious_scan WHERE day = '2001-01-01'`,
      ],
      ["bans", `INSERT INTO bym.bot_ban (userid, wave_at, banned_by, evidence) VALUES (${PLAYER}, now(), ${OWNER}, '{}')`, `DELETE FROM bym.bot_ban WHERE userid = ${PLAYER}`],
      [
        "alliances",
        `INSERT INTO bym.alliance_report (alliance_id, alliance_name, reporter_id) VALUES (996801, 'desk test', ${OTHER})`,
        `DELETE FROM bym.alliance_report WHERE alliance_id = 996801`,
      ],
    ];
    for (const [topic, write, undo] of writes) {
      expect(await heard(() => sql(write))).toEqual([topic]);
      expect(await heard(() => sql(undo))).toEqual([topic]);
    }
    await sql(`INSERT INTO bym.event_schedule (id, doc, version) VALUES (1, '{}', 1) ON CONFLICT DO NOTHING`);
    expect(await heard(() => sql(`UPDATE bym.event_schedule SET version = version + 1`))).toEqual(["events"]);
    expect(await heard(() => sql(`UPDATE bym.event_schedule SET version = version`))).toEqual([]);
    await sql(`DELETE FROM bym.event_schedule WHERE doc = '{}'::jsonb`);
  }, 30_000);

  test("nothing for a write rolled back, or for mail between players", async () => {
    const id = await report();
    expect(
      await heard(() =>
        em()
          .transactional(async (tx) => {
            await tx.execute(`UPDATE bym.bug_report SET status = 'fixed' WHERE id = ?`, [id]);
            throw new Error("no");
          })
          .catch(() => undefined)
      )
    ).toEqual([]);
    const mail = () =>
      sql(
        `INSERT INTO bym.message (id, threadid, userid, targetid, messagetype, message, subject, updatetime, target_unread, user_unread, created_at)
         VALUES ('desk-mail', 996801, ?, ?, 'message', 'hi', 'hi', 1900000100, 1, 0, now())`,
        [PLAYER, OTHER]
      );
    expect(await heard(mail)).toEqual([]);
  });

  test("a lost database connection closes the line, and the next line hears again", async () => {
    await sql(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'bym-desk-test'`);
    await until(() => closed !== null, "the close");
    expect(closed).toBe(1012);
    closeDesk(ws);
    await open();
    expect(await heard(report)).toEqual(["reports"]);
  });
});
