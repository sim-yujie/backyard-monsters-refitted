import type { EntityManager } from "@mikro-orm/postgresql";
import type { Middleware } from "koa";
import z from "zod";
import { autoAttackRefusedErr } from "../../errors/errors.js";
import { Status } from "../../enums/StatusCodes.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { dominionPracticeBots, dominionStart } from "../../services/dominion/roster.js";
import { MAX_WALL_LINE_CELLS } from "../../schemas/YardSchemas.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { ATTACK_COUNTDOWN_SECONDS, RETREAT_GRACE_SECONDS, TICKS_PER_SECOND } from "../../game-rules/combat/stats.js";

const cell = z.number().int().min(0).max(1023);
const count = z.number().int().positive().max(1000);
const id = z.string().regex(/^(?:I?C|G)[1-9][0-9]?$/);
const point = { x: z.number().min(-1300).max(1300), y: z.number().min(-1300).max(1300) };
const at = z.number().int().min(0).max(299).optional();
const tick = z.number().int().min(0).max((ATTACK_COUNTDOWN_SECONDS + RETREAT_GRACE_SECONDS) * TICKS_PER_SECOND);
const championType = z.number().int().min(1).max(7);
const bombId = z.string().regex(/^(tw[0-2]|(pb|pu|gj)[0-3])$/);
const combatEvent = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("fling"), t: tick, ...point, r: z.number(), monsters: z.record(
    z.string().regex(/^I?C[1-9][0-9]?$/), z.number().int().min(0).max(1000),
  ), champion: z.object({ t: championType, s: z.enum(["offensive", "hybrid", "defensive"]).optional() }).optional() }),
  z.strictObject({ kind: z.literal("bomb"), t: tick, ...point, id: bombId }),
  z.strictObject({ kind: z.literal("retreat"), t: tick }),
  z.strictObject({ kind: z.literal("championRetreat"), t: tick, c: championType }),
]);
const hatchery = z.union([z.literal("hcc"), z.number().int().positive()]);
const hatchPlace = { cell: cell.optional(), remote: z.boolean().optional() };
const shields = z.literal("keep").optional();
const monsters = z.record(z.string().regex(/^I?C[1-9][0-9]?$/), count).refine(counts => Object.keys(counts).length > 0);
/** The key of the moves the player agreed to, compared and never read. */
const movesKey = z.string().max(20_000).optional();
const command = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.enum(["open", "setup", "start"]) }),
  z.strictObject({ kind: z.literal("reset"), prepare: z.boolean().optional() }),
  z.strictObject({ kind: z.literal("refresh"), inspect: cell.optional() }),
  z.strictObject({ kind: z.literal("advance"), seconds: z.number().int().min(1).max(86400), inspect: cell.optional() }),
  z.strictObject({ kind: z.literal("hatch"), ...hatchPlace, hatchery: hatchery.optional(), id, count }),
  z.strictObject({ kind: z.literal("hatch-remove"), ...hatchPlace, hatchery,
    slot: z.number().int().min(0).max(10), count: z.union([count, z.literal("all")]),
    stacks: z.array(z.tuple([id, count])).min(1).max(16).optional(), monster: id.optional() }),
  z.strictObject({ kind: z.literal("hatch-clear"), ...hatchPlace, hatchery: hatchery.optional() }),
  z.strictObject({ kind: z.literal("hatch-preset-save"), ...hatchPlace, slot: z.number().int().min(0).max(5),
    stacks: z.array(z.tuple([id, count])).max(10) }),
  z.strictObject({ kind: z.literal("hatch-preset-send"), ...hatchPlace, slot: z.number().int().min(0).max(5) }),
  z.strictObject({ kind: z.literal("juice"), cell, monsters }),
  z.strictObject({ kind: z.literal("champion"), type: z.number().int().min(1).max(7) }),
  z.strictObject({ kind: z.enum(["scout", "capture", "repair", "rebuild-traps", "repeat-plan", "smart-move"]), cell }),
  z.strictObject({ kind: z.literal("move-monsters"), pairs: z.array(z.strictObject({ from: cell, to: cell, moved: monsters })).min(1).max(400) }),
  z.strictObject({ kind: z.literal("repeat"), cell, recordedAt: z.number().int().nonnegative().optional(),
    fee: z.number().int().nonnegative().optional(), moves: movesKey }),
  z.strictObject({ kind: z.literal("kit"), cell, kit: z.number().int().min(1).max(3) }),
  z.strictObject({ kind: z.literal("garrison"), cell, id: z.number().int().nonnegative(),
    monster: z.string().regex(/^I?C[1-9][0-9]?$/), count: z.number().int().min(0).max(1000) }),
  z.strictObject({ kind: z.literal("build"), cell, type: z.number().int().positive(), ...point }),
  z.strictObject({ kind: z.literal("walls"), cell, type: z.number().int().positive(),
    cells: z.array(z.strictObject(point)).min(1).max(MAX_WALL_LINE_CELLS) }),
  z.strictObject({ kind: z.enum(["upgrade", "fortify"]), cell, id: z.number().int().nonnegative() }),
  z.strictObject({ kind: z.literal("move"), cell, id: z.number().int().nonnegative(), ...point }),
  z.strictObject({ kind: z.literal("layout"), cell, positions: z.array(
    z.strictObject({ id: z.number().int().nonnegative(), ...point }),
  ).max(1500) }),
  z.strictObject({ kind: z.literal("begin-attack"), cell, shields: z.enum(["keep", "use"]).optional(), moves: movesKey }),
  z.strictObject({ kind: z.literal("attack-progress"), cell, attackId: z.uuid(), tick, events: z.array(combatEvent).max(500),
    finish: z.boolean().optional() }),
  z.strictObject({
    kind: z.literal("attack"), cell, shields,
    drops: z.array(z.strictObject({ id, count, ...point, at })).max(128),
    bombs: z.array(z.strictObject({ id: bombId, ...point, at })).max(4).optional(),
  }).refine(a => !!(a.drops.length || a.bombs?.length)),
]);

