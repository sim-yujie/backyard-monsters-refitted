import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { goalById } from "../../game-data/goals.js";
import { logger } from "../../utils/logger.js";
import { goalMet, type GoalSave } from "../goals/goalRules.js";
import { readOnboarding, type Onboarding } from "../onboarding/state.js";
import { PASS_DAY } from "./dailyPass.js";
import { rookieEndedAt, rookieStore, type RookieSave } from "./rookiePass.js";

/**
 * The starter checklist (owner, 14 Dec 2026, grilling for day-1 return): a
 * small list of four first steps shown after the tutorial, apart from the
 * Rookie Pass and with no rewards.
 *
 * 1. Town Hall 2 (goal C13).
 * 2. Build a Hatchery (goal CR2).
 * 3. Flatten a tribe: a Map Room 1 tribe's Town Hall destroyed after the
 *    tutorial. The tutorial's practice camp counts as a Legionnaire tribe for
 *    goal WM1 (`goals/counters.ts`), so WM1 would tick at once; the list
 *    keeps the tribe counters' total when it is first read
 *    ({@link ChecklistRecord.tribes}) and ticks once the total is above it.
 * 4. Join the Discord: ticks when the player's Discord is connected
 *    (`services/discordLink/`). While that is switched off the game cannot see
 *    membership, so it ticks when the player taps the step's button, which
 *    opens the invite (`events/checklist/discord`, {@link markDiscord}).
 *
 * Steps tick as they are done, in any order. The list is for the same
 * accounts as the Rookie Pass (made after its launch, tutorial ended) and goes
 * away once all four are done or {@link CHECKLIST_DAYS} days after the
 * tutorial ended.
 *
 * Kept in one `bym.event_progress` row (`event_id = 'starter-checklist'`):
 * `{ endedAt, tribes, discordAt? }`.
 */

export const CHECKLIST_EVENT_ID = "starter-checklist";

/** How long the list shows after the tutorial ended. */
export const CHECKLIST_DAYS = 10;

export type ChecklistStepId = "townHall" | "hatchery" | "tribe" | "discord";

export const CHECKLIST_STEPS: readonly ChecklistStepId[] = ["townHall", "hatchery", "tribe", "discord"];

/** The step's goal, for the two read off Goals. */
const STEP_GOAL: Partial<Record<ChecklistStepId, string>> = { townHall: "C13", hatchery: "CR2" };

/** The player's row. */
export interface ChecklistRecord {
  /** Unix seconds the tutorial ended. */
  endedAt: number;
  /** The tribe counters' total when the list was first read. */
  tribes: number;
  /** Unix seconds the Discord step was tapped, or Discord was connected. */
  discordAt?: number;
}

/** What the client is told (`GET /bm/events` `starterChecklist`). */
export interface StarterChecklistStatus {
  /** Unix seconds the list goes away (10 days after the tutorial ended). */
  endsAt: number;
  /** The four steps in order, each done or not. */
  steps: { id: ChecklistStepId; done: boolean }[];
}

/** All four tribe counters added up. */
export const tribesTotal = (onboarding: Onboarding): number =>
  Object.values(onboarding.counters.tribes).reduce((sum, count) => sum + count, 0);

/** Whether each step is done. */
export const checklistSteps = (
  record: ChecklistRecord,
  save: GoalSave & RookieSave
): { id: ChecklistStepId; done: boolean }[] => {
  const onboarding = readOnboarding(save);
  return CHECKLIST_STEPS.map((id) => {
    const goalId = STEP_GOAL[id];
    if (goalId) {
      const goal = goalById(goalId);
      return { id, done: goal !== undefined && goalMet(goal, save, onboarding) };
    }
    if (id === "tribe") return { id, done: tribesTotal(onboarding) > record.tribes };
    return { id, done: record.discordAt !== undefined };
  });
};

/** The list's status, or null once all four are done or its days are over. */
export const checklistStatus = (
  record: ChecklistRecord | null,
  save: (GoalSave & RookieSave) | null | undefined,
  now: number
): StarterChecklistStatus | null => {
  if (!record || !save) return null;
  const endsAt = record.endedAt + CHECKLIST_DAYS * PASS_DAY;
  if (now >= endsAt) return null;
  const steps = checklistSteps(record, save);
  if (steps.every((step) => step.done)) return null;
  return { endsAt, steps };
};

export interface ChecklistStore {
  read(em: EntityManager, userid: number): Promise<ChecklistRecord | null>;
  /** Writes the row unless the player has one. */
  start(em: EntityManager, userid: number, record: ChecklistRecord): Promise<void>;
  /** Records the Discord tap (the first one is kept). */
  discord(em: EntityManager, userid: number, now: number): Promise<void>;
}

