import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context, Middleware } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { parseKey, type CaseRef } from "../../services/cases/caseKey.js";
import { giveBackCase, handedCase, handedCases, putFinding } from "../../services/cases/hand.js";
import { HAND_RESULTS, type HandResult } from "../../services/cases/store.js";
import { cleanFinding, MAX_FINDING } from "../../services/discordBot/critical.js";
import { holdMode, logAction } from "../../services/serviceAccount/account.js";

/**
 * What the limited key can do with cases the owner handed to the lead
 * (docs/design/new-dashboard.md "Hand to Claude"), under
 * `/api/:apiVersion/service/cases`:
 *
 * - `GET  /`: the cases with the lead, with their facts and the owner's note.
 * - `GET  /:key`: one of them. A case that was not handed over cannot be read here.
 * - `POST /:key/finding { finding }`: plain text for the owner, on a report or a ticket.
 * - `POST /:key/back { result, note }`: gives it back.
 *
 * No repair, no reply, no name: the facts are the nameless ones. Reading
 * needs the service account on "suggest" or "on", writing "on".
 */

interface Tools {
  readonly em: () => EntityManager;
  readonly ok: (ctx: Context, body: Record<string, unknown>) => void;
  readonly refuse: (ctx: Context, status: number, message: string, reason: string) => void;
  readonly mayRead: (ctx: Context) => Promise<boolean>;
}

const REFUSALS = {
  switchedOff: "The owner has switched the service account off.",
  suggestOnly: "The service account is on suggest only, so it changes nothing.",
  notFound: "There is no such case.",
  notHanded: "The owner has not handed this case over, or took it back.",
} as const;
type Refusal = keyof typeof REFUSALS;

export const mountServiceCaseRoutes = (router: Router, service: string, guard: readonly Middleware[], { em, ok, refuse, mayRead }: Tools): void => {
  const base = `${service}/cases`;
  const refused = (ctx: Context, reason: Refusal): void => refuse(ctx, reason === "notFound" || reason === "notHanded" ? Status.NOT_FOUND : Status.CONFLICT, REFUSALS[reason], reason);
  const refOf = (ctx: Context): CaseRef | null => {
    const ref = parseKey(ctx.params.key);
    if (!ref) refused(ctx, "notFound");
    return ref;
  };
  const bodyOf = (ctx: Context): Record<string, unknown> => (ctx.request.body ?? {}) as Record<string, unknown>;

  /** One change with its log line, or neither. */
  const write = async (ctx: Context, action: string, ref: CaseRef, summary: string, run: (tx: EntityManager, now: number) => Promise<Refusal | "already" | null>): Promise<void> => {
    const now = Date.now();
    const refusal = await em().transactional(async (tx) => {
      const mode = await holdMode(tx);
      if (mode !== "on") return mode === "off" ? "switchedOff" : "suggestOnly";
      const no = await run(tx, now);
      if (no === null) await logAction(tx, { actor: "key", action, reportId: ref.kind === "report" ? ref.id : null, summary, now });
      return no;
    });
    if (refusal === null) ok(ctx, { summary });
    else refused(ctx, refusal === "already" ? "notHanded" : refusal);
  };
  const nameOf = (ref: CaseRef): string => (ref.kind === "report" ? `Report ${ref.id}` : `Discord ticket ${ref.id}`);

  router.get(base, ...guard, async (ctx) => {
    if (await mayRead(ctx)) ok(ctx, { cases: await handedCases(em()) });
  });

  router.get(`${base}/:key`, ...guard, async (ctx) => {
    const ref = refOf(ctx);
    if (!ref || !(await mayRead(ctx))) return;
    const found = await handedCase(em(), ref);
    if (found) ok(ctx, { case: found });
    else refused(ctx, "notHanded");
  });

  router.post(`${base}/:key/finding`, ...guard, async (ctx) => {
    const ref = refOf(ctx);
    if (!ref) return;
    const { finding } = bodyOf(ctx);
    const text = typeof finding === "string" ? cleanFinding(finding) : null;
    if (text === null) return refuse(ctx, Status.BAD_REQUEST, `finding must be text of at most ${MAX_FINDING} characters.`, "badFinding");
    await write(ctx, "finding", ref, `${nameOf(ref)}: ${text ? "put a finding on it" : "took the finding off"}.`, (tx, now) => putFinding(tx, ref, text, now));
  });

  router.post(`${base}/:key/back`, ...guard, async (ctx) => {
    const ref = refOf(ctx);
    if (!ref) return;
    const { result, note } = bodyOf(ctx);
    const words = typeof note === "string" ? cleanFinding(note) : null;
    if (!(HAND_RESULTS as readonly unknown[]).includes(result)) return refuse(ctx, Status.BAD_REQUEST, `result must be one of ${HAND_RESULTS.join(", ")}.`, "badResult");
    if (!words) return refuse(ctx, Status.BAD_REQUEST, `Say in the note what you found, in at most ${MAX_FINDING} characters.`, "badNote");
    await write(ctx, "gave-back", ref, `${nameOf(ref)}: gave it back (${String(result).replaceAll("_", " ")}).`, (tx, now) => giveBackCase(tx, ref, result as HandResult, words, now));
  });
};
