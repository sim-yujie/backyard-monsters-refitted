import type { EntityManager } from "@mikro-orm/core";

import { JOIN_SECONDS, type RadioKind } from "../../config/RadioTowerConfig.js";
import { logger } from "../../utils/logger.js";
import { radioOn, wakeRadio } from "./state.js";
import type { AttackDetail, MailDetail, NewsDetail } from "./words.js";

/**
 * Notes one alert for a player, if their tower is on, tested and wants it:
 * one insert on the caller's own transaction, no lock, and never a call to
 * Discord. The first attack is due at once, one after it 30 minutes after the
 * last message that held one, everything else in 30 minutes; the sender
 * (`run.ts`) decides again when it is due.
 */
const signal = async (em: EntityManager, userid: number, kind: RadioKind, detail: object, now: number): Promise<void> => {
  if (!radioOn() || !(userid > 0)) return;
  await em.getConnection().execute(
    `INSERT INTO bym.radio_alert (userid, kind, at, due_at, detail)
     SELECT r.userid, ?, ?, ${kind === "attacks" ? `GREATEST(?, COALESCE(r.attack_sent_at, 0) + ${JOIN_SECONDS})` : `? + ${JOIN_SECONDS}`}, ?::jsonb
       FROM bym.radio_tower r JOIN bym."user" u ON u.userid = r.userid
      WHERE r.userid = ? AND r.is_on AND r.tested AND r.paused IS NULL AND ? = ANY (r.kinds)
        AND u.discord_verified AND u.discord_id = r.discord_id`,
    [kind, now, now, JSON.stringify(detail), userid, kind],
    "run",
    em.getTransactionContext?.()
  );
  wakeRadio();
};

/** Written with the in-game notice, inside the landing's transaction: it is there exactly when the attack is. */
export const signalAttack = (em: EntityManager, userid: number, detail: AttackDetail, now: number): Promise<void> =>
  signal(em, userid, "attacks", detail, now);

/**
 * After the thing itself is saved, on a connection of its own: a failure here is
 * logged and changes nothing for the player who caused it.
 */
const quietly = async (em: EntityManager, userid: number, kind: RadioKind, detail: object, now: number): Promise<void> => {
  try {
    if (radioOn()) await signal(em.fork(), userid, kind, detail, now);
  } catch (error) {
    logger.warn(`Radio Tower: ${kind} alert for user ${userid} not noted: ${String(error)}`);
  }
};

export const signalMail = (em: EntityManager, userid: number, detail: MailDetail, now: number): Promise<void> =>
  quietly(em, userid, "mail", detail, now);

export const signalFriend = (em: EntityManager, userid: number, detail: NewsDetail, now: number): Promise<void> =>
  quietly(em, userid, "friends", detail, now);
