import { dayOf, frostHours } from "../../config/FrostmawDevClock.js";
import { BaseType } from "../../enums/Base.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import { FROST_CHAIN_GAP_HOURS, FROST_CHAIN_LAST_DAYS, FROST_CHAIN_STEPS, FROST_KRAMPUS_STEP, FROST_MIN_LEVEL } from "../../game-data/events/frostRaids.js";
import { playerLevelOf } from "../base/calculateBaseLevel.js";
import type { FrostWindow } from "../events/eventSchedule/scheduleGame.js";
import { tutorialOver, type CaveSave } from "../inferno/emergence.js";
import { clampThreat } from "./raidThreat.js";
import { RAIDED_MAP_ROOMS, boughtProtection, yardDamaged, type RaidDueSave } from "./raidSchedule.js";

/**
 * Frostmaw's Christmas chain (owner's grilling, 8 Dec 2026; replaces beta 10's
 * one-off mystery raid): while the Frostmaw event runs, every player past the
 * guided start and at level 30 or more (`FROST_MIN_LEVEL`, owner 20 Dec 2026;
 * one whose chain had started carries on at any level) gets five steps on their main yard, each at least the run's
 * gap (23 hours) after the one before, played on the yard's load as Moloch's
 * emergence is (`frostChainOnLoad.ts`): no timer, no polling.
 *
 * 1. A heavy snowstorm on the yard for this visit, whatever the player's
 *    weather. No raid.
 * 2. The storm again, and the Frostmaw watcher at the yard's north edge a
 *    few minutes in; its footprints stay until step 3. No raid.
 * 3. A frost raid ("???") one threat below the player's.
 * 4. A frost raid ("???") at the player's threat.
 * 5. A frost raid ("???") one threat above, led by Krampus at level 6, then
 *    the reveal. Win or lose, the rift is open (`rift_open_at`).
 *
 * Steps 1 and 2 count the moment they play. A raid step counts when its raid
 * lands, win or lose (`raidFlow.ts` `settleRaid`): one called off (the game
 * closed in its warning, a fight cancelled) comes again on the next load,
 * and the next step's gap counts from the landing. So a step never needs a
 * "pending" mark: `step` is the last step done, and the next is due on the
 * first load the gates below let through.
 *
 * The chain stops {@link FROST_CHAIN_LAST_DAYS} days before the run ends ({@link chainClosing}): no step comes after that. A chain belongs
 * to its run (`run_start`): next year's run starts every player at step 0
 * again; the rift, once open, stays open.
 *
 * Pure.
 */

/** A player's chain as `bym.frostmaw_chain` keeps it; times in unix seconds. */
export interface FrostChainRecord {
  /** The run this chain belongs to: its start. Null: no chain yet. */
  readonly runStart: number | null;
  /** The last step done, 0-5. */
  readonly step: number;
  /** When the last step was done (a raid step: its landing); null before the first. */
  readonly lastAt: number | null;
  /** Step 5 landed, won or lost: the Frozen Rift is open (built later). */
  readonly riftOpenAt: number | null;
  /** Step 5 beaten at 90%+: the winter decoration was paid. */
  readonly prizeAt: number | null;
  /**
   * The scene step (1 or 2) whose watchers the player has seen, on any device
   * (patch 11.1, `POST /bm/raid/frostchain/seen`); null until then, and again
   * from the next step. Absent: not read (as null).
   */
  readonly seenStep?: number | null;
}

export const NO_FROST_CHAIN: FrostChainRecord = { runStart: null, step: 0, lastAt: null, riftOpenAt: null, prizeAt: null };

/** The chain in the run `window`: the record's own, or a fresh one when the record is another run's. */
export const chainInRun = (record: FrostChainRecord, window: Pick<FrostWindow, "startsAt">): FrostChainRecord =>
  record.runStart === window.startsAt ? record : { ...record, runStart: window.startsAt, step: 0, lastAt: null, seenStep: null };

