import type { EntityManager } from "@mikro-orm/postgresql";
import z from "zod";

import { logger } from "../../utils/logger.js";
import { DAY, dominionEndsAt, dominionPhase, REGISTRATION_DAYS, RESULTS_DAYS } from "./rules.js";
import {
  DEFAULT_SETTING, pinnedStart, readSetting, REGISTRATION_MODES, registrationOpen, setStoredSetting, SETTING_KEY,
  storedSetting, type DominionSetting,
} from "./season.js";
import { worldProblems } from "./shared.js";

/** The dashboard's Monster Dominion controls. Every change is one transaction with its log line. */

const MAX_DAYS_AHEAD = 365;
const LOG_LINES = 20;

const bool = z.union([z.boolean(), z.enum(["true", "false"]).transform((text) => text === "true")]);
export const dominionChange = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("schedule"), startsAt: z.coerce.number().int().positive(), newSeason: bool.optional() }),
  z.strictObject({ action: z.literal("registration"), mode: z.enum(REGISTRATION_MODES) }),
  z.strictObject({ action: z.literal("switch"), on: bool }),
]);
export type DominionChange = z.infer<typeof dominionChange>;

export class DominionChangeRefused extends Error {
  constructor(readonly reason: string, message: string) { super(message); }
}
const refuse = (reason: string, message: string): never => { throw new DominionChangeRefused(reason, message); };

