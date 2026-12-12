import type { EntityManager } from "@mikro-orm/postgresql";

import { Env } from "../../enums/Env.js";
import { logger } from "../../utils/logger.js";

/**
 * The dashboard's on/off switches for the stronger bot checks (owner,
 * 12 Dec 2026, decision 11): one per check.
 *
 * - `scriptFlagBlock`: a browser that says it is driven by a script
 *   (`navigator.webdriver`) cannot sign in (`scriptFlag.ts`). Live game only:
 *   see {@link scriptFlagBlockActive}.
 * - `longDayChecks`: the picture check after 12 hours of real play in a UTC
 *   day, then every 2 hours (`longDay.ts`).
 * - `turnstile`: the invisible Cloudflare Turnstile check while the game is
 *   open (decisions 16-17, `playTurnstile.ts`). Record only: off, the client
 *   loads no widget and the server ignores reports.
 *
 * All start on (decision 8: "live at once"). The Turnstile check starts on
 * too: it only records, its week of data should start the day it ships, and
 * without its keys it costs nothing (every report is "not configured"). Kept in `bym.game_setting`
 * under {@link SETTING_KEY}, as the maintenance switch is, and held in memory
 * so every request can ask without a query; the copy is read again every
 * {@link REFRESH_MS} and at once on the server that made the change.
 *
 * Other checks may keep their own switch in the same row (the mouse check's,
 * from the player-watch work): a save keeps every key it does not know.
 */

export const SETTING_KEY = "bot_checks";
/** How often the copy in memory is read again. */
export const REFRESH_MS = 60_000;

export interface BotCheckSwitches {
  readonly scriptFlagBlock: boolean;
  readonly longDayChecks: boolean;
  readonly turnstile: boolean;
}

export const DEFAULT_SWITCHES: BotCheckSwitches = { scriptFlagBlock: true, longDayChecks: true, turnstile: true };

/** The switch names the dashboard may change. */
export const SWITCH_NAMES = ["scriptFlagBlock", "longDayChecks", "turnstile"] as const satisfies readonly (keyof BotCheckSwitches)[];
export type SwitchName = (typeof SWITCH_NAMES)[number];

const plainObject = (raw: unknown): Record<string, unknown> | null =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;

/** The switches in a stored row; a missing or broken field keeps its default. */
export const readSwitches = (raw: unknown): BotCheckSwitches => {
  const row = plainObject(raw) ?? {};
  return {
    scriptFlagBlock: typeof row.scriptFlagBlock === "boolean" ? row.scriptFlagBlock : DEFAULT_SWITCHES.scriptFlagBlock,
    longDayChecks: typeof row.longDayChecks === "boolean" ? row.longDayChecks : DEFAULT_SWITCHES.longDayChecks,
    turnstile: typeof row.turnstile === "boolean" ? row.turnstile : DEFAULT_SWITCHES.turnstile,
  };
};

/** One dashboard change: any of the switches, true or false. Null when nothing valid was sent. */
export const parseSwitchChange = (body: unknown): Partial<BotCheckSwitches> | null => {
  const row = plainObject(body);
  if (!row) return null;
  const change: { -readonly [K in SwitchName]?: boolean } = {};
  for (const name of SWITCH_NAMES) {
    const raw = row[name];
    if (raw === undefined) continue;
    // A form post sends "true" or "false"; JSON sends the boolean.
    const value = raw === "true" ? true : raw === "false" ? false : raw;
    if (typeof value !== "boolean") return null;
    change[name] = value;
  }
  return Object.keys(change).length ? change : null;
};

let stored: BotCheckSwitches = DEFAULT_SWITCHES;
let storedMeta: { updatedAt: string | null; updatedBy: number | null } = { updatedAt: null, updatedBy: null };

export const botCheckSwitches = (): BotCheckSwitches => stored;

export const storedSwitches = (): { switches: BotCheckSwitches; updatedAt: string | null; updatedBy: number | null } => ({
  switches: stored,
  ...storedMeta,
});

/** Replaces the copy in memory (tests, a read, a write). */
export const setBotCheckSwitches = (switches: BotCheckSwitches): void => {
  stored = switches;
};

/**
 * Whether this server is the live game, where the script-flag block may act
 * (decision 6). `ENV=production` (the live compose file sets it) or PM2's
 * `NODE_ENV=production`; a local or test server (`ENV=local`) never blocks,
 * so our own Playwright tests and the layout check keep working.
 *
 * `SCRIPT_FLAG_BLOCK` in the server's environment overrides it: `off` turns
 * the block off on any server; `force` turns it on for a local server too,
 * for pictures and tests of the block itself. The dashboard switch still has
 * the last word either way.
 */
export const scriptFlagServerAllows = (env: Record<string, string | undefined> = process.env): boolean => {
  const raw = env.SCRIPT_FLAG_BLOCK?.trim().toLowerCase();
  if (raw === "off" || raw === "false") return false;
  if (raw === "force") return true;
  return env.ENV === Env.PROD || env.NODE_ENV === "production";
};

/** Whether a sign-in from a script-driven browser is refused now. */
export const scriptFlagBlockActive = (env: Record<string, string | undefined> = process.env): boolean =>
  stored.scriptFlagBlock && scriptFlagServerAllows(env);

/** Whether the long-day check is on now. */
export const longDayChecksActive = (): boolean => stored.longDayChecks;

/** Whether the invisible Turnstile check runs now (record only). */
export const turnstileActive = (): boolean => stored.turnstile;

/** Reads the row into memory. A failed read keeps what was there. */
export const loadBotCheckSwitches = async (em: EntityManager): Promise<BotCheckSwitches> => {
  try {
    const [row] = await em.execute<{ value: unknown; updated_at: Date | string | null; updated_by: number | null }[]>(
      `SELECT value, updated_at, updated_by FROM bym.game_setting WHERE key = ?`,
      [SETTING_KEY]
    );
    storedMeta = {
      updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
      updatedBy: row?.updated_by ?? null,
    };
    stored = row ? readSwitches(row.value) : DEFAULT_SWITCHES;
  } catch (error) {
    logger.warn("Bot check switches not read, keeping the last ones: {error}", { error: String(error) });
  }
  return stored;
};

/**
 * Writes a change and takes it into memory at once. The row's other keys
 * (another check's switch) are kept: the change is merged into the stored
 * JSON in the database, not written over it.
 */
export const saveBotCheckSwitches = async (
  em: EntityManager,
  change: Partial<BotCheckSwitches>,
  by: number
): Promise<BotCheckSwitches> => {
  const [row] = await em.execute<{ value: unknown }[]>(
    `INSERT INTO bym.game_setting (key, value, updated_at, updated_by) VALUES (?, ?::jsonb, now(), ?)
     ON CONFLICT (key) DO UPDATE SET value = game_setting.value || EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by
     RETURNING value`,
    [SETTING_KEY, JSON.stringify(change), by]
  );
  storedMeta = { updatedAt: new Date().toISOString(), updatedBy: by };
  stored = readSwitches(row?.value ?? { ...stored, ...change });
  logger.info(`Dashboard: bot check switches changed by ${by}: ${JSON.stringify(change)}`);
  return stored;
};

let timer: ReturnType<typeof setInterval> | null = null;

/** Reads the switches now and every {@link REFRESH_MS}. */
export const startBotCheckSwitchRefresh = (em: () => EntityManager): Promise<BotCheckSwitches> => {
  const first = loadBotCheckSwitches(em());
  if (!timer) {
    timer = setInterval(() => void loadBotCheckSwitches(em()), REFRESH_MS);
    timer.unref?.();
  }
  return first;
};
