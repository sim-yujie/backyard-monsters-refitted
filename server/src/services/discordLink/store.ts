import { createHmac } from "node:crypto";
import { LockMode, UniqueConstraintViolationException } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";

import { DISCORD_LINK_SHINY } from "../../config/DiscordLinkConfig.js";
import { Save } from "../../database/models/save.model.js";
import { BaseType } from "../../enums/Base.js";
import { DISCORD_GOAL } from "../../game-data/goals.js";
import { applyBaseline } from "../goals/goalRules.js";
import { updateOnboarding } from "../onboarding/state.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import type { DiscordAccount } from "./oauth.js";
import { codePostOf, POST_KEY, type CodePost } from "./codePost.js";
import type { LinkRefusal } from "./refusals.js";

/**
 * What "Connect Discord" keeps:
 *
 * - on the player's `bym.user` row while connected: `discord_id`,
 *   `discord_tag` (the Discord username) and `discord_verified`. One Discord
 *   account on one game account at a time (a unique index). Disconnecting
 *   empties them; deleting the account takes the row.
 * - `bym.discord_link_reward`: one row per Shiny earned, so it is earned once per
 *   game account and once per Discord account, ever. It holds the Discord id
 *   only as a keyed scramble ({@link discordHash}), and outlives
 *   disconnecting and account deletion (then without the player's number).
 * - `bym.game_setting` {@link SETTING_KEY}: the dashboard's switch, off until
 *   the owner turns it on. Read each time, so every server follows it at once.
 * - `bym.game_setting` `discord_link_code`: the bot's post for connecting with
 *   a code (`codePost.ts`).
 */

export const SETTING_KEY = "discord_link";

/** The scramble of a Discord id: the same id gives the same one, and without the key it leads nowhere. */
export const discordHash = (discordId: string, key: string): string => createHmac("sha256", key).update(`discord:${discordId}`).digest("hex");

export interface LinkState {
  readonly on: boolean;
  readonly linked: boolean;
  readonly name: string | null;
  /** This game account earned its Shiny: it waits in Goals, or was collected. */
  readonly paid: boolean;
  /** The bot's post for codes, as stored; null until the owner has put it up. */
  readonly post: CodePost | null;
}

export const readLinkState = async (em: EntityManager, userid: number): Promise<LinkState> => {
  const [row] = await em.execute<{ on: boolean | null; linked: boolean; name: string | null; paid: boolean; post: unknown }[]>(
    `SELECT (SELECT value->>'on' = 'true' FROM bym.game_setting WHERE key = ?) AS "on",
            (SELECT value FROM bym.game_setting WHERE key = ?) AS post,
            u.discord_verified AND u.discord_id IS NOT NULL AS linked, u.discord_tag AS name,
            EXISTS (SELECT 1 FROM bym.discord_link_reward r WHERE r.userid = u.userid) AS paid
       FROM bym."user" u WHERE u.userid = ?`,
    [SETTING_KEY, POST_KEY, userid]
  );
  const linked = row?.linked === true;
  return { on: row?.on === true, linked, name: linked ? (row?.name ?? null) : null, paid: row?.paid === true, post: codePostOf(row?.post) };
};

/** Whether the Discord account is on another game account now. */
export const linkedElsewhere = async (em: EntityManager, userid: number, discordId: string): Promise<boolean> => {
  const rows = await em.execute(`SELECT 1 FROM bym."user" WHERE discord_id = ? AND discord_verified AND userid <> ? LIMIT 1`, [discordId, userid]);
  return rows.length > 0;
};

export type LinkOutcome = { readonly ok: true; readonly waiting: number } | { readonly ok: false; readonly reason: LinkRefusal };

/**
 * Connects the account and, if neither side earned the Shiny before, marks
 * the goal {@link DISCORD_GOAL} done, all in one transaction. The Shiny itself
 * is paid when the player collects the goal (`services/goals/claim.ts`; owner,
 * 28 Dec 2026), also after disconnecting. `waiting` is that Shiny, or 0. The main yard's row lock comes first, as for every
 * Shiny change (`services/admin/shinyAwards.ts`): two tabs of one player wait
 * for each other there. Two players with one Discord account meet at the
 * unique index, and the later one is refused.
 */
