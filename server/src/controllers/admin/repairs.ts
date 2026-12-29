import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context } from "koa";
import { z } from "zod";

import { MAX_CRITICAL_NOTE, MAX_REPAIR_REASON, REPAIR_LIMITS } from "../../config/RepairConfig.js";
import { User } from "../../database/models/user.model.js";
import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { emailSchema } from "../../schemas/AuthSchemas.js";
import { parseTeamText } from "../../services/admin/supportMail.js";
import { isBot } from "../../services/bots/isBot.js";
import { setCritical, type TicketRefusal } from "../../services/discordBot/critical.js";
import { confirmAccount, previewAccount, type AccountEffects, type AccountRepair } from "../../services/repairs/accountHelp.js";
import { ALREADY, caseIsTheirs, givenToday, isSecondPress, listRepairs, repairByRequest, type RepairPreview, type RepairPress, type RepairRecord } from "../../services/repairs/record.js";
import { confirmShiny, previewShiny } from "../../services/repairs/shinyRepair.js";
import { completedOf, confirmYardRepair, giveFacts, lookAtYards, previewYardRepair, type YardRepair } from "../../services/repairs/yardRepairs.js";
import type { CompletedJob } from "../../services/yard/catchUp.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import type { YardAnswer } from "../yard/yardAction.js";
import type { adminOnly as AdminGuard } from "./routes.js";

/**
 * The owner's repairs for one player (docs/design/new-dashboard.md "Repairs"):
 *
 * - `GET  /admin/players/:id/repairs`: what is stuck, what they hold, the limits, and every repair so far.
 * - `POST /admin/players/:id/repairs/preview` `{repair}`: what it would change. Writes nothing.
 * - `POST /admin/players/:id/repairs` `{repair, seen, requestId, reason, message, reportId?, ticketId?, checked?}`: does it.
 * - `GET  /admin/repairs?report=|ticket=`: the repairs done from one case.
 * - `POST /admin/discordbot/tickets/:id/critical` `{state, note}`: solved, or not critical.
 *
 * Owner-only (`adminOnly`); the service account has none of them. Refusals are
 * a 409 with a `reason`; `changed` carries the new preview.
 */

export interface RepairRouteDeps {
  readonly em: () => EntityManager;
  readonly isGameTeam: (userid: number) => boolean;
  readonly account: AccountEffects;
  /** After a yard repair is saved: what a yard action's route does (`yardRoute.ts`). */
  readonly afterYard: (user: User, answer: YardAnswer, completed: CompletedJob[]) => Promise<void>;
  /** Tells the player's open game to read its yard again. Never throws. */
  readonly showNow: (userid: number) => Promise<void>;
}

const amount = z.number().int().min(0).max(1_000_000_000);
const RepairSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("stuck"), baseid: z.string().regex(/^\d{1,20}$/).optional(), problem: z.string().min(1).max(80), fix: z.enum(["restart", "free", "finish"]) }),
  z
    .object({ kind: z.literal("resources"), r1: amount.default(0), r2: amount.default(0), r3: amount.default(0), r4: amount.default(0) })
    .refine(({ r1, r2, r3, r4 }) => r1 + r2 + r3 + r4 > 0, "Type how much to give."),
  z
    .object({ kind: z.literal("monsters"), monsters: z.record(z.string().regex(/^C\d{1,3}$/), amount.max(100_000)) })
    .refine(({ monsters }) => Object.values(monsters).some((count) => count > 0), "Type how many to give."),
  z.object({ kind: z.literal("shiny"), amount: amount.min(1) }),
  z.object({ kind: z.literal("resetEmail") }),
  z.object({ kind: z.literal("changeEmail"), email: emailSchema }),
  z.object({ kind: z.literal("signOut") }),
]);
type Repair = z.output<typeof RepairSchema>;

const PressSchema = z.object({
  requestId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  seen: z.string().regex(/^[0-9a-f]{32}$/),
  reason: z.string().trim().min(1, "Say why, in a few words.").max(MAX_REPAIR_REASON),
  message: z.string().nullable().default(null),
  reportId: z.number().int().positive().nullable().default(null),
  ticketId: z.string().regex(/^\d{5,25}$/).nullable().default(null),
  checked: z.boolean().default(false),
});

const isYard = (repair: Repair): repair is YardRepair => repair.kind === "stuck" || repair.kind === "resources" || repair.kind === "monsters";
const isAccount = (repair: Repair): repair is AccountRepair => repair.kind === "resetEmail" || repair.kind === "changeEmail" || repair.kind === "signOut";

