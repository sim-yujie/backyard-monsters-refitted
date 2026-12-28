import { BaseType } from "../../../enums/Base.js";
import { MapRoomCell, MapRoomVersion } from "../../../enums/MapRoom.js";
import type { JsonObject } from "../../../types/JsonObject.js";
import type { BuildingDataMap, BuildingHealthData } from "../../../types/BuildingData.js";
import { isTrap, isWall } from "../../../game-rules/combat/damagePercent.js";
import { toCombatYard, type BuildingHealthMap } from "../../../game-rules/combat/types.js";
import { RESOURCE_KEYS } from "../../base/updateResources.js";
import type { MovePayment } from "../../../game-rules/maproom/movePrice.js";

/**
 * The rules for moving a main yard onto one of the player's own Map Room 2
 * outposts (`POST /base/migrate`, `type=outpost`, issue #181).
 *
 * Flash decides all of this in the client and posts only the outcome: the
 * relocate button exists only on the player's own outposts (`PopupInfoMine.as:163-168`
 * shows `bRelocate` for `_base == 3`, and PopupInfoMine only ever opens on a
 * cell that is `_mine`, `MapRoomCell.as:1006-1012`). The server used to trust
 * the posted `baseid` and price outright, so these rules are the server's copy
 * of those client checks. The price is the popup's own, in resources or Shiny
 * (`game-rules/maproom/movePrice.ts`, shared with the web client). They are pure so they can be tested without a
 * database; `migrateBase.ts` loads the rows and applies the answer.
 */

/**
 * Seconds before a player may move their main yard again. The server's own
 * figure: Flash only reports what the server answers
 * (`PopupRelocateMe.as:121-122`, `movebase_warning`).
 */
export const RELOCATE_COOLDOWN = 24 * 60 * 60;

/**
 * When the player's one free move onto their own outpost ends (patch 13.1,
 * `Save.freemoveuntil`), or null when they have none: never given, used, or
 * run out. It costs nothing and does not wait for {@link RELOCATE_COOLDOWN},
 * but starts a new one.
 *
 * @param until - The main yard's `freemoveuntil`.
 * @param now - Unix seconds.
 */
export const freeMoveEnds = (until: number | null | undefined, now: number): number | null =>
  until && until > now ? until : null;

/** Why a relocation was refused. */
export type RelocateRefusal =
  | "notMapRoom2"
  | "inAlliance"
  | "hasOutposts"
  | "yardStanding"
  | "noHomeCell"
  | "notFound"
  | "wrongWorld"
  | "notAnOutpost"
  | "notYours"
  | "underAttack"
  | "takeoverOpen"
  | "shinyLocked"
  | "notEnoughShiny"
  | "notEnoughResources";

/** The target cell and its save, as far as the rules need them. */
export interface RelocateTarget {
  cell: {
    uid: number;
    base_type: number;
    map_version: number;
    /** The uuid of the world the cell is in. */
    worldid: string;
  } | null;
  save: {
    baseid: string;
    userid: number;
    saveuserid: number;
    type: string;
  } | null;
}

export interface RelocateTargetInput extends RelocateTarget {
  /** The caller's userid. */
  userid: number;
  /** The world the caller's main yard is in. */
  worldid: string | null | undefined;
  /** The caller's `Save.outposts`, `[x, y, baseid]` each. */
  outposts: readonly (readonly [number, number, string])[];
  /** Whether an attack on the target outpost is running right now. */
  underAttack: boolean;
  /**
   * Whether the player who destroyed the outpost still holds their 10-minute
   * chance to take it over (`takeoverGrant.ts`).
   */
  takeoverOpen?: boolean;
}

/**
 * Whether the named cell may be the new home: one of the caller's own Map
 * Room 2 outposts, in the caller's world, with nobody attacking it.
 *
 * The attack check is the server's, not Flash's: the popup does not look, but
 * a relocation deletes the outpost's save row, and an attack running on it
 * would then have nowhere to land.
 *
 * Nor while the player who destroyed the outpost still has their 10-minute
 * chance to take it over (owner, 15 Dec 2026, desk card pvp-war1): moving
 * the main yard onto it would delete the outpost from under that chance, a
 * dodge the takeover rule was never meant to allow.
 *
 * @param {RelocateTargetInput} input - The caller and the target.
 * @returns {RelocateRefusal | null} Why not, or null when it may be.
 */
export const relocateTargetRefusal = ({
  userid,
  worldid,
  outposts,
  cell,
  save,
  underAttack,
  takeoverOpen = false,
}: RelocateTargetInput): RelocateRefusal | null => {
  if (!cell || !save) return "notFound";

  if (!worldid || cell.worldid !== worldid) return "wrongWorld";

  if (
    cell.map_version !== MapRoomVersion.V2 ||
    cell.base_type !== MapRoomCell.OUTPOST ||
    save.type !== BaseType.OUTPOST
  )
    return "notAnOutpost";

  const listed = outposts.some(([, , id]) => String(id) === String(save.baseid));

  if (cell.uid !== userid || save.userid !== userid || save.saveuserid !== userid || !listed)
    return "notYours";

  if (underAttack) return "underAttack";

  if (takeoverOpen) return "takeoverOpen";

  return null;
};

