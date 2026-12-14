import type { EntityManager } from "@mikro-orm/postgresql";

import type { Spot } from "./botPicture.js";
import type { CheckReplay } from "./checkReplay.js";
import { ROBOT_LIKE_SCORE } from "./cursorScore.js";

/**
 * The picture checks' replays (migration `20261227_CreateBotCheckReplay`;
 * owner's grilling, 14 Dec 2026): one row per answer, every player, kept
 * {@link REPLAY_KEEP_DAYS} days and then deleted by the Suspicious play scan's
 * daily clean-up (`scan.ts` `pruneSuspiciousPlay` calls {@link pruneCheckReplays}).
 * Raw SQL, no entity.
 */

export const REPLAY_KEEP_DAYS = 30;
/** Rows a player's list on the dashboard shows. */
export const REPLAY_LIST_MAX = 50;
/** Robot-like answers one report lists at most. */
export const ROBOT_LIST_MAX = 200;

const DAY_MS = 86_400_000;

export interface ReplayRowIn {
  readonly userid: number;
  readonly challengeId: string;
  readonly answeredAtMs: number;
  /** When the server made the check, ms; null for a check from before this was kept. */
  readonly madeAtMs: number | null;
  /** From the check shown to Done, ms: the replay's own clock; null without a replay. */
  readonly solveMs: number | null;
  readonly passed: boolean;
  readonly target: string;
  readonly count: number;
  readonly seed: string;
  readonly spots: readonly Spot[];
  readonly taps: readonly (readonly [number, number])[];
  /** `m`, `t`, `p`, `x` or "" (`checkReplay.ts`); "none" when no replay came. */
  readonly input: string;
  /** phone, tablet, pc, script, other (`detectors.ts` `deviceKind`). */
  readonly device: string;
  readonly replay: CheckReplay | null;
  readonly score: number | null;
  readonly reasons: readonly string[];
}

/** A row on a list: no replay, picture or spots. */
export interface ReplaySummary {
  readonly id: number;
  readonly userid: number;
  readonly username: string;
  readonly answeredAt: string;
  readonly madeAtMs: number | null;
  readonly solveMs: number | null;
  readonly passed: boolean;
  readonly target: string;
  readonly count: number;
  readonly taps: number;
  readonly input: string;
  readonly device: string;
  readonly hasReplay: boolean;
  readonly score: number | null;
  readonly reasons: string;
}

/** A whole row, for the replay itself. */
export interface ReplayFull extends ReplaySummary {
  readonly seed: string;
  readonly spots: Spot[];
  readonly tapList: [number, number][];
  readonly replay: CheckReplay | null;
}

type Num = number | string | null;
const n = (value: Num | undefined): number => (value === null || value === undefined ? 0 : Number(value));
const nOrNull = (value: Num | undefined): number | null => (value === null || value === undefined ? null : Number(value));
const json = <T>(value: unknown): T => (typeof value === "string" ? (JSON.parse(value) as T) : (value as T));

interface ReplaySqlRow {
  id: Num;
  userid: Num;
  username: string | null;
  answered_at: Date | string;
  made_at_ms: Num;
  solve_ms: Num;
  passed: boolean;
  target: string;
  count: Num;
  taps: unknown;
  input: string;
  device: string;
  has_replay: boolean;
  score: Num;
  reasons: string;
  seed?: string;
  spots?: unknown;
  replay?: unknown;
}

const toSummary = (row: ReplaySqlRow): ReplaySummary => ({
  id: n(row.id),
  userid: n(row.userid),
  username: row.username ?? `#${n(row.userid)}`,
  answeredAt: (typeof row.answered_at === "string" ? new Date(row.answered_at) : row.answered_at).toISOString(),
  madeAtMs: nOrNull(row.made_at_ms),
  solveMs: nOrNull(row.solve_ms),
  passed: row.passed,
  target: row.target,
  count: n(row.count),
  taps: json<unknown[]>(row.taps).length,
  input: row.input,
  device: row.device,
  hasReplay: row.has_replay,
  score: nOrNull(row.score),
  reasons: row.reasons,
});

