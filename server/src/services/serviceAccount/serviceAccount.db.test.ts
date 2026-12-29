import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { MONTHLY_LIMIT_MICROS, OTHERS_LIMIT_MICROS } from "../../config/ServiceAccountConfig.js";
import { getBugReport, updateBugReportTicket } from "../admin/bugReportsAdmin.js";
import { applyMaintenanceChange, loadMaintenance, MAINTENANCE_OFF, saveMaintenance } from "../admin/maintenance.js";
import { SERVICE_ACCOUNT_ID, setMode, type Mode } from "./account.js";
import { reserveCall, spentMicros } from "./budget.js";
import { serviceState } from "./overview.js";
import { REPLIES, type ReplyBook } from "./replies.js";
import { keyReply, keyTicket, markFixed } from "./reportActions.js";
import { changeServiceMaintenance } from "./serviceMaintenance.js";

/**
 * The service account against a real Postgres: the lead's commands (no reply
 * twice, the owner always first), the switch, the month's limit and
 * maintenance. Claude's suggestions are in `cases/cases.db.test.ts`.
 *
 * Opt-in like the dashboard's other database tests: runs only when
 * DASHBOARD_TEST_DB names a throwaway database with every migration applied
 * (never `bym`). Players are `servicetest_*`, account numbers from 997001.
 */

const dbName = process.env.DASHBOARD_TEST_DB;

const PLAYER = 997001;
const OTHER = 997002;
const OWNER = 997009;
const ALL = [PLAYER, OTHER, OWNER];
const LIST = ALL.join(",");

const approved = Object.fromEntries(
  Object.entries(REPLIES).map(([id, { name }]) => [id, { name, text: `Final words for ${id}.`, approved: true }])
) as unknown as ReplyBook;
const unapproved = Object.fromEntries(
  Object.entries(approved).map(([id, reply]) => [id, { ...reply, approved: false }])
) as ReplyBook;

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
  const mail = (userid = PLAYER) =>
    sql<{ message: string; userid: number }>(`SELECT message, userid FROM bym.message WHERE targetid = ? ORDER BY updatetime, created_at`, [userid]);
  const switchTo = (mode: Mode) => setMode(em(), mode, now);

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

  describe("the month's $20", () => {
    beforeEach(() => switchTo("on"));

    test("is never passed, even by calls at the same moment", async () => {
      const id = await report();
      const each = Math.floor(MONTHLY_LIMIT_MICROS / 4);
      const got = await Promise.all(Array.from({ length: 9 }, () => reserveCall(em(), id, each, now)));
      // Reports stop at $15 of it.
      expect(got.filter((usageId) => typeof usageId === "number")).toHaveLength(3);
      expect(got.filter((usageId) => usageId === "share")).toHaveLength(6);
      const tickets = await Promise.all(Array.from({ length: 5 }, () => reserveCall(em(), null, each, now, "tickets")));
      expect(tickets.filter((usageId) => typeof usageId === "number")).toHaveLength(1);
      expect(tickets.filter((usageId) => usageId === "limit")).toHaveLength(4);
      expect(await spentMicros(em(), now)).toBeLessThanOrEqual(MONTHLY_LIMIT_MICROS);
    });

    test("reached: shown on the dashboard, and the next month starts afresh", async () => {
      const id = await report();
      expect((await serviceState(em(), now)).spend).toMatchObject({ usedUsd: 0, othersUsd: 0, reached: null });
      await reserveCall(em(), id, OTHERS_LIMIT_MICROS, now);
      expect((await serviceState(em(), now)).spend).toMatchObject({ usedUsd: 15, limitUsd: 20, othersUsd: 15, othersLimitUsd: 15, reached: "share" });
      await reserveCall(em(), null, MONTHLY_LIMIT_MICROS - OTHERS_LIMIT_MICROS, now, "tickets");
      expect((await serviceState(em(), now)).spend).toMatchObject({ usedUsd: 20, othersUsd: 15, reached: "limit" });
      expect(await spentMicros(em(), Date.parse("2031-06-01T00:00:00Z"))).toBe(0);
    });

    test("$5 is kept for tickets: the rest stops at $15 to the cent, tickets at $20", async () => {
      const id = await report();
      const reserve = (micros: number, usedFor: "reports" | "discord" | "tickets") => reserveCall(em(), usedFor === "reports" ? id : null, micros, now, usedFor);
      expect(await reserve(10_000_000, "reports")).toBeNumber();
      expect(await reserve(5_000_000, "discord")).toBeNumber();
      for (const usedFor of ["reports", "discord"] as const) expect(await reserve(1, usedFor)).toBe("share");
      expect(await reserve(5_000_000, "tickets")).toBeNumber();
      for (const usedFor of ["reports", "discord", "tickets"] as const) expect(await reserve(1, usedFor)).toBe("limit");
    });

    test("tickets may use more than the $5; then the others get what is left of the $20", async () => {
      expect(await reserveCall(em(), null, 12_000_000, now, "tickets")).toBeNumber();
      expect(await reserveCall(em(), null, 8_000_001, now, "discord")).toBe("limit");
      expect(await reserveCall(em(), null, 8_000_000, now, "discord")).toBeNumber();
      expect(await reserveCall(em(), null, 1, now, "tickets")).toBe("limit");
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
