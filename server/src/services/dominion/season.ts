import type { EntityManager } from "@mikro-orm/postgresql";

import { logger } from "../../utils/logger.js";
import { DAY, REGISTRATION_DAYS } from "./rules.js";

/**
 * Which Monster Dominion season players see. The dashboard owns it
 * (`admin.ts`), kept in `bym.game_setting` under {@link SETTING_KEY} and held
 * in memory like the other dashboard switches. No row: the event is off.
 *
 * On a local server `DOMINION_START_UTC` pins a season for tests and wins over
 * the dashboard, which then only shows it. Other servers ignore it.
 */

export const SETTING_KEY = "monster_dominion";
/** How often the copy in memory is read again. */
export const REFRESH_MS = 60_000;

/** "auto" opens seven days before the start. The other two are the owner's choice. */
export const REGISTRATION_MODES = ["auto", "open", "closed"] as const;
export type RegistrationMode = (typeof REGISTRATION_MODES)[number];

export interface DominionSetting {
  readonly enabled: boolean;
  /** Unix seconds, or null before the first date is picked. */
  readonly startsAt: number | null;
  readonly registration: RegistrationMode;
}

export interface DominionSeason {
  readonly startsAt: number;
  readonly registration: RegistrationMode;
}

export const DEFAULT_SETTING: DominionSetting = { enabled: false, startsAt: null, registration: "auto" };

/** A stored row, with any missing or broken field at its default. */
export const readSetting = (raw: unknown): DominionSetting => {
  const row = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    enabled: row.enabled === true,
    startsAt: Number.isSafeInteger(row.startsAt) && (row.startsAt as number) > 0 ? (row.startsAt as number) : null,
    registration: REGISTRATION_MODES.find((mode) => mode === row.registration) ?? DEFAULT_SETTING.registration,
  };
};

export const localServer = (env: Record<string, string | undefined> = process.env): boolean =>
  env.ENV === "local" && env.NODE_ENV !== "production";

/** The season a local test server is pinned to, or null. */
export const pinnedStart = (env: Record<string, string | undefined> = process.env): number | null => {
  const raw = env.DOMINION_START_UTC;
  if (!localServer(env) || !raw || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(raw)) return null;
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== raw.slice(0, -1) + ".000Z") return null;
  return ms / 1000;
};

let stored: DominionSetting = DEFAULT_SETTING;
let storedMeta: { updatedAt: string | null; updatedBy: number | null } = { updatedAt: null, updatedBy: null };

export const storedSetting = () => ({ setting: stored, ...storedMeta });

export const setStoredSetting = (setting: DominionSetting, meta = storedMeta): void => {
  stored = setting;
  storedMeta = meta;
};

/** The season on now or coming, or null while the event is off. */
export const dominionSeason = (env: Record<string, string | undefined> = process.env): DominionSeason | null => {
  const pinned = pinnedStart(env);
  if (pinned !== null) return { startsAt: pinned, registration: "auto" };
  return stored.enabled && stored.startsAt !== null
    ? { startsAt: stored.startsAt, registration: stored.registration } : null;
};

export const dominionStart = (env: Record<string, string | undefined> = process.env): number | null =>
  dominionSeason(env)?.startsAt ?? null;

export const registrationOpen = ({ startsAt, registration }: DominionSeason, now: number): boolean =>
  now < startsAt && (registration === "open" || (registration === "auto" && now >= startsAt - REGISTRATION_DAYS * DAY));

/**
 * Hold the dashboard's setting still for the rest of this transaction and say
 * whether this season still takes registrations. A date change waits for it.
 */
export const confirmRegistration = async (tx: EntityManager, startsAt: number, now: number): Promise<boolean> => {
  if (pinnedStart() !== null) return pinnedStart() === startsAt;
  const [row] = await tx.execute<{ value: unknown }[]>(
    "SELECT value FROM bym.game_setting WHERE key = ? FOR SHARE", [SETTING_KEY]);
  const { enabled, startsAt: current, registration } = readSetting(row?.value);
  return enabled && current === startsAt && registrationOpen({ startsAt, registration }, now);
};

/** Reads the row into memory. A failed read keeps what was there. */
export const loadDominionSetting = async (em: EntityManager): Promise<DominionSetting> => {
  try {
    const [row] = await em.execute<{ value: unknown; updated_at: Date | string | null; updated_by: number | null }[]>(
      "SELECT value, updated_at, updated_by FROM bym.game_setting WHERE key = ?", [SETTING_KEY]);
    setStoredSetting(readSetting(row?.value), {
      updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
      updatedBy: row?.updated_by ?? null,
    });
  } catch (error) {
    logger.warn("Monster Dominion setting not read, keeping the last one: {error}", { error: String(error) });
  }
  return stored;
};

let timer: ReturnType<typeof setInterval> | null = null;

/** Reads the setting now and every {@link REFRESH_MS}. */
export const startDominionRefresh = (em: () => EntityManager): Promise<DominionSetting> => {
  const first = loadDominionSetting(em());
  if (!timer) {
    timer = setInterval(() => void loadDominionSetting(em()), REFRESH_MS);
    timer.unref?.();
  }
  return first;
};
