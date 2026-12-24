import { MIN_HOURS_BETWEEN_TRIBE_RAIDS } from "../../config/RaidConfig.js";
import type { Save } from "../../database/models/save.model.js";
import { BaseType } from "../../enums/Base.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import { PROTECTION_ITEMS } from "../../game-data/store/storeItems.js";
import type { JsonObject } from "../../types/JsonObject.js";
import type { BuildingDataMap, BuildingHealthData } from "../../types/BuildingData.js";
import { playerLevelOf } from "../base/calculateBaseLevel.js";
import { isAttackActive } from "../base/isAttackActive.js";
import { ATTACK_ONLINE_SECONDS, isOnline, readPresenceMarks, type PresenceMarks } from "../user/online.js";
import { guideHolds } from "../onboarding/state.js";
import { damagedBuildings } from "../yard/repair.js";
import { readFightLock, type RaidFightLock } from "./raidLock.js";
import { RAID_PREFERENCES, type RaidPreference } from "./raidPreferences.js";
import { clampThreat, startThreat, threatAfter, threatCounts } from "./raidThreat.js";
import { readOpenRaid, readRaidScreen, type RaidScreen } from "./raidStore.js";

/**
 * When a wild monster raid is due (#226 WP2, `docs/design/wild-raids.md`
 * §4.1 and §8.1).
 *
 * The schedule is the save's `aiattacks` column, Flash's `_history`
 * (`client/scripts/WMATTACK.as:135-202`). Flash ran raids on the client and
 * the server only stored what it sent; here the server owns it: `aiattacks`
 * is not in `Save.saveKeys`, so `/base/save` cannot write it, and a
 * Flash-era value is read through {@link readSchedule} and written back in
 * the new shape on the player's next yard load.
 *
 * Flash's names are kept. Its timing, which has no randomness:
 *
 * - every own-main-yard build load is a session (`WMATTACK.as:155`);
 * - with no raid in the last 4 days, or never one, the next is due 60
 *   seconds into the session (`:190-199`);
 * - otherwise it is due 2, 3 or 4 days after the last by the player's more /
 *   same / less choice, which also sizes the army and the hits each raider
 *   makes before it leaves (`:978-1008`; {@link RAID_PREFERENCES}).
 *
 * The owner's answers of 2026-10-05 add: no raid while anything in the yard
 * is damaged or repairing (Flash meant this and its check never worked,
 * `:271-287`), and protection does not stop one.
 */

/** Raids start at this player level (`WMATTACK.as:327`, `BASE._baseLevel >= 9`). */
export const RAID_MIN_LEVEL = 9;

/** Own-yard loads needed since the last raid (`WMATTACK.as:72`). */
export const SESSIONS_BETWEEN_RAIDS = 4;

/** A last raid longer ago than this, or none, makes the next due early (`WMATTACK.as:190`). */
export const LONG_GAP_SECONDS = 4 * 24 * 60 * 60;

/** ...this long after the session began (`WMATTACK.as:193`, `:197`). */
export const FIRST_RAID_DELAY_SECONDS = 60;

/** How many finished raids `recent` keeps, newest first. */
export const RECENT_RAIDS_KEPT = 10;

/**
 * No raid opens sooner than this after the last one opened, landed or not
 * (owner, 2026-10-19; the hours are set in `config/RaidConfig.ts`).
 */
export const RAID_MIN_GAP_SECONDS = MIN_HOURS_BETWEEN_TRIBE_RAIDS * 60 * 60;

export { RAID_PREFERENCES, type RaidPreference, type RaidPreferenceEffect } from "./raidPreferences.js";

