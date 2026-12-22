import Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { CHECK_EVERY_MS, MAX_REPORT_AGE_MS, MONTHLY_LIMIT_MICROS, REPLIES_PER_CHECK } from "../../config/ServiceAccountConfig.js";
import { getBugReport, updateBugReportTicket } from "../admin/bugReportsAdmin.js";
import { applyMaintenanceChange, loadMaintenance, MAINTENANCE_OFF, saveMaintenance } from "../admin/maintenance.js";
import { replyToReport } from "../admin/supportMail.js";
import { readAccount, SERVICE_ACCOUNT_ID, setMode, type Mode } from "./account.js";
import { reserveCall, spentMicros } from "./budget.js";
import type { ClaudeClient } from "./claudeTriage.js";
import { openItems, readLog, serviceState } from "./overview.js";
import { REPLIES, type ReplyBook } from "./replies.js";
import { applyDecision, keyReply, keyTicket, markFixed } from "./reportActions.js";
import type { Answer, Decision } from "./rules.js";
import { changeServiceMaintenance } from "./serviceMaintenance.js";
import { runCheck } from "./triageJob.js";

/**
 * The service account against a real Postgres, with a pretend Claude: each
 * report once, no reply twice, the owner always first, the switch and the
 * month's limit, and maintenance.
 *
 * Opt-in like the dashboard's other database tests: runs only when
 * DASHBOARD_TEST_DB names a throwaway database with every migration applied
 * (never `bym`). Players are `servicetest_*`, account numbers from 997001.
 */

const dbName = process.env.DASHBOARD_TEST_DB;

const PLAYER = 997001;
const OTHER = 997002;
const OWNER = 997009;
const MANY = Array.from({ length: REPLIES_PER_CHECK + 2 }, (_, i) => 997101 + i);
const ALL = [PLAYER, OTHER, OWNER, ...MANY];
const LIST = ALL.join(",");
const HOUR = 3_600_000;

const approved = Object.fromEntries(
  Object.entries(REPLIES).map(([id, { name }]) => [id, { name, text: `Final words for ${id}.`, approved: true }])
) as unknown as ReplyBook;
const unapproved = Object.fromEntries(
  Object.entries(approved).map(([id, reply]) => [id, { ...reply, approved: false }])
) as ReplyBook;

const answer = (extra: Partial<Answer> = {}): Answer => ({
  category: "bug",
  status: "working",
  reply: "looking",
  known_issue: "",
  sure: true,
  needs_picture: false,
  note: "The map stays blank.",
  ...extra,
});

const says = (value: Answer | string, extra: Partial<Anthropic.Message> = {}): Anthropic.Message =>
  ({
    stop_reason: "end_turn",
    content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value), citations: null }],
    usage: { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    ...extra,
  }) as Anthropic.Message;

type Reply = Anthropic.Message | Error | (() => Promise<Anthropic.Message>);

/** A pretend Claude: gives `replies` in order, then keeps giving the last one. */
const claude = (...replies: Reply[]) => {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const client: ClaudeClient = {
    create: async (request) => {
      const next = replies[Math.min(requests.length, replies.length - 1)]!;
      requests.push(request);
      if (next instanceof Error) throw next;
      return typeof next === "function" ? next() : next;
    },
  };
  return { client, requests };
};

const apiError = (status: number) => Anthropic.APIError.generate(status, { error: {} }, "x", new Headers());