/** What the payer's main save holds, as far as paying for a move goes. */
export interface MovePurse {
  credits: number;
  resources?: JsonObject | null | undefined;
}

/** A move paid for: the purse after the charge, to write back. */
export type MoveCharge =
  | { ok: true; credits: number; resources: JsonObject }
  | { ok: false; reason: "notEnoughShiny" | "notEnoughResources" };

/**
 * Charges a move: `amount` Shiny, or `amount` of each of the four resources,
 * or nothing at all when the purse is short. The amount is the server's own
 * (`game-rules/maproom/movePrice.ts`), never the client's.
 *
 * @returns The purse after paying, or why it cannot pay.
 */
export const chargeMove = (purse: MovePurse, payment: MovePayment, amount: number): MoveCharge => {
  const resources: JsonObject = { ...(purse.resources ?? {}) };

  if (payment === "shiny")
    return purse.credits >= amount
      ? { ok: true, credits: purse.credits - amount, resources }
      : { ok: false, reason: "notEnoughShiny" };

  if (RESOURCE_KEYS.some((key) => !(Number(resources[key] ?? 0) >= amount)))
    return { ok: false, reason: "notEnoughResources" };

  for (const key of RESOURCE_KEYS) resources[key] = Number(resources[key]) - amount;

  return { ok: true, credits: purse.credits, resources };
};

/**
 * Whether a move costs more now than the player was shown: then it is refused
 * with the new price, and nothing is charged. A price that fell is simply
 * charged: a page from Beta 13 to patch 13.7, still open, shows a higher one.
 *
 * @param price - The server's price now, in the way they chose to pay.
 * @param shown - What the request says the player was shown. A page from
 *   before Beta 13 says nothing: it showed these same flat prices.
 */
export const costsMoreThanShown = (price: number, shown: number | undefined): boolean =>
  shown !== undefined && price > shown;

/* ── type=random: the "empire overrun" move ─────────────────────────────── */

/**
 * The main yard must be below this share of its health for the free random
 * move (`BASE.as:2340-2341`, `hp < hpMax * 0.1`).
 */
export const RANDOM_RELOCATE_HEALTH_SHARE = 0.1;

/**
 * The main yard's health and its full health, summed the way Flash sums them
 * for the lost-main-base popup: every building but traps and walls
 * (`BASE.as:2333-2338`). Health is read the way the combat rules read it
 * (`toCombatYard`): the health map first, then the building's `hp`, else full.
 *
 * @param save - The main yard's two building maps.
 * @returns `{ hp, max }`.
 */
export const mainYardHealth = (save: {
  buildingdata?: BuildingDataMap | null;
  buildinghealthdata?: BuildingHealthData | null;
}): { hp: number; max: number } => {
  const yard = toCombatYard({
    buildingdata: save.buildingdata as Parameters<typeof toCombatYard>[0]["buildingdata"],
    buildinghealthdata: save.buildinghealthdata as BuildingHealthMap | null | undefined,
  });

  let hp = 0;
  let max = 0;

  for (const building of yard.buildings) {
    if (isTrap(building.type) || isWall(building.type)) continue;
    hp += building.hp;
    max += building.maxHp;
  }

  return { hp, max };
};

export interface RandomRelocateInput {
  /** The caller's main save's `mapversion`: the move is Map Room 2's alone. */
  mapVersion: number | null | undefined;
  /** The caller's `alliance_id`. */
  allianceId: number | null | undefined;
  /** How many outposts the caller holds. */
  outpostCount: number;
  /** {@link mainYardHealth} of the caller's main yard, caught up to now. */
  health: { hp: number; max: number };
  /** Whether an attack on the main yard is running right now. */
  underAttack: boolean;
}

/**
 * Whether the caller may take the free random move (`type=random`), which
 * Flash offers only through PopupLostMainBase, on this gate
 * (`BASE.as:2340-2341`): no alliance, no outposts (the server keeps no
 * `empiredestroyed` override), and the main yard below 10% of its health. The
 * server also refuses while an attack on the main yard is running: leaving
 * the world deletes the rows that attack would save to, and to anyone not on
 * Map Room 2: the move leaves one Map Room 2 world for another, and would
 * otherwise drop a Map Room 1 or 3 player into Map Room 2.
 *
 * @param {RandomRelocateInput} input - The caller and their main yard.
 * @returns {RelocateRefusal | null} Why not, or null when they may.
 */
export const randomRelocateRefusal = ({
  mapVersion,
  allianceId,
  outpostCount,
  health,
  underAttack,
}: RandomRelocateInput): RelocateRefusal | null => {
  if (mapVersion !== MapRoomVersion.V2) return "notMapRoom2";

  if (allianceId) return "inAlliance";

  if (outpostCount > 0) return "hasOutposts";

  if (!(health.hp < health.max * RANDOM_RELOCATE_HEALTH_SHARE)) return "yardStanding";

  if (underAttack) return "underAttack";

  return null;
};
