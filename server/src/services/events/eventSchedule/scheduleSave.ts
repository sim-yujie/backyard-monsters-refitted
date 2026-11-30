import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { logger } from "../../../utils/logger.js";
import { holdSchedule, heldSchedule, SCHEDULE_TABLE } from "./scheduleCache.js";
import { catalogueEntry, type EventKey } from "../../../game-data/events/eventCatalogue.js";
import { freezeStarted, readScheduleDoc, ScheduleUnreadable, type ScheduleDoc } from "./scheduleDoc.js";
import { addMissingEvents } from "./scheduleSeed.js";
import { applyChange, type Applied, type Change, type Refusal } from "./scheduleRules.js";

/**
 * Saving a change to the stored events schedule (events-sched, 30 Nov 2026).
 *
 * One transaction: the row is read and LOCKED (`FOR UPDATE`), so two saves
 * never interleave; the version the page started from must still be the
 * row's, or the save is refused (`changedElsewhere`) and the page shows the
 * latest. Every run that has started by now is frozen first ("copied at
 * start"), then the change is checked against the rules on THAT row
 * (`scheduleRules.ts`), never against a copy in memory a minute old. A
 * refused change writes nothing. A saved one raises the version, writes a
 * log row (who, when, what in plain words, the doc after), and is taken
 * into this server's memory at once; other servers read it within a minute.
 */

export type SaveRefusal = Refusal | { readonly reason: "changedElsewhere" | "scheduleUnreadable"; readonly error: string };

export type SaveOutcome =
  | { readonly ok: true; readonly applied: Applied; readonly version: number; readonly before: ScheduleDoc }
  | { readonly ok: false; readonly refusal: SaveRefusal };

export const CHANGED_ELSEWHERE = "Someone else changed the schedule a moment ago. The page now shows the latest; check and save again.";
export const SCHEDULE_UNREADABLE =
  "The schedule could not be read from the database, so the game is using the built-in dates. Nothing can be changed until it is back; try again in a minute.";

const sql = (em: EntityManager): SqlEntityManager => em as SqlEntityManager;

/** Writes the server makes by itself, not the owner. */
const SYSTEM_ACTIONS = new Set(["freeze", "catalogue"]);

interface Row {
  doc: unknown;
  version: number | string;
}

/** The stored row, locked for this transaction, checked through; null when missing. */
const lockedRow = async (tx: EntityManager): Promise<{ doc: ScheduleDoc; version: number } | null> => {
  const [row] = await sql(tx).execute<Row[]>(`SELECT doc, version FROM ${SCHEDULE_TABLE} WHERE id = 1 FOR UPDATE`);
  if (!row) return null;
  return { doc: readScheduleDoc(row.doc), version: Number(row.version) };
};

const write = async (tx: EntityManager, doc: ScheduleDoc, version: number, by: number | null, action: string, summary: string): Promise<void> => {
  // The server's own writes (a freeze, a catalogue sync): who changed it last, and when, stay the owner's.
  const system = SYSTEM_ACTIONS.has(action);
  const touch = system ? "" : ", updated_at = now(), updated_by = ?";
  await sql(tx).execute(`UPDATE ${SCHEDULE_TABLE} SET doc = ?::jsonb, version = ?${touch} WHERE id = 1`, [
    JSON.stringify(doc),
    version,
    ...(system ? [] : [by]),
  ]);
  await sql(tx).execute(`INSERT INTO bym.event_schedule_log (at, by_user, action, summary, doc) VALUES (now(), ?, ?, ?, ?::jsonb)`, [
    by,
    action,
    summary,
    JSON.stringify(doc),
  ]);
};

/**
 * Applies `change` at `now` for user `by`, if the row is still at `version`.
 * Checks only (nothing written) with `dryRun`.
 */
