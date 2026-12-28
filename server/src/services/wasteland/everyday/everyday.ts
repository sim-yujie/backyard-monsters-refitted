import { REAL_DAY_SECONDS, frostDaySeconds } from "../../../config/FrostmawDevClock.js";
import { BaseType } from "../../../enums/Base.js";
import { EVERYDAY_RING_DAYS, EVERYDAY_RUN, EVERYDAY_TOWN_HALL } from "../../../game-data/events/everydayWasteland.js";
import { FROST_CHAIN_GAP_HOURS, FROST_CHAIN_STEPS } from "../../../game-data/events/frostRaids.js";
import { WASTELAND_LOOT_EACH, WASTELAND_LOOT_GOO } from "../../../game-data/events/wastelandNumbers.js";
import { wastelandSlotOf } from "../../../game-data/events/wastelandMap.js";
import type { FrostWindow } from "../../events/eventSchedule/scheduleGame.js";
import { townHallOf, tutorialOver, type CaveSave } from "../../inferno/emergence.js";
import type { FrostChainRecord } from "../../raids/frostChain.js";
import type { WastelandRecord, WastelandRefusal } from "../wasteland.js";

/**
 * The everyday Frozen Wasteland's rules (owner, 27 Dec 2026,
 * `docs/design/everyday-wasteland.md`): the Christmas event's map as a solo
 * goal, started by a finished Town Hall 7 as Moloch's emergence is by a Town
 * Hall 5. Pure.
 *
 * It plays by the event's own rules (`raids/frostChain.ts`, `../wasteland.ts`),
 * handed a "run" that never ends: {@link everydayChainWindow} for the five
 * steps, {@link everydayMapWindow} for the map, whose day 1 starts as the
 * player's own portal opens. While a real run is on, the event goes first and
 * none of this is asked.
 */

/** A player's row of `bym.everyday_wasteland`; times in unix seconds. */
export interface EverydayRecord {
  readonly step: number;
  readonly lastAt: number | null;
  readonly seenStep: number | null;
  /** The player's own portal opened: day 1 of the rings. */
  readonly openedAt: number | null;
  readonly cleared: WastelandRecord["cleared"];
  readonly yards: WastelandRecord["yards"];
  readonly throneClearedAt: number | null;
  readonly krampusClaimedAt: number | null;
  /** The snowstorm took the portal, for good. */
  readonly goneAt: number | null;
}

export const NO_EVERYDAY: EverydayRecord = {
  step: 0,
  lastAt: null,
  seenStep: null,
  openedAt: null,
  cleared: {},
  yards: {},
  throneClearedAt: null,
  krampusClaimedAt: null,
  goneAt: null,
};

/** What the player did in Frostmaw's event, any run. */
export interface EventPast {
  /** The last step done; 5 once a rift ever opened. */
  readonly step: number;
  readonly lastAt: number | null;
  readonly seenStep: number | null;
  /** The event's Ice Throne cleared, in any run. */
  readonly throneCleared: boolean;
}

export const NO_EVENT_PAST: EventPast = { step: 0, lastAt: null, seenStep: null, throneCleared: false };

export interface EverydayPlayer {
  readonly record: EverydayRecord;
  readonly past: EventPast;
}

/** Whether this yard has the everyday Wasteland's start: the main yard, the guided start over, a finished Town Hall 7. */
export const everydayReached = (save: CaveSave & { type?: string }, skipTutorial?: boolean): boolean =>
  save.type === BaseType.MAIN && tutorialOver(save, skipTutorial) && townHallOf(save) >= EVERYDAY_TOWN_HALL;

/**
 * Whether there is nothing (more) here for the player: the snow took the
 * portal, or they cleared the Ice Throne in the event. One who cleared it here
 * first still gets their Krampus and the storm.
 */
export const everydayOver = ({ record, past }: EverydayPlayer): boolean =>
  record.goneAt !== null || (past.throneCleared && record.throneClearedAt === null);

/** Whether steps done in the event stand for steps here: the chain carries on from the further of the two. */
export const eventStepsCount = ({ record, past }: EverydayPlayer): boolean => past.step > record.step;

/** The Throne fell and its Krampus is the player's: the next yard visit plays the storm that takes the portal. */
export const everydayLeaving = (record: EverydayRecord): boolean =>
  record.throneClearedAt !== null && record.krampusClaimedAt !== null && record.goneAt === null;

/** A window on the event's own numbers that never ends; no friend's help, and no frost raids after the chain. */
const windowFrom = (startsAt: number, daySeconds: number): FrostWindow => ({
  startsAt,
  endsAt: Number.MAX_SAFE_INTEGER,
  chance: 0,
  gapHours: FROST_CHAIN_GAP_HOURS,
  ringDays: EVERYDAY_RING_DAYS,
  lootEach: WASTELAND_LOOT_EACH,
  lootGoo: WASTELAND_LOOT_GOO,
  helperShiny: 0,
  helperMinDamage: 0,
  helpsPerDay: 0,
  ...(daySeconds !== REAL_DAY_SECONDS && { daySeconds }),
});

/** The five steps' window. */
export const everydayChainWindow = (daySeconds: number = frostDaySeconds()): FrostWindow => windowFrom(EVERYDAY_RUN, daySeconds);

/** The map's window: day 1 starts at `openedAt`. */
export const everydayMapWindow = (openedAt: number, daySeconds: number = frostDaySeconds()): FrostWindow =>
  windowFrom(openedAt, daySeconds);

/** The record's steps as the event's chain. */
export const everydayChain = (record: EverydayRecord): FrostChainRecord => ({
  runStart: EVERYDAY_RUN,
  step: record.step,
  lastAt: record.lastAt,
  riftOpenAt: record.openedAt,
  prizeAt: null,
  seenStep: record.seenStep,
});

/** The chain of a player whose portal is open, in the map's window: done. */
export const openedChain = (record: EverydayRecord): FrostChainRecord => ({
  ...everydayChain(record),
  runStart: record.openedAt,
  step: FROST_CHAIN_STEPS,
});

/** The record's map as the event's, in the map's window. */
export const everydayMap = (record: EverydayRecord): WastelandRecord => ({
  runStart: record.openedAt,
  cleared: record.cleared,
  yards: record.yards,
  throneClearedAt: record.throneClearedAt,
  krampusClaimedAt: record.krampusClaimedAt,
  call: null,
});

/**
 * Why `attackerId` may not even look at `baseid` of `ownerId`'s everyday map;
 * null: the event's rules decide the rest (`wastelandRefusal`,
 * `wastelandViewRefusal`). Solo first: another player's map is refused
 * whatever the two are to each other.
 */
export const everydayRefusal = (
  player: EverydayPlayer,
  ask: { readonly attackerId: number; readonly ownerId: number; readonly baseid: unknown }
): WastelandRefusal | null => {
  if (ask.attackerId !== ask.ownerId) return "solo";
  if (!wastelandSlotOf(ask.baseid)) return "notWasteland";
  if (everydayOver(player)) return "gone";
  return player.record.openedAt === null ? "riftClosed" : null;
};
