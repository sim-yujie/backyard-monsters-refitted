import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";
import { z } from "zod";

import { MAX_HAND_NOTE, OWNER_ASKS_PER_CASE } from "../../config/CaseConfig.js";
import { MAX_CRITICAL_NOTE } from "../../config/RepairConfig.js";
import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { changeBugReportTicket } from "../../services/admin/bugReportsAdmin.js";
import { parseTeamText, replyToReport } from "../../services/admin/supportMail.js";
import { keyOf, parseKey, type CaseRef } from "../../services/cases/caseKey.js";
import { handCase, packOf, takeBack } from "../../services/cases/hand.js";
import { groupOf, joinCases, splitCase } from "../../services/cases/repeats.js";
import { caseOf, readSubject } from "../../services/cases/subject.js";
import { ownerAsks } from "../../services/cases/store.js";
import { caseMarks, caseView, claudeAway, draftLock } from "../../services/cases/view.js";
import { CRITICAL_REASONS, setCritical, type TicketRefusal } from "../../services/discordBot/critical.js";
import { SUPPORT_SENDER } from "../../services/mail/systemSender.js";
import { listRepairs } from "../../services/repairs/record.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import type { adminOnly as AdminGuard } from "./routes.js";

/**
 * The dashboard's cases that think along (docs/design/new-dashboard.md). A
 * case is `report-<id>` or `ticket-<id>`.
 *
 * - `GET  /admin/cases/marks`: which cases are with the lead, and how many players share one.
 * - `GET  /admin/cases/:key`: its facts, Claude's suggestion, the cases like it, and where it is.
 * - `POST /admin/cases/:key/ask`: asks Claude, or asks again for a new draft.
 * - `POST /admin/cases/:key/split`, `POST /admin/cases/:key/join {other}`: not the same, or the same after all.
 * - `POST /admin/cases/:key/reply-all {message, to}`: one text to these reports of its group.
 * - `POST /admin/cases/:key/hand {note}`, `POST /admin/cases/:key/take-back`.
 * - `POST /admin/cases/:key/critical {state, reason?, note}`.
 *
 * Owner-only (`adminOnly`). Refusals are a 409 with a `reason`.
 */

export interface CaseRouteDeps {
  readonly em: () => EntityManager;
  /** Wakes the Discord bot, which reads tickets. */
  readonly wakeBot: () => Promise<void>;
}

class Refused extends Error {
  constructor(
    readonly reason: string,
    message: string
  ) {
    super(message);
  }
}

const GONE = "This case is gone. Its report or ticket was deleted.";
const CRITICAL_WORDS: Readonly<Record<TicketRefusal, string>> = {
  notFound: GONE,
  needsReason: "Say why it is critical.",
  needsNote: "Write a short note first.",
  notMarked: "This case is not marked as critical.",
};
/** The most reports one press answers. */
const MOST_AT_ONCE = 50;

const list = (raw: unknown): unknown => {
  // A field holding a list reaches a controller as JSON text (`middleware/jsonBody.ts`).
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
};

