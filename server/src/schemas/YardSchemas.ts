import z from "zod";
import { CHAMPION_STANCES, type ChampionStance } from "../game-rules/combat/index.js";
import { FIRED_TRAP_MAX } from "../types/BuildingData.js";
import { jsonField } from "./jsonField.js";
import { formBoolean } from "./formBoolean.js";

/**
 * Body schemas for the yard action routes, `POST /api/:apiVersion/bm/yard/*`
 * (`docs/design/yard-buildings.md` §2.1, §3.2).
 *
 * Bodies are form fields like the planner's, so every scalar arrives as a
 * string and numeric fields are `z.coerce`d; a JSON body reaches the schema in
 * the same flat shape (`middleware/jsonBody.ts`). Unknown keys are stripped,
 * not refused. A body that fails its schema answers `400` with `reason`
 * `badRequest` (`controllers/yard/yardAction.ts`).
 *
 * Each route adds its schema here.
 */

/**
 * A building id: a key in the caller's `buildingdata`. Only the shape is
 * checked here; whether the yard has that building is the route's rule.
 */
export const BuildingIdField = z.coerce.number().int().nonnegative();

/**
 * The yard a request acts on, on every yard route: absent (or `0`) for the
 * caller's main yard, else the `baseid` of one of their Map Room 2 outposts
 * (the id `/base/load` and `Save.outposts` use) or of their Inferno yard (the
 * main save's `baseid_inferno`). The wrapper reads it
 * beside the route's own schema (`controllers/yard/yardAction.ts`).
 */
export const YardTargetSchema = z.object({
  baseid: z
    .union([z.string().regex(/^\d+$/), z.number().int().nonnegative()])
    .optional()
    .transform((raw) => (raw === undefined || String(raw) === "0" ? undefined : String(raw))),
});

/**
 * `POST /bm/yard/state`: no fields, or `parts`, the start-up reads to answer
 * in the same call (`controllers/yard/state.ts`): `"goals"`, `"quests"`,
 * comma-separated. A name it does not know is ignored. `have`: see below.
 */
export const YardStateSchema = z.object({
  parts: z.string().max(64).optional(),
  /**
   * The stamps of the parts the client already holds, `goals:<stamp>,quests:<stamp>`:
   * a part whose view has not changed comes back as `{ same: true, stamp }`.
   */
  have: z.string().max(200).optional(),
});

/** `POST /bm/yard/upgrade`: the building to take one level up. */
/**
 * The Shiny top-up the player agreed to when the pool is short of a build,
 * upgrade or fortification (Flash's `BRTOPUP`, `services/yard/topUp.ts`).
 */
const TopUpField = z.coerce.number().int().nonnegative().optional();

export const YardUpgradeSchema = z.object({ id: BuildingIdField, topUp: TopUpField });

/** `POST /bm/yard/upgrade/cancel`: the building whose running upgrade to cancel. */
export const YardCancelUpgradeSchema = z.object({ id: BuildingIdField });

/** `POST /bm/yard/speedup`: a building and one of the four speed-up items. */
export const YardSpeedupSchema = z.object({
  id: BuildingIdField,
  item: z.enum(["SP1", "SP2", "SP3", "SP4"]),
});

/** `POST /bm/yard/upgrade/instant`: the building to raise one level. */
export const YardInstantUpgradeSchema = z.object({
  id: BuildingIdField,
});

/**
 * `POST /bm/yard/shop/buy`: a store item code. Only the code: the price is the
 * server's (`services/yard/shiny.ts`), and a `price` or `cost` field the client
 * adds is stripped with every other unknown key. Whether the code is for sale
 * is the route's allowlist (`controllers/yard/shopBuy.ts`).
 */
export const YardShopBuySchema = z.object({
  item: z.string().min(1).max(16),
  /**
   * A resource pack (`BR11`..`BR43I`, `services/yard/resourcePacks.ts`): the
   * Shiny the player agreed to. The server prices the pack itself; it refuses
   * `409 priceChanged` rather than charge more than this.
   */
  price: z.coerce.number().int().nonnegative().optional(),
});

/** `POST /bm/yard/locker/cancel` and `/locker/finish` take no fields: there is only one unlock. */
export const YardLockerSchema = z.object({});