export const saveChange = async (
  em: EntityManager,
  change: Change,
  options: { readonly version: number | null; readonly by: number; readonly now: number; readonly dryRun?: boolean }
): Promise<SaveOutcome> => {
  if (heldSchedule(options.now).source === "fallback" && !options.dryRun) {
    return { ok: false, refusal: { reason: "scheduleUnreadable", error: SCHEDULE_UNREADABLE } };
  }
  try {
    const outcome = await em.transactional(async (tx): Promise<SaveOutcome & { stored?: { doc: ScheduleDoc; version: number } }> => {
      const row = await lockedRow(tx);
      if (!row) return { ok: false, refusal: { reason: "scheduleUnreadable", error: SCHEDULE_UNREADABLE } };
      // `version` null: the old weekend panel, which never knew one.
      if (!options.dryRun && options.version !== null && options.version !== row.version) {
        return { ok: false, refusal: { reason: "changedElsewhere", error: CHANGED_ELSEWHERE } };
      }
      const frozen = freezeStarted(row.doc, options.now);
      const result = applyChange(frozen, change, options.now);
      if (!result.ok) return { ok: false, refusal: result.refusal };
      if (options.dryRun) return { ok: true, applied: result, version: row.version, before: frozen };
      const version = row.version + 1;
      await write(tx, result.doc, version, options.by, change.action, result.summary);
      return { ok: true, applied: result, version, before: frozen, stored: { doc: result.doc, version } };
    });
    if (outcome.ok && outcome.stored) {
      holdSchedule(outcome.stored.doc, { version: outcome.stored.version, source: "stored", updatedAt: new Date().toISOString(), updatedBy: options.by, now: options.now });
      logger.info(`Events schedule: ${change.action} by ${options.by}: ${outcome.applied.summary}`);
    }
    return outcome;
  } catch (error) {
    if (error instanceof ScheduleUnreadable) {
      logger.error(`Events schedule not saved: the stored doc is unreadable (${error.message})`);
      return { ok: false, refusal: { reason: "scheduleUnreadable", error: SCHEDULE_UNREADABLE } };
    }
    throw error;
  }
};

/**
 * Writes the copy of every run that has started since the last save
 * ("copied at start"), so the stored row itself holds each started run's
 * window and numbers for good. Run on the minute refresh; does nothing when
 * there is nothing new to freeze, or when another server got there first.
 */
export const freezeIfDue = async (em: EntityManager, now: number): Promise<boolean> => {
  const held = heldSchedule(now);
  if (held.source !== "stored" || freezeStarted(held.doc, now) === held.doc) return false;
  // The version stays: a freeze changes no run, so a page open meanwhile may still save.
  const stored = await em.transactional(async (tx) => {
    const row = await lockedRow(tx);
    if (!row) return null;
    const frozen = freezeStarted(row.doc, now);
    if (frozen === row.doc) return null;
    await write(tx, frozen, row.version, held.updatedBy, "freeze", "Runs that had started were copied for good");
    return { doc: frozen, version: row.version };
  });
  if (!stored) return false;
  holdSchedule(stored.doc, { version: stored.version, source: "stored", updatedAt: held.updatedAt, updatedBy: held.updatedBy, now });
  return true;
};

/**
 * Adds to the stored schedule every event built in code since it was last
 * started (`scheduleSeed.ts` `addMissingEvents`): with its code dates if it
 * has fixed ones, else as "Not scheduled". Existing series and runs are left
 * as they are. Run once on every server start; the second of two servers
 * starting together finds nothing to add.
 */
export const syncCatalogue = async (em: EntityManager, now: number): Promise<EventKey[]> => {
  const stored = await em.transactional(async (tx) => {
    const row = await lockedRow(tx);
    if (!row) return null;
    const { doc, added } = addMissingEvents(row.doc, now);
    if (doc === row.doc) return null;
    const version = added.length > 0 ? row.version + 1 : row.version;
    const names = added.map((event) => catalogueEntry(event).name).join(", ");
    await write(tx, doc, version, null, "catalogue", added.length > 0 ? `New events added to the schedule: ${names}` : "Known events noted");
    return { doc, version, added };
  });
  if (!stored) return [];
  const held = heldSchedule(now);
  holdSchedule(stored.doc, { version: stored.version, source: "stored", updatedAt: held.updatedAt, updatedBy: held.updatedBy, now });
  if (stored.added.length > 0) logger.info(`Events schedule: new events added: ${stored.added.join(", ")}`);
  return stored.added;
};
