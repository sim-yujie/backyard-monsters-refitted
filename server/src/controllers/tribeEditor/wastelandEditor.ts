import path from "node:path";
import type Router from "@koa/router";
import type { Context } from "koa";
import { z } from "zod";
import { tribeEditorEnabled } from "../../config/TribeEditorConfig.js";
import { WORLD_SIZE } from "../../config/MapRoom2Config.js";
import { Status } from "../../enums/StatusCodes.js";
import { armYard, frostTowersOf } from "../../game-data/events/wastelandArms.js";
import { WASTELAND_SLOTS, WASTELAND_YARD_COUNT } from "../../game-data/events/wastelandMap.js";
import { WASTELAND_YARD_FOLDER, type WastelandYard } from "../../game-data/events/wastelandYardTypes.js";
import { rememberWastelandYard, wastelandYard } from "../../game-data/events/wastelandYards.js";
import { getFlags } from "../../game-data/flags.js";
import { storeItems } from "../../game-data/store/storeItems.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { verifyUserAuth } from "../../middleware/auth.js";
import { logRequest } from "../../middleware/logRequest.js";
import { wastelandLayoutFor } from "../../services/wasteland/wastelandLayouts.js";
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
 */

const PREFIX = "/api/:apiVersion/dev/tribe-editor/wasteland";

const refuseUnlessOn = (ctx: Context): boolean => {
  if (tribeEditorEnabled()) return false;
  ctx.status = Status.NOT_FOUND;
  ctx.body = { error: "Not found" };
  return true;
};

/** What the picker lists: each of the 43 yards. */
export const wastelandEditorStatus = () => ({
  error: 0,
  enabled: true,
  yards: WASTELAND_SLOTS.map((slot) => {
    const n = slot.index + 1;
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

const YardQuerySchema = z.object({ n: z.coerce.number().int().min(1).max(WASTELAND_YARD_COUNT) });

/**
 * Wasteland yard `n` for the editor, shaped like the owner's build-mode
 * `/base/load` answer (a main yard, `frostmaw: true` so it is drawn with
 * Frostmaw's art), on the largest plot. The player's rows are never read.
 */
export const wastelandEditorYard = (n: number, userid: number) => {
  const slot = WASTELAND_SLOTS[n - 1];
  if (!slot) return null;
  const save = wastelandLayoutFor(slot.layoutId) as Record<string, unknown>;
  const saved = wastelandYard(n);
  const now = getCurrentDateTime();
  return {
    error: 0,
    n,
    name: slotName(slot),
    toughness: slot.toughness,
    // The frost towers this yard may hold (`wastelandArms.ts`): the build menu offers only these.
    frostTowers: frostTowersOf(slot),
    saved: saved !== undefined,
    label: saved?.label ?? "",
    yard: {
      ...save,
      // As the yard is fought: its arm's frost tower only (`wastelandYardOf`).
      buildingdata: armYard((save.buildingdata ?? {}) as Record<string, { t?: unknown; l?: unknown }>, slot) as Record<string, unknown>,
      baseid: "0",
      type: "main",
      frostmaw: true,
      userid,
      level: 1,
      name: `Wasteland yard ${n}: ${slotName(slot)}`,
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
    buildingdata[key] = {
      X: Number(kept.X),
      Y: Number(kept.Y),
      t: Number(kept.t),
      ...(Number(kept.l) > 1 && { l: Number(kept.l) }),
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
  const answer = parsed.success ? wastelandEditorYard(parsed.data.n, ctx.authUser.userid) : null;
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