/**
 * `POST /bm/yard/locker/start` and `/locker/instant`: a roster id such as `C5`.
 * Only the shape; whether it is obtainable is the route's rule.
 */
export const YardLockerMonsterSchema = z.object({
  monster: z.string().min(1).max(16),
});

/**
 * The `hatchery` field of the hatchery routes: a hatchery's building id, or
 * `hcc` for the Hatchery Control Centre's shared queue.
 */
export const HatcheryTargetField = z.union([z.literal("hcc"), BuildingIdField]);

/**
 * `POST /bm/yard/hatchery/add`: a target, a roster id such as `C5`, and how
 * many (1..400, five level-3 hatcheries' worth). Only the shape; whether the
 * monster is unlocked and the queue has room is the route's rule.
 */
/**
 * `remote`: the request comes from the main yard's HCC window running this
 * outpost (HCC level 3, beta 9); the server then checks the main yard's HCC is
 * at level 3 and the outpost has an HCC of its own (`hccRemote.ts`). Left out,
 * the request is the player's own, in that yard, as before.
 */
export const HccRemoteField = z
  .union([z.literal("1"), z.literal("true"), z.literal(true), z.literal("0"), z.literal("false"), z.literal(false)])
  .optional()
  .transform((raw) => raw === "1" || raw === "true" || raw === true);

export const YardHatcheryAddSchema = z.object({
  hatchery: HatcheryTargetField,
  monster: z.string().min(1).max(16),
  count: z.coerce.number().int().min(1).max(400),
  remote: HccRemoteField,
});

/** One stack on the wire: `[monster id, count]`. */
const PresetStackField = z.tuple([z.string().min(1).max(16), z.number().int().min(1).max(300)]);

/**
 * `POST /bm/yard/hatchery/remove`: a target, a slot (0 = the monster in
 * production, n ≥ 1 = the n-th queue stack) and how many of it, or `all`
 * (1 when absent). `stacks`, for a hold that ran on into the next stacks: a
 * JSON array of `[monster, count]` from `slot` on, in place of `count`.
 */
export const YardHatcheryRemoveSchema = z.object({
  hatchery: HatcheryTargetField,
  slot: z.coerce.number().int().min(0).max(16),
  count: z.union([z.literal("all"), z.coerce.number().int().min(1)]).default(1),
  stacks: jsonField("stacks must be a JSON array of [monster, count] pairs")
    .pipe(z.array(PresetStackField).min(1).max(16))
    .optional(),
  remote: HccRemoteField,
});

/** `POST /bm/yard/hatchery/clear`: a hatchery, or `hcc` for the shared queue (Clear all). */
export const YardHatcheryClearSchema = z.object({
  hatchery: HatcheryTargetField,
  remote: HccRemoteField,
});

/** `POST /bm/yard/hatchery/finish`: a hatchery, or `hcc` for everything the HCC feeds. */
export const YardHatcheryFinishSchema = z.object({
  hatchery: HatcheryTargetField,
  remote: HccRemoteField,
});

/**
 * `POST /bm/yard/hatchery/preset/save` (beta 9): the HCC preset in `slot`
 * (0-based) becomes `stacks`, a JSON array of `[monster, count]` in the order
 * they are sent; `[]` empties the slot. The list is the yard's: the main
 * yard's own, or the one every outpost shares (`hccPresets.ts`).
 */
export const YardHccPresetSaveSchema = z.object({
  slot: z.coerce.number().int().min(0).max(5),
  stacks: jsonField("stacks must be a JSON array of [monster, count] pairs").pipe(
    z.array(PresetStackField).max(30)
  ),
  remote: HccRemoteField,
});

/** `POST /bm/yard/hatchery/preset/send` (beta 9): adds the preset in `slot` to the end of the HCC's queue. */
export const YardHccPresetSendSchema = z.object({
  slot: z.coerce.number().int().min(0).max(5),
  remote: HccRemoteField,
});

/** `POST /bm/yard/hatchery/outposts` (beta 9): no fields; the main yard's outposts as its level 3 HCC runs them. */
export const YardHccOutpostsSchema = z.object({});

/**
 * `POST /bm/hcc/peek` (patch 10.1): `baseids`, the outposts to look at,
 * comma-separated (a JSON body's array arrives stringified, so a JSON array
 * is read too); at most `HCC_PEEK_MAX` (4), repeats dropped.
 */