export const linkAndMark = async (em: EntityManager, userid: number, account: DiscordAccount, hashKey: string): Promise<LinkOutcome> => {
  try {
    return await em.transactional(async (tx): Promise<LinkOutcome> => {
      const [yard] = await tx.execute<{ save_basesaveid: number | string | null }[]>(`SELECT save_basesaveid FROM bym."user" WHERE userid = ?`, [userid]);
      if (!yard?.save_basesaveid) return { ok: false, reason: "noYard" };
      const save = await tx.findOne(Save, { basesaveid: Number(yard.save_basesaveid) }, { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true });
      if (!save || save.type !== BaseType.MAIN || save.userid !== userid) return { ok: false, reason: "noYard" };
      const [user] = await tx.execute<{ discord_id: string | null; discord_verified: boolean }[]>(
        `SELECT discord_id, discord_verified FROM bym."user" WHERE userid = ? FOR UPDATE`,
        [userid]
      );
      if (!user) return { ok: false, reason: "noYard" };
      if (user.discord_verified && user.discord_id && user.discord_id !== account.id) return { ok: false, reason: "otherLinked" };
      if (await linkedElsewhere(tx, userid, account.id)) return { ok: false, reason: "linkedElsewhere" };

      await tx.execute(`UPDATE bym."user" SET discord_id = ?, discord_tag = ?, discord_verified = true WHERE userid = ?`, [account.id, account.name, userid]);
      const earned = await tx.execute<{ amount: number }[]>(
        `INSERT INTO bym.discord_link_reward (discord_hash, userid, amount) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING amount`,
        [discordHash(account.id, hashKey), userid, DISCORD_LINK_SHINY]
      );
      if (earned.length === 0) return { ok: true, waiting: 0 };
      const now = getCurrentDateTime();
      save.onboarding = updateOnboarding(save, (record) => {
        // A save from before Goals: its baseline first, or it would take this goal without its Shiny.
        applyBaseline(save, record, now);
        record.goals[DISCORD_GOAL] = { ...record.goals[DISCORD_GOAL], done: now };
      });
      await tx.flush();
      return { ok: true, waiting: DISCORD_LINK_SHINY };
    });
  } catch (error) {
    if (error instanceof UniqueConstraintViolationException) return { ok: false, reason: "linkedElsewhere" };
    throw error;
  }
};

/** Forgets the player's Discord account. The earned row stays, so connecting again earns nothing. */
export const unlink = (em: EntityManager, userid: number): Promise<unknown> =>
  em.execute(
    `UPDATE bym."user" SET discord_id = NULL, discord_tag = NULL, discord_verified = false, discord_avatar_checked_at = NULL WHERE userid = ?`,
    [userid]
  );

export interface LinkTotals {
  readonly on: boolean;
  readonly updatedAt: string | null;
  readonly linked: number;
  readonly paid: number;
  readonly shiny: number;
}

/** The dashboard's figures. */
export const linkTotals = async (em: EntityManager): Promise<LinkTotals> => {
  const [row] = await em.execute<{ on: boolean | null; updated_at: Date | string | null; linked: string; paid: string; shiny: string }[]>(
    `SELECT s.value->>'on' = 'true' AS "on", s.updated_at,
            (SELECT count(*) FROM bym."user" WHERE discord_verified AND discord_id IS NOT NULL) AS linked,
            (SELECT count(*) FROM bym.discord_link_reward) AS paid,
            (SELECT coalesce(sum(amount), 0) FROM bym.discord_link_reward) AS shiny
       FROM (SELECT 1) one LEFT JOIN bym.game_setting s ON s.key = ?`,
    [SETTING_KEY]
  );
  return {
    on: row?.on === true,
    updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
    linked: Number(row?.linked ?? 0),
    paid: Number(row?.paid ?? 0),
    shiny: Number(row?.shiny ?? 0),
  };
};

export const switchLink = (em: EntityManager, on: boolean, by: number): Promise<unknown> =>
  em.execute(
    `INSERT INTO bym.game_setting (key, value, updated_at, updated_by) VALUES (?, ?::jsonb, now(), ?)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [SETTING_KEY, JSON.stringify({ on }), by]
  );
