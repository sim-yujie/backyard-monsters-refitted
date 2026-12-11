import path from "node:path";
import type Router from "@koa/router";
import type { Context } from "koa";
import { z } from "zod";
import { tribeEditorEnabled } from "../../config/TribeEditorConfig.js";
import { WORLD_SIZE } from "../../config/MapRoom2Config.js";
import { Status } from "../../enums/StatusCodes.js";
import { armYard, frostTowersOf, ringGroupLevels } from "../../game-data/events/wastelandArms.js";
import { isPoolRing, WASTELAND_SLOTS, WASTELAND_YARD_COUNT, type WastelandSlot } from "../../game-data/events/wastelandMap.js";
import { drawnPoolIndex, POOL_TOWN_HALLS, yardPool } from "../../game-data/events/wastelandYardPools.js";
import { WASTELAND_YARD_FOLDER, type WastelandYard } from "../../game-data/events/wastelandYardTypes.js";
import { rememberWastelandYard, wastelandYard } from "../../game-data/events/wastelandYards.js";
import { getFlags } from "../../game-data/flags.js";
import { MAX_FORTIFICATION_LEVEL } from "../../game-rules/combat/stats.js";
import { storeItems } from "../../game-data/store/storeItems.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { verifyUserAuth } from "../../middleware/auth.js";
import { logRequest } from "../../middleware/logRequest.js";
import { poolYardLayout, wastelandLayoutFor } from "../../services/wasteland/wastelandLayouts.js";
import {
  slotName,
  wastelandDataDir,
  wastelandFileName,
  writeWastelandYard,
} from "../../services/wasteland/wastelandYardFiles.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import { cleanBuilding } from "./tribeEditor.js";

/**
 * The tribe yard editor's Wasteland mode (local servers only, the same switch
 * as the other modes, `TribeEditorConfig.ts`; owner, 8 Dec 2026: live yards
 * copied, converted, "loads into tribe editor for owner tweaks").
 *
 *   GET  /api/:apiVersion/dev/tribe-editor/wasteland/status     the 43 yards, their rings, what is saved
 *   GET  /api/:apiVersion/dev/tribe-editor/wasteland/yard?n=N   Wasteland yard N, to edit
 *   POST /api/:apiVersion/dev/tribe-editor/wasteland/save       "Save Wasteland yard N"
 *
 * A save writes `game-data/events/wasteland-yards/yard-NN.ts` and the
 * folder's `index.ts` for the lead to commit; the yard is fought as saved at
 * once (`wastelandYards.ts`).
 *
 * Drift, Gate and Hollow are dealt per player from their ring's pool (owner,
 * 11 Dec 2026; `wastelandYardPools.ts`): their yards open to VIEW only, as
 * the slot makes them (`yard?n=N&pick=K`, K the pool yard, 0 first; without
 * it the yard the editor's own account is dealt). They cannot be saved: the
 * pools come from live yards (`scripts/wasteland/importYardPools.ts`).
 */

const PREFIX = "/api/:apiVersion/dev/tribe-editor/wasteland";

const refuseUnlessOn = (ctx: Context): boolean => {
  if (tribeEditorEnabled()) return false;
  ctx.status = Status.NOT_FOUND;
  ctx.body = { error: "Not found" };
  return true;
};

/** A pooled ring's words: "drawn per player from 79 live TH6 yards". */
const poolWords = (ring: number): string =>
  `drawn per player from ${yardPool(ring).length} live TH${(POOL_TOWN_HALLS[ring] ?? []).join("/")} yards`;

/** What the picker lists: each of the 43 yards. */
export const wastelandEditorStatus = () => ({
  error: 0,
  enabled: true,
  yards: WASTELAND_SLOTS.map((slot) => {
    const n = slot.index + 1;
    if (isPoolRing(slot.ring)) {
      return {
        n,
        baseid: slot.baseid,
        ring: slot.ring,
        kind: slot.kind,
        toughness: slot.toughness,
        name: slotName(slot),
        label: "",
        from: poolWords(slot.ring),
        savedAt: "",
        saved: false,
        pool: yardPool(slot.ring).length,
      };
    }
    const saved = wastelandYard(n);
    return {
      n,
      baseid: slot.baseid,
      ring: slot.ring,
      kind: slot.kind,
      toughness: slot.toughness,
      name: slotName(slot),
      label: saved?.label ?? "",
      from: saved?.from ?? "",
      savedAt: saved?.savedAt ?? "",
      saved: saved !== undefined,
    };
  }),
});

