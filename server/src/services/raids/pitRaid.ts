import {
  PIT_RAID_BEARING,
  PIT_RAID_LEAVE_SECONDS,
  PIT_RAID_LEVEL,
  PIT_RAID_WAVES,
  PIT_RAID_WIN_SHARE,
} from "../../config/PitConfig.js";
import type { RaidEvent, RaidLog, Roster } from "../../game-rules/combat/types.js";
import { INFERNO_RAID_TRIBE, type InfernoRaidPlan } from "./infernoRaid.js";
import { dropTicks, raidSpawnsUntilOf, retreatEvent, stagedRaidEvents } from "./raidDrops.js";

/**
 * Moloch's pit raid (beta 12, `config/PitConfig.ts`): the one raid that
 * opens the pit north of the Inferno yard. It rides the Inferno raid's flow
 * (`raidFlow.ts`: warning, live fight, landing on the Inferno row) as an
 * Inferno raid marked `pit`, with these differences, all here:
 *
 * - It comes when the Under Hall is at 3 or more and the pit is sealed, on
 *   the Inferno yard's next visit (its warning first), whatever the raid
 *   clock says, and again after a loss once the yard is repaired.
 * - Its army is fixed, the same for everyone: three waves from the north.
 * - Its stakes: held with 90% of the yard standing, the pit opens. Nothing
 *   is stolen, no Shiny is paid, and the normal raid clock is not touched
 *   (`recordEmergenceFinished`); the damage is repaired as any raid's.
 *
 * This file is pure: no database, no Redis, no clock. The landing is
 * `infernoRaidLanding.ts` `landPitRaid`.
 */

/** The pit raid's plan: an Inferno raid's, marked `pit`. */
export type PitRaidPlan = InfernoRaidPlan & { readonly pit: true };

/** Whether an open raid's plan is the pit raid's. */
export const isPitRaidPlan = (plan: unknown): plan is PitRaidPlan =>
  Boolean(plan) && typeof plan === "object" && (plan as { pit?: unknown }).pit === true;

/** The whole army, every wave summed. */
export const pitRaidArmy = (): Roster => {
  const army: Record<string, number> = {};
  for (const wave of PIT_RAID_WAVES) {
    for (const [id, count] of Object.entries(wave.army)) army[id] = (army[id] ?? 0) + count;
  }
  return army;
};

/**
 * The pit raid's waves: each lands all at once from the north at its time,
 * the raiders at {@link PIT_RAID_LEVEL}; the ones still standing
 * {@link PIT_RAID_LEAVE_SECONDS} after the last wave go home.
 */
export const pitRaidEvents = (): RaidEvent[] => {
  const events: RaidEvent[] = [];
  for (const wave of PIT_RAID_WAVES) {
    const shift = dropTicks(wave.at);
    for (const event of stagedRaidEvents({ bearings: [PIT_RAID_BEARING], army: wave.army, drops: 1, dropGapTicks: 0 })) {
      events.push({ ...event, t: event.t + shift, level: PIT_RAID_LEVEL });
    }
  }
  events.sort((one, other) => one.t - other.t);
  events.push(retreatEvent(raidSpawnsUntilOf(events) + dropTicks(PIT_RAID_LEAVE_SECONDS)));
  return events;
};

/** The pit raid's plan, for any yard: the same army from the same side. */
export const planPitRaid = (seed: number, infernoLevel: number): PitRaidPlan => {
  const log: RaidLog = { v: 1, seed, events: pitRaidEvents() };
  return {
    tribe: INFERNO_RAID_TRIBE,
    inferno: true,
    pit: true,
    infernoLevel: Math.max(0, Math.floor(infernoLevel)),
    step: 0,
    bearing: PIT_RAID_BEARING,
    targetId: 0,
    damageTaken: 0,
    army: pitRaidArmy(),
    log,
    sides: [PIT_RAID_BEARING],
  };
};

/** Whether a landed pit raid opened the pit: 90% of the yard or more still standing. */
export const pitRaidWon = (healthShare: number): boolean => healthShare >= PIT_RAID_WIN_SHARE;
