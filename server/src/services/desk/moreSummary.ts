import type { EntityManager } from "@mikro-orm/postgresql";

import { SETTING_KEY as DISCORD_LINK } from "../discordLink/store.js";
import { MOUSE_CHECK_SETTING } from "../watch/mouseCheck.js";
import { readMaintenance, SETTING_KEY as MAINTENANCE } from "../admin/maintenance.js";
import { runsBetween, type ScheduleDoc } from "../events/eventSchedule/scheduleDoc.js";
import { runName } from "../events/eventSchedule/scheduleRules.js";
import { readAccount } from "../serviceAccount/account.js";
import { readServerFund, serverFundView, SETTING_KEY as FUND } from "../serverFund/serverFund.js";
import { SETTING_KEY as BRIDGE } from "../telegramBridge/bridgeSwitch.js";
import { readSwitches, SETTING_KEY as BOT_CHECKS } from "../user/botCheckSettings.js";
import { logger } from "../../utils/logger.js";

/**
 * The one figure beside each page in the new dashboard's More menu
 * (30 Dec 2026): what is on now. Each part is a few indexed rows and is read
 * on its own, so one that fails is null and the menu still opens.
 */
export interface MoreSummary {
  readonly maintenance: { readonly on: boolean; readonly cutoffAt: number } | null;
  readonly events: { readonly now: readonly string[]; readonly next: { readonly name: string; readonly startsAt: number } | null } | null;
  readonly announcements: { readonly live: number; readonly coming: number; readonly drafts: number } | null;
  /** The donations typed by hand; null while they are counted by themselves, which asks other sites. */
  readonly fund: { readonly goal: number; readonly donated: number | null } | null;
  readonly scan: { readonly ranAt: string; readonly robots: number } | null;
  readonly watching: number | null;
  readonly moderators: number | null;
  readonly words: number | null;
  readonly alliances: number | null;
  /** The automatic helpers that are off, by name. */
  readonly helpersOff: readonly HelperKey[] | null;
}

export const HELPERS = ["discordBot", "discordLink", "serviceAccount", "telegramBridge", "scriptFlagBlock", "longDayChecks", "turnstile", "mouseCheck"] as const;
export type HelperKey = (typeof HELPERS)[number];

const DAY = 86_400;
/** How far ahead the menu looks for the next event. */
const LOOK_AHEAD = 60 * DAY;

const settingsOf = async (em: EntityManager): Promise<Map<string, unknown>> => {
  const rows = await em.execute<{ key: string; value: unknown }[]>(`SELECT key, value FROM bym.game_setting WHERE key IN (?, ?, ?, ?, ?, ?)`, [
    MAINTENANCE,
    FUND,
    BRIDGE,
    DISCORD_LINK,
    BOT_CHECKS,
    MOUSE_CHECK_SETTING,
  ]);
  return new Map(rows.map((row) => [row.key, row.value]));
};

const isOn = (raw: unknown, unset: boolean): boolean => {
  const on = (raw as { on?: unknown } | null | undefined)?.on;
  return typeof on === "boolean" ? on : unset;
};

export const moreSummary = async (em: () => EntityManager, schedule: () => ScheduleDoc, autoFund: boolean, now = Date.now()): Promise<MoreSummary> => {
  const part = async <T>(what: string, read: () => Promise<T> | T): Promise<T | null> => {
    try {
      return await read();
    } catch (error) {
      logger.warn("Dashboard: the More menu could not read {what}: {error}", { what, error: String(error) });
      return null;
    }
  };
  const count = (what: string, sql: string) => part(what, async () => Number((await em().execute<{ n: number }[]>(sql))[0]!.n));

  const settings = await part("the settings", () => settingsOf(em()));
  const [maintenance, events, announcements, fund, scan, watching, moderators, words, alliances, helpersOff] = await Promise.all([
    settings && part("maintenance", () => (({ on, cutoffAt }) => ({ on, cutoffAt }))(readMaintenance(settings.get(MAINTENANCE)))),
    part("events", () => {
      const at = Math.floor(now / 1000);
      const doc = schedule();
      const runs = runsBetween(doc, at, at + LOOK_AHEAD).filter((run) => !run.cancelled);
      const next = runs.filter((run) => run.startsAt > at).sort((a, b) => a.startsAt - b.startsAt)[0];
      return { now: runs.filter((run) => run.startsAt <= at).map((run) => runName(run)), next: next ? { name: runName(next), startsAt: next.startsAt } : null };
    }),
    part("announcements", async () => {
      const at = new Date(now);
      const [row] = await em().execute<{ live: number; coming: number; drafts: number }[]>(
        `SELECT count(*) FILTER (WHERE status = 'published' AND (starts_at IS NULL OR starts_at <= ?) AND (ends_at IS NULL OR ends_at > ?))::int AS live,
                count(*) FILTER (WHERE status = 'published' AND starts_at > ?)::int AS coming,
                count(*) FILTER (WHERE status = 'draft')::int AS drafts
           FROM bym.announcement`,
        [at, at, at]
      );
      return row!;
    }),
    settings &&
      part("the server fund", () => {
        const stored = readServerFund(settings.get(FUND));
        const view = serverFundView(stored, now, null);
        const automatic = autoFund && stored.mode !== "typed";
        return { goal: stored.goal, donated: automatic ? null : (view?.donated ?? 0) };
      }),
    part("the last scan", async () => {
      const [row] = await em().execute<{ ran_at: Date | string; robots: number }[]>(
        `SELECT ran_at, (SELECT count(DISTINCT f->>'userid')::int
                           FROM jsonb_each(coalesce(result->'scripts', '{}'::jsonb)) part,
                                jsonb_array_elements(CASE WHEN jsonb_typeof(part.value) = 'array' THEN part.value ELSE '[]'::jsonb END) f) AS robots
           FROM bym.suspicious_scan ORDER BY ran_at DESC, id DESC LIMIT 1`
      );
      return row ? { ranAt: new Date(row.ran_at).toISOString(), robots: row.robots } : null;
    }),
    count("the watches", `SELECT count(*)::int AS n FROM bym.player_watch WHERE stopped_at IS NULL`),
    count("the moderators", `SELECT count(*)::int AS n FROM bym.chat_moderator`),
    count("the watched words", `SELECT count(*)::int AS n FROM bym.chat_watch_word`),
    count("the alliance reports", `SELECT count(DISTINCT alliance_id)::int AS n FROM bym.alliance_report WHERE closed_at IS NULL`),
    settings &&
      part("the automatic helpers", async () => {
        const [bot] = await em().execute<{ on: boolean }[]>(`SELECT "on" FROM bym.discord_bot`);
        const checks = readSwitches(settings.get(BOT_CHECKS));
        const on: Record<HelperKey, boolean> = {
          discordBot: bot?.on === true,
          discordLink: isOn(settings.get(DISCORD_LINK), false),
          serviceAccount: (await readAccount(em())).mode !== "off",
          telegramBridge: isOn(settings.get(BRIDGE), true),
          ...checks,
          mouseCheck: isOn(settings.get(MOUSE_CHECK_SETTING), false),
        };
        return HELPERS.filter((key) => !on[key]);
      }),
  ]);
  return { maintenance, events, announcements, fund, scan, watching, moderators, words, alliances, helpersOff };
};