/** Whether the player's chain is done in this run: all five steps. */
export const chainDone = (chain: Pick<FrostChainRecord, "step">): boolean => chain.step >= FROST_CHAIN_STEPS;

/**
 * The run's gap from one step to the next, in real seconds (at least an
 * hour): its `gapHours` of the run's day, a real one but on a dev server with
 * the fast clock (`config/FrostmawDevClock.ts`: 23 h is 863 s on a 900 s day).
 */
export const chainGapSeconds = (window: Partial<Pick<FrostWindow, "gapHours" | "daySeconds">>): number =>
  frostHours(Math.max(1, Math.floor(window.gapHours ?? FROST_CHAIN_GAP_HOURS)), dayOf(window));

/** Whether the run is in its last days: nobody's chain starts or goes on, and an open rift stays open. */
export const chainClosing = (window: Pick<FrostWindow, "endsAt" | "daySeconds">, now: number): boolean =>
  now >= window.endsAt - FROST_CHAIN_LAST_DAYS * dayOf(window);

/** The earliest the next step may come, unix seconds: 0 for the first; null once done. */
export const nextStepAt = (chain: FrostChainRecord, window: Partial<Pick<FrostWindow, "gapHours" | "daySeconds">>): number | null => {
  if (chainDone(chain)) return null;
  return chain.lastAt === null ? 0 : chain.lastAt + chainGapSeconds(window);
};

/** Whether a step is a scene (1 the storm and the shaman, 2 with Krampus): the steps a player sees, not fights. */
export const isSceneStep = (step: number): boolean => step === 1 || step === 2;

/** Whether the player has seen the scene of the step done now ({@link FrostChainRecord.seenStep}). */
export const sceneSeen = (chain: Pick<FrostChainRecord, "step" | "seenStep">): boolean =>
  isSceneStep(chain.step) && chain.seenStep === chain.step;

/** Whether a step brings a raid (3, 4 and 5). */
export const isRaidStep = (step: number): boolean => step >= 3 && step <= FROST_CHAIN_STEPS;

/** The step that brings Krampus and the reveal. */
export const KRAMPUS_STEP = FROST_KRAMPUS_STEP;

/** The threat a raid step comes at: step 3 one below the player's, 4 the player's, 5 one above (held to the table). */
export const chainStepThreat = (step: number, threat: number): number =>
  clampThreat(clampThreat(threat) + (step - 4));

/** Why no step is due; the gates in the order they are checked. */
export type FrostChainNotDue =
  | "off"
  | "closing"
  | "notMainYard"
  | "mapRoom"
  | "tutorial"
  | "level"
  | "screen"
  | "done"
  | "tooSoon"
  | "underAttack"
  | "raidOpen"
  | "protected"
  | "damaged";

/**
 * Whether the player may have a chain in this run (owner, 20 Dec 2026, desk
 * frostlvl1): one already begun (step 1 or more in this run) carries on at any
 * level; one not begun waits until the player is level {@link FROST_MIN_LEVEL}
 * (the profile's level, `playerLevelOf`), checked on every load, so it starts
 * the load after they reach it.
 *
 * @param chain - The chain in the run on now ({@link chainInRun}).
 */
export const frostChainStarts = (save: Pick<RaidDueSave, "points" | "basevalue">, chain: Pick<FrostChainRecord, "step">): boolean =>
  chain.step > 0 || playerLevelOf(save) >= FROST_MIN_LEVEL;

/** The slice of a main save the due rule reads. */
export interface FrostChainSave extends CaveSave, RaidDueSave {
  mapversion?: number;
}

