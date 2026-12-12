import type { EntityManager } from "@mikro-orm/postgresql";

import type { BotTrigger } from "../user/botPatterns.js";

/**
 * The mouse check (owner's bot-check grilling, 12 Dec 2026, decisions 2, 8
 * and 11): on a PC, a person moves the mouse to a button before pressing it;
 * a script that "clicks" at a spot often does not. The game client says for
 * each press whether the mouse moved just before (`web/src/api/pointerSignal.ts`),
 * riding on the request the press sends (`?pi=m1|m0|t`).
 *
 * Record-only at first: every server counts the clicks per account and day
 * (`mouseCounts.ts`) for the Suspicious play report. The dashboard's switch
 * (stored in `bym.game_setting` under {@link MOUSE_CHECK_SETTING}, default
 * OFF) turns on the picture check: past {@link MOUSE_CHECK} in a UTC day, a
 * player is asked for the in-game check once that day. Touch presses are
 * never judged.
 */

/** The game setting row that holds the switch. */
export const MOUSE_CHECK_SETTING = "bot_check_mouse";

/**
 * PLACEHOLDER NUMBERS (owner 12 Dec 2026: "pick its number from data").
 * The mouse check stays OFF until the lead has looked at about a week of the
 * report's mouse section and set these; only then is the switch turned on.
 *
 * - `minClicks`: PC clicks (real actions pressed with a mouse) in the UTC day
 *   before the check can fire.
 * - `stillShare`: the share of those clicks with no mouse movement just
 *   before them, at or above which the picture check is raised (once a day).
 */
export const MOUSE_CHECK = { minClicks: 200, stillShare: 0.9 } as const;

/** The day's counters live this long in Redis (only while the switch is on). */
export const MOUSE_DAY_TTL_SECONDS = 2 * 86_400;

/** What the press said: mouse moved first, mouse did not, a touch. "" for nothing said. */
export type PressInput = "m1" | "m0" | "t" | "";

/** The request's `pi` value, as one of {@link PressInput}; anything else is "". */
export const pressInputOf = (raw: unknown): PressInput =>
  raw === "m1" || raw === "m0" || raw === "t" ? raw : "";

export const mouseDayKey = (day: string, userid: number): string => `mouse-check:${day}:${userid}`;

// ---- The switch ------------------------------------------------------------------

export interface MouseSwitch {
  readonly on: boolean;
  readonly updatedAt: string | null;
  readonly updatedBy: number | null;
}

export const readMouseSwitch = async (em: EntityManager): Promise<MouseSwitch> => {
  const [row] = await em.execute<{ value: { on?: unknown } | null; updated_at: Date | string | null; updated_by: number | null }[]>(
    `SELECT value, updated_at, updated_by FROM bym.game_setting WHERE key = ?`,
    [MOUSE_CHECK_SETTING],
  );
  if (!row) return { on: false, updatedAt: null, updatedBy: null };
  return {
    on: row.value?.on === true,
    updatedAt: row.updated_at === null ? null : new Date(row.updated_at).toISOString(),
    updatedBy: row.updated_by,
  };
};

export const saveMouseSwitch = async (em: EntityManager, on: boolean, by: number): Promise<void> => {
  await em.execute(
    `INSERT INTO bym.game_setting (key, value, updated_at, updated_by) VALUES (?, ?::jsonb, now(), ?)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [MOUSE_CHECK_SETTING, JSON.stringify({ on }), by],
  );
};

// ---- The check (switch on) ---------------------------------------------------------

/** What the check needs; the server's Redis and bot check by default (`watchState.ts`). */
export interface MouseCheckDeps {
  send(command: string, args: string[]): Promise<unknown>;
  /** Whether a picture check already waits for the player. */
  pending(userid: number): Promise<boolean>;
  raise(userid: number, trigger: BotTrigger, nowSeconds: number): Promise<void>;
}

/** Whether a day's counts pass the line in {@link MOUSE_CHECK}. */
export const pastMouseLine = (clicks: number, still: number, line: { minClicks: number; stillShare: number } = MOUSE_CHECK): boolean =>
  clicks >= line.minClicks && still / clicks >= line.stillShare;

/**
 * One mouse click while the switch is on: adds it to the player's day in
 * Redis and raises the picture check the first time the day passes the line.
 * Returns whether it raised one.
 */
export const observeMouseClick = async (
  deps: MouseCheckDeps,
  userid: number,
  moved: boolean,
  nowMs: number,
  line: { minClicks: number; stillShare: number } = MOUSE_CHECK,
): Promise<boolean> => {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const key = mouseDayKey(day, userid);
  const clicks = Number(await deps.send("HINCRBY", [key, "c", "1"]));
  if (clicks === 1) await deps.send("EXPIRE", [key, String(MOUSE_DAY_TTL_SECONDS)]);
  const still = Number(moved ? ((await deps.send("HGET", [key, "s"])) ?? 0) : await deps.send("HINCRBY", [key, "s", "1"]));
  if (!pastMouseLine(clicks, still, line)) return false;
  // Once a day: the first server to mark it raises it.
  if (Number(await deps.send("HSETNX", [key, "r", "1"])) !== 1) return false;
  if (await deps.pending(userid)) return false;
  await deps.raise(
    userid,
    { rule: "mouse", detail: `${still} of ${clicks} PC clicks today with no mouse movement just before` },
    Math.floor(nowMs / 1000),
  );
  return true;
};
