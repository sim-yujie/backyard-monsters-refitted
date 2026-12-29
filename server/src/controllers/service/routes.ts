import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context, Middleware } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import {
  getBugReport,
  getBugReportImage,
  isBugReportFilter,
  isTicketStatus,
  listBugReports,
  type BugReportImageKind,
} from "../../services/admin/bugReportsAdmin.js";
import { parseMaintenanceChange } from "../../services/admin/maintenance.js";
import { readAccount, touchKey } from "../../services/serviceAccount/account.js";
import { serviceState } from "../../services/serviceAccount/overview.js";
import { isReplyId } from "../../services/serviceAccount/replies.js";
import { keyReply, keyTicket, markFixed, type KeyRefusal, type KeyResult } from "../../services/serviceAccount/reportActions.js";
import { cleanNote } from "../../services/serviceAccount/rules.js";
import { serviceKeyOnly } from "../../services/serviceAccount/serviceKey.js";
import { changeServiceMaintenance } from "../../services/serviceAccount/serviceMaintenance.js";
import type { BotRedis } from "../../services/discordBot/bot.js";
import { maintenancePanel } from "../admin/maintenance.js";
import { mountServiceCaseRoutes } from "./cases.js";
import { mountServiceDiscordRoutes } from "./discord.js";

/**
 * Everything the limited key can do (docs/design/service-account.md); this
 * list is the whole of it. All under `/api/:apiVersion/service`:
 *
 * - `GET /state`: the switch, the month's spend, maintenance.
 * - `GET /bugreports`, `GET /bugreports/:id`, `GET /bugreports/:id/screenshot`
 *   and `/picture`: reports without who sent them. Reading never marks a
 *   player's answer as seen.
 * - `POST /bugreports/:id/ticket { status?, note? }`: a status (not "fixed")
 *   and a line added to the notes.
 * - `POST /bugreports/:id/reply { reply }`: an approved standard reply by id.
 * - `POST /bugreports/:id/fixed`: "fixed" and its reply, after a patch is live.
 * - `POST /maintenance { action, message?, backAt?, minutes? }`.
 *
 * - `/discord/...`: what the Discord bot found, listed in `discord.ts`.
 * - `/cases/...`: what the owner handed over, listed in `cases.ts`.
 *
 * With the switch off only `GET /state` and turning maintenance off answer.
 * The version in the address is not checked: the release script has to turn
 * maintenance off on a server whose version it has just changed.
 */

export interface ServiceRouteDeps {
  readonly em: () => EntityManager;
  /** Counts tries by address, before the key is looked at. */
  readonly limiter: Middleware;
  /** Where the Discord bot says how it is. */
  readonly redis: BotRedis;
}

const REFUSALS: Readonly<Record<KeyRefusal | "ownerMaintenance", string>> = {
  switchedOff: "The owner has switched the service account off.",
  suggestOnly: "The service account is on suggest only, so it changes no reports.",
  notFound: "There is no such bug report.",
  ownerStatus: "The owner set this report's status, so it stays.",
  closed: "The owner has closed this report, so it stays.",
  notApproved: "That reply's wording is not approved yet.",
  alreadySent: "That reply was already sent for this report.",
  signedOut: "This report was sent signed out, so there is no player to write to.",
  noPlayer: "This player's account is gone.",
  notesFull: "The report's notes are full.",
  fromDiscord: "This report came from a Discord ticket. The owner answers and closes those.",
  ownerMaintenance: "The owner turned maintenance on, so only the owner can change it.",
};