/** Everything the due rule needs, read beforehand. */
export interface FrostChainFacts {
  /** The Frostmaw run on now, or null. */
  readonly window: FrostWindow | null;
  /** The player's main yard, caught up. */
  readonly save: FrostChainSave;
  /** The player's chain in this run ({@link chainInRun}). */
  readonly chain: FrostChainRecord;
  /** Unix seconds. */
  readonly now: number;
  /** Which screen's load it was: a map's load opens the own yard only to find its cell, and plays nothing. */
  readonly screen: "yard" | "map" | "unknown";
  readonly underAttack: boolean;
  /** A raid is open (warning or fight): one raid at a time, and no storm over it. */
  readonly raidOpen: boolean;
  readonly skipTutorial?: boolean;
  /**
   * The everyday Wasteland's chain (`wasteland/everyday/`), which a finished
   * Town Hall 7 starts at any level: gate 3a is passed. Absent: the event's.
   */
  readonly mayStart?: true;
}

/**
 * The chain's due rule, checked on the owner's build-mode load of their main
 * yard: null when the next step plays now, else the first gate that holds it
 * back.
 *
 * 1. The Frostmaw event runs now (no step after its end), and is not in its
 *    last days ({@link chainClosing}).
 * 2. The player's main yard, on Map Room 1 or 2 (the yards wild raids reach).
 * 3. The guided start is over.
 * 3a. The chain has started in this run, or the player is level 30 or more
 *    ({@link frostChainStarts}).
 * 4. The yard's own load, not a map's.
 * 5. Fewer than five steps done in this run.
 * 6. The run's gap since the last step (its landing, for a raid step); the
 *    first has no wait.
 * 7. No attack running on the yard and no raid open.
 * 8. A raid step waits while the player has protection they bought (it
 *    pauses wild raids, and their warning would be called off), and for a
 *    yard with nothing damaged or repairing, the wild raids' own rule
 *    (owner, 8 Dec 2026: never skipped, kept until the yard is mended).
 *    Steps 1 and 2 have no raid and wait for neither.
 */
export const frostChainDueCheck = (facts: FrostChainFacts): FrostChainNotDue | null => {
  const { save, chain, window, now } = facts;
  if (!window || now < window.startsAt || now >= window.endsAt) return "off";
  if (!chainDone(chain) && chainClosing(window, now)) return "closing";
  if (save.type !== BaseType.MAIN) return "notMainYard";
  if (!RAIDED_MAP_ROOMS.has(Number(save.mapversion ?? MapRoomVersion.V1))) return "mapRoom";
  if (!tutorialOver(save, facts.skipTutorial)) return "tutorial";
  if (!facts.mayStart && !frostChainStarts(save, chain)) return "level";
  if (facts.screen === "map") return "screen";
  const nextAt = nextStepAt(chain, window);
  if (nextAt === null) return "done";
  if (now < nextAt) return "tooSoon";
  if (facts.underAttack) return "underAttack";
  if (facts.raidOpen) return "raidOpen";
  if (isRaidStep(chain.step + 1)) {
    if (boughtProtection(save, now)) return "protected";
    if (yardDamaged(save)) return "damaged";
  }
  return null;
};

/**
 * Whether the chain holds the player's wild raids back now: the event runs,
 * their main yard on a raided Map Room, the guided start over, the chain
 * begun or the player level 30+ ({@link frostChainStarts}), and fewer than
 * five steps done (owner, 8 Dec 2026, as Moloch's emergence holds them).
 * Never in the run's last days, when no step comes any more.
 */
export const frostChainPausesWildRaids = (
  window: FrostWindow | null,
  save: FrostChainSave,
  chain: FrostChainRecord,
  now: number,
  skipTutorial?: boolean
): boolean =>
  window !== null &&
  now >= window.startsAt &&
  now < window.endsAt &&
  !chainClosing(window, now) &&
  save.type === BaseType.MAIN &&
  RAIDED_MAP_ROOMS.has(Number(save.mapversion ?? MapRoomVersion.V1)) &&
  tutorialOver(save, skipTutorial) &&
  frostChainStarts(save, chainInRun(chain, window)) &&
  !chainDone(chainInRun(chain, window));
