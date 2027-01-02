import type { EntityManager } from "@mikro-orm/postgresql";

import { logger } from "../../utils/logger.js";
import type { AttackStats } from "../../database/models/message.model.js";
import { RESOURCE_KEYS } from "../base/economy/resourceBudget.js";
import { attackCountText, attackStats, attackNoticeText, takenNoticeText, yardAttackNoticeText } from "../maproom/v2/outpostNotices.js";
import { recordNotifications, recordRunning } from "../notifications/notifications.js";
import type { WorldAlert } from "./world.js";

/** Monster Dominion's entries in the bell. They name players by alias only. */

const EVENT = "Monster Dominion";

const attackJob = (kind: string, { subject, message }: { subject: string; message: string }, stats?: unknown) => ({
  kind, id: "", t: null,
  detail: { text: `${EVENT}: ${subject}. ${message}`, subject: `${EVENT}: ${subject}`, ...(stats !== undefined && { stats }) },
});

const plainJob = (kind: string, text: string) => ({ kind, id: "", t: null, detail: { text } });

type OutpostAttack = Extract<WorldAlert, { kind: "attacked" | "lost" }>;
const countedAlert = (alert: WorldAlert): alert is OutpostAttack => alert.kind === "attacked" && alert.yard.kind === "outpost";

interface AttackCount { attacks: number; stats: AttackStats }
const countOf = (job: unknown): AttackCount | null => {
  const detail = (job as { detail?: Partial<AttackCount> } | null)?.detail;
  return detail?.stats && Number(detail.attacks) > 0 ? { attacks: Number(detail.attacks), stats: detail.stats } : null;
};

/**
 * The one entry for all attacks on a player's outposts since they last read
 * it: who and where for a single attack, then how many, the worst damage and
 * all that was looted.
 */
export const attackCountJob = (previous: unknown, alerts: readonly OutpostAttack[]) => {
  const before = countOf(previous);
  const attacks = (before?.attacks ?? 0) + alerts.length;
  const all = [...(before ? [before.stats] : []), ...alerts.map(({ damage = 0, loot = {}, housedLost }) => attackStats(damage, loot, housedLost))];
  const loot = Object.fromEntries(RESOURCE_KEYS.map((key) => [key, all.reduce((sum, stats) => sum + (stats.loot[key] ?? 0), 0)]));
  const stats = attackStats(Math.max(...all.map(({ damage }) => damage)), loot, all.reduce((sum, { housedLost }) => sum + (housedLost ?? 0), 0));
  const text = attacks === 1 ? attackNoticeText(alerts[0]!.by, alerts[0]!.yard, stats.damage, loot) : attackCountText(attacks, stats.damage, loot);
  const job = attackJob("dominionAttacked", text, stats);
  return { ...job, detail: { ...job.detail, attacks } };
};

export const alertJob = (alert: WorldAlert) => {
  if (alert.kind === "ended") {
    return plainJob("dominionEnded", `${EVENT} is over. You finished ${ordinal(alert.rank)} in your world.` +
      (alert.title ? " You earned the Dominion Champion title." : "") + " Open Events to see the final standings.");
  }
  const { by, yard, damage = 0, loot = {}, housedLost } = alert;
  if (alert.kind === "lost") return attackJob("dominionOutpostLost", takenNoticeText(by, yard));
  if (countedAlert(alert)) return attackCountJob(null, [alert]);
  return attackJob("dominionAttacked", yardAttackNoticeText(by, damage, loot), attackStats(damage, loot, housedLost));
};

export const ordinal = (n: number): string => {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return n + (teen ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th");
};

/** A failed notification never undoes a battle: it is logged and the rest still go out. */
const send = async (em: EntityManager, userid: number, jobs: readonly unknown[], attacks: readonly OutpostAttack[] = []): Promise<void> => {
  try {
    if (attacks.length) await recordRunning(em, userid, "dominionAttacked", (previous) => attackCountJob(previous, attacks));
    await recordNotifications(em, userid, null, "jobs", jobs.map((job) => [job]));
  } catch (error) {
    logger.warn("Monster Dominion notification for user {userid} failed: {error}", { userid, error: String(error) });
  }
};

/** Call after the world's transaction has committed. */
export const deliverAlerts = async (
  em: EntityManager, startsAt: number, world: number, aliases: readonly string[], alerts: readonly WorldAlert[],
): Promise<void> => {
  if (!alerts.length) return;
  const rows = await em.execute<{ alias: string; userid: number }[]>(
    "SELECT alias, userid FROM bym.dominion_entry WHERE starts_at = ? AND world = ? AND userid IS NOT NULL", [startsAt, world],
  ).catch((error: unknown) => {
    logger.warn("Monster Dominion notifications not sent: {error}", { error: String(error) });
    return [];
  });
  const users = new Map(rows.map(({ alias, userid }) => [alias, userid]));
  const perUser = new Map<number, WorldAlert[]>();
  for (const alert of alerts) {
    const userid = users.get(aliases[alert.slot] ?? "");
    if (userid !== undefined) perUser.set(userid, [...(perUser.get(userid) ?? []), alert]);
  }
  for (const [userid, list] of perUser) {
    await send(em, userid, list.filter((alert) => !countedAlert(alert)).map(alertJob), list.filter(countedAlert));
  }
};

export const announceStart = async (em: EntityManager, startsAt: number): Promise<void> => {
  const rows = await em.execute<{ userid: number; world: number; alias: string }[]>(
    "SELECT userid, world, alias FROM bym.dominion_entry WHERE starts_at = ? AND userid IS NOT NULL AND world IS NOT NULL", [startsAt]);
  for (const { userid, world, alias } of rows) {
    await send(em, userid, [plainJob("dominionStarted",
      `${EVENT} has started. You are ${alias} in World ${world}. Open your list of yards and pick Dominion Yard.`)]);
  }
};