describe.skipIf(!dbName)("the service account on a real database", () => {
  let orm: MikroORM;
  /** The pretend time, a little ahead so reports made "now" are in the past. */
  let now = 0;

  const em = () => orm.em.fork();
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);

  const report = async (userid: number | null = PLAYER, extra: { message?: string; at?: number; picture?: boolean } = {}) => {
    const [row] = await sql<{ id: string }>(
      `INSERT INTO bym.bug_report (userid, username, contact_email, message, created_at, picture, picture_type) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      [
        userid,
        userid === null ? null : `servicetest_${userid}`,
        userid === null ? "someone@test.invalid" : null,
        extra.message ?? "servicetest the map is blank",
        new Date(extra.at ?? now),
        extra.picture ? Buffer.from("png") : null,
        extra.picture ? "image/png" : null,
      ]
    );
    return Number(row!.id);
  };
  const ticket = async (id: number) =>
    (await sql<{ status: string; owner_notes: string }>(`SELECT status, owner_notes FROM bym.bug_report WHERE id = ?`, [id]))[0]!;
  const triage = async (id: number) => (await sql(`SELECT * FROM bym.service_triage WHERE bug_report_id = ?`, [id]))[0];
  const mail = (userid = PLAYER) =>
    sql<{ message: string; userid: number }>(`SELECT message, userid FROM bym.message WHERE targetid = ? ORDER BY updatetime, created_at`, [userid]);
  const usage = () => sql<{ outcome: string; actual_micros: string | null }>(`SELECT outcome, actual_micros FROM bym.service_usage ORDER BY id`);

  const switchTo = (mode: Mode) => setMode(em(), mode, now);
  const check = (client: ClaudeClient | null, replies: ReplyBook = approved) =>
    runCheck({ em, claude: () => client, now: () => now, replies, pause: async () => {} });
  /** The next check, three hours on. */
  const nextCheck = (client: ClaudeClient, replies?: ReplyBook) => {
    now += CHECK_EVERY_MS;
    return check(client, replies);
  };
  const claimed = (id: number) =>
    sql(`INSERT INTO bym.service_triage (bug_report_id, claimed_until) VALUES (?, ?)`, [id, new Date(now + HOUR)]);

  const reset = async () => {
    await sql(`DELETE FROM bym.service_account_log`);
    await sql(`DELETE FROM bym.service_usage`);
    await sql(`UPDATE bym.service_account SET mode = 'off', mode_changed_at = NULL, first_on_at = NULL, last_run_at = NULL,
                 last_run_result = '', maintenance_started_at = NULL`);
    await sql(`DELETE FROM bym.bug_report WHERE userid IN (${LIST}) OR message LIKE 'servicetest%'`);
    await sql(`UPDATE bym.thread SET last_message_id = NULL WHERE targetid IN (${LIST})`);
    await sql(`DELETE FROM bym.message WHERE targetid IN (${LIST})`);
    await sql(`DELETE FROM bym.thread WHERE targetid IN (${LIST})`);
    await saveMaintenance(em(), MAINTENANCE_OFF, OWNER);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 8 } });
    for (const userid of ALL) {
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`,
        [userid, `servicetest_${userid}`, `servicetest_${userid}@test.invalid`]
      );
    }
  });
  beforeEach(async () => {
    // Far from any real report's date, and mid-month so hours do not cross one.
    now = Date.parse("2031-05-10T12:00:00Z");
    await reset();
  });
  afterAll(async () => {
    if (!orm) return;
    await reset();
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
    await orm.close();
  });

  describe("the switch", () => {
    test("starts off, and off means no check and no call", async () => {
      expect((await readAccount(em())).mode).toBe("off");
      await report();
      const { client, requests } = claude(says(answer()));
      expect(await check(client)).toBeNull();
      expect(requests).toEqual([]);
    });

    test("without an API key there is no check", async () => {
      await switchTo("on");
      expect(await check(null)).toBeNull();
      expect((await readAccount(em())).lastRunAt).toBeNull();
    });

    test("suggest only: recorded and shown, nothing sent or changed", async () => {
      await switchTo("suggest");
      const id = await report();
      await check(claude(says(answer())).client);
      expect(await ticket(id)).toEqual({ status: "new", owner_notes: "" });
      expect(await mail()).toEqual([]);
      expect(await openItems(em(), "suggested")).toMatchObject([
        { reportId: id, category: "a bug", reason: 'Would set it to "Working" and send "We are looking into it".', note: "The map stays blank." },
      ]);
    });

    test("switched off while Claude is thinking: the answer is dropped, and the report waits", async () => {
      await switchTo("on");
      const id = await report();
      const { client } = claude(async () => {
        await switchTo("off");
        return says(answer());
      });
      expect(await check(client)).toBe("Stopped: you switched it off.");
      expect((await ticket(id)).status).toBe("new");
      expect(await mail()).toEqual([]);
      expect((await triage(id))!.state).toBe("pending");
    });

    test("saving Off waits for an action under way, and nothing follows it", async () => {
      await switchTo("on");
      const id = await report();
      const order: string[] = [];
      let off: Promise<void> = Promise.resolve();
      await em().transactional(async (tx) => {
        await claimedIn(tx, id);
        expect((await applyDecision(tx, id, act(), now, approved)).outcome).toBe("applied");
        off = switchTo("off").then(() => void order.push("off"));
        await new Promise((resolve) => setTimeout(resolve, 150));
        order.push("action done");
      });
      await off;
      expect(order).toEqual(["action done", "off"]);
    });
  });

  const act = (extra: Partial<Extract<Decision, { kind: "act" }>> = {}): Decision => ({
    kind: "act",
    category: "bug",
    status: "working",
    reply: "looking",
    note: "The map stays blank.",
    ...extra,
  });
  const claimedIn = (tx: ReturnType<typeof em>, id: number) =>
    tx.execute(`INSERT INTO bym.service_triage (bug_report_id, claimed_until) VALUES (?, ?)`, [id, new Date(now + HOUR)]);

  describe("the check, switched on", () => {
    beforeEach(() => switchTo("on"));

    test("sets Working, adds a note, sends the reply as the game team, and the history names the service account", async () => {
      const id = await report();
      expect(await check(claude(says(answer())).client)).toBe("1 handled.");
      expect(await ticket(id)).toEqual({ status: "working", owner_notes: "[Service account, 2031-05-10] The map stays blank." });
      expect(await mail()).toEqual([{ message: "Final words for looking.", userid: -1 }]);
      const detail = (await getBugReport(em(), id))!;
      expect(detail.changes.map((change) => change.by)).toEqual([SERVICE_ACCOUNT_ID]);
      const { entries } = await readLog(em());
      expect(entries.find((entry) => entry.reportId === id)).toMatchObject({ actor: "check", action: "applied" });
    });

    test("nothing new: no call, and no line in the log", async () => {
      const { client, requests } = claude(says(answer()));
      expect(await check(client)).toBe("No new reports.");
      expect(requests).toEqual([]);
      expect((await readLog(em())).entries.map((entry) => entry.action)).toEqual(["mode"]);
    });

    test("each report once: not again at the next check, after a restart, or by a second server", async () => {
      await report();
      const { client, requests } = claude(says(answer()));
      await Promise.all([check(client), check(client), check(client)]);
      await check(client);
      await nextCheck(client);
      expect(requests).toHaveLength(1);
      expect(await mail()).toHaveLength(1);
    });

    test("three hours between checks", async () => {
      const { client } = claude(says(answer()));
      await check(client);
      now += CHECK_EVERY_MS - 1000;
      expect(await check(client)).toBeNull();
      now += 1000;
      expect(await check(client)).toBe("No new reports.");
    });

    test("a server that died midway: the claim lapses, and the player still gets one reply", async () => {
      const id = await report();
      await claimed(id);
      const { client, requests } = claude(says(answer()));
      await check(client);
      expect(requests).toHaveLength(0);
      await nextCheck(client);
      expect(await mail()).toHaveLength(1);
      expect((await triage(id))!.state).toBe("applied");
    });

    test("a failure while acting leaves nothing half done", async () => {
      const id = await report();
      await claimed(id);
      const broken = { ...approved, looking: { ...approved.looking, text: "x\u0000" } }; // Postgres refuses the character
      await expect(applyDecision(em(), id, act(), now, broken)).rejects.toThrow();
      expect(await ticket(id)).toEqual({ status: "new", owner_notes: "" });
      expect((await triage(id))!.state).toBe("pending");
      expect(await sql(`SELECT 1 FROM bym.service_reply WHERE bug_report_id = ?`, [id])).toEqual([]);
      expect((await applyDecision(em(), id, act(), now, approved)).outcome).toBe("applied");
      expect((await applyDecision(em(), id, act(), now, approved)).outcome).toBe("stopped");
      expect(await mail()).toHaveLength(1);
    });

    test("reports from before it was first switched on, or too old, are never read", async () => {
      const old = await report(PLAYER, { at: now - 1000 });
      const { client, requests } = claude(says(answer()));
      await check(client);
      await switchTo("off");
      const paused = await report(OTHER);
      now += MAX_REPORT_AGE_MS;
      await switchTo("on");
      await check(client);
      expect(requests).toEqual([]);
      expect((await triage(old)) ?? (await triage(paused))).toBeUndefined();
    });

    test("a report the owner touched is left alone: status, notes or a reply, before or while Claude thinks", async () => {
      const touches: ((id: number) => Promise<unknown>)[] = [
        (id) => updateBugReportTicket(em(), id, { status: "working" }, OWNER),
        (id) => updateBugReportTicket(em(), id, { notes: "mine" }, OWNER),
        (id) => replyToReport(em(), id, "Hello from me", OWNER, Math.floor(now / 1000)),
        // Changed and changed back is still touched.
        async (id) => {
          await updateBugReportTicket(em(), id, { status: "wontfix" }, OWNER);
          await updateBugReportTicket(em(), id, { status: "new" }, OWNER);
        },
      ];
      for (const touch of touches) {
        const before = await report();
        await touch(before);
        const { client, requests } = claude(says(answer()));
        await nextCheck(client);
        expect(requests).toEqual([]);

        const during = await report();
        let after: unknown;
        const slow = claude(async () => {
          await touch(during);
          after = await ticket(during);
          return says(answer());
        });
        await nextCheck(slow.client);
        expect((await triage(during))!.state).toBe("skipped");
        expect(await ticket(during)).toEqual(after as { status: string; owner_notes: string });
      }
      expect((await mail()).map((one) => one.message)).toEqual(["Hello from me", "Hello from me"]);
    });

    test("the owner and the check at the same moment: one of them, never a mix", async () => {
      for (let i = 0; i < 8; i++) {
        const id = await report(OTHER);
        await claimed(id);
        const [{ outcome }] = await Promise.all([
          applyDecision(em(), id, act({ reply: null }), now, approved),
          updateBugReportTicket(em(), id, { status: "wontfix", notes: "mine" }, OWNER),
        ]);
        expect(["applied", "skipped"]).toContain(outcome);
        // Whoever was first, the owner's word stands.
        expect(await ticket(id)).toEqual({ status: "wontfix", owner_notes: "mine" });
      }
    });

    test("unsure, or one of the owner's subjects: stays new, flagged, nothing sent", async () => {
      const unsure = await report();
      const angry = await report(OTHER);
      await check(claude(says(answer({ sure: false })), says(answer({ category: "angry_or_abusive" }))).client);
      for (const id of [unsure, angry]) {
        expect(await ticket(id)).toEqual({ status: "new", owner_notes: "" });
        expect((await triage(id))!.state).toBe("flagged");
      }
      expect([...(await mail()), ...(await mail(OTHER))]).toEqual([]);
      expect((await openItems(em(), "flagged")).map((item) => item.reportId)).toEqual([angry, unsure]);
      // Once the owner deals with it, it leaves the list.
      await updateBugReportTicket(em(), angry, { status: "working" }, OWNER);
      expect((await openItems(em(), "flagged")).map((item) => item.reportId)).toEqual([unsure]);
    });

    test("a reply that is not approved is never sent: the report is the owner's", async () => {
      const id = await report();
      await check(claude(says(answer())).client, unapproved);
      expect((await triage(id))!.state).toBe("flagged");
      expect((await ticket(id)).status).toBe("new");
      expect(await mail()).toEqual([]);
    });

    test("one automatic reply a day for a player, and none to a signed-out one", async () => {
      const first = await report();
      const second = await report();
      const signedOut = await report(null);
      await check(claude(says(answer())).client);
      expect(await mail()).toHaveLength(1);
      for (const id of [first, second, signedOut]) expect((await ticket(id)).status).toBe("working");
    });

    test("the most replies in one check; the rest follow at the next", async () => {
      for (const userid of MANY) await report(userid);
      const { client } = claude(says(answer()));
      expect(await check(client)).toContain(`${REPLIES_PER_CHECK} handled.`);
      const sent = async () => (await Promise.all(MANY.map((userid) => mail(userid)))).flat().length;
      expect(await sent()).toBe(REPLIES_PER_CHECK);
      await nextCheck(client);
      expect(await sent()).toBe(MANY.length);
    });

    test("a picture is sent only when Claude asks for it", async () => {
      await report(PLAYER, { picture: true });
      const { client, requests } = claude(says(answer({ needs_picture: true, sure: false })), says(answer()));
      await check(client);
      const kinds = requests.map((request) => (request.messages[0]!.content as Anthropic.ContentBlockParam[]).map((block) => block.type));
      expect(kinds).toEqual([["text"], ["image", "text"]]);
      expect(JSON.stringify(requests)).not.toContain("servicetest_");
    });
  });

  describe("when Claude fails", () => {
    beforeEach(() => switchTo("on"));

    test("a schema failure is asked once more, and both are paid for", async () => {
      await report();
      await check(claude(says(answer(), { stop_reason: "schema_enforcement_failed" as never }), says(answer())).client);
      expect((await usage()).map((row) => row.outcome)).toEqual(["schema_enforcement_failed", "answered"]);
      expect(await spentMicros(em(), now)).toBe(2 * (1000 * 4 + 200 * 20));
      expect(await mail()).toHaveLength(1);
    });

    test("a refusal, or no usable answer twice, leaves the report to the owner", async () => {
      const refused = await report();
      const broken = await report(OTHER);
      const { client, requests } = claude(says("", { stop_reason: "refusal" }), says("{"));
      await check(client);
      expect(requests).toHaveLength(3);
      for (const id of [refused, broken]) expect((await triage(id))!.state).toBe("flagged");
    });

    test("no connection: the tries keep their whole reservation, and the report waits, but not for ever", async () => {
      const id = await report();
      const { client, requests } = claude(new Anthropic.APIConnectionTimeoutError());
      expect(await check(client)).toContain("could not be reached");
      expect(requests).toHaveLength(2);
      expect((await usage()).map((row) => row.actual_micros)).toEqual([null, null]);
      expect(await spentMicros(em(), now)).toBeGreaterThan(300_000);
      await nextCheck(client);
      await nextCheck(client);
      expect((await triage(id))!.state).toBe("pending");
      await nextCheck(client);
      expect(requests).toHaveLength(6);
      expect((await triage(id))!.state).toBe("flagged");
    });

    test("a refused key stops the check at once, costs nothing, and is not held against the report", async () => {
      const id = await report();
      await report(OTHER);
      const bad = claude(apiError(401));
      expect(await check(bad.client)).toContain("Claude refused the API key");
      expect(bad.requests).toHaveLength(1);
      expect(await spentMicros(em(), now)).toBe(0);
      expect((await triage(id))!.attempts).toBe(0);
      await nextCheck(claude(says(answer())).client);
      expect((await ticket(id)).status).toBe("working");
    });
  });

  describe("the month's $10", () => {
    beforeEach(() => switchTo("on"));

    test("is never passed, even by calls at the same moment", async () => {
      const id = await report();
      const each = Math.floor(MONTHLY_LIMIT_MICROS / 4);
      const got = await Promise.all(Array.from({ length: 9 }, () => reserveCall(em(), id, each, now)));
      expect(got.filter((usageId) => usageId !== null)).toHaveLength(4);
      expect(await spentMicros(em(), now)).toBeLessThanOrEqual(MONTHLY_LIMIT_MICROS);
    });

    test("reached: no call, shown on the dashboard, and the next month starts afresh", async () => {
      const id = await report();
      await reserveCall(em(), id, MONTHLY_LIMIT_MICROS, now);
      const { client, requests } = claude(says(answer()));
      expect(await check(client)).toContain("$10 limit is reached");
      expect(requests).toEqual([]);
      expect((await serviceState(em(), now)).spend).toMatchObject({ usedUsd: 10, limitUsd: 10, reached: true });
      expect((await readLog(em())).entries[0]!.action).toBe("limit");
      expect(await spentMicros(em(), Date.parse("2031-06-01T00:00:00Z"))).toBe(0);
    });

    test("keeps counting a report that is deleted", async () => {
      const id = await report();
      await reserveCall(em(), id, 5000, now);
      await sql(`DELETE FROM bym.bug_report WHERE id = ?`, [id]);
      expect(await spentMicros(em(), now)).toBe(5000);
    });
  });

  describe("the lead's commands", () => {
    test("need the switch on: refused when off and on suggest only", async () => {
      const id = await report();
      for (const [mode, reason] of [["off", "switchedOff"], ["suggest", "suggestOnly"]] as const) {
        await switchTo(mode);
        expect(await keyTicket(em(), id, { status: "working" }, now)).toEqual({ ok: false, reason });
        expect(await keyReply(em(), id, "looking", now, approved)).toEqual({ ok: false, reason });
        expect(await markFixed(em(), id, now, approved)).toEqual({ ok: false, reason });
      }
      expect(await ticket(id)).toEqual({ status: "new", owner_notes: "" });
    });

    test("a ticket: a note is added after the owner's, and a status the owner set stays", async () => {
      await switchTo("on");
      const id = await report();
      await updateBugReportTicket(em(), id, { status: "working", notes: "mine" }, OWNER);
      expect(await keyTicket(em(), id, { note: "Cause found." }, now)).toMatchObject({ ok: true });
      expect((await ticket(id)).owner_notes).toBe("mine\n[Service account, 2031-05-10] Cause found.");
      expect(await keyTicket(em(), id, { status: "wontfix" }, now)).toEqual({ ok: false, reason: "ownerStatus" });
      const full = "x".repeat(4000);
      await updateBugReportTicket(em(), id, { notes: full }, OWNER);
      expect(await keyTicket(em(), id, { note: "More." }, now)).toEqual({ ok: false, reason: "notesFull" });
      expect((await ticket(id)).owner_notes).toBe(full);
    });

    test("a reply: approved only, and once", async () => {
      await switchTo("on");
      const id = await report();
      expect(await keyReply(em(), id, "info", now, unapproved)).toEqual({ ok: false, reason: "notApproved" });
      const twice = await Promise.all([keyReply(em(), id, "info", now, approved), keyReply(em(), id, "info", now, approved)]);
      expect(twice.map((one) => one.ok).sort()).toEqual([false, true]);
      expect(await mail()).toHaveLength(1);
    });

    test("fixed: status and reply together, for a report the owner is working on; again does nothing", async () => {
      await switchTo("on");
      const id = await report();
      await updateBugReportTicket(em(), id, { status: "working" }, OWNER);
      expect(await markFixed(em(), id, now, unapproved)).toEqual({ ok: false, reason: "notApproved" });
      expect((await ticket(id)).status).toBe("working");
      expect(await markFixed(em(), id, now, approved)).toMatchObject({ ok: true });
      expect(await markFixed(em(), id, now, approved)).toMatchObject({ ok: true });
      expect((await ticket(id)).status).toBe("fixed");
      expect((await mail()).map((one) => one.message)).toEqual(["Final words for fixed."]);
      const closed = await report(OTHER);
      await updateBugReportTicket(em(), closed, { status: "wontfix" }, OWNER);
      expect(await markFixed(em(), closed, now, approved)).toEqual({ ok: false, reason: "closed" });
    });

    test("reading a report leaves the player's answer unread for the owner", async () => {
      await switchTo("on");
      const id = await report();
      await keyReply(em(), id, "info", now, approved);
      const [{ mail_thread_id: thread }] = (await sql(`SELECT mail_thread_id FROM bym.bug_report WHERE id = ?`, [id])) as [any];
      await sql(`UPDATE bym.message SET userid = ?, targetid = -1, target_unread = 1 WHERE threadid = ?`, [PLAYER, thread]);
      expect((await getBugReport(em(), id, false))!.thread[0]!.unread).toBe(true);
      expect((await getBugReport(em(), id))!.thread[0]!.unread).toBe(true);
      expect((await getBugReport(em(), id))!.thread[0]!.unread).toBe(false);
      await sql(`UPDATE bym.thread SET last_message_id = NULL WHERE threadid = ?`, [thread]);
      await sql(`DELETE FROM bym.message WHERE threadid = ?`, [thread]);
    });
  });

  describe("maintenance", () => {
    const on = { action: "on", message: "New version", backAt: null, minutes: 10 } as const;
    const off = { action: "off" } as const;

    test("on needs the switch; suggest only is enough; the setting names the service account", async () => {
      expect(await changeServiceMaintenance(em(), on, now)).toEqual({ ok: false, reason: "switchedOff" });
      await switchTo("suggest");
      expect(await changeServiceMaintenance(em(), on, now)).toMatchObject({ ok: true, state: { on: true, cutoffAt: now + 600_000 } });
      expect((await sql(`SELECT updated_by FROM bym.game_setting WHERE key = 'maintenance'`))[0]!.updated_by).toBe(SERVICE_ACCOUNT_ID);
    });

    test("off works with the switch off, so a release is never stuck", async () => {
      await switchTo("on");
      await changeServiceMaintenance(em(), on, now);
      await switchTo("off");
      expect(await changeServiceMaintenance(em(), off, now + 1000)).toMatchObject({ ok: true });
      expect((await loadMaintenance(em())).on).toBe(false);
      expect(await changeServiceMaintenance(em(), off, now + 2000)).toMatchObject({ ok: true });
    });

    test("never touches maintenance the owner turned on, while the owner can always end the service account's", async () => {
      await switchTo("on");
      await saveMaintenance(em(), applyMaintenanceChange(MAINTENANCE_OFF, on, now), OWNER);
      for (const change of [on, off]) {
        expect(await changeServiceMaintenance(em(), change, now + 5000)).toEqual({ ok: false, reason: "ownerMaintenance" });
      }
      await saveMaintenance(em(), MAINTENANCE_OFF, OWNER);
      await changeServiceMaintenance(em(), on, now + 6000);
      await saveMaintenance(em(), applyMaintenanceChange(await loadMaintenance(em()), off, now), OWNER);
      expect((await loadMaintenance(em())).on).toBe(false);
    });
  });
});