const YardQuerySchema = z.object({
  n: z.coerce.number().int().min(1).max(WASTELAND_YARD_COUNT),
  /** On a pooled ring, the pool yard to view (0 first); without it, the editor's own account's. */
  pick: z.coerce.number().int().min(0).optional(),
});

/**
 * Wasteland yard `n` for the editor, shaped like the owner's build-mode
 * `/base/load` answer (a main yard, `frostmaw: true` so it is drawn with
 * Frostmaw's art), on the largest plot. The player's rows are never read.
 */
/** A pooled slot's yard to view: pool yard `pick`, or the one `userid` is dealt. */
const poolView = (slot: WastelandSlot, userid: number, pick: number | undefined) => {
  const pool = yardPool(slot.ring);
  if (pool.length === 0) return null;
  const index = pick === undefined ? (drawnPoolIndex(userid, slot) ?? 0) : Math.min(pick, pool.length - 1);
  return { pick: index, size: pool.length, th: pool[index]!.th, save: poolYardLayout(pool[index]!, slot) as Record<string, unknown> };
};

export const wastelandEditorYard = (n: number, userid: number, pick?: number) => {
  const slot = WASTELAND_SLOTS[n - 1];
  if (!slot) return null;
  const pooled = isPoolRing(slot.ring) ? poolView(slot, userid, pick) : null;
  const save = pooled?.save ?? (wastelandLayoutFor(slot.layoutId) as Record<string, unknown>);
  const saved = pooled ? undefined : wastelandYard(n);
  const now = getCurrentDateTime();
  return {
    error: 0,
    n,
    name: slotName(slot),
    toughness: slot.toughness,
    // The frost towers this yard may hold (`wastelandArms.ts`): the build menu offers only these.
    frostTowers: frostTowersOf(slot),
    // Each tower group's level and fortification in the yard's ring (`WASTELAND_LEVEL_GROUPS`), for the bar.
    towerLevels: ringGroupLevels(slot.ring),
    saved: saved !== undefined,
    label: saved?.label ?? "",
    // A pooled ring's yard: which pool yard this is, and that it is for viewing only.
    ...(pooled && { pool: { pick: pooled.pick, size: pooled.size, th: pooled.th }, viewOnly: true }),
    yard: {
      ...save,
      // As the yard is fought: its arm's frost tower only (`wastelandYardOf`).
      buildingdata: armYard((save.buildingdata ?? {}) as Record<string, { t?: unknown; l?: unknown }>, slot) as Record<string, unknown>,
      baseid: "0",
      type: "main",
      frostmaw: true,
      userid,
      level: 1,
      name: pooled
        ? `Wasteland yard ${n}: ${slotName(slot)} (pool yard ${pooled.pick + 1} of ${pooled.size}, view only)`
        : `Wasteland yard ${n}: ${slotName(slot)}`,
      buildinghealthdata: {},
      monsters: {},
      outposts: [],
      credits: 0,
      relationship: 0,
      canattack: false,
      flags: getFlags(),
      worldsize: WORLD_SIZE,
      storeitems: storeItems,
      currenttime: now,
      savetime: now,
      onboarding: { guide: { state: "done" }, camp: "removed", goalsReady: 0, tips: {} },
    },
  };
};

const BuildingSchema = z
  .object({
    X: z.coerce.number(),
    Y: z.coerce.number(),
    t: z.coerce.number().int().positive(),
    l: z.coerce.number().int().min(0).max(20).optional(),
    id: z.coerce.number().int().min(0),
  })
  .passthrough();

/** A structured field: `jsonBody.ts` re-stringifies a JSON body's objects, so it may arrive as a string. */
const parsedJson = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => {
    if (typeof value !== "string") return value;
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }, schema);

const SaveBodySchema = z.object({
  n: z.coerce.number().int().min(1).max(WASTELAND_YARD_COUNT),
  label: z.string().trim().max(40).default(""),
  buildingdata: parsedJson(z.record(z.string(), BuildingSchema)),
});

export type WastelandSaveBody = z.infer<typeof SaveBodySchema>;

/** Parses a save request's body (exported for tests). */
export const parseWastelandSaveBody = (body: unknown) => SaveBodySchema.safeParse(body);

