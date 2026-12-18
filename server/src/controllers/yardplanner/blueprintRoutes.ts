import type Router from "@koa/router";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { Context, Middleware } from "koa";

import { Status } from "../../enums/StatusCodes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import type { WordFilter } from "../../services/chat/badWords.js";
import {
  BLUEPRINT_REFUSAL_WORDS,
  checkBlueprintName,
  checkBlueprintNodes,
  parseCode,
  trapsTicked,
  type BlueprintKind,
  type BlueprintRefusal,
} from "../../services/yardplanner/blueprintRules.js";
import {
  addReceived,
  createBlueprint,
  readBlueprint,
  readBlueprintYard,
  readReceived,
  removeReceived,
  type BlueprintYard,
} from "../../services/yardplanner/blueprintShares.js";

/**
 * Shared Yard Planner blueprints (beta 12, owner 18 Dec 2026,
 * `services/yardplanner/blueprintRules.ts`). Signed in; `baseid` (body or
 * query) names the player's Inferno yard, left out for the main yard.
 *
 *   POST   /api/:apiVersion/bm/yardplanner/blueprints         { name, traps, nodes: [{t,x,y}], baseid? } → { blueprint }
 *   GET    /api/:apiVersion/bm/yardplanner/blueprints/:code   → { blueprint }
 *   GET    /api/:apiVersion/bm/yardplanner/received?baseid=   → { received }: the last 5 pasted for this yard kind
 *   POST   /api/:apiVersion/bm/yardplanner/received           { code, baseid? } → { received, blueprint }
 *   DELETE /api/:apiVersion/bm/yardplanner/received/:code?baseid= → { received }
 *
 * Making a code and pasting one both need a finished Yard Planner in the
 * yard they are done in (the Blueprint view's rule); a main yard code opens
 * only in the main yard, an Inferno code only in the Inferno. Refusals are
 * 400/404/409, never 403: the game reads 401/403 as signed out. The
 * middleware comes in as arguments so a test can mount these on a bare router.
 */

export interface BlueprintRouteDeps {
  readonly em: () => EntityManager;
  /** The game's sign-in check (`verifyUserAuth`) and account checks. */
  readonly signedIn: readonly Middleware[];
  readonly limiters: {
    /** Making codes: a few a minute, so nobody fills the table. */
    readonly create: Middleware;
    /** Pasting and removing. */
    readonly write: Middleware;
    /** Reading the list or a code. */
    readonly read: Middleware;
  };
  readonly filter: () => WordFilter;
  /** Whether the Inferno is switched on (`INFERNO_ENABLED`). */
  readonly infernoOn: () => boolean;
  readonly now?: () => Date;
}

const STATUS_OF: Record<BlueprintRefusal, number> = {
  nameNeeded: Status.BAD_REQUEST,
  tooLong: Status.BAD_REQUEST,
  badWords: Status.BAD_REQUEST,
  badLayout: Status.BAD_REQUEST,
  empty: Status.BAD_REQUEST,
  badCode: Status.BAD_REQUEST,
  unknownCode: Status.NOT_FOUND,
  forInferno: Status.CONFLICT,
  forMain: Status.CONFLICT,
  plannerNeeded: Status.CONFLICT,
  notHere: Status.BAD_REQUEST,
};

const refuse = (ctx: Context, reason: BlueprintRefusal): void => {
  ctx.status = STATUS_OF[reason];
  ctx.set("Cache-Control", "no-store");
  ctx.body = { error: BLUEPRINT_REFUSAL_WORDS[reason], reason };
};

const ok = (ctx: Context, body: Record<string, unknown>): void => {
  ctx.status = Status.OK;
  ctx.set("Cache-Control", "no-store");
  ctx.body = { error: 0, ...body };
};

const bodyOf = (ctx: Context): Record<string, unknown> => (ctx.request.body ?? {}) as Record<string, unknown>;

const baseidOf = (raw: unknown): string | undefined => {
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  return /^\d{1,20}$/.test(text) ? text : undefined;
};

export const mountBlueprintRoutes = (router: Router, deps: BlueprintRouteDeps): void => {
  const api = "/api/:apiVersion/bm/yardplanner";
  const now = deps.now ?? (() => new Date());

  /** The player's yard for this call, or null after refusing. */
  const yardFor = async (ctx: Context, rawBaseid: unknown, gate: boolean): Promise<BlueprintYard | null> => {
    const yard = await readBlueprintYard(deps.em(), ctx.authUser.userid, baseidOf(rawBaseid), deps.infernoOn(), now());
    if (!yard) {
      refuse(ctx, "notHere");
      return null;
    }
    if (gate && !yard.planner) {
      refuse(ctx, "plannerNeeded");
      return null;
    }
    return yard;
  };

  router.post(`${api}/blueprints`, apiVersion, ...deps.signedIn, deps.limiters.create, async (ctx) => {
    const body = bodyOf(ctx);
    const name = checkBlueprintName(body.name, deps.filter());
    if (!name.ok) return refuse(ctx, name.reason);
    const yard = await yardFor(ctx, body.baseid, true);
    if (!yard) return;
    const traps = trapsTicked(body.traps);
    const nodes = checkBlueprintNodes(body.nodes, yard.buildingdata, yard.kind, traps);
    if (!nodes.ok) return refuse(ctx, nodes.reason);
    const blueprint = await createBlueprint(
      deps.em(),
      { userid: ctx.authUser.userid, name: name.name, kind: yard.kind, expansion: yard.expansion, traps, nodes: nodes.nodes },
      now(),
    );
    ok(ctx, { blueprint });
  });

  router.get(`${api}/blueprints/:code`, apiVersion, ...deps.signedIn, deps.limiters.read, async (ctx) => {
    const code = parseCode(ctx.params.code);
    if (!code) return refuse(ctx, "badCode");
    const blueprint = await readBlueprint(deps.em(), code);
    if (!blueprint) return refuse(ctx, "unknownCode");
    ok(ctx, { blueprint });
  });

  router.get(`${api}/received`, apiVersion, ...deps.signedIn, deps.limiters.read, async (ctx) => {
    const yard = await yardFor(ctx, ctx.query.baseid, false);
    if (!yard) return;
    ok(ctx, { received: await readReceived(deps.em(), ctx.authUser.userid, yard.kind) });
  });

  router.post(`${api}/received`, apiVersion, ...deps.signedIn, deps.limiters.write, async (ctx) => {
    const body = bodyOf(ctx);
    const code = parseCode(body.code);
    if (!code) return refuse(ctx, "badCode");
    const yard = await yardFor(ctx, body.baseid, true);
    if (!yard) return;
    const blueprint = await readBlueprint(deps.em(), code);
    if (!blueprint) return refuse(ctx, "unknownCode");
    if (blueprint.kind !== yard.kind) return refuse(ctx, wrongYard(blueprint.kind));
    const received = await addReceived(deps.em(), ctx.authUser.userid, code, yard.kind, now());
    ok(ctx, { received, blueprint });
  });

  router.delete(`${api}/received/:code`, apiVersion, ...deps.signedIn, deps.limiters.write, async (ctx) => {
    const code = parseCode(ctx.params.code);
    if (!code) return refuse(ctx, "badCode");
    const yard = await yardFor(ctx, ctx.query.baseid, false);
    if (!yard) return;
    ok(ctx, { received: await removeReceived(deps.em(), ctx.authUser.userid, code, yard.kind) });
  });
};

/** The refusal for a code made in the other kind of yard. */
const wrongYard = (made: BlueprintKind): BlueprintRefusal => (made === "inferno" ? "forInferno" : "forMain");
