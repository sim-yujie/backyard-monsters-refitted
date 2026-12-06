import { mkdir, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type Router from "@koa/router";
import type { Context } from "koa";
import { z } from "zod";
import { tribeEditorEnabled } from "../../config/TribeEditorConfig.js";
import { WORLD_SIZE } from "../../config/MapRoom2Config.js";
import { Status } from "../../enums/StatusCodes.js";
import { UNDER_HALL_TYPE } from "../../game-data/buildingCosts.js";
import { getFlags } from "../../game-data/flags.js";
import { storeItems } from "../../game-data/store/storeItems.js";
import {
  DESIGNED_SLOT_FOLDER,
  DESIGNED_SLOT_MAX,
  DESIGNED_SLOT_NAME,
  DESIGNED_SLOTS,
  type DesignedSlot,
  type DesignedYard,
} from "../../game-data/tribes/inferno/designedYardTypes.js";
import { designedYard, designedYards, rememberDesignedYard } from "../../game-data/tribes/inferno/designedYards.js";
import { molochTribes } from "../../game-data/tribes/inferno/molochTribes.js";
import { apiVersion } from "../../middleware/apiVersioning.js";
import { verifyUserAuth } from "../../middleware/auth.js";
import { logRequest } from "../../middleware/logRequest.js";
import type { SaveData } from "../../types/EntityData.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import { INFERNO_PLOT_EXPANSION, withEditorPlot } from "../../services/maproom/v2/campPlot.js";
import { cleanBuilding } from "./tribeEditor.js";

/**
 * The tribe yard editor's Inferno mode (local servers only, the same switch
 * as the Map Room 2 mode, `TribeEditorConfig.ts`; owner, 5 Dec 2026).
 *
 *   GET  /api/:apiVersion/dev/tribe-editor/inferno/status        where a yard can start from, what is saved
 *   GET  /api/:apiVersion/dev/tribe-editor/inferno/yard?from=…   that yard, as an Inferno yard to edit
 *   POST /api/:apiVersion/dev/tribe-editor/inferno/save          "Save as Gauntlet yard N" / "Save as Moloch tier yard N"
 *
 * The owner designs the Gauntlet's pit floors and the new Moloch tiers here.
 * A yard starts blank, from a Descent or Moloch yard, or from one saved
 * earlier; a save writes `game-data/tribes/inferno/gauntlet/yard-NN.ts` (or
 * `moloch-tiers/`) and that folder's `index.ts`, for the lead to commit
 * (`designedYards.ts` reads them). Nothing in the game fights them yet.
 */

const PREFIX = "/api/:apiVersion/dev/tribe-editor/inferno";

/** The folder the two kinds' folders live in; `INFERNO_EDITOR_DATA_DIR` moves it (tests). */
export const infernoDataDir = (env: Record<string, string | undefined> = process.env): string =>
  env.INFERNO_EDITOR_DATA_DIR ?? fileURLToPath(new URL("../../game-data/tribes/inferno/", import.meta.url));

/** A deep copy, so an edit never reaches the shared yard objects. */
const copy = <T>(value: T): T => structuredClone(value);

const refuseUnlessOn = (ctx: Context): boolean => {
  if (tribeEditorEnabled()) return false;
  ctx.status = Status.NOT_FOUND;
  ctx.body = { error: "Not found" };
  return true;
};

/* ── Where a yard can start from ─────────────────────────────────────── */

/** One way to start a yard: `blank`, `descent:N`, `moloch:<baseid>`, `gauntlet:N` or `molochTier:N`. */
export interface InfernoSource {
  key: string;
  label: string;
}

const DESCENT_FIRST = 201;
const DESCENT_LAST = 213;

/** The Moloch tribe yards' layouts: 21 base ids, seven distinct yards (`#easy_base_type_1`, …). */
const MOLOCH_LAYOUTS: readonly { baseid: string; label: string }[] = (() => {
  const seen = new Set<string>();
  const out: { baseid: string; label: string }[] = [];
  for (const yard of molochTribes) {
    const id = Number(yard.baseid);
    const tag = typeof yard.tag === "string" ? yard.tag : "";
    if (id < 214 || !tag || seen.has(tag)) continue;
    seen.add(tag);
    // "#mid_base_type_2" reads "Moloch mid 2".
    const [band, , , number] = tag.replace(/^#/, "").split("_");
    out.push({ baseid: String(yard.baseid), label: `Moloch ${band} ${number ?? ""}`.trim() });
  }
  return out;
})();

const molochYardOf = (baseid: string): SaveData | undefined => molochTribes.find((yard) => yard.baseid === baseid);

/**
 * The blank yard: an Under Hall alone, on the Descent yards' frame (their
 * fields and loot), so a save from it is shaped like every other.
 */
export const blankInfernoYard = (): SaveData => {
  const frame = copy(molochYardOf(String(DESCENT_FIRST))!) as Record<string, unknown>;
  return {
    ...frame,
    buildingdata: { "0": { X: -80, Y: -80, t: UNDER_HALL_TYPE, id: 0 } },
    buildinghealthdata: {},
    monsters: {},
    academy: {},
    lockerdata: {},
  } as SaveData;
};

/** The starts the picker offers before the saved yards. */
export const infernoSources = (): InfernoSource[] => [
  { key: "blank", label: "Blank (Under Hall only)" },
  ...Array.from({ length: DESCENT_LAST - DESCENT_FIRST + 1 }, (_, index) => ({
    key: `descent:${index + 1}`,
    label: `Descent yard ${index + 1}`,
  })),
  ...MOLOCH_LAYOUTS.map(({ baseid, label }) => ({ key: `moloch:${baseid}`, label })),
];

const isSlot = (value: unknown): value is DesignedSlot =>
  typeof value === "string" && (DESIGNED_SLOTS as readonly string[]).includes(value);

/** The yard a start key names, or undefined for none. */
export const sourceYard = (key: string): SaveData | undefined => {
  if (key === "blank") return blankInfernoYard();
  const [kind, raw] = key.split(":");
  const number = Number(raw);
  if (!Number.isInteger(number)) return undefined;
  if (kind === "descent") {
    if (number < 1 || number > DESCENT_LAST - DESCENT_FIRST + 1) return undefined;
    return molochYardOf(String(DESCENT_FIRST + number - 1));
  }
  if (kind === "moloch") return MOLOCH_LAYOUTS.some((one) => one.baseid === raw) ? molochYardOf(raw!) : undefined;
  if (isSlot(kind)) return designedYard(kind, number)?.yard;
  return undefined;
};

/** What a start key is called: "Descent yard 1", "Gauntlet yard 3", … */
export const sourceLabel = (key: string): string => {
  const listed = infernoSources().find((one) => one.key === key);
  if (listed) return listed.label;
  const [kind, raw] = key.split(":");
  return isSlot(kind) ? `${DESIGNED_SLOT_NAME[kind]} ${raw}` : key;
};

/** The saved yards of a kind, for the picker. */
const savedList = (slot: DesignedSlot) =>
  Object.values(designedYards(slot))
    .sort((a, b) => a.n - b.n)
    .map(({ n, label, from, savedAt }) => ({ n, label, from, savedAt }));

/** What the picker lists. */
export const infernoEditorStatus = () => ({
  error: 0,
  enabled: true,
  sources: infernoSources(),
  slots: DESIGNED_SLOTS.map((slot) => ({
    id: slot,
    name: DESIGNED_SLOT_NAME[slot],
    max: DESIGNED_SLOT_MAX[slot],
    saved: savedList(slot),
  })),
});

/**
 * The yard for the editor, shaped like the own Inferno yard's load
 * (`type: "inferno"`), so the yard screen opens it with the Inferno's
 * buildings, look and purse. The player's rows are never read.
 */
export const infernoEditorYard = (key: string, userid: number) => {
  const source = sourceYard(key);
  if (!source) return null;
  const now = getCurrentDateTime();
  const save = copy(source) as Record<string, unknown>;
  const [kind, raw] = key.split(":");
  const slot = isSlot(kind) ? { slot: kind, n: Number(raw), label: designedYard(kind, Number(raw))?.label ?? "" } : null;
  return {
    error: 0,
    from: key,
    fromLabel: sourceLabel(key),
    slot,
    yard: {
      ...save,
      buildingdata: (save.buildingdata ?? {}) as Record<string, unknown>,
      // The largest Inferno plot (`campPlot.ts`).
      storedata: withEditorPlot(save.storedata, INFERNO_PLOT_EXPANSION),
      baseid: "0",
      type: "inferno",
      userid,
      level: 1,
      name: sourceLabel(key),
      buildinghealthdata: {},
      monsters: (save.monsters ?? {}) as Record<string, unknown>,
      academy: (save.academy ?? {}) as Record<string, unknown>,
      lockerdata: (save.lockerdata ?? {}) as Record<string, unknown>,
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

/* ── Saving ──────────────────────────────────────────────────────────── */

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

const SaveBodySchema = z
  .object({
    slot: z.string().refine(isSlot, "Pick Gauntlet yard or Moloch tier yard"),
    n: z.coerce.number().int().min(1),
    label: z.string().trim().max(40).default(""),
    from: z.string().refine((key) => sourceYard(key) !== undefined, "Unknown start yard"),
    overwrite: z.preprocess((value) => value === true || value === "true" || value === 1 || value === "1", z.boolean()),
    buildingdata: parsedJson(z.record(z.string(), BuildingSchema)),
    monsters: parsedJson(z.record(z.string(), z.coerce.number().int().min(0))).optional(),
    academy: parsedJson(z.record(z.string(), z.unknown())).optional(),
    lockerdata: parsedJson(z.record(z.string(), z.unknown())).optional(),
  })
  .refine((body) => body.n <= DESIGNED_SLOT_MAX[body.slot as DesignedSlot], {
    message: "That number is past the last slot",
    path: ["n"],
  });

export type InfernoSaveBody = z.infer<typeof SaveBodySchema>;

/** Parses a save request's body (exported for tests). */
export const parseInfernoSaveBody = (body: unknown) => SaveBodySchema.safeParse(body);

/** Monster counts above 0 only. */
const counted = (monsters: Record<string, number>): Record<string, number> =>
  Object.fromEntries(Object.entries(monsters).filter(([, count]) => count > 0));

/**
 * The yard a save writes: the yard it was started from (its fields and loot),
 * with the edited buildings, defenders, academy levels and locker over it.
 */
export const designedYardFrom = (body: InfernoSaveBody, savedAt: string = new Date().toISOString()): DesignedYard => {
  const slot = body.slot as DesignedSlot;
  const base = copy(sourceYard(body.from)!) as Record<string, unknown>;
  const buildingdata: Record<string, unknown> = {};
  for (const [key, building] of Object.entries(body.buildingdata)) {
    buildingdata[key] = cleanBuilding(building as Record<string, unknown>);
  }
  const yard = {
    ...base,
    baseid: "0",
    type: "iwm",
    name: "",
    buildingdata,
    // Designed on the largest Inferno plot, and fought on it (`campPlot.ts`).
    storedata: withEditorPlot(base.storedata, INFERNO_PLOT_EXPANSION),
    buildinghealthdata: {},
    monsters: counted(body.monsters ?? ((base.monsters ?? {}) as Record<string, number>)),
    academy: body.academy ?? base.academy ?? {},
    lockerdata: body.lockerdata ?? base.lockerdata ?? {},
  } as SaveData;
  return { slot, n: body.n, label: body.label, from: body.from, savedAt, yard };
};

const pad = (n: number): string => String(n).padStart(2, "0");

/** The file a saved yard lives in, relative to its kind's folder. */
export const designedFileName = (n: number): string => `yard-${pad(n)}.ts`;

/** The source of one saved yard's file. */
export const designedYardSource = (yard: DesignedYard): string => `import type { DesignedYard } from "../designedYardTypes.js";

/**
 * ${DESIGNED_SLOT_NAME[yard.slot]} ${yard.n}${yard.label ? `: ${yard.label.replace(/\*\//g, "* /")}` : ""}.
 * Saved by the Inferno yard editor (\`controllers/tribeEditor/infernoEditor.ts\`);
 * open it there to change it rather than editing this file by hand.
 */
export const designedYard: DesignedYard = ${JSON.stringify(yard, null, 2)};
`;

/** The source of a kind's `index.ts`, listing these yard numbers. */
export const designedIndexSource = (slot: DesignedSlot, numbers: number[]): string => {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const name = slot === "gauntlet" ? "gauntletYards" : "molochTierYards";
  const imports = sorted.map((n) => `import { designedYard as yard${pad(n)} } from "./yard-${pad(n)}.js";`).join("\n");
  const entries = sorted.map((n) => `  ${n}: yard${pad(n)},`).join("\n");
  return `import type { DesignedYard } from "../designedYardTypes.js";
${imports ? `${imports}\n` : ""}
/**
 * Every ${DESIGNED_SLOT_NAME[slot]} the Inferno yard editor saved, by number (written by
 * \`controllers/tribeEditor/infernoEditor.ts\`; read by \`../designedYards.ts\`).
 * One file per yard, \`yard-NN.ts\`, beside this one.
 */
export const ${name}: Readonly<Record<number, DesignedYard>> = {${entries ? `\n${entries}\n` : ""}};
`;
};

/** Writes the yard's file, then its folder's index (every `yard-NN.ts` there). Returns the yard's file. */
export const writeDesignedYard = async (yard: DesignedYard, root: string = infernoDataDir()): Promise<string> => {
  const dir = path.join(root, DESIGNED_SLOT_FOLDER[yard.slot]);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, designedFileName(yard.n));
  await writeFile(file, designedYardSource(yard), "utf8");
  const numbers = (await readdir(dir))
    .map((name) => /^yard-(\d+)\.ts$/.exec(name)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number);
  await writeFile(path.join(dir, "index.ts"), designedIndexSource(yard.slot, numbers), "utf8");
  return file;
};

/* ── The routes ──────────────────────────────────────────────────────── */

const status = async (ctx: Context) => {
  if (refuseUnlessOn(ctx)) return;
  ctx.status = Status.OK;
  ctx.body = infernoEditorStatus();
};

const yard = async (ctx: Context) => {
  if (refuseUnlessOn(ctx)) return;
  const answer = infernoEditorYard(String(ctx.query.from ?? ""), ctx.authUser.userid);
  if (!answer) {
    ctx.status = Status.BAD_REQUEST;
    ctx.body = { error: "Pick a yard to start from." };
    return;
  }
  ctx.status = Status.OK;
  ctx.body = answer;
};

/** "Save as Gauntlet yard N" / "Save as Moloch tier yard N" (exported for tests). */
export const saveInferno = async (ctx: Context, root?: string) => {
  if (refuseUnlessOn(ctx)) return;
  const parsed = parseInfernoSaveBody(ctx.request.body);
  if (!parsed.success) {
    ctx.status = Status.BAD_REQUEST;
    ctx.body = { error: `The yard could not be saved: ${parsed.error.issues[0]?.message ?? "bad request"}` };
    return;
  }
  const slot = parsed.data.slot as DesignedSlot;
  const { n } = parsed.data;
  const name = `${DESIGNED_SLOT_NAME[slot]} ${n}`;
  if (designedYard(slot, n) && !parsed.data.overwrite) {
    ctx.status = Status.CONFLICT;
    ctx.body = { error: `${name} is already saved. Confirm to overwrite it.`, reason: "exists" };
    return;
  }
  const saved = designedYardFrom(parsed.data);
  rememberDesignedYard(saved);
  const dir = path.join(root ?? infernoDataDir(), DESIGNED_SLOT_FOLDER[slot]);
  const file = path.join(dir, designedFileName(n));
  // The data file is part of the server's code, so a `bun --watch` server
  // restarts the moment it changes: answer first, then write (as the Map Room 2 save).
  ctx.res.once("finish", () => {
    writeDesignedYard(saved, root).then(
      (written) => logger.info(`Inferno yard editor: saved ${name} to ${written}`),
      (error: unknown) => logger.error(`Inferno yard editor: could not write ${file}: ${String(error)}`),
    );
  });
  ctx.status = Status.OK;
  ctx.body = {
    ...infernoEditorStatus(),
    slot,
    n,
    label: saved.label,
    file: path.relative(process.cwd(), file),
    buildings: Object.keys(parsed.data.buildingdata).length,
  };
};

/** Mounts the Inferno mode's routes (called by `registerTribeEditorRoutes`, only when the editor is on). */
export const registerInfernoEditorRoutes = (router: Router): void => {
  router.get(`${PREFIX}/status`, apiVersion, verifyUserAuth, logRequest, status);
  router.get(`${PREFIX}/yard`, apiVersion, verifyUserAuth, logRequest, yard);
  router.post(`${PREFIX}/save`, apiVersion, verifyUserAuth, logRequest, (ctx: Context) => saveInferno(ctx));
};