/** The yard a save writes: the edited buildings, the label (or the slot's name), "edited" over its start. */
export const wastelandYardFrom = (body: WastelandSaveBody, savedAt: string = new Date().toISOString()): WastelandYard => {
  const slot = WASTELAND_SLOTS[body.n - 1]!;
  const before = wastelandYard(body.n);
  const buildingdata: Record<string, WastelandYard["buildingdata"][string]> = {};
  // Saved as it is fought: a frost tower its arm does not hold stands as its normal tower (`wastelandArms.ts`).
  for (const [key, building] of Object.entries(armYard(body.buildingdata, slot))) {
    const kept = cleanBuilding(building as Record<string, unknown>);
    const fort = Math.max(0, Math.min(MAX_FORTIFICATION_LEVEL, Math.floor(Number(kept.fort) || 0)));
    buildingdata[key] = {
      X: Number(kept.X),
      Y: Number(kept.Y),
      t: Number(kept.t),
      ...(Number(kept.l) > 1 && { l: Number(kept.l) }),
      ...(fort > 0 && { fort }),
      id: Number(kept.id),
    };
  }
  const from = before?.from ? before.from.replace(/, edited$/, "") + ", edited" : "edited";
  return { n: body.n, label: body.label || slotName(slot), from, savedAt, buildingdata };
};

const status = async (ctx: Context) => {
  if (refuseUnlessOn(ctx)) return;
  ctx.status = Status.OK;
  ctx.body = wastelandEditorStatus();
};

const yard = async (ctx: Context) => {
  if (refuseUnlessOn(ctx)) return;
  const parsed = YardQuerySchema.safeParse(ctx.query);
  const answer = parsed.success ? wastelandEditorYard(parsed.data.n, ctx.authUser.userid, parsed.data.pick) : null;
  if (!answer) {
    ctx.status = Status.BAD_REQUEST;
    ctx.body = { error: `Pick a Wasteland yard from 1 to ${WASTELAND_YARD_COUNT}.` };
    return;
  }
  ctx.status = Status.OK;
  ctx.body = answer;
};

/** "Save Wasteland yard N" (exported for tests). */
export const saveWasteland = async (ctx: Context, root?: string) => {
  if (refuseUnlessOn(ctx)) return;
  const parsed = parseWastelandSaveBody(ctx.request.body);
  if (!parsed.success) {
    ctx.status = Status.BAD_REQUEST;
    ctx.body = { error: `The yard could not be saved: ${parsed.error.issues[0]?.message ?? "bad request"}` };
    return;
  }
  if (isPoolRing(WASTELAND_SLOTS[parsed.data.n - 1]!.ring)) {
    ctx.status = Status.BAD_REQUEST;
    ctx.body = {
      error: "Drift, Gate and Hollow yards are dealt to each player from a pool of live yards: they open to view, not to save.",
    };
    return;
  }
  const saved = wastelandYardFrom(parsed.data);
  rememberWastelandYard(saved);
  const file = path.join(root ?? wastelandDataDir(), WASTELAND_YARD_FOLDER, wastelandFileName(saved.n));
  // The data file is part of the server's code, so a `bun --watch` server
  // restarts the moment it changes: answer first, then write (as the other modes).
  ctx.res.once("finish", () => {
    writeWastelandYard(saved, root).then(
      (written) => logger.info(`Wasteland yard editor: saved yard ${saved.n} to ${written}`),
      (error: unknown) => logger.error(`Wasteland yard editor: could not write ${file}: ${String(error)}`),
    );
  });
  ctx.status = Status.OK;
  ctx.body = {
    ...wastelandEditorStatus(),
    n: saved.n,
    label: saved.label,
    file: path.relative(process.cwd(), file),
    buildings: Object.keys(saved.buildingdata).length,
  };
};

/** Mounts the Wasteland mode's routes (called by `registerTribeEditorRoutes`, only when the editor is on). */
export const registerWastelandEditorRoutes = (router: Router): void => {
  router.get(`${PREFIX}/status`, apiVersion, verifyUserAuth, logRequest, status);
  router.get(`${PREFIX}/yard`, apiVersion, verifyUserAuth, logRequest, yard);
  router.post(`${PREFIX}/save`, apiVersion, verifyUserAuth, logRequest, (ctx: Context) => saveWasteland(ctx));
};