export const HccPeekSchema = z.object({
  baseids: z
    .string()
    .transform((raw, ctx) => {
      const text = raw.trim();
      let items: unknown[];
      try {
        items = text.startsWith("[") ? (JSON.parse(text) as unknown[]) : text.split(",");
      } catch {
        items = [];
      }
      const ids = Array.isArray(items) ? [...new Set(items.map((item) => String(item).trim()))] : [];
      if (ids.length === 0 || ids.length > 4 || ids.some((id) => !/^\d{1,20}$/.test(id))) {
        ctx.addIssue({ code: "custom", message: "baseids: 1 to 4 outpost ids" });
        return z.NEVER;
      }
      return ids;
    }),
});

/**
 * `POST /bm/yard/bank`: `ids`, a JSON array of harvester building ids (a JSON
 * body's array arrives stringified, `middleware/jsonBody.ts`), or `all=1` for
 * every eligible harvester (the HUD's Collect all). Exactly one of the two.
 */
export const YardBankSchema = z
  .object({
    ids: jsonField("ids must be a JSON array of building ids")
      .pipe(z.array(z.number().int().nonnegative()).min(1).max(1000))
      .optional(),
    all: z.coerce.number().int().min(1).max(1).optional(),
  })
  .refine((body) => (body.ids === undefined) !== (body.all === undefined), {
    message: "Send either ids or all=1",
  });

/**
 * A yard position in yard units: a footprint's origin. Bounded well past the
 * largest plot (1780 x 1420, `services/yardplanner/layoutGeometry.ts`) so only
 * the shape is checked here; whether the building fits is the route's rule.
 */
const YardCoordinateField = z.coerce.number().int().min(-4000).max(4000);

/**
 * `POST /bm/yard/build` and `/build/instant`: a building type and where its
 * footprint starts. Whether the type may be built there is the route's rule
 * (`services/yard/build.ts`).
 */
export const YardBuildSchema = z.object({
  type: z.coerce.number().int().positive(),
  x: YardCoordinateField,
  y: YardCoordinateField,
  /** Build only (not instant build): see {@link TopUpField}. */
  topUp: TopUpField,
});

/**
 * The most cells one `build/walls` line may name: the biggest Town Hall's
 * Block allowance (400 at TH10, `game-data/buildingCosts.ts` type 17). The
 * owner's cap is the hall's limit alone (8 Nov 2026); this only bounds the
 * request, and the route still stops at the yard's own allowance.
 */
export const MAX_WALL_LINE_CELLS = 400;

/** One cell of a wall line: a Block's footprint origin, on the 5-unit snap grid. */
const WallCellField = z.tuple([YardCoordinateField, YardCoordinateField]);

/**
 * `POST /bm/yard/build/walls`: a wall type and the Blocks of a drawn line or
 * L, in the order they are built. `cells` is a JSON array of `[x, y]` pairs
 * (a JSON body's array arrives stringified, `middleware/jsonBody.ts`). Every
 * cell must sit on the 5-unit grid and none may repeat; whether each fits is
 * the route's rule (`services/yard/buildWalls.ts`).
 */
export const YardBuildWallsSchema = z.object({
  type: z.coerce.number().int().positive(),
  cells: jsonField("cells must be a JSON array of [x, y] pairs")
    .pipe(z.array(WallCellField).min(1).max(MAX_WALL_LINE_CELLS))
    .refine((cells) => cells.every(([x, y]) => x % 5 === 0 && y % 5 === 0), {
      message: "Every cell must be on the 5-unit grid",
    })
    .refine((cells) => new Set(cells.map(([x, y]) => `${x},${y}`)).size === cells.length, {
      message: "A cell is named twice",
    }),
});

/**
 * `POST /bm/yard/move`: one building and where its footprint now starts.
 * Whether it may go there is the route's rule (`services/yard/move.ts`).
 */
export const YardMoveSchema = z.object({
  id: BuildingIdField,
  x: YardCoordinateField,
  y: YardCoordinateField,
});

/**
 * `POST /bm/yard/traps/arm`: the used traps to arm, by building id, as a JSON
 * array. At most a yard's worth (`FIRED_TRAP_MAX`).
 */