/** One finished raid, as `recent` keeps it. */
export interface RaidRecord {
  readonly id: string;
  /** Unix seconds the fight started. */
  readonly at: number;
  readonly tribe: string;
  /** The yard's health at the end, 0 to 1, over the damage percentage's buildings (`raidFight.ts`). */
  readonly health: number;
  readonly stolen: Readonly<Record<string, number>>;
  /** Shiny paid for a good defence, 0 or 10; always 0 for the Trojan Horse. */
  readonly shiny: number;
  /**
   * Whether the health share reached {@link GOOD_DEFENCE_SHARE}
   * (`raidLanding.ts`), kept apart from `shiny` because the Trojan Horse
   * pays none even when well defended (`docs/design/trojan-horse.md` §6). A
   * record from before this field was added falls back to `shiny > 0`
   * (`landedResult`).
   */
  readonly defended?: boolean;
  /** The threat it was planned at (beta 10, `raidThreat.ts`); absent before. */
  readonly threat?: number;
  /**
   * The Christmas chain's step it played, 3-5 (beta 10), so a late finish
   * (`landedResult`) still hides Frostmaw after steps 3 and 4 (owner, 10 Dec 2026).
   */
  readonly chainStep?: number;
}

/** `aiattacks` as the server keeps it (design §8.1). */
export interface RaidSchedule {
  readonly v: 2;
  /** Unix seconds the last finished raid started; 0 when there never was one. */
  readonly lastattack: number;
  /** Unix seconds the next raid is due from; absent until a session sets it. */
  readonly nextAttack?: number;
  readonly sessionsSinceLastAttack: number;
  readonly attackPreference: RaidPreference;
  /** The last raid applied, so a second finish of it applies nothing. */
  readonly lastRaidId?: string;
  /**
   * The last raid a finish called off (presence lost), so a retry that finds
   * it still open in Redis never lands it (patch 7.5, sol's third review).
   */
  readonly lastCancelledId?: string;
  /**
   * Unix seconds the last raid's warning opened, kept whether it then landed
   * or was cancelled, for {@link RAID_MIN_GAP_SECONDS}.
   */
  readonly lastOpenedAt?: number;
  readonly recent: readonly RaidRecord[];
  /** The raid being fought, which locks the yard until it lands (`raidLock.ts`, WP3). */
  readonly fight?: RaidFightLock;
  /** Flash's Trojan Horse state, kept but never read (design §7, §9): the new flag below replaces it. */
  readonly s1?: unknown;
  /**
   * The Trojan Horse flag (`docs/design/trojan-horse.md` §7, issue #324).
   * Absent: not placed yet, so the next qualifying load may place one.
   * `placedAt` set: placed, never placed again. `doneAt` set too: sprung and
   * landed (WP3).
   */
  readonly trojan?: TrojanFlag;
  /**
   * The Christmas present (beta 13, `christmasGift.ts`). Absent: never had
   * one. Set: placed, never placed again; `doneAt` set too: unwrapped and
   * landed. Past `expiresAt` an unopened one is gone.
   */
  readonly gift?: GiftFlag;
  /**
   * The next wild raid's threat (beta 10, `raidThreat.ts`): one up for each
   * 90%+ defence, one down for each loss. Always set once read: a schedule
   * from before beta 10 starts at its 90%+ wild defences in `recent`.
   */
  readonly threat: number;
  /**
   * The player has met Frostmaw (beta 10, `frostRaid.ts`): the first frost
   * raid to land on them, win or lose. Their later frost raids warn openly
   * and land with no reveal. Absent: never met.
   */
  readonly frostmaw?: FrostmawFlag;
  /**
   * The test hook's flag (`frostRaid.ts` `frostForceAllowed`): the next raid
   * planned for this player is a frost raid, whatever the date and the 5%.
   * The raid that uses it clears it.
   */
  readonly frostForce?: true;
}

/** Frostmaw met, as `aiattacks.frostmaw` stores it: when, and the frost raid that showed him. */
export interface FrostmawFlag {
  readonly at: number;
  readonly raidId: string;
}

/** The Trojan Horse's once-per-account flag, as `aiattacks.trojan` stores it. */
export interface TrojanFlag {
  readonly placedAt: number;
  readonly doneAt?: number;
}

