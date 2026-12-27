import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { FROST_CHAIN_STEPS } from "../../../game-data/events/frostRaids.js";
import type { WastelandRecord, WastelandYardState } from "../wasteland.js";
import { NO_EVENT_PAST, NO_EVERYDAY, type EverydayPlayer, type EverydayRecord } from "./everyday.js";

/**
 * `bym.everyday_wasteland` (migration `20270207_CreateEverydayWasteland.ts`).
 * It only reads the event's own tables, never writes them. Every step and
 * mark is one guarded statement, so two tabs at once move it once; the map is
 * written by an attack's landing alone, under the row's lock.
 */

type Time = Date | string | null;

interface EverydayRow {
  step: number | string | null;
  last_at: Time;
  seen_step: number | string | null;
  opened_at: Time;
  cleared: Record<string, number> | null;
  yards: Record<string, WastelandYardState> | null;
  throne_cleared_at: Time;
  krampus_claimed_at: Time;
  gone_at: Time;
}

interface PlayerRow extends EverydayRow {
  past_step: number | string | null;
  past_last_at: Time;
  past_seen_step: number | string | null;
  past_throne: boolean;
}

const sql = (em: EntityManager): SqlEntityManager => em as SqlEntityManager;
const seconds = (value: Time): number | null => (value === null ? null : Math.floor(new Date(value).getTime() / 1000));
const whole = (value: number | string | null): number | null => (value === null ? null : Number(value));

const COLUMNS = `e.step, e.last_at, e.seen_step, e.opened_at, e.cleared, e.yards, e.throne_cleared_at, e.krampus_claimed_at, e.gone_at`;

const recordOf = (row: EverydayRow | undefined): EverydayRecord =>
  !row || row.step === null
    ? NO_EVERYDAY
    : {
        step: Number(row.step),
        lastAt: seconds(row.last_at),
        seenStep: whole(row.seen_step),
        openedAt: seconds(row.opened_at),
        cleared: row.cleared ?? {},
        yards: row.yards ?? {},
        throneClearedAt: seconds(row.throne_cleared_at),
        krampusClaimedAt: seconds(row.krampus_claimed_at),
        goneAt: seconds(row.gone_at),
      };

/**
 * The player's everyday Wasteland, and what they did in the event: their
 * chain's last step (5 once a rift ever opened, though a later run started it
 * again) and whether they ever cleared its Ice Throne (a later run wipes the
 * clear but keeps its title and its Krampus claim). One read by primary keys.
 */
export const readEveryday = async (em: EntityManager, userid: number): Promise<EverydayPlayer> => {
  const [row] = await sql(em).execute<PlayerRow[]>(
    `SELECT ${COLUMNS},
            CASE WHEN c.rift_open_at IS NOT NULL THEN ${FROST_CHAIN_STEPS} ELSE c.step END AS past_step,
            c.last_at AS past_last_at, c.seen_step AS past_seen_step,
            (w.throne_cleared_at IS NOT NULL OR w.krampus_claimed_at IS NOT NULL
              OR EXISTS (SELECT 1 FROM bym.player_title t WHERE t.userid = p.userid AND t.title_id = 'frostmaw-slayer')) AS past_throne
       FROM (SELECT ?::int AS userid) p
       LEFT JOIN bym.everyday_wasteland e ON e.userid = p.userid
       LEFT JOIN bym.frostmaw_chain c ON c.userid = p.userid
       LEFT JOIN bym.frostmaw_wasteland w ON w.userid = p.userid`,
    [userid]
  );
  return {
    record: recordOf(row),
    past: row
      ? {
          step: Number(row.past_step ?? 0),
          lastAt: seconds(row.past_last_at),
          seenStep: whole(row.past_seen_step),
          throneCleared: row.past_throne === true,
        }
      : NO_EVENT_PAST,
  };
};

/**
 * Takes over the steps the player did in the event, when they are further
 * than the ones done here: the chain carries on from there, and all five open
 * the portal now (`now`, not the event's time: day 1 of its rings).
 */
export const takeOverEventSteps = async (em: EntityManager, userid: number, past: EverydayPlayer["past"], now: number): Promise<void> => {
  const opens = past.step >= FROST_CHAIN_STEPS;
  await sql(em).execute(
    `INSERT INTO bym.everyday_wasteland AS e (userid, step, last_at, seen_step, opened_at)
     VALUES (?, ?, to_timestamp(?::bigint), ?, to_timestamp(?::bigint))
     ON CONFLICT (userid) DO UPDATE
        SET step = EXCLUDED.step, last_at = EXCLUDED.last_at, seen_step = EXCLUDED.seen_step,
            opened_at = COALESCE(e.opened_at, EXCLUDED.opened_at), updated_at = now()
      WHERE e.step < EXCLUDED.step`,
    [userid, past.step, past.lastAt, past.seenStep, opens ? now : null]
  );
};