export const mountAdminCaseRoutes = (router: Router, admin: string, adminOnly: typeof AdminGuard, { em: fork, wakeBot }: CaseRouteDeps): void => {
  const answer = (ctx: Context, status: number, body: object): void => {
    ctx.status = status;
    ctx.set("Cache-Control", "no-store");
    ctx.body = body;
  };
  const guarded = async (ctx: Context, work: (ref: CaseRef) => Promise<void>): Promise<void> => {
    try {
      const page = parseKey(ctx.params.key);
      if (!page) throw new Refused("notFound", GONE);
      await work(await caseOf(fork(), page));
    } catch (err) {
      if (!(err instanceof Refused)) throw err;
      answer(ctx, Status.CONFLICT, { error: err.message, reason: err.reason });
    }
  };
  const parse = <Out>(schema: z.ZodType<Out>, raw: unknown): Out => {
    const parsed = schema.safeParse(raw ?? {});
    if (parsed.success) return parsed.data;
    throw new Refused("badRequest", parsed.error.issues[0]?.message ?? "That request could not be read.");
  };
  /** Every change answers with the case as it is now. */
  const show = async (ctx: Context, ref: CaseRef, more: object = {}): Promise<void> => {
    const read = await caseView(fork(), ref, Date.now());
    if (!read) throw new Refused("notFound", GONE);
    const { plain: _plain, suggestion, ...view } = read.view;
    const { repair } = suggestion;
    const shown = repair && (({ plain: _nameless, ...rest }) => rest)(repair);
    answer(ctx, Status.OK, { error: 0, ...more, case: { ...view, suggestion: { ...suggestion, repair: shown } } });
  };


  router.get(`${admin}/cases/marks`, apiVersion, adminOnly, async (ctx) => {
    answer(ctx, Status.OK, { error: 0, marks: await caseMarks(fork()) });
  });

  router.get(`${admin}/cases/:key`, apiVersion, adminOnly, (ctx) => guarded(ctx, (ref) => show(ctx, ref)));

  router.post(`${admin}/cases/:key/ask`, apiVersion, adminOnly, (ctx) =>
    guarded(ctx, async (ref) => {
      const now = Date.now();
      const away = await claudeAway(fork(), ref, now);
      if (away) throw new Refused("claudeAway", away);
      const refusal = await ownerAsks(fork(), ref, now);
      if (refusal === "notFound") throw new Refused(refusal, GONE);
      if (refusal === "waiting") throw new Refused(refusal, "Claude is already looking at this one.");
      if (refusal === "tooMany") throw new Refused(refusal, `You asked ${OWNER_ASKS_PER_CASE} times for this case. Write the reply yourself, or hand the case over.`);
      if (ref.kind === "ticket") await wakeBot();
      await show(ctx, ref);
    })
  );

  router.post(`${admin}/cases/:key/split`, apiVersion, adminOnly, (ctx) =>
    guarded(ctx, async (ref) => {
      if (!(await splitCase(fork(), keyOf(ref)))) throw new Refused("notGrouped", "This case is not with any other.");
      await show(ctx, ref);
    })
  );

  router.post(`${admin}/cases/:key/join`, apiVersion, adminOnly, (ctx) =>
    guarded(ctx, async (ref) => {
      const named = parseKey(parse(z.object({ other: z.string() }), ctx.request.body).other);
      const other = named && (await caseOf(fork(), named));
      if (!other || keyOf(other) === keyOf(ref) || !(await joinCases(fork(), keyOf(ref), keyOf(other), "owner"))) throw new Refused("notFound", "That case is gone.");
      await show(ctx, ref);
    })
  );

  router.post(`${admin}/cases/:key/reply-all`, apiVersion, adminOnly, (ctx) =>
    guarded(ctx, async (ref) => {
      const body = (ctx.request.body ?? {}) as Record<string, unknown>;
      const { to } = parse(z.object({ to: z.array(z.number().int().positive()).min(1, "Pick at least one player.").max(MOST_AT_ONCE) }), { to: list(body.to) });
      const text = parseTeamText(body.message);
      if (!text.ok) throw new Refused("badReply", text.message);
      const em = fork();
      const own = ref.kind === "report" ? { reportId: ref.id } : { ticketId: ref.id };
      const locked = await draftLock(em, ref, text.text, await listRepairs(em, own), true);
      if (locked) throw new Refused("draftLocked", locked);
      // Only reports of this very group, as it is now: the owner saw that list.
      const together = new Set([keyOf(ref), ...(await groupOf(em, keyOf(ref))).map((member) => member.key)]);
      const ids = [...new Set(to)];
      if (ids.some((id) => !together.has(`report-${id}`))) throw new Refused("changed", "The group changed since you looked. Nothing was sent. Check the list again.");

      const sent: number[] = [];
      const skipped: number[] = [];
      for (const id of ids) {
        const outcome = await fork().transactional(async (tx) => {
          const [row] = await tx.execute<{ last: string | null }[]>(
            `SELECT (SELECT m.message FROM bym.message m WHERE m.threadid = r.mail_thread_id AND m.userid = ? ORDER BY m.updatetime DESC, m.created_at DESC LIMIT 1) AS last
               FROM bym.bug_report r WHERE r.id = ? FOR UPDATE OF r`,
            [SUPPORT_SENDER, id]
          );
          // A second press, or a page that did not hear the first answer: nobody gets the same text twice.
          if (!row || row.last === text.text) return "already";
          return replyToReport(tx, id, text.text, ctx.authUser.userid, getCurrentDateTime());
        });
        (outcome === "sent" ? sent : skipped).push(id);
      }
      logger.info(`Dashboard: one reply to ${sent.length} reports by ${ctx.authUser.userid}`);
      await show(ctx, ref, { sent, skipped });
    })
  );

  router.post(`${admin}/cases/:key/hand`, apiVersion, adminOnly, (ctx) =>
    guarded(ctx, async (ref) => {
      const { note } = parse(z.object({ note: z.string().trim().max(MAX_HAND_NOTE, `Keep the note to ${MAX_HAND_NOTE} characters.`).default("") }), ctx.request.body);
      const now = Date.now();
      const read = await caseView(fork(), ref, now);
      if (!read) throw new Refused("notFound", GONE);
      const names = [read.subject.player?.username, ...read.view.group.map((member) => member.username)].filter((name): name is string => Boolean(name));
      const refusal = await handCase(fork(), ref, note, packOf(read.view, read.subject.words, names), ctx.authUser.userid, now, async (tx, id, by) => {
        const [row] = await tx.execute<{ status: string }[]>(`SELECT status FROM bym.bug_report WHERE id = ?`, [id]);
        if (row?.status === "new") await changeBugReportTicket(tx, id, { status: "working" }, by);
      });
      if (refusal) throw new Refused(refusal, refusal === "already" ? "Claude already has this case." : GONE);
      await show(ctx, ref);
    })
  );

  router.post(`${admin}/cases/:key/take-back`, apiVersion, adminOnly, (ctx) =>
    guarded(ctx, async (ref) => {
      if (await takeBack(fork(), ref)) throw new Refused("notHanded", "This case is with you already.");
      await show(ctx, ref);
    })
  );

  router.post(`${admin}/cases/:key/critical`, apiVersion, adminOnly, (ctx) =>
    guarded(ctx, async (ref) => {
      const { state, reason, note } = parse(
        z.object({ state: z.enum(["open", "solved", "not_critical"]), reason: z.enum(CRITICAL_REASONS).optional(), note: z.string().trim().max(MAX_CRITICAL_NOTE).default("") }),
        ctx.request.body
      );
      let id = ref.kind === "report" ? keyOf(ref) : ref.id;
      if (ref.kind === "report") {
        // Of a ticket deleted on Discord only its bug report and its open mark are left.
        const [mark] = await fork().execute<{ channel_id: string }[]>(`SELECT channel_id FROM bym.discord_ticket_critical WHERE bug_report_id = ? AND state = 'open' LIMIT 1`, [ref.id]);
        if (mark) id = mark.channel_id;
      }
      const refusal = await fork().transactional((tx) => setCritical(tx, id, { state, note, ...(reason && { reason }) }, Date.now(), "owner"));
      if (refusal) throw new Refused(refusal, CRITICAL_WORDS[refusal]);
      logger.info(`Dashboard: ${keyOf(ref)} set to ${state} by ${ctx.authUser.userid}`);
      // A mark outlives its report or ticket, and is settled here all the same.
      if ((await readSubject(fork(), ref)) === null) answer(ctx, Status.OK, { error: 0, case: null });
      else await show(ctx, ref);
    })
  );
};