/** The Christmas present's once-per-account flag, as `aiattacks.gift` stores it. */
export interface GiftFlag {
  /** The sending tribe's key (`christmasGiftList.ts` `GIFT_SENDERS`). */
  readonly tribe: string;
  readonly placedAt: number;
  readonly expiresAt: number;
  readonly doneAt?: number;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A whole number from a number or numeric string (Flash wrote `nextAttack` with a fraction); else undefined. */
const whole = (value: unknown): number | undefined => {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? Math.floor(n) : undefined;
};

const readRecord = (value: unknown): RaidRecord | null => {
  if (!isObject(value) || typeof value.id !== "string") return null;
  const stolen: Record<string, number> = {};
  if (isObject(value.stolen)) {
    for (const [key, amount] of Object.entries(value.stolen)) {
      const n = whole(amount);
      if (n !== undefined) stolen[key] = n;
    }
  }
  const health = typeof value.health === "number" && Number.isFinite(value.health) ? value.health : 0;
  return {
    id: value.id,
    at: whole(value.at) ?? 0,
    tribe: typeof value.tribe === "string" ? value.tribe : "",
    health,
    stolen,
    shiny: whole(value.shiny) ?? 0,
    ...(typeof value.defended === "boolean" ? { defended: value.defended } : {}),
    ...(whole(value.threat) !== undefined ? { threat: clampThreat(whole(value.threat) as number) } : {}),
    ...(whole(value.chainStep) !== undefined ? { chainStep: whole(value.chainStep) as number } : {}),
  };
};

/** The Trojan Horse flag, from whatever is at `aiattacks.trojan`; undefined for anything else. */
const readTrojan = (value: unknown): TrojanFlag | undefined => {
  if (!isObject(value)) return undefined;
  const placedAt = whole(value.placedAt);
  if (placedAt === undefined) return undefined;
  const doneAt = whole(value.doneAt);
  return { placedAt, ...(doneAt !== undefined ? { doneAt } : {}) };
};

/** The present's flag, from whatever is at `aiattacks.gift`; undefined for anything else. */
const readGift = (value: unknown): GiftFlag | undefined => {
  if (!isObject(value) || typeof value.tribe !== "string") return undefined;
  const placedAt = whole(value.placedAt);
  const expiresAt = whole(value.expiresAt);
  if (placedAt === undefined || expiresAt === undefined) return undefined;
  const doneAt = whole(value.doneAt);
  return { tribe: value.tribe, placedAt, expiresAt, ...(doneAt !== undefined ? { doneAt } : {}) };
};

/** The Frostmaw flag, from whatever is at `aiattacks.frostmaw`; undefined for anything else. */
const readFrostmaw = (value: unknown): FrostmawFlag | undefined => {
  if (!isObject(value) || typeof value.raidId !== "string") return undefined;
  const at = whole(value.at);
  return at === undefined ? undefined : { at, raidId: value.raidId };
};

/**
 * Reads `aiattacks` as it is stored, in any shape: null, `{}`, a Flash-era
 * `_history` (numbers or numeric strings, Flash's `queued` raid, its debug
 * values) or this module's own. Never throws. Flash's `queued` is dropped
 * (an open raid lives in Redis, `raidStore.ts`); `s1` is kept as it was.
 */
export const readSchedule = (raw: unknown): RaidSchedule => {
  const stored = isObject(raw) ? raw : {};
  const preference = whole(stored.attackPreference) ?? 0;
  const nextAttack = whole(stored.nextAttack);
  const fight = readFightLock(stored.fight);
  const recent = Array.isArray(stored.recent)
    ? stored.recent.flatMap((entry) => readRecord(entry) ?? []).slice(0, RECENT_RAIDS_KEPT)
    : [];
  const trojan = readTrojan(stored.trojan);
  const gift = readGift(stored.gift);
  const lastOpenedAt = whole(stored.lastOpenedAt);
  const threat = whole(stored.threat);
  const frostmaw = readFrostmaw(stored.frostmaw);
  return {
    v: 2,
    lastattack: Math.max(0, whole(stored.lastattack) ?? 0),
    ...(nextAttack !== undefined && nextAttack > 0 ? { nextAttack } : {}),
    sessionsSinceLastAttack: Math.max(0, whole(stored.sessionsSinceLastAttack) ?? 0),
    attackPreference: Math.sign(preference) as RaidPreference,
    ...(typeof stored.lastRaidId === "string" ? { lastRaidId: stored.lastRaidId } : {}),
    ...(typeof stored.lastCancelledId === "string" ? { lastCancelledId: stored.lastCancelledId } : {}),
    ...(lastOpenedAt !== undefined && lastOpenedAt > 0 ? { lastOpenedAt } : {}),
    recent,
    ...(fight ? { fight } : {}),
    ...("s1" in stored ? { s1: stored.s1 } : {}),
    ...(trojan ? { trojan } : {}),
    ...(gift ? { gift } : {}),
    // Beta 10's launch: a schedule with no threat starts at its good defences.
    threat: threat !== undefined ? clampThreat(threat) : startThreat(recent),
    ...(frostmaw ? { frostmaw } : {}),
    ...(stored.frostForce === true ? { frostForce: true as const } : {}),
  };
};

/** The schedule as the column stores it. */
export const scheduleColumn = (schedule: RaidSchedule): JsonObject => structuredClone(schedule) as unknown as JsonObject;

/**
 * One own-main-yard build load (`WMATTACK.Setup`, `:143-202`): one more
 * session, and the next raid's time when the last is over 4 days old (60
 * seconds from now, renewed on every load, as Flash did) or when none is set
 * yet (the wait the player's preference gives). A load cancels any fight
 * (`cancelRaidOnYardLoad`), so the yard's fight lock goes too, except the
 * lock of `keepFight`: a fight the load could not land, left open for its
 * finish (patch 7.5), which must find the yard as the fight left it.
 */
export const startSession = (schedule: RaidSchedule, now: number, keepFight?: string): RaidSchedule => {
  const unlocked = keepFight !== undefined && schedule.fight?.id === keepFight ? schedule : withoutFightLock(schedule);
  const sessions = { ...unlocked, sessionsSinceLastAttack: schedule.sessionsSinceLastAttack + 1 };
  if (now - schedule.lastattack > LONG_GAP_SECONDS) return { ...sessions, nextAttack: now + FIRST_RAID_DELAY_SECONDS };
  if (schedule.nextAttack === undefined) {
    return { ...sessions, nextAttack: schedule.lastattack + RAID_PREFERENCES[schedule.attackPreference].waitSeconds };
  }
  return sessions;
};

/**
 * The player's more / same / less choice (`WMATTACK.as:978-1008`): the next
 * raid moves to that wait after the last one. With no raid yet the time is
 * left to the 4-day rule.
 */
export const setRaidFrequency = (schedule: RaidSchedule, preference: RaidPreference): RaidSchedule => {
  const next = { ...schedule, attackPreference: preference };
  if (schedule.lastattack <= 0) return next;
  return { ...next, nextAttack: schedule.lastattack + RAID_PREFERENCES[preference].waitSeconds };
};

/** A preference from a request: "more" / "same" / "less" or 1 / 0 / -1; null for anything else. */
export const parseRaidPreference = (value: unknown): RaidPreference | null => {
  switch (value) {
    case "more":
    case 1:
      return 1;
    case "same":
    case 0:
      return 0;
    case "less":
    case -1:
      return -1;
    default:
      return null;
  }
};

/** Whether this raid was already applied (design §8.2: finish applies once). */
export const raidAlreadyApplied = (schedule: RaidSchedule, raidId: string): boolean =>
  schedule.lastRaidId === raidId;

/**
 * A finished raid (design §6.3, Flash's `ResetWait`, `WMATTACK.as:964-972`):
 * the wait starts again from the fight's start, sessions back to 0, the next
 * raid after the preference's wait (D2 applies the choice every time), and
 * the raid kept in `recent`. A cancelled raid never comes here, so it stays
 * due and comes back on the player's next yard visit (owner, Q1), but not
 * before {@link RAID_MIN_GAP_SECONDS} after it opened ({@link withRaidOpened}).
 * The threat (beta 10) moves one step by the defence; a cancel leaves it.
 */
export const recordRaidFinished = (schedule: RaidSchedule, record: RaidRecord): RaidSchedule => ({
  ...withoutFightLock(schedule),
  lastattack: record.at,
  nextAttack: record.at + RAID_PREFERENCES[schedule.attackPreference].waitSeconds,
  sessionsSinceLastAttack: 0,
  lastRaidId: record.id,
  recent: [record, ...schedule.recent].slice(0, RECENT_RAIDS_KEPT),
  // Beta 10: a good defence raises the next raid's threat, a poor one lowers
  // it; a frost raid leaves it (`THREAT_FREE_TRIBES`).
  threat: threatCounts(record.tribe)
    ? threatAfter(schedule.threat, record.defended ?? record.shiny > 0)
    : schedule.threat,
});

/** `aiattacks.recent`'s tribe for a landed Trojan Horse fight (`docs/design/trojan-horse.md` §6, §7). */
export const TROJAN_TRIBE = "wild";

/** The same for a landed Christmas present (beta 13): never a tribe's name, whoever sent it. */
export const GIFT_TRIBE = "gift";

/** Whether a landed fight was sprung from a prop on the yard: no prize, no goal credit, no threat. */
export const isTrapTribe = (tribe: string): boolean => tribe === TROJAN_TRIBE || tribe === GIFT_TRIBE;

/**
 * A landed Trojan Horse fight (design §6, Flash's `WMATTACK.as:964-972`):
 * unlike {@link recordRaidFinished}, `lastattack` is untouched and any
 * planned `nextAttack` is dropped rather than retimed — only the session
 * count resets, as if no raid had happened at all — and the once-per-account
 * flag is marked done. A cancelled spring never comes here, so the horse
 * stays and can be sprung again (owner, §5).
 */
export const recordTrojanFinished = (schedule: RaidSchedule, record: RaidRecord, now: number): RaidSchedule => ({
  ...recordTrapFinished(schedule, record),
  ...(schedule.trojan ? { trojan: { ...schedule.trojan, doneAt: now } } : {}),
});

/** A landed Christmas present (beta 13): the schedule as the horse leaves it, and its own flag marked done. */
export const recordGiftFinished = (schedule: RaidSchedule, record: RaidRecord, now: number): RaidSchedule => ({
  ...recordTrapFinished(schedule, record),
  ...(schedule.gift ? { gift: { ...schedule.gift, doneAt: now } } : {}),
});

const recordTrapFinished = (schedule: RaidSchedule, record: RaidRecord): RaidSchedule => {
  const { nextAttack: _nextAttack, ...withoutNext } = withoutFightLock(schedule);
  return {
    ...withoutNext,
    sessionsSinceLastAttack: 0,
    lastRaidId: record.id,
    recent: [record, ...schedule.recent].slice(0, RECENT_RAIDS_KEPT),
  };
};

/**
 * A landed Moloch emergence raid (`docs/design/inferno.md` §2.3): kept in
 * `recent` and marked landed, and nothing else. Flash's emergence attack ran
 * with `_isAI` false, so `ResetWait` never touched the wild raids' wait or
 * sessions (`WMATTACK.as:820-822`).
 */
export const recordEmergenceFinished = (schedule: RaidSchedule, record: RaidRecord): RaidSchedule => ({
  ...withoutFightLock(schedule),
  lastRaidId: record.id,
  recent: [record, ...schedule.recent].slice(0, RECENT_RAIDS_KEPT),
});

/** A raid's warning opened now: the minimum gap to the next one starts here. */
export const withRaidOpened = (schedule: RaidSchedule, now: number): RaidSchedule => ({ ...schedule, lastOpenedAt: now });

/**
 * Unix seconds before which no raid opens: {@link RAID_MIN_GAP_SECONDS} after
 * the last raid opened, or after the last landed one started for a schedule
 * from before `lastOpenedAt` was kept.
 */
export const raidGapEndsAt = (schedule: RaidSchedule): number =>
  Math.max(schedule.lastOpenedAt ?? 0, schedule.lastattack) + RAID_MIN_GAP_SECONDS;

/** The yard locked for a raid's fight (`raidLock.ts`). */
export const withFightLock = (schedule: RaidSchedule, fight: RaidFightLock): RaidSchedule => ({ ...schedule, fight });

/** The yard's fight lock lifted. */
export const withoutFightLock = (schedule: RaidSchedule): RaidSchedule => {
  const { fight: _fight, ...rest } = schedule;
  return rest;
};

/** Why no raid is due; the gates in the order they are checked. */
export type RaidNotDue =
  | "notMainYard"
  | "mapRoom"
  | "level"
  | "guide"
  | "sessions"
  | "notYet"
  | "tooSoon"
  | "protected"
  | "damaged"
  | "underAttack"
  | "raidOpen"
  | "offline"
  | "screen";

/** The slice of a main save the due rule reads. */
export interface RaidDueSave {
  type?: string;
  mapversion?: number;
  points?: string | null;
  basevalue?: string | null;
  aiattacks?: unknown;
  /** Damage protection's end, unix seconds; with {@link storedata}, whether it was bought. */
  protected?: number | string | null;
  storedata?: unknown;
  buildingdata?: BuildingDataMap | null;
  buildinghealthdata?: BuildingHealthData | null;
  /** The guided start's record: no raid while it runs (`guideHolds`). */
  onboarding?: unknown;
}

/** Everything the due rule needs, read beforehand. */
export interface RaidDueFacts {
  readonly save: RaidDueSave;
  readonly now: number;
  readonly marks: PresenceMarks;
  /** The last presence ping's screen, or null when it said none (or expired). */
  readonly screen: RaidScreen | null;
  readonly underAttack: boolean;
  readonly raidOpen: boolean;
}

/**
 * Map Rooms whose main yards are raided (design §4.1: Map Room 1 or 2). The
 * Trojan Horse appears on the same yards (`docs/design/trojan-horse.md` §2,
 * `services/raids/trojanHorse.ts`).
 */
export const RAIDED_MAP_ROOMS: ReadonlySet<number> = new Set([MapRoomVersion.V1, MapRoomVersion.V2]);

/**
 * Whether the yard is under protection the player bought, Flash's
 * "sanctuary" (`STORE.as:2502-2505`): protected now, with a damage protection
 * item (`PRO1`..`PRO3`) on the books. A shop item whose time is up counts as
 * gone, as the yard load clears it (`clearExpiredStoreItems`). The free
 * protection after being attacked, or a new player's, is not bought, so it
 * does not hold a raid back (`WMATTACK.as:327`).
 */
export const boughtProtection = (save: Pick<RaidDueSave, "protected" | "storedata">, now: number): boolean => {
  if (!(Number(save.protected ?? 0) > now)) return false;
  const storedata = (save.storedata ?? {}) as Record<string, { e?: unknown } | null | undefined>;
  return PROTECTION_ITEMS.some((item) => {
    const entry = storedata[item];
    if (!entry) return false;
    const ends = Number(entry.e ?? 0);
    return !ends || ends > now;
  });
};

/**
 * Any building damaged or repairing. The save should be caught up first: a
 * stored save can still show damage a repair has healed since, which only
 * holds the raid back until the next catch-up.
 */
export const yardDamaged = (save: RaidDueSave): boolean =>
  damagedBuildings({ type: save.type, buildingdata: save.buildingdata, buildinghealthdata: save.buildinghealthdata })
    .length > 0 || Object.values(save.buildingdata ?? {}).some((building) => Boolean(building?.rE));

/**
 * The due rule (design §4.1, with the owner's answers to §10): null when a
 * raid is due now, else the first gate that holds it back.
 *
 * 1. The player's main yard, on Map Room 1 or 2 (outposts and Inferno never).
 * 2. Player level 9 or more.
 * 3. At least 4 sessions since the last raid.
 * 4. Its time has come: `nextAttack`, or with none set yet the last raid
 *    plus the preference's wait (never, with no raid and no session yet).
 *    And at least {@link RAID_MIN_GAP_SECONDS} since the last raid opened,
 *    cancelled ones too (owner, 2026-10-19).
 * 5. No protection the player bought ({@link boughtProtection}): it pauses
 *    raids, as in Flash (owner, 2026-10-23, replacing Q6). Free protection
 *    does not.
 * 6. Nothing in the yard damaged or repairing (owner, Q5).
 * 7. Not under attack, and no raid already open.
 * 8. Online by #271's rule with the attack load's 60-second window, and no
 *    in-game check pending (#273).
 * 9. The last presence ping said "yard, Planner closed" (§7.3).
 */
export const raidDueCheck = (facts: RaidDueFacts): RaidNotDue | null => {
  const { save, now } = facts;
  if (save.type !== BaseType.MAIN) return "notMainYard";
  if (!RAIDED_MAP_ROOMS.has(Number(save.mapversion ?? MapRoomVersion.V1))) return "mapRoom";
  if (playerLevelOf(save) < RAID_MIN_LEVEL) return "level";
  // Bob's guided start comes first (owner, 11 Dec 2026): no raid until it is over.
  if (guideHolds(save)) return "guide";

  const schedule = readSchedule(save.aiattacks);
  if (schedule.sessionsSinceLastAttack < SESSIONS_BETWEEN_RAIDS) return "sessions";
  const dueAt =
    schedule.nextAttack ??
    (schedule.lastattack > 0 ? schedule.lastattack + RAID_PREFERENCES[schedule.attackPreference].waitSeconds : null);
  if (dueAt === null || now < dueAt) return "notYet";
  if (now < raidGapEndsAt(schedule)) return "tooSoon";
  if (boughtProtection(save, now)) return "protected";

  if (yardDamaged(save)) return "damaged";
  if (facts.underAttack) return "underAttack";
  if (facts.raidOpen) return "raidOpen";
  if (!isOnline(facts.marks, now, ATTACK_ONLINE_SECONDS)) return "offline";
  if (facts.screen?.where !== "yard" || facts.screen.planner) return "screen";
  return null;
};

/**
 * {@link raidDueCheck} for a player, reading their presence, last screen and
 * open raid from Redis.
 *
 * @param userid - The player.
 * @param save - Their main save, caught up.
 * @param now - Unix seconds.
 */
export const raidDueNow = async (userid: number, save: Save, now: number): Promise<RaidNotDue | null> => {
  const [marks, screen, open] = await Promise.all([
    readPresenceMarks(userid, now),
    readRaidScreen(userid),
    readOpenRaid(userid),
  ]);
  return raidDueCheck({ save, now, marks, screen, underAttack: isAttackActive(save), raidOpen: open !== null });
};

/**
 * Counts a session on the owner's build-mode load of their main yard
 * (design §8.1), on the row the load's catch-up has locked and will flush
 * (`catchUpLockedYard`), so the load takes the lock and writes once. The
 * schedule goes back in the server's shape (a Flash-era value is normalised
 * here). Any row that is not a main yard is left alone.
 *
 * @param locked - The row, under its lock, not yet flushed.
 * @param now - Unix seconds.
 * @param keepFight - A fight whose lock stays: see {@link startSession}.
 */
export const countRaidSession = (locked: Save, now: number, keepFight?: string): void => {
  if (locked.type !== BaseType.MAIN) return;
  locked.aiattacks = scheduleColumn(startSession(readSchedule(locked.aiattacks), now, keepFight));
};