export const mountServiceRoutes = (router: Router, { em, limiter, redis }: ServiceRouteDeps): void => {
  const base = "/api/:apiVersion/service";
  const guard = [
    limiter,
    serviceKeyOnly,
    async (_ctx: Context, next: () => Promise<unknown>) => {
      await touchKey(em(), Date.now());
      await next();
    },
  ] as const;

  const ok = (ctx: Context, body: Record<string, unknown>): void => {
    ctx.status = Status.OK;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { error: 0, ...body };
  };
  const refuse = (ctx: Context, status: number, message: string, reason: string): void => {
    ctx.status = status;
    ctx.set("Cache-Control", "no-store");
    ctx.body = { error: message, reason };
  };
  const answer = (ctx: Context, result: KeyResult): void => {
    if (result.ok) ok(ctx, { summary: result.summary });
    else refuse(ctx, result.reason === "notFound" ? Status.NOT_FOUND : Status.CONFLICT, REFUSALS[result.reason], result.reason);
  };
  /** The report id in the address, or null after answering 404. */
  const reportId = (ctx: Context): number | null => {
    const id = Number(ctx.params.id);
    if (Number.isSafeInteger(id) && id > 0) return id;
    refuse(ctx, Status.NOT_FOUND, REFUSALS.notFound, "notFound");
    return null;
  };
  const wholeOf = (raw: unknown): number | undefined => {
    const value = Number(raw);
    return typeof raw === "string" && Number.isSafeInteger(value) ? value : undefined;
  };
  /** Reading reports stops with the switch too; false after refusing. */
  const mayRead = async (ctx: Context): Promise<boolean> => {
    if ((await readAccount(em())).mode !== "off") return true;
    refuse(ctx, Status.CONFLICT, REFUSALS.switchedOff, "switchedOff");
    return false;
  };

  router.get(`${base}/state`, ...guard, async (ctx) => {
    const now = Date.now();
    ok(ctx, { state: await serviceState(em(), now), maintenance: maintenancePanel(now) });
  });

  router.get(`${base}/bugreports`, ...guard, async (ctx) => {
    if (!(await mayRead(ctx))) return;
    const page = await listBugReports(em(), {
      before: wholeOf(ctx.query.before),
      limit: wholeOf(ctx.query.limit),
      filter: isBugReportFilter(ctx.query.filter) ? ctx.query.filter : "all",
    });
    ok(ctx, {
      reports: page.reports.map(({ userid, username: _username, ...report }) => ({ ...report, signedIn: userid !== null })),
      nextBefore: page.nextBefore,
    });
  });

  router.get(`${base}/bugreports/:id`, ...guard, async (ctx) => {
    const id = reportId(ctx);
    if (id === null || !(await mayRead(ctx))) return;
    const report = await getBugReport(em(), id, false);
    if (!report) return refuse(ctx, Status.NOT_FOUND, REFUSALS.notFound, "notFound");
    const { userid, username: _username, contactEmail: _email, awards: _awards, ...rest } = report;
    ok(ctx, { report: { ...rest, signedIn: userid !== null } });
  });

  for (const kind of ["screenshot", "picture"] as const satisfies readonly BugReportImageKind[]) {
    router.get(`${base}/bugreports/:id/${kind}`, ...guard, async (ctx) => {
      const id = reportId(ctx);
      if (id === null || !(await mayRead(ctx))) return;
      const image = await getBugReportImage(em(), id, kind);
      if (!image) return refuse(ctx, Status.NOT_FOUND, `This report has no ${kind}.`, "notFound");
      ctx.status = Status.OK;
      ctx.type = image.type;
      ctx.set("Cache-Control", "private, no-store");
      ctx.set("X-Content-Type-Options", "nosniff");
      ctx.body = image.bytes;
    });
  }

  router.post(`${base}/bugreports/:id/ticket`, ...guard, async (ctx) => {
    const id = reportId(ctx);
    if (id === null) return;
    const { status, note } = (ctx.request.body ?? {}) as Record<string, unknown>;
    if (status !== undefined && (!isTicketStatus(status) || status === "fixed")) {
      return refuse(ctx, Status.BAD_REQUEST, 'status must be new, working or wontfix ("fixed" has its own command).', "badTicket");
    }
    if (note !== undefined && typeof note !== "string") return refuse(ctx, Status.BAD_REQUEST, "note must be text.", "badTicket");
    const words = note === undefined ? "" : cleanNote(note);
    if (status === undefined && words === "") return refuse(ctx, Status.BAD_REQUEST, "Send a status, a note, or both.", "badTicket");
    answer(ctx, await keyTicket(em(), id, { ...(status !== undefined && { status }), ...(words && { note: words }) }, Date.now()));
  });

  router.post(`${base}/bugreports/:id/reply`, ...guard, async (ctx) => {
    const id = reportId(ctx);
    if (id === null) return;
    const { reply } = (ctx.request.body ?? {}) as Record<string, unknown>;
    if (!isReplyId(reply) || reply === "fixed") {
      return refuse(ctx, Status.BAD_REQUEST, 'reply must be the id of a standard reply ("fixed" has its own command).', "badReply");
    }
    answer(ctx, await keyReply(em(), id, reply, Date.now()));
  });

  router.post(`${base}/bugreports/:id/fixed`, ...guard, async (ctx) => {
    const id = reportId(ctx);
    if (id === null) return;
    answer(ctx, await markFixed(em(), id, Date.now()));
  });

  router.post(`${base}/maintenance`, ...guard, async (ctx) => {
    const now = Date.now();
    const change = parseMaintenanceChange(ctx.request.body, now);
    if (!change.ok) return refuse(ctx, Status.BAD_REQUEST, change.message, "badChange");
    const result = await changeServiceMaintenance(em(), change.value, now);
    if (!result.ok) return refuse(ctx, Status.CONFLICT, REFUSALS[result.reason], result.reason);
    ok(ctx, { summary: result.summary, maintenance: maintenancePanel(now) });
  });

  mountServiceCaseRoutes(router, base, guard, { em, ok, refuse, mayRead });
  mountServiceDiscordRoutes(router, base, guard, { em, redis, ok, refuse, mayRead });
};