// jsonBodyCompat flattens the top-level action object into a JSON string.
export const practiceRequest = z.strictObject({
  revision: z.number().int().nonnegative(),
  action: z.preprocess((action) => {
    if (typeof action !== "string") return action;
    try { return JSON.parse(action); } catch { return null; }
  }, command),
});

export const sharedRequest = practiceRequest.extend({ startsAt: z.number().int().positive() })
  .refine(({ action }) => !["advance", "reset", "setup", "start", "attack"].includes(action.kind));

export const practiceController = (
  em: () => EntityManager, shared = false, start = () => dominionStart(), clock = getCurrentDateTime,
): Middleware => async (ctx) => {
  ctx.set("Cache-Control", "private, no-store");
  const season = start();
  // Private practice has its own clock, so it needs no season date.
  if (shared ? season === null : !dominionPracticeBots()) {
    ctx.status = Status.NOT_FOUND;
    ctx.body = { error: shared ? "Monster Dominion is switched off." : "Monster Dominion is unavailable." };
    return;
  }
  const body = (shared ? sharedRequest : practiceRequest).safeParse(ctx.request.body);
  if (!body.success) {
    ctx.status = Status.BAD_REQUEST;
    ctx.body = { error: "Invalid Dominion command." };
    return;
  }
  if (shared && (!("startsAt" in body.data) || body.data.startsAt !== season)) {
    ctx.status = Status.CONFLICT;
    ctx.body = { error: "The season changed. Reopen the Notice Board." };
    return;
  }
  const { PracticeRefusal } = await import("../../services/dominion/world.js");
  const { revision, action } = body.data;
  const userid = ctx.authUser.userid;
  try {
    if (ctx.authUser.smart_moving_off && (action.kind === "smart-move" || (action.kind === "begin-attack" && action.moves !== undefined))) {
      throw autoAttackRefusedErr("smartMoveOff");
    }
    const practice = shared
      ? await (await import("../../services/dominion/shared.js")).playShared(em(), userid, season!, clock(), revision, action, clock)
      : await (await import("../../services/dominion/store.js")).playPractice(em(), userid, clock(), revision, action);
    ctx.status = Status.OK;
    ctx.body = { error: 0, practice };
  } catch (error) {
    if (!(error instanceof PracticeRefusal || error instanceof ClientSafeError)) throw error;
    ctx.status = error instanceof ClientSafeError ? error.status : Status.CONFLICT;
    const stale = shared && error instanceof (await import("../../services/dominion/shared.js")).SharedStale;
    ctx.body = {
      error: error.message, ...(stale && { reason: "stale" }),
      // What a refused Repeat or Move & attack lacks, for its window to list.
      ...(error instanceof ClientSafeError && "reason" in error.data && { errorDetails: error.toSafeJson() }),
    };
  }
};