const sql = (em: EntityManager): SqlEntityManager => em as SqlEntityManager;

const recordOf = (raw: unknown): ChecklistRecord | null => {
  const data = typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
  if (data === null || typeof data !== "object") return null;
  const row = data as Record<string, unknown>;
  const endedAt = Number(row.endedAt);
  if (!Number.isFinite(endedAt)) return null;
  const tribes = Number(row.tribes);
  const discordAt = Number(row.discordAt);
  return {
    endedAt,
    tribes: Number.isFinite(tribes) ? tribes : 0,
    ...(row.discordAt !== undefined && row.discordAt !== null && Number.isFinite(discordAt) && { discordAt }),
  };
};

export const sqlChecklistStore: ChecklistStore = {
  async read(em, userid) {
    const [row] = await sql(em).execute<{ data: unknown }[]>(
      `SELECT data FROM bym.event_progress WHERE userid = ? AND event_id = ?`,
      [userid, CHECKLIST_EVENT_ID]
    );
    return row ? recordOf(row.data) : null;
  },
  async start(em, userid, record) {
    await sql(em).execute(
      `INSERT INTO bym.event_progress (userid, event_id, data)
       VALUES (?, ?, jsonb_build_object('endedAt', ?::bigint, 'tribes', ?::int))
       ON CONFLICT (userid, event_id) DO NOTHING`,
      [userid, CHECKLIST_EVENT_ID, Math.floor(record.endedAt), Math.floor(record.tribes)]
    );
  },
  async discord(em, userid, now) {
    await sql(em).execute(
      `UPDATE bym.event_progress
          SET data = data || jsonb_build_object('discordAt', ?::bigint), updated_at = now()
        WHERE userid = ? AND event_id = ? AND data->'discordAt' IS NULL`,
      [Math.floor(now), userid, CHECKLIST_EVENT_ID]
    );
  },
};

/** The same on a Map, for tests. */
export const memoryChecklistStore = (): ChecklistStore & { rows: Map<number, ChecklistRecord> } => {
  const store = {
    rows: new Map<number, ChecklistRecord>(),
    async read(_em: EntityManager, userid: number) {
      return store.rows.get(userid) ?? null;
    },
    async start(_em: EntityManager, userid: number, record: ChecklistRecord) {
      if (!store.rows.has(userid)) store.rows.set(userid, { ...record });
    },
    async discord(_em: EntityManager, userid: number, now: number) {
      const row = store.rows.get(userid);
      if (row && row.discordAt === undefined) store.rows.set(userid, { ...row, discordAt: Math.floor(now) });
    },
  };
  return store;
};

let current: ChecklistStore = sqlChecklistStore;

export const checklistStore = (): ChecklistStore => current;

/** Swaps the store (tests); returns the one it replaced. */
export const useChecklistStore = (store: ChecklistStore): ChecklistStore => {
  const previous = current;
  current = store;
  return previous;
};

/**
 * The player's row, written the first time it is read after the tutorial
 * ended (with the tribe counters' total then). Null when the list is not for
 * them (the Rookie Pass's accounts). Throws on a database error.
 */
export const checklistRecord = async (
  em: EntityManager,
  userid: number,
  save: (GoalSave & RookieSave) | null | undefined,
  now: number
): Promise<ChecklistRecord | null> => {
  const store = checklistStore();
  const found = await store.read(em, userid);
  if (found) return found;
  const endedAt = rookieEndedAt(save, await rookieStore().launchTime(em, now));
  if (endedAt === null || !save) return null;
  await store.start(em, userid, { endedAt, tribes: tribesTotal(readOnboarding(save)) });
  return store.read(em, userid);
};

/** {@link checklistRecord}, or null when it cannot be read (logged). */
export const readChecklist = async (
  em: EntityManager,
  userid: number,
  save: (GoalSave & RookieSave) | null | undefined,
  now: number
): Promise<ChecklistRecord | null> => {
  try {
    return await checklistRecord(em, userid, save, now);
  } catch (error) {
    logger.warn("Could not read the starter checklist for {userid}: {error}", { userid, error: String(error) });
    return null;
  }
};

/** Ticks the Discord step; returns the list's status after it. */
export const markDiscord = async (
  em: EntityManager,
  userid: number,
  save: GoalSave & RookieSave,
  now: number
): Promise<StarterChecklistStatus | null> => {
  const record = await checklistRecord(em, userid, save, now);
  if (!record) return null;
  await checklistStore().discord(em, userid, now);
  return checklistStatus(await checklistStore().read(em, userid), save, now);
};