export const YardArmTrapsSchema = z.object({
  ids: jsonField("ids must be a JSON array of building ids").pipe(
    z.array(z.number().int().positive()).min(1).max(FIRED_TRAP_MAX)
  ),
});

export type ArmTrapsBody = z.infer<typeof YardArmTrapsSchema>;

/** `POST /bm/yard/build/cancel`: the building under construction to cancel. */
export const YardCancelBuildSchema = z.object({ id: BuildingIdField });

/**
 * `POST /bm/yard/academy/train` and `/academy/instant`: a roster id such as
 * `C5`, and optionally the Monster Academy to use (its building id; absent
 * takes the first idle one high enough). Only the shape; the rest is the
 * route's rule.
 */
export const YardAcademyTrainSchema = z.object({
  monster: z.string().min(1).max(16),
  academy: BuildingIdField.optional(),
});

/** `POST /bm/yard/academy/cancel` and `/academy/finish`: the training monster. */
export const YardAcademyMonsterSchema = z.object({
  monster: z.string().min(1).max(16),
});

/**
 * `POST /bm/yard/repair`: `ids`, a JSON array of building ids, or `all=1` for
 * every damaged building (the post-attack banner's Repair all). Exactly one of
 * the two, read as the bank route reads them.
 */
export const YardRepairSchema = z
  .object({
    ids: jsonField("ids must be a JSON array of building ids")
      .pipe(z.array(z.number().int().nonnegative()).min(1).max(1000))
      .optional(),
    all: z.coerce.number().int().min(1).max(1).optional(),
  })
  .refine((body) => (body.ids === undefined) !== (body.all === undefined), {
    message: "Send either ids or all=1",
  });

/** `POST /bm/yard/repair/instant` takes no fields: it repairs everything damaged. */
export const YardRepairInstantSchema = z.object({});

/** `POST /bm/yard/recycle`: the building to recycle. */
export const YardRecycleSchema = z.object({ id: BuildingIdField });

/**
 * Monster counts as a JSON object, `{"C2": 20, "C5": 3}` (a JSON body's
 * object arrives stringified, `middleware/jsonBody.ts`): at least one id,
 * each a whole count of 1 or more. Which ids are allowed is the route's rule.
 */
const MonsterCountsField = jsonField("monsters must be a JSON object of counts").pipe(
    z
      .record(z.string().min(1).max(16), z.number().int().min(1).max(100_000))
      .refine((counts) => {
        const size = Object.keys(counts).length;
        return size >= 1 && size <= 40;
      }, "Send between 1 and 40 monster types")
  );

/** `POST /bm/yard/juice`: housed monsters to juice for goo (`services/yard/juice.ts`). */
export const YardJuiceSchema = z.object({ monsters: MonsterCountsField });

/**
 * `POST /bm/inferno/transfer`: Inferno monsters to bring up from the Compound
 * to the main yard's Housing (`services/inferno/transfer.ts`).
 */
export const InfernoTransferSchema = z.object({ monsters: MonsterCountsField });

/**
 * `POST /bm/yard/bunker/fill`: monsters to put in a Monster Bunker, from
 * housing (putty) or bought (Shiny) (`services/yard/bunker.ts`).
 */
export const YardBunkerFillSchema = z.object({
  bunker: BuildingIdField,
  monsters: MonsterCountsField,
  source: z.enum(["housing", "buy"]),
});

/**
 * `POST /bm/yard/bunker/remove`: take monsters out of a Monster Bunker for
 * good, juiced when a Juicer works; `count` a number or `all`.
 */
export const YardBunkerRemoveSchema = z.object({
  bunker: BuildingIdField,
  monster: z.string().min(1).max(16),
  count: z.union([z.literal("all"), z.coerce.number().int().min(1).max(100_000)]).default(1),
});

/** `POST /bm/yard/lab/start` and `/lab/instant`: the monster whose next Lab rank to research. */
export const YardLabMonsterSchema = z.object({
  monster: z.string().min(1).max(16),
});

/** `POST /bm/yard/lab/cancel` and `/lab/finish` take no fields: one Lab, one research. */
export const YardLabSchema = z.object({});
/**
 * An ownable champion's type: Gorgo 1 to Krallen 5, and 7, the player's own
 * Krampus (the Ice Throne's prize). Never 6, the raid's wild Krampus.
 */