const CRITICAL_WORDS: Readonly<Record<TicketRefusal, string>> = {
  notFound: "There is no such ticket.",
  needsReason: "Say why it is critical.",
  needsNote: "Write a short note first.",
  notMarked: "This ticket is not marked as critical.",
};

/** A refusal thrown by a repair, as a route answer. */
class Refused extends Error {
  constructor(
    readonly reason: string,
    message: string
  ) {
    super(message);
  }
}

export const mountAdminRepairRoutes = (router: Router, admin: string, adminOnly: typeof AdminGuard, { em: fork, isGameTeam, account, afterYard, showNow }: RepairRouteDeps): void => {
  const answer = (ctx: Context, status: number, body: object): void => {
    ctx.status = status;
    ctx.set("Cache-Control", "no-store");
    ctx.body = body;
  };
  const refuse = (ctx: Context, reason: string, error: string, more: object = {}): void => answer(ctx, Status.CONFLICT, { ...more, error, reason });

  /**
   * Runs a route's work and answers its refusals. Nothing unexpected reaches
   * the server's own error log from here: a failed query's text holds its
   * values, and one of them can be an email.
   */
  const guarded = async (ctx: Context, work: () => Promise<void>): Promise<void> => {
    try {
      await work();
    } catch (err) {
      if (err instanceof Refused) return refuse(ctx, err.reason, err.message);
      if (err instanceof ClientSafeError) return refuse(ctx, String((err.data as { reason?: unknown }).reason ?? "refused"), err.message, err.data);
      const code = String((err as { code?: unknown } | null)?.code ?? (err as Error | null)?.name ?? "unknown");
      // Two locks taken in the other order: Postgres stopped one of them, whole.
      if (code === "40P01") return refuse(ctx, "busy", "The player's yard was busy. Nothing was done. Try again.");
      logger.error(`Dashboard: a repair failed (${code})`);
      answer(ctx, Status.INTERNAL_SERVER_ERROR, { error: "The server could not do this. Nothing is shown as done until it is: check the list of repairs before you try again.", reason: "failed" });
    }
  };

  const playerOf = async (em: EntityManager, ctx: Context): Promise<User> => {
    const id = /^[1-9]\d{0,8}$/.test(ctx.params.id ?? "") ? Number(ctx.params.id) : null;
    const user = id === null ? null : await em.findOne(User, { userid: id }, { populate: ["save"] });
    if (!user) throw new Refused("noPlayer", "There is no such player.");
    if (await isBot(user.userid, em)) throw new Refused("bot", "The computer runs this player. There is nothing to repair.");
    return user;
  };
  const parse = <Out>(schema: z.ZodType<Out>, raw: unknown): Out => {
    const parsed = schema.safeParse(raw ?? {});
    if (parsed.success) return parsed.data;
    throw new Refused("badRequest", parsed.error.issues[0]?.message ?? "That request could not be read.");
  };
  const bodyOf = (ctx: Context): Record<string, unknown> => (ctx.request.body ?? {}) as Record<string, unknown>;
  const repairFrom = (ctx: Context, user: User): Repair => {
    // A field holding an object reaches a controller as JSON text (`middleware/jsonBody.ts`).
    const { repair: sent } = bodyOf(ctx);
    let raw = sent;
    try {
      if (typeof sent === "string") raw = JSON.parse(sent);
    } catch {
      throw new Refused("badRequest", "That request could not be read.");
    }
    const repair = parse(RepairSchema, raw);
    if (isAccount(repair) && isGameTeam(user.userid)) throw new Refused("gameTeam", "This is a game team account. Its sign-in is not changed from here.");
    return repair;
  };

  router.get(`${admin}/players/:id/repairs`, apiVersion, adminOnly, (ctx) =>
    guarded(ctx, async () => {
      const em = fork();
      const user = await playerOf(em, ctx);
      const now = getCurrentDateTime();
      answer(ctx, Status.OK, {
        error: 0,
        yards: await lookAtYards(em, user.userid, now),
        holds: user.save ? giveFacts(user.save as never) : null,
        limits: REPAIR_LIMITS,
        today: await givenToday(em, user.userid, now),
        account: !isGameTeam(user.userid),
        repairs: await listRepairs(em, { userid: user.userid }),
      });
    })
  );

  router.post(`${admin}/players/:id/repairs/preview`, apiVersion, adminOnly, (ctx) =>
    guarded(ctx, async () => {
      const em = fork();
      const user = await playerOf(em, ctx);
      const repair = repairFrom(ctx, user);
      const preview: RepairPreview = isYard(repair)
        ? await previewYardRepair(em, user, repair)
        : isAccount(repair)
          ? await previewAccount(em, user.userid, repair)
          : await previewShiny(em, user.userid, repair.amount, getCurrentDateTime());
      answer(ctx, Status.OK, { error: 0, preview });
    })
  );

  router.post(`${admin}/players/:id/repairs`, apiVersion, adminOnly, (ctx) =>
    guarded(ctx, async () => {
      const em = fork();
      const user = await playerOf(em, ctx);
      const { userid, username } = user;
      const repair = repairFrom(ctx, user);
      const { checked, ...sent } = parse(PressSchema, { ...bodyOf(ctx), repair: undefined });
      let message: string | null = null;
      if (sent.message !== null && !isAccount(repair)) {
        const text = parseTeamText(sent.message);
        if (!text.ok) throw new Refused("badMessage", text.message);
        message = text.text;
      }
      if (repair.kind === "changeEmail" && !checked) throw new Refused("notChecked", "Tick that you checked this is really the player.");
      const press: RepairPress = { ...sent, message, by: ctx.authUser.userid };
      if (!(await caseIsTheirs(em, userid, press.reportId, press.ticketId))) throw new Refused("notTheirCase", "That report or ticket is not this player's.");

      const earlier = async (): Promise<RepairRecord | null> => {
        const record = await repairByRequest(fork(), press.requestId);
        if (record && (record.userid !== userid || record.kind !== repair.kind)) throw new Refused("badRequest", "Reload the page and try again.");
        return record;
      };
      const before = await earlier();
      if (before) return answer(ctx, Status.OK, { error: 0, repair: before, already: true });

      try {
        const now = getCurrentDateTime();
        if (!isYard(repair)) {
          const done = isAccount(repair) ? await confirmAccount(em, userid, repair, press, account, now) : await confirmShiny(em, { userid, username }, repair.amount, press, now);
          if (!isAccount(repair)) await showNow(userid);
          return answer(ctx, Status.OK, { error: 0, repair: done.record, already: done.already });
        }
        const done = await confirmYardRepair(em, user, repair, press);
        logger.info(`Dashboard: ${repair.kind} for ${userid} by ${press.by} (repair ${done.record.id})`);
        // The repair is saved: what follows may fail without undoing it.
        if (done.answer) {
          await afterYard(user, done.answer, completedOf(done.answer)).catch((err: unknown) =>
            logger.warn(`Dashboard: after repair ${done.record.id}: ${err instanceof Error ? err.name : "error"}`)
          );
        }
        await showNow(userid);
        answer(ctx, Status.OK, { error: 0, repair: done.record, already: false });
      } catch (err) {
        // The same press twice at once: the other copy did it, and this one wrote nothing.
        const second = isSecondPress(err) || (err instanceof ClientSafeError && (err.data as { reason?: unknown }).reason === ALREADY);
        const record = second ? await earlier() : null;
        if (!record) throw err;
        answer(ctx, Status.OK, { error: 0, repair: record, already: true });
      }
    })
  );

  router.get(`${admin}/repairs`, apiVersion, adminOnly, (ctx) =>
    guarded(ctx, async () => {
      const { report, ticket } = ctx.query;
      const by =
        typeof report === "string" && /^[1-9]\d{0,14}$/.test(report)
          ? { reportId: Number(report) }
          : typeof ticket === "string" && /^\d{5,25}$/.test(ticket)
            ? { ticketId: ticket }
            : null;
      if (!by) throw new Refused("badRequest", "Name a report or a ticket.");
      answer(ctx, Status.OK, { error: 0, repairs: await listRepairs(fork(), by) });
    })
  );

  router.post(`${admin}/discordbot/tickets/:id/critical`, apiVersion, adminOnly, (ctx) =>
    guarded(ctx, async () => {
      const id = ctx.params.id ?? "";
      if (!/^\d{5,25}$/.test(id)) throw new Refused("notFound", CRITICAL_WORDS.notFound);
      const { state, note } = parse(
        z.object({ state: z.enum(["solved", "not_critical"]), note: z.string().trim().min(1, CRITICAL_WORDS.needsNote).max(MAX_CRITICAL_NOTE) }),
        ctx.request.body
      );
      const refusal = await fork().transactional((tx) => setCritical(tx, id, { state, note }, Date.now()));
      if (refusal) throw new Refused(refusal, CRITICAL_WORDS[refusal]);
      logger.info(`Dashboard: critical ticket set to ${state} by ${ctx.authUser.userid}`);
      answer(ctx, Status.OK, { error: 0 });
    })
  );
};