const when = (at: number) => new Date(at * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";
const players = (count: number) => `${count} registered ${count === 1 ? "player" : "players"}`;

interface SeasonRow { drawn: boolean; entrants: number }

const seasonRow = async (em: EntityManager, startsAt: number | null, lock = false): Promise<SeasonRow | null> => {
  if (startsAt === null) return null;
  const [row] = await em.execute<{ drawn: boolean }[]>(
    `SELECT drawn FROM bym.dominion_season WHERE starts_at = ? ${lock ? "FOR UPDATE" : ""}`, [startsAt]);
  if (!row) return null;
  const [count] = await em.execute<{ entrants: number }[]>(
    "SELECT count(userid)::integer AS entrants FROM bym.dominion_entry WHERE starts_at = ?", [startsAt]);
  return { drawn: row.drawn, entrants: count?.entrants ?? 0 };
};

/** Move the season and everyone in it. Registration rows keep their yard plans. */
const carryOver = async (tx: EntityManager, from: number, to: number): Promise<void> => {
  await tx.execute("INSERT INTO bym.dominion_season (starts_at) VALUES (?) ON CONFLICT DO NOTHING", [to]);
  await tx.execute(`
    UPDATE bym.dominion_entry e SET starts_at = ? WHERE e.starts_at = ?
      AND NOT EXISTS (SELECT 1 FROM bym.dominion_entry o WHERE o.starts_at = ? AND o.userid = e.userid)
  `, [to, from, to]);
  await tx.execute("DELETE FROM bym.dominion_season WHERE starts_at = ?", [from]);
};

const schedule = async (
  tx: EntityManager, before: DominionSetting, change: Extract<DominionChange, { action: "schedule" }>, now: number,
): Promise<{ after: DominionSetting; summary: string }> => {
  const { startsAt: to, newSeason } = change;
  if (to <= now) refuse("past", "Pick a start time in the future.");
  if (to > now + MAX_DAYS_AHEAD * DAY) refuse("tooFar", "Pick a start time within a year.");
  const from = before.startsAt;
  if (from === to) refuse("same", "The season already starts then.");
  const target = await seasonRow(tx, to, true);
  if (target?.drawn) refuse("used", "Another season already used that start time.");
  const current = await seasonRow(tx, from, true);
  let summary = `Start set to ${when(to)}`;
  let registration = before.registration;
  if (from !== null && current && !current.drawn) {
    await carryOver(tx, from, to);
    summary = `Start moved from ${when(from)} to ${when(to)}, ${players(current.entrants)} carried over`;
  } else if (from !== null && current && current.entrants > 0 && now < dominionEndsAt(from) + RESULTS_DAYS * DAY) {
    const running = now < dominionEndsAt(from);
    // Replacing a season players are in takes two deliberate steps.
    if (before.enabled) {
      refuse("started", running
        ? `The season with ${players(current.entrants)} is running, so its date can't change. Switch the event off first if you want to replace it.`
        : `Players can still see the last results until ${when(dominionEndsAt(from) + RESULTS_DAYS * DAY)}. Switch the event off first if you want to replace them.`);
    }
    if (!newSeason) {
      refuse("confirmNew", `The season from ${when(from)} has ${players(current.entrants)}. They won't be in a new season and must register again.`);
    }
    registration = "auto";
    summary = `New season set for ${when(to)}. The season from ${when(from)} was left with ${players(current.entrants)}`;
  } else if (current?.drawn) {
    registration = "auto";
  }
  return { after: { ...before, startsAt: to, registration }, summary };
};

export const changeDominion = async (em: EntityManager, change: DominionChange, by: number, now: number): Promise<void> => {
  if (pinnedStart() !== null) {
    refuse("pinned", "This test server's season is set by DOMINION_START_UTC. Remove it from the server's environment to use these controls.");
  }
  const { after, summary } = await em.transactional(async (tx) => {
    await tx.execute("INSERT INTO bym.game_setting (key, value, updated_by) VALUES (?, ?::jsonb, ?) ON CONFLICT DO NOTHING",
      [SETTING_KEY, JSON.stringify(DEFAULT_SETTING), by]);
    const [row] = await tx.execute<{ value: unknown }[]>("SELECT value FROM bym.game_setting WHERE key = ? FOR UPDATE", [SETTING_KEY]);
    const before = readSetting(row?.value);
    let result: { after: DominionSetting; summary: string };
    if (change.action === "schedule") {
      result = await schedule(tx, before, change, now);
    } else {
      const start = before.startsAt;
      if (start === null) return refuse("noDate", "Pick a start time first.");
      const season = await seasonRow(tx, start, true);
      if (change.action === "registration") {
        if (now >= start) refuse("started", "This season has started, so registration stays closed.");
        const words = { auto: "opens by itself 7 days before the start", open: "opened", closed: "closed" };
        result = { after: { ...before, registration: change.mode }, summary: `Registration ${words[change.mode]}` };
      } else {
        if (change.on && now >= start && !season?.drawn) {
          refuse("past", `The start time ${when(start)} has passed. Pick a new one.` +
            (season?.entrants ? ` The ${players(season.entrants)} carry over.` : ""));
        }
        if (change.on && now >= dominionEndsAt(start) + RESULTS_DAYS * DAY) refuse("over", "This season is over. Pick a new start time.");
        result = { after: { ...before, enabled: change.on }, summary: `Event switched ${change.on ? "on" : "off"}` };
      }
    }
    const value = JSON.stringify(result.after);
    await tx.execute("UPDATE bym.game_setting SET value = ?::jsonb, updated_at = now(), updated_by = ? WHERE key = ?", [value, by, SETTING_KEY]);
    await tx.execute("INSERT INTO bym.dominion_log (by_user, action, summary, value) VALUES (?, ?, ?, ?::jsonb)",
      [by, change.action, result.summary, value]);
    return result;
  });
  setStoredSetting(after, { updatedAt: new Date().toISOString(), updatedBy: by });
  logger.info(`Dashboard: Monster Dominion ${change.action} by ${by}: ${summary}`);
};

/** Everything the dashboard panel shows. Counts only, no player names. */
export const dominionPanel = async (em: EntityManager, now: number) => {
  const { setting, updatedAt, updatedBy } = storedSetting();
  const pinned = pinnedStart();
  const startsAt = pinned ?? setting.startsAt;
  const enabled = pinned !== null || setting.enabled;
  const registration = pinned !== null ? "auto" as const : setting.registration;
  const season = await seasonRow(em, startsAt);
  const [worlds] = startsAt === null ? [] : await em.execute<{ worlds: number; bots: number }[]>(`
    SELECT count(DISTINCT world)::integer AS worlds, (count(*) FILTER (WHERE userid IS NULL))::integer AS bots
    FROM bym.dominion_entry WHERE starts_at = ? AND world IS NOT NULL
  `, [startsAt]);
  const log = await em.execute<{ at: Date | string; by: number | null; summary: string }[]>(
    "SELECT at, by_user AS by, summary FROM bym.dominion_log ORDER BY id DESC LIMIT ?", [LOG_LINES]);
  return {
    now, enabled, startsAt, registration, updatedAt, updatedBy,
    pinned: pinned !== null,
    endsAt: startsAt === null ? null : dominionEndsAt(startsAt),
    resultsUntil: startsAt === null ? null : dominionEndsAt(startsAt) + RESULTS_DAYS * DAY,
    opensAt: startsAt === null ? null : startsAt - REGISTRATION_DAYS * DAY,
    registrationOpen: enabled && startsAt !== null && registrationOpen({ startsAt, registration }, now),
    phase: startsAt === null ? null : now < startsAt ? "before" as const : dominionPhase(startsAt, now)?.phase ?? "over" as const,
    drawn: season?.drawn ?? false,
    registered: season?.entrants ?? 0,
    worlds: worlds?.worlds ?? 0,
    bots: worlds?.bots ?? 0,
    problems: startsAt === null ? [] : worldProblems(startsAt),
    log: log.map(({ at, by, summary }) => ({ at: new Date(at).toISOString(), by, summary })),
  };
};