const SUMMARY_SELECT = `
  SELECT r.id, r.userid, u.username, r.answered_at, r.made_at_ms, r.solve_ms, r.passed, r.target, r.count, r.taps,
         r.input, r.device, (r.replay IS NOT NULL) AS has_replay, r.score, r.reasons
    FROM bym.bot_check_replay r LEFT JOIN bym."user" u ON u.userid = r.userid`;

/** Keeps one answer. */
export const storeCheckReplay = async (em: EntityManager, row: ReplayRowIn): Promise<void> => {
  await em.execute(
    `INSERT INTO bym.bot_check_replay
       (userid, challenge_id, answered_at, made_at_ms, solve_ms, passed, target, count, seed, spots, taps, input, device, replay, score, reasons)
     VALUES (?, left(?, 32), ?, ?, ?, ?, left(?, 8), ?, left(?, 64), ?::jsonb, ?::jsonb, left(?, 8), left(?, 8), ?::jsonb, ?, left(?, 600))`,
    [
      row.userid,
      row.challengeId,
      new Date(row.answeredAtMs),
      row.madeAtMs,
      row.solveMs,
      row.passed,
      row.target,
      row.count,
      row.seed,
      JSON.stringify(row.spots),
      JSON.stringify(row.taps),
      row.input,
      row.device,
      row.replay === null ? null : JSON.stringify(row.replay),
      row.score,
      row.reasons.join("; "),
    ],
  );
};

/** A player's answers, newest first. */
export const listPlayerReplays = async (em: EntityManager, userid: number, limit = REPLAY_LIST_MAX): Promise<ReplaySummary[]> =>
  (await em.execute<ReplaySqlRow[]>(`${SUMMARY_SELECT} WHERE r.userid = ? ORDER BY r.answered_at DESC, r.id DESC LIMIT ?`, [userid, limit])).map(
    toSummary,
  );

/** One answer whole; null when it is gone. */
export const readCheckReplay = async (em: EntityManager, id: number): Promise<ReplayFull | null> => {
  const [row] = await em.execute<ReplaySqlRow[]>(
    `SELECT r.id, r.userid, u.username, r.answered_at, r.made_at_ms, r.solve_ms, r.passed, r.target, r.count, r.taps,
            r.input, r.device, (r.replay IS NOT NULL) AS has_replay, r.score, r.reasons, r.seed, r.spots, r.replay
       FROM bym.bot_check_replay r LEFT JOIN bym."user" u ON u.userid = r.userid WHERE r.id = ?`,
    [id],
  );
  if (!row) return null;
  return {
    ...toSummary(row),
    seed: row.seed ?? "",
    spots: json<Spot[]>(row.spots),
    tapList: json<[number, number][]>(row.taps),
    replay: row.replay === null || row.replay === undefined ? null : json<CheckReplay>(row.replay),
  };
};

/** The day's robot-like answers (score {@link ROBOT_LIKE_SCORE} or more), worst first, for the report. */
export const robotLikeReplays = async (
  em: EntityManager,
  startMs: number,
  endMs: number,
  limit = ROBOT_LIST_MAX,
): Promise<ReplaySummary[]> =>
  (
    await em.execute<ReplaySqlRow[]>(
      `${SUMMARY_SELECT} WHERE r.answered_at >= ? AND r.answered_at < ? AND r.score >= ?
        ORDER BY r.score DESC, r.answered_at DESC LIMIT ?`,
      [new Date(startMs), new Date(endMs), ROBOT_LIKE_SCORE, limit],
    )
  ).map(toSummary);

/** Deletes answers older than {@link REPLAY_KEEP_DAYS} days; returns how many. */
export const pruneCheckReplays = async (em: EntityManager, nowMs = Date.now()): Promise<number> => {
  const gone = await em.execute<{ id: Num }[]>(`DELETE FROM bym.bot_check_replay WHERE answered_at < ? RETURNING id`, [
    new Date(nowMs - REPLAY_KEEP_DAYS * DAY_MS),
  ]);
  return gone.length;
};