/**
 * Step `step` is done at `now` (a raid step: its landing), only from the step
 * before it; the fifth opens the portal. True when this call moved it.
 */
export const markEverydayStep = async (em: EntityManager, userid: number, step: number, now: number): Promise<boolean> => {
  if (step === 1) {
    const made = await sql(em).execute<{ step: number }[]>(
      `INSERT INTO bym.everyday_wasteland AS e (userid, step, last_at) VALUES (?, 1, to_timestamp(?))
       ON CONFLICT (userid) DO UPDATE SET step = 1, last_at = EXCLUDED.last_at, seen_step = NULL, updated_at = now()
        WHERE e.step = 0
       RETURNING step`,
      [userid, now]
    );
    return made.length > 0;
  }
  const rows = await sql(em).execute<{ step: number }[]>(
    `UPDATE bym.everyday_wasteland
        SET step = ?, last_at = to_timestamp(?), seen_step = NULL,
            opened_at = CASE WHEN ? THEN COALESCE(opened_at, to_timestamp(?)) ELSE opened_at END,
            updated_at = now()
      WHERE userid = ? AND step = ?
     RETURNING step`,
    [step, now, step >= FROST_CHAIN_STEPS, now, userid, step - 1]
  );
  return rows.length > 0;
};

/** Scene `step` (1 or 2) was seen, while it is the step done now (`frostChainStore.ts` `markFrostSeen`). */
export const markEverydaySeen = async (em: EntityManager, userid: number, step: number): Promise<boolean> => {
  const rows = await sql(em).execute<{ step: number }[]>(
    `UPDATE bym.everyday_wasteland SET seen_step = step, updated_at = now() WHERE userid = ? AND step = ? RETURNING step`,
    [userid, step]
  );
  return rows.length > 0;
};

/** The record, its row locked for this transaction. */
export const lockEveryday = async (em: EntityManager, userid: number): Promise<EverydayRecord> => {
  const [row] = await sql(em).execute<EverydayRow[]>(
    `SELECT ${COLUMNS} FROM bym.everyday_wasteland e WHERE e.userid = ? FOR UPDATE`,
    [userid]
  );
  return recordOf(row);
};

/** Writes the map of a row {@link lockEveryday} locked. */
export const writeEverydayMap = async (em: EntityManager, userid: number, map: WastelandRecord): Promise<void> => {
  await sql(em).execute(
    `UPDATE bym.everyday_wasteland
        SET cleared = ?::jsonb, yards = ?::jsonb, throne_cleared_at = to_timestamp(?::bigint), updated_at = now()
      WHERE userid = ?`,
    [JSON.stringify(map.cleared), JSON.stringify(map.yards), map.throneClearedAt, userid]
  );
};

/** Marks the Throne's Krampus claimed, once, and only with the Throne cleared. True when this call marked it. */
export const markEverydayKrampusClaimed = async (em: EntityManager, userid: number, now: number): Promise<boolean> => {
  const rows = await sql(em).execute<{ userid: number }[]>(
    `UPDATE bym.everyday_wasteland SET krampus_claimed_at = to_timestamp(?), updated_at = now()
      WHERE userid = ? AND throne_cleared_at IS NOT NULL AND krampus_claimed_at IS NULL
     RETURNING userid`,
    [now, userid]
  );
  return rows.length > 0;
};

/**
 * The snowstorm has covered the portal: it is gone, for good. Only once the
 * Throne's Krampus is the player's (its prizes were paid as the Throne fell),
 * so nothing they are owed can go with it. True when the portal is gone now
 * (by this call or before).
 */
export const markEverydayGone = async (em: EntityManager, userid: number, now: number): Promise<boolean> => {
  const rows = await sql(em).execute<{ userid: number }[]>(
    `UPDATE bym.everyday_wasteland SET gone_at = COALESCE(gone_at, to_timestamp(?)), updated_at = now()
      WHERE userid = ? AND throne_cleared_at IS NOT NULL AND krampus_claimed_at IS NOT NULL
     RETURNING userid`,
    [now, userid]
  );
  return rows.length > 0;
};