const ChampionTypeField = z.coerce
  .number()
  .int()
  .min(1)
  .max(7)
  .refine((type) => type !== 6, "No player owns the raid's Krampus.");

/** `POST /bm/yard/champion/raise`: the champion type to hatch at the cage (only 1-3 are raisable, and Korath and Krampus once unlocked). */
export const YardChampionRaiseSchema = z.object({
  type: ChampionTypeField,
});

/** `POST /bm/yard/champion/feed`: feed the champion in the cage from housing or with Shiny. */
export const YardChampionFeedSchema = z.object({
  mode: z.enum(["monsters", "shiny"]),
});

/** `POST /bm/yard/champion/evolve`, `/heal` and `/juice` act on the champion in the cage. */
export const YardChampionSchema = z.object({});

/** `POST /bm/yard/champion/heal` and `/freeze`: `type` 5 names Krallen, any other the basic champion; none means the basic champion. */
export const YardChampionTypedSchema = z.object({ type: ChampionTypeField.optional() });

/** `POST /bm/yard/champion/crystal`: the champion type a Monster Madness crystal is spent on. */
export const YardChampionCrystalSchema = z.object({ type: ChampionTypeField });

/** `POST /bm/yard/champion/rename`: the new name, checked for length and language by the route. */
export const YardChampionRenameSchema = z.object({
  name: z.string().max(200),
});

/**
 * `POST /bm/yard/champion/stance`: the Mode a champion attacks in (issue #220),
 * remembered on its save entry as the army panel's next default.
 */
export const YardChampionStanceSchema = z.object({
  type: ChampionTypeField,
  stance: z.enum(CHAMPION_STANCES as [ChampionStance, ...ChampionStance[]]),
});

/** `POST /bm/yard/champion/forget`: wipe one Mode's habits (champion modes round 2). */
export const YardChampionForgetSchema = YardChampionStanceSchema;

/** `POST /bm/yard/champion/freeze` moves the champion in the cage into the Champion Chamber. */
export const YardChampionFreezeSchema = YardChampionTypedSchema;

/** `POST /bm/yard/champion/thaw`: the frozen champion type to bring back to the cage. */
export const YardChampionThawSchema = z.object({
  type: ChampionTypeField,
});

/** `POST /bm/yard/fortify`: the building to fortify one step (outposts). */
export const YardFortifySchema = z.object({ id: BuildingIdField, topUp: TopUpField });

/** `POST /bm/yard/fortify/cancel`: the building whose running fortification to cancel. */
export const YardCancelFortifySchema = z.object({ id: BuildingIdField });

/**
 * `POST /bm/yard/decor/place` and `/decor/buy`: a decoration out of storage
 * (#128) or bought for Shiny (owner 2026-11-04), and where.
 */
export const YardPlaceDecorationSchema = z.object({
  type: z.coerce.number().int().positive(),
  x: YardCoordinateField,
  y: YardCoordinateField,
});

/**
 * `POST /bm/yard/starterkit` (outposts WP9): the kit (1 Regular, 2 Mega, 3
 * Ultra), how it is paid for, and the Shiny top-up the player agreed to when
 * the pool is short (`services/yard/starterKit.ts`).
 */
export const YardStarterKitSchema = z.object({
  kit: z.coerce.number().int().min(1).max(3),
  pay: z.enum(["resources", "shiny"]),
  topUp: z.coerce.number().int().nonnegative().optional(),
  /** The picker showed the Regular kit as free ("New to Map Room 2"); refused rather than charged if it no longer is. */
  free: formBoolean,
});

/**
 * `POST /bm/yard/siege/{lab,factory}/{start,instant}`: the siege weapon
 * (`decoy`, `vacuum`, `jars`) and, to buy a shortfall of Inferno resources
 * with Shiny, the price the server named in its `409 shortfall`.
 */
export const YardSiegeWeaponSchema = z.object({
  weapon: z.string().min(1).max(16),
  topUp: z.coerce.number().int().nonnegative().optional(),
});

/** `POST /bm/yard/siege/{lab,factory}/{cancel,finish}` take no fields: one job per building. */
export const YardSiegeSchema = z.object({});
