import type { EntityManager } from "@mikro-orm/postgresql";

import { logger } from "../../utils/logger.js";
import { attackStats, attackNoticeText, takenNoticeText, yardAttackNoticeText } from "../maproom/v2/outpostNotices.js";
import { recordNotifications } from "../notifications/notifications.js";
import type { WorldAlert } from "./world.js";

/** Monster Dominion's entries in the bell. They name players by alias only. */

const EVENT = "Monster Dominion";

const attackJob = (kind: string, { subject, message }: { subject: string; message: string }, stats?: unknown) => ({
  kind, id: "", t: null,
  detail: { text: `${EVENT}: ${subject}. ${message}`, subject: `${EVENT}: ${subject}`, ...(stats !== undefined && { stats }) },
});

const plainJob = (kind: string, text: string) => ({ kind, id: "", t: null, detail: { text } });

export const alertJob = (alert: WorldAlert) => {
  if (alert.kind === "ended") {
    return plainJob("dominionEnded", `${EVENT} is over. You finished ${ordinal(alert.rank)} in your world.` +
      (alert.title ? " You earned the Dominion Champion title." : "") + " Open Events to see the final standings.");
  }
  const { by, yard, damage = 0, loot = {}, housedLost } = alert;
  if (alert.kind === "lost") return attackJob("dominionOutpostLost", takenNoticeText(by, yard));
  return attackJob("dominionAttacked",
    yard.kind === "main" ? yardAttackNoticeText(by, damage, loot) : attackNoticeText(by, yard, damage, loot),
    attackStats(damage, loot, housedLost));
};

export const ordinal = (n: number): string => {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return n + (teen ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th");
};

/** A failed notification never undoes a battle: it is logged and the rest still go out. */
const send = async (em: EntityManager, userid: number, jobs: readonly unknown[]): Promise<void> => {
  try {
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
  const jobs = new Map<number, unknown[]>();
  for (const alert of alerts) {
    const userid = users.get(aliases[alert.slot] ?? "");
    if (userid !== undefined) jobs.set(userid, [...(jobs.get(userid) ?? []), alertJob(alert)]);
  }
  for (const [userid, list] of jobs) await send(em, userid, list);
};

export const announceStart = async (em: EntityManager, startsAt: number): Promise<void> => {
  const rows = await em.execute<{ userid: number; world: number; alias: string }[]>(
    "SELECT userid, world, alias FROM bym.dominion_entry WHERE starts_at = ? AND userid IS NOT NULL AND world IS NOT NULL", [startsAt]);
  for (const { userid, world, alias } of rows) {
    await send(em, userid, [plainJob("dominionStarted",
      `${EVENT} has started. You are ${alias} in World ${world}. Open your list of yards and pick Dominion Yard.`)]);
  }
};
