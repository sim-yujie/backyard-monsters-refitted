import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import type { FrostWindow } from "../events/eventSchedule/scheduleGame.js";
import {
  NO_FROST_CHAIN,
  chainDone,
  chainInRun,
  frostChainPausesWildRaids,
  type FrostChainRecord,
  type FrostChainSave,
} from "./frostChain.js";
import { frostWindowAt } from "./frostRaid.js";
import { Env } from "../../enums/Env.js";
import { FROST_PRIZE_DECORATION } from "../../game-data/events/frostRaids.js";
import { redis } from "../../server.js";

/**
 * `bym.frostmaw_chain` (migration `20261220_CreateFrostmawChain.ts`): one row
 * per player, made the first time a step plays. Every write is one guarded
 * statement, so two loads (or a load and a landing) at once move a chain
 * once. Server-only: no client route writes it.
 */

interface ChainRow {
  run_start: Date | string | null;
  step: number | string;
  last_at: Date | string | null;
  rift_open_at: Date | string | null;
  prize_at: Date | string | null;
}

const seconds = (value: Date | string | null): number | null =>
  value === null ? null : Math.floor(new Date(value).getTime() / 1000);

const sql = (em: EntityManager): SqlEntityManager => em as SqlEntityManager;

/** The player's chain; {@link NO_FROST_CHAIN} with no row. */
export const readFrostChain = async (em: EntityManager, userid: number): Promise<FrostChainRecord> => {
  const rows = await sql(em).execute<ChainRow[]>(
    `SELECT run_start, step, last_at, rift_open_at, prize_at FROM bym.frostmaw_chain WHERE userid = ?`,
    [userid]
  );
  const row = rows[0];
  if (!row) return NO_FROST_CHAIN;
  return {
    runStart: seconds(row.run_start),
    step: Number(row.step) || 0,
    lastAt: seconds(row.last_at),
    riftOpenAt: seconds(row.rift_open_at),
    prizeAt: seconds(row.prize_at),
  };
};

/**
 * Step `step` of the run that started at `runStart` is done at `now`: only
 * if the chain in that run is still at `step - 1` (a row of another run, or
 * none, counts as 0). Step 5 also opens the rift. Run in a landing's own
 * transaction for a raid step.
 *
 * @returns True when this call moved it; false when another got there first.
 */
export const markFrostStep = async (
  em: EntityManager,
  userid: number,
  runStart: number,
  step: number,
  now: number,
  rift: boolean = false
): Promise<boolean> => {
  if (step === 1) {
    // The first step makes the row, or starts a row of an older run afresh.
    const rows = await sql(em).execute<{ step: number }[]>(
      `INSERT INTO bym.frostmaw_chain AS c (userid, run_start, step, last_at)
       VALUES (?, to_timestamp(?), 1, to_timestamp(?))
       ON CONFLICT (userid) DO UPDATE
          SET run_start = EXCLUDED.run_start, step = 1, last_at = EXCLUDED.last_at, updated_at = now()
        WHERE c.run_start IS DISTINCT FROM EXCLUDED.run_start OR c.step = 0
       RETURNING step`,
      [userid, runStart, now]
    );
    return rows.length > 0;
  }
  const rows = await sql(em).execute<{ step: number }[]>(
    `UPDATE bym.frostmaw_chain
        SET step = ?, last_at = to_timestamp(?),
            rift_open_at = CASE WHEN ? THEN COALESCE(rift_open_at, to_timestamp(?)) ELSE rift_open_at END,
            updated_at = now()
      WHERE userid = ? AND run_start = to_timestamp(?) AND step = ?
     RETURNING step`,
    [step, now, rift, now, userid, runStart, step - 1]
  );
  return rows.length > 0;
};

/** The winter decoration was paid at `now` (step 5 beaten): once, ever. True when this call marked it. */
export const markFrostPrize = async (em: EntityManager, userid: number, now: number): Promise<boolean> => {
  const rows = await sql(em).execute<{ userid: number }[]>(
    `UPDATE bym.frostmaw_chain SET prize_at = to_timestamp(?), updated_at = now()
      WHERE userid = ? AND prize_at IS NULL RETURNING userid`,
    [now, userid]
  );
  return rows.length > 0;
};

/**
 * The test hook (`raid/dev/frostchain`, local server only): the chain set to
 * `step` in the run `runStart`, its last step `back` seconds ago (so the next
 * is due once `back` reaches the gap); `forgetRift` also closes the rift and
 * forgets the prize.
 */
export const setFrostChainForTest = async (
  em: EntityManager,
  userid: number,
  runStart: number,
  step: number,
  lastAt: number | null,
  forgetRift: boolean
): Promise<void> => {
  await sql(em).execute(
    `INSERT INTO bym.frostmaw_chain AS c (userid, run_start, step, last_at)
     VALUES (?, to_timestamp(?), ?, CASE WHEN ? THEN NULL ELSE to_timestamp(?) END)
     ON CONFLICT (userid) DO UPDATE
        SET run_start = EXCLUDED.run_start, step = EXCLUDED.step, last_at = EXCLUDED.last_at,
            rift_open_at = CASE WHEN ? THEN NULL ELSE c.rift_open_at END,
            prize_at = CASE WHEN ? THEN NULL ELSE c.prize_at END,
            updated_at = now()`,
    [userid, runStart, step, lastAt === null, lastAt ?? 0, forgetRift, forgetRift]
  );
};

/** What the wild raids' ping needs of the chain. */
export interface FrostChainForRaids {
  /** The chain holds wild raids back now ({@link frostChainPausesWildRaids}). */
  readonly holds: boolean;
  /** The chain is done in the run on now: the after-chain frost raids may roll. */
  readonly afterChain: boolean;
}

const NOTHING: FrostChainForRaids = { holds: false, afterChain: false };

/**
 * The chain's word to the wild raids' ping (owner, 8 Dec 2026): while a
 * player's chain runs their wild raids pause, as Moloch's emergence pauses
 * them; once it is done, the run's after-chain chance of their wild raids
 * are Frostmaw's. Reads the chain only while a Frostmaw run is on: no read at
 * all the rest of the year.
 *
 * @param save - The main yard: `type`, `mapversion`, `tutorialstage`.
 */
export const frostChainForRaids = async (
  em: EntityManager,
  userid: number,
  save: FrostChainSave,
  now: number,
  window: FrostWindow | null = frostWindowAt(now)
): Promise<FrostChainForRaids> => {
  if (!window) return NOTHING;
  const record = await readFrostChain(em, userid);
  const holds = frostChainPausesWildRaids(window, save, record, now);
  return { holds, afterChain: !holds && chainDone(chainInRun(record, window)) };
};

/** A local server's trophy pick for one player (`raid/dev/frostchain { trophy }`), kept a week. */
export const frostTrophyPickKey = (userid: number): string => `frost-trophy-pick:${userid}`;

/**
 * The decoration beating step 5 pays this player: {@link FROST_PRIZE_DECORATION},
 * or on a local server the trophy the owner picked to try (`?frosttrophy=`).
 */
export const frostPrizeFor = async (userid: number, env: NodeJS.ProcessEnv = process.env): Promise<number> => {
  if (env.ENV !== Env.LOCAL) return FROST_PRIZE_DECORATION;
  const picked = Number(await redis.get(frostTrophyPickKey(userid)).catch(() => null));
  return Number.isInteger(picked) && picked > 0 ? picked : FROST_PRIZE_DECORATION;
};
