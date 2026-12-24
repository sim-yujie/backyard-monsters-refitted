import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";
import type { User } from "../../database/models/user.model.js";
import { BaseType } from "../../enums/Base.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import { CHRISTMAS_GIFT_TYPE } from "../../game-data/buildingFootprints.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { DEFAULT_SENDER, GIFT_SECONDS, GIFT_SENDERS, readSenders, senderName } from "./christmasGiftList.js";
import { giftWaits, hasPresent, withoutPresent } from "./giftFlag.js";
import { RAIDED_MAP_ROOMS, readSchedule, scheduleColumn, type GiftFlag, type RaidSchedule } from "./raidSchedule.js";
import { lockMainYard, placeServerProp, type ServerProp, type TrojanHorseSave } from "./trojanHorse.js";

/**
 * The Christmas present on a listed player's main yard (beta 13, owner 24 Dec
 * 2026, `docs/design/christmas-present.md`): building 170, placed once on
 * their own load, as the Trojan Horse is, and gone when unwrapped or when the
 * list's week is over. The fight is `unwrapChristmasGift` (`trojanFight.ts`).
 *
 * Everything a yard needs to know is on its own row (`aiattacks.gift`), so
 * neither a player who is not listed nor a visitor costs a query.
 */

/**
 * Its spot: outside the biggest plot's east edge as the Yard Planner draws
 * the yard (x up to 890): a clear strip of ground between them, level with
 * the middle. Clear of the horse
 * (`-70, -800`) and the Frozen Rift (`-70, -1200`) in the north and of the
 * Inferno cave (`-1200, -150`) in the west.
 */
export const CHRISTMAS_GIFT_SPOT = { x: 1020, y: -70 } as const;

const PRESENT: ServerProp = { type: CHRISTMAS_GIFT_TYPE, spot: CHRISTMAS_GIFT_SPOT, along: "y" };

/**
 * On the owner's build-mode load, under its row lock (`catchUpOwnerYard`):
 * places a listed player's present the first time, and takes an unopened one
 * away once its week is over. On the yards the horse stands on
 * ({@link RAIDED_MAP_ROOMS}, Map Room 1 and 2).
 *
 * @param listed - What the list says of this player (`listedGift`), or null.
 * @returns Whether it was placed just now, for the load's one-time camera pan.
 */
export const settleChristmasGift = (
  locked: TrojanHorseSave,
  now: number,
  listed: { readonly tribe: string; readonly expiresAt: number } | null
): boolean => {
  if (locked.type !== BaseType.MAIN) return false;
  if (listed === null && !hasPresent(locked.buildingdata)) return false;

  const schedule = readSchedule(locked.aiattacks);
  if (schedule.gift) {
    if (!giftWaits(schedule.gift, now) && hasPresent(locked.buildingdata)) {
      locked.buildingdata = withoutPresent(locked.buildingdata as BuildingDataMap);
    }
    return false;
  }
  if (listed === null || !RAIDED_MAP_ROOMS.has(Number(locked.mapversion ?? MapRoomVersion.V1))) return false;
  place(locked, schedule, { tribe: listed.tribe, placedAt: now, expiresAt: listed.expiresAt });
  return true;
};

const place = (locked: TrojanHorseSave, schedule: RaidSchedule, gift: GiftFlag): { id: number; x: number; y: number } => {
  const { id, x, y, buildingdata } = placeServerProp(locked, PRESENT);
  locked.buildingdata = buildingdata;
  locked.aiattacks = scheduleColumn({ ...schedule, gift });
  return { id, x, y };
};

/** What the owner's yard shows: who sent the present waiting there, and until when. Null with none. */
export const giftView = (
  save: Pick<TrojanHorseSave, "aiattacks" | "buildingdata">,
  now: number
): { readonly from: string; readonly until: number } | null => {
  if (!hasPresent(save.buildingdata)) return null;
  const { gift } = readSchedule(save.aiattacks);
  return giftWaits(gift, now) ? { from: senderName(gift.tribe), until: gift.expiresAt } : null;
};

/**
 * DEV only, never mounted in production (`controllers/raid/raid.ts`'s
 * `raidDevGift`): a fresh present on the caller's yard now, whoever they are
 * and whether they had one before, for a week. From `tribe` when it names
 * one, else from the tribe they attacked most, as the list picks it.
 */
export const devPlaceChristmasGift = async (
  em: SqlEntityManager,
  user: User,
  now: number,
  tribe?: string
): Promise<{ id: number; x: number; y: number; from: string }> => {
  const sender =
    tribe !== undefined && tribe in GIFT_SENDERS
      ? tribe
      : ((await readSenders(em, [user.userid])).get(user.userid) ?? DEFAULT_SENDER);
  return em.transactional(async (tx) => {
    const locked = await lockMainYard(tx as unknown as EntityManager, user);
    locked.buildingdata = withoutPresent((locked.buildingdata ?? {}) as BuildingDataMap);
    const spot = place(locked, readSchedule(locked.aiattacks), {
      tribe: sender,
      placedAt: now,
      expiresAt: now + GIFT_SECONDS,
    });
    await tx.flush();
    return { ...spot, from: senderName(sender) };
  });
};
