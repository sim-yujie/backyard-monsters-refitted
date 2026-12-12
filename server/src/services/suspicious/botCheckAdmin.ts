import type { EntityManager } from "@mikro-orm/postgresql";

import { logger } from "../../utils/logger.js";
import { raiseCheck } from "../user/botChallenge.js";
import { challengeKey } from "../user/online.js";

/**
 * "Send bot check" on the Suspicious play tab (owner, 1 Dec 2026): asks one
 * player for the in-game check (`botChallenge.ts`), as a pattern would. Only
 * when the owner presses it; nothing sends one by itself.
 *
 * What the player gets is the normal check: the next time their game asks,
 * the "How many of these are in the picture?" window, and until they answer
 * they read as offline (attackable) and their real game actions pause
 * (`user/checkGate.ts`). A player who is not playing sees it the
 * next time they open the game; the check waits up to 7 days
 * (`online.ts` `CHALLENGE_PENDING_TTL_SECONDS`).
 *
 * Kept like the other dashboard steps: a row in the player's moderation log
 * (`bym.moderation_action`, action `botcheck`, with who sent it and why,
 * marked seen so it never shows the player a pop-up), the in-game check's
 * own log (`bot-check:log`, rule `admin`), and a log line.
 */

export const BOT_CHECK_ACTION = "botcheck";
/** The longest "why" kept. */
export const MAX_BOT_CHECK_WHY = 300;

export type SendBotCheckOutcome =
  | { readonly outcome: "sent"; readonly username: string }
  | { readonly outcome: "noPlayer" }
  | { readonly outcome: "alreadyPending"; readonly username: string };

export interface BotCheckRedis {
  get(key: string): Promise<string | null>;
}

/** Sends the check; refuses a player who has one waiting already. */
export const sendBotCheck = async (
  em: EntityManager,
  redis: BotCheckRedis,
  userid: number,
  adminId: number,
  why: string,
  now: Date = new Date(),
  raise: typeof raiseCheck = raiseCheck,
): Promise<SendBotCheckOutcome> => {
  const [player] = await em.execute<{ userid: number; username: string }[]>(
    `SELECT userid, username FROM bym."user" WHERE userid = ?`,
    [userid],
  );
  if (!player) return { outcome: "noPlayer" };
  if ((await redis.get(challengeKey(userid))) !== null) return { outcome: "alreadyPending", username: player.username };
  const reason = (why.trim() || "Sent from the Suspicious play tab").slice(0, MAX_BOT_CHECK_WHY);
  await raise(userid, { rule: "admin", detail: `sent from the dashboard by user ${adminId}: ${reason}` }, Math.floor(now.getTime() / 1000));
  await em.execute(
    `INSERT INTO bym.moderation_action (userid, admin_id, action, reason, until, chat_report_id, seen_at, created_at)
     VALUES (?, ?, ?, ?, NULL, NULL, ?, ?)`,
    [userid, adminId, BOT_CHECK_ACTION, reason, now, now],
  );
  logger.info(`Dashboard: bot check sent to user ${userid} by ${adminId}`);
  return { outcome: "sent", username: player.username };
};

/** Which of `userids` have a check waiting now. */
export const pendingChecks = async (
  redis: { mget(...keys: string[]): Promise<(string | null)[]> },
  userids: readonly number[],
): Promise<number[]> => {
  if (userids.length === 0) return [];
  const values = await redis.mget(...userids.map(challengeKey));
  return userids.filter((_, i) => values[i] !== null && values[i] !== undefined);
};
