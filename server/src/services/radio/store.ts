import type { EntityManager } from "@mikro-orm/postgresql";

import {
  AWAY_SECONDS,
  CATCH_UP_SECONDS,
  JOIN_SECONDS,
  LEASE_SECONDS,
  LOOK_KINDS,
  NONCE_SECONDS,
  NOTED_SECONDS,
  ONLINE_LOOK_SECONDS,
  WAITING_MOST,
  type RadioKind,
} from "../../config/RadioTowerConfig.js";
import { SETTING_KEY } from "../discordLink/store.js";
import type { Found } from "./look.js";
import { newsExpiry, type Budget, type QuietHours } from "./quiet.js";
import type { AlertRow, AttackDetail } from "./words.js";

/**
 * The Radio Tower's four tables (migration `20270208_CreateRadioTower`). Every
 * time is Unix seconds. Whoever changes a player's alerts or messages holds
 * their `radio_tower` row, always taken before a message's.
 */

export interface TowerRow {
  readonly userid: number;
  readonly is_on: boolean;
  readonly kinds: readonly RadioKind[];
  readonly daily: number;
  readonly quiet_on: boolean;
  readonly quiet_from: number;
  readonly quiet_to: number;
  readonly tz: string;
  readonly discord_id: string | null;
  readonly channel_id: string | null;
  readonly tested: boolean;
  readonly test_failed: boolean;
  readonly test_times: readonly number[];
  readonly paused: "blocked" | "left" | null;
  readonly day_ends_at: number;
  readonly day_count: number;
  readonly attack_sent_at: number | null;
  readonly told_to: number;
  readonly since: number;
}

type Raw = Record<string, any>;
const num = (raw: unknown): number | null => (raw === null || raw === undefined ? null : Number(raw));

const towerOf = (raw: Raw): TowerRow =>
  ({
    ...raw,
    test_times: (raw.test_times ?? []).map(Number),
    day_ends_at: Number(raw.day_ends_at),
    attack_sent_at: num(raw.attack_sent_at),
    told_to: Number(raw.told_to),
    since: Number(raw.since),
  }) as TowerRow;
export const quietOf = (tower: TowerRow): QuietHours => ({ on: tower.quiet_on, from: tower.quiet_from, to: tower.quiet_to });
export const budgetOf = (tower: TowerRow): Budget => ({ count: tower.day_count, endsAt: tower.day_ends_at });

/** A tower that may send: on, reached by its test message, not paused, and still that Discord account's. Reads `r` and `u`. */
const SENDS = `(r.is_on AND r.tested AND r.paused IS NULL AND u.discord_verified AND u.discord_id = r.discord_id) IS TRUE`;
const marks = (list: readonly unknown[]): string => list.map(() => "?").join(", ");

export const readTower = async (em: EntityManager, userid: number): Promise<TowerRow | null> => {
  const [raw] = await em.execute<Raw[]>(`SELECT * FROM bym.radio_tower WHERE userid = ?`, [userid]);
  return raw ? towerOf(raw) : null;
};

/**
 * Locks the player's tower. The caller reads it in its next statement: one
 * that waited for the lock would still see the linked account of before.
 */
export const lockTower = async (tx: EntityManager, userid: number): Promise<boolean> =>
  (await tx.execute<Raw[]>(`SELECT 1 FROM bym.radio_tower WHERE userid = ? FOR UPDATE`, [userid])).length > 0;

const readSender = async (tx: EntityManager, userid: number): Promise<{ tower: TowerRow; sends: boolean; busy: boolean } | null> => {
  const [raw] = await tx.execute<Raw[]>(
    `SELECT r.*, ${SENDS} AS sends, EXISTS (SELECT 1 FROM bym.radio_message m WHERE m.userid = r.userid) AS busy
       FROM bym.radio_tower r JOIN bym."user" u ON u.userid = r.userid WHERE r.userid = ?`,
    [userid]
  );
  return raw ? { tower: towerOf(raw), sends: raw.sends === true, busy: raw.busy === true } : null;
};

/* ── Looks ──────────────────────────────────────────────────────────── */

/** The player is back: their next look comes soon, so it runs while they are here and again once they left. */
export const lookSoon = (em: EntityManager, userid: number, now: number): Promise<unknown> =>
  em.execute(
    `UPDATE bym.radio_tower SET look_at = LEAST(COALESCE(look_at, ?), ?), look_rev = look_rev + 1 WHERE userid = ? AND is_on AND tested AND kinds && ?::text[]`,
    [now + ONLINE_LOOK_SECONDS, now + ONLINE_LOOK_SECONDS, userid, `{${LOOK_KINDS.join(",")}}`]
  );

export interface LookJob {
  readonly userid: number;
  readonly kinds: readonly RadioKind[];
  readonly told_to: number;
  readonly look_rev: number;
}

/** Takes up to `limit` due looks, for two minutes: a server that stops half way leaves them to the next. */
export const claimLooks = async (em: EntityManager, now: number, limit: number): Promise<LookJob[]> => {
  const rows = await em.execute<Raw[]>(
    `UPDATE bym.radio_tower SET look_at = ? WHERE userid IN (
       SELECT userid FROM bym.radio_tower WHERE look_at <= ? ORDER BY look_at LIMIT ? FOR UPDATE SKIP LOCKED)
     RETURNING userid, kinds, told_to, look_rev, is_on AND tested AND paused IS NULL AS wants`,
    [now + 120, now, limit]
  );
  const idle = rows.filter((row) => !row.wants).map((row) => Number(row.userid));
  if (idle.length > 0) await em.execute(`UPDATE bym.radio_tower SET look_at = NULL WHERE userid IN (${marks(idle)}) AND NOT (is_on AND tested AND paused IS NULL)`, idle);
  return rows
    .filter((row) => row.wants)
    .map((row) => ({ userid: Number(row.userid), kinds: row.kinds, told_to: Number(row.told_to), look_rev: Number(row.look_rev) }));
};

/** Players still in the game have seen everything up to now. One statement for all of them. */
export const seenByOnline = (em: EntityManager, userids: readonly number[], now: number): Promise<unknown> =>
  em.execute(`UPDATE bym.radio_tower SET told_to = GREATEST(told_to, ?), look_at = ? WHERE userid IN (${marks(userids)})`, [now, now + ONLINE_LOOK_SECONDS, ...userids]);

/**
 * Notes what a look found and moves `told_to`, together, and only if no other
 * look did since: a finished job is told once. When something asked for a look
 * while this one ran (`look_rev`), another comes soon whatever this one saw.
 */
export const finishLook = (em: EntityManager, job: LookJob, found: readonly Found[], now: number, next: number | null): Promise<boolean> =>
  em.transactional(async (tx) => {
    const [raw] = await tx.execute<Raw[]>(`SELECT * FROM bym.radio_tower WHERE userid = ? AND told_to = ? FOR UPDATE`, [job.userid, job.told_to]);
    if (!raw) return false;
    const again = Number(raw.look_rev) === job.look_rev ? next : Math.min(next ?? Infinity, now + AWAY_SECONDS);
    await tx.execute(`UPDATE bym.radio_tower SET told_to = ?, look_at = ? WHERE userid = ?`, [now, again, job.userid]);
    await addNews(tx, towerOf(raw), found.map((one) => ({ ...one, due_at: now + JOIN_SECONDS })), now);
    return true;
  });

/* ── Waiting alerts ─────────────────────────────────────────────────── */

export type News = Omit<AlertRow, "id" | "expires_at"> & { readonly expires_at?: number };

/** Lets alerts wait: the newest {@link WAITING_MOST} of each kind. The tower's row is locked. */
export const addNews = async (tx: EntityManager, tower: TowerRow, news: readonly News[], now: number): Promise<void> => {
  if (news.length === 0) return;
  const expires = newsExpiry(now, quietOf(tower), tower.tz);
  const kept = [...Map.groupBy(news, (one) => one.kind).values()].flatMap((some) => [...some].sort((a, b) => a.at - b.at).slice(-WAITING_MOST));
  await tx.execute(
    `INSERT INTO bym.radio_alert (userid, kind, at, due_at, expires_at, detail)
     SELECT ?, f.kind, f.at, f.due_at, COALESCE(f.expires_at, ?), f.detail
       FROM jsonb_to_recordset(?::jsonb) AS f (kind text, at bigint, due_at bigint, expires_at bigint, detail jsonb)`,
    [tower.userid, expires, JSON.stringify(kept.map(({ kind, at, due_at, expires_at, detail }) => ({ kind, at, due_at, expires_at, detail })))]
  );
  await tx.execute(
    `DELETE FROM bym.radio_alert WHERE id IN (
       SELECT id FROM (SELECT id, row_number() OVER (PARTITION BY kind ORDER BY at DESC, id DESC) AS n FROM bym.radio_alert WHERE userid = ?) one WHERE n > ?)`,
    [tower.userid, WAITING_MOST]
  );
  const due = Math.min(...kept.map((one) => one.due_at));
  await tx.execute(`UPDATE bym.radio_tower SET due_at = LEAST(COALESCE(due_at, ?), ?), urgent = urgent OR ? WHERE userid = ?`, [
    due,
    due,
    kept.some((one) => one.kind === "attacks"),
    tower.userid,
  ]);
};

/** The in-game notices that are attack alerts, by `message.messagetype` (`outpostNotices.ts`). */
export const ATTACK_NOTICES: Readonly<Record<string, AttackDetail["what"]>> = {
  outpostattacked: "outpost",
  outposttaken: "taken",
  yardattacked: "yard",
  infernoattacked: "inferno",
};
const NOTICE_TYPES = Object.keys(ATTACK_NOTICES);

export interface Heard {
  /** The attack notice's id; null for a mail or friend notice. */
  readonly notice: string | null;
  readonly userid: number;
  readonly kind: RadioKind;
  readonly at: number;
  readonly detail: unknown;
}

/** The attack notices of `ids` that are committed. */
export const readNotices = async (em: EntityManager, ids: readonly string[]): Promise<Heard[]> => {
  if (ids.length === 0) return [];
  const rows = await em.execute<Raw[]>(
    `SELECT id, targetid, messagetype, subject, message, updatetime FROM bym.message WHERE id IN (${marks(ids)}) AND messagetype IN (${marks(NOTICE_TYPES)})`,
    [...ids, ...NOTICE_TYPES]
  );
  return rows.map((row) => ({
    notice: row.id,
    userid: Number(row.targetid),
    kind: "attacks",
    at: Number(row.updatetime),
    detail: { what: ATTACK_NOTICES[row.messagetype]!, subject: row.subject, message: row.message ?? "" } satisfies AttackDetail,
  }));
};

/** The last half hour's attack notices nobody read: the server stopped in between. */
export const missedNotices = async (em: EntityManager, now: number, limit: number): Promise<string[]> => {
  const rows = await em.execute<Raw[]>(
    `SELECT m.id FROM bym.message m
      WHERE m.created_at > to_timestamp(?) AND m.messagetype IN (${marks(NOTICE_TYPES)}) AND m.updatetime > ?
        AND NOT EXISTS (SELECT 1 FROM bym.radio_noted n WHERE n.id = m.id)
      ORDER BY m.created_at DESC LIMIT ?`,
    [now - CATCH_UP_SECONDS, ...NOTICE_TYPES, now - CATCH_UP_SECONDS, limit]
  );
  return rows.map((row) => row.id);
};

/** Those of `userids` whose tower may send. */
export const sendersAmong = async (em: EntityManager, userids: readonly number[]): Promise<Set<number>> => {
  if (userids.length === 0) return new Set();
  const rows = await em.execute<Raw[]>(`SELECT r.userid FROM bym.radio_tower r JOIN bym."user" u ON u.userid = r.userid WHERE r.userid IN (${marks(userids)}) AND ${SENDS}`, [...userids]);
  return new Set(rows.map((row) => Number(row.userid)));
};

/** Marks notices as read; returns those nobody had. */
export const markNoted = async (em: EntityManager, ids: readonly string[], now: number): Promise<Set<string>> => {
  if (ids.length === 0) return new Set();
  const rows = await em.execute<Raw[]>(`INSERT INTO bym.radio_noted (id, at) VALUES ${ids.map(() => "(?, ?)").join(", ")} ON CONFLICT DO NOTHING RETURNING id`, ids.flatMap((id) => [id, now]));
  return new Set(rows.map((row) => row.id));
};

/** One player's news becomes alerts, each attack notice once however often it is read. */
export const noteNews = (em: EntityManager, userid: number, heard: readonly Heard[], now: number): Promise<void> =>
  em.transactional(async (tx) => {
    const sender = (await lockTower(tx, userid)) ? await readSender(tx, userid) : null;
    const fresh = await markNoted(tx, heard.flatMap(({ notice }) => (notice === null ? [] : [notice])), now);
    if (!sender?.sends) return;
    const { tower } = sender;
    const news = heard.filter(({ notice }) => notice === null || fresh.has(notice));
    // The first attack goes at once, one after it 30 minutes after the last message that held one.
    const attackDue = Math.max(now, (tower.attack_sent_at ?? 0) + JOIN_SECONDS);
    await addNews(
      tx,
      tower,
      news.filter(({ kind }) => tower.kinds.includes(kind)).map(({ kind, at, detail }) => ({ kind, at, detail, due_at: kind === "attacks" ? attackDue : at + JOIN_SECONDS })),
      now
    );
    // An attack may have given the yard Protection: when that ends is only known by looking.
    if (tower.kinds.includes("protection") && news.some(({ detail }) => (detail as { what?: string }).what === "yard")) {
      await tx.execute(`UPDATE bym.radio_tower SET look_at = LEAST(COALESCE(look_at, ?), ?), look_rev = look_rev + 1 WHERE userid = ?`, [now, now, userid]);
    }
  });

/** Players with something due, those with an attack first. */
export const duePlayers = async (em: EntityManager, now: number, limit: number): Promise<number[]> => {
  const found: number[] = [];
  for (const urgent of [true, false]) {
    if (found.length >= limit) break;
    const rows = await em.execute<Raw[]>(`SELECT userid FROM bym.radio_tower WHERE urgent = ? AND due_at <= ? ORDER BY due_at LIMIT ?`, [urgent, now, limit - found.length]);
    found.push(...rows.map((row) => Number(row.userid)));
  }
  return found;
};

/** The player's tower, locked, with all that waits; `sends` false: it may not send now. Null: gone, or another server has it. */
export const takeWaiting = async (tx: EntityManager, userid: number): Promise<{ tower: TowerRow; sends: boolean; busy: boolean; alerts: AlertRow[] } | null> => {
  const locked = await tx.execute<Raw[]>(`SELECT 1 FROM bym.radio_tower WHERE userid = ? FOR UPDATE SKIP LOCKED`, [userid]);
  const sender = locked.length > 0 ? await readSender(tx, userid) : null;
  if (!sender) return null;
  const alerts = await tx.execute<Raw[]>(`SELECT id, kind, at, due_at, expires_at, detail FROM bym.radio_alert WHERE userid = ? ORDER BY at, id`, [userid]);
  return {
    ...sender,
    alerts: alerts.map((row) => ({ id: Number(row.id), kind: row.kind, at: Number(row.at), due_at: Number(row.due_at), expires_at: Number(row.expires_at), detail: row.detail })),
  };
};

/** Only `kept` go on waiting, and are asked about again at `until`. */
export const keepWaiting = async (tx: EntityManager, userid: number, kept: readonly AlertRow[], until: number | null): Promise<void> => {
  const ids = kept.map((alert) => alert.id);
  await tx.execute(`DELETE FROM bym.radio_alert WHERE userid = ?${ids.length > 0 ? ` AND id NOT IN (${marks(ids)})` : ""}`, [userid, ...ids]);
  await tx.execute(`UPDATE bym.radio_tower SET due_at = ?, urgent = ? WHERE userid = ?`, [until, kept.some((alert) => alert.kind === "attacks"), userid]);
};
export const dropAllAlerts = (tx: EntityManager, userid: number): Promise<void> => keepWaiting(tx, userid, [], null);

/** Asks about the player's alerts again at `until`. */
export const postpone = (tx: EntityManager, userid: number, until: number): Promise<unknown> => tx.execute(`UPDATE bym.radio_tower SET due_at = ? WHERE userid = ?`, [until, userid]);

/** The alerts become one message, with a place in the day. */
export const queueMessage = async (tx: EntityManager, tower: TowerRow, alerts: readonly AlertRow[], message: { attack: boolean; budget: Budget }, now: number): Promise<void> => {
  await tx.execute(`INSERT INTO bym.radio_message (userid, account, urgent, alerts, expires_at, next_try_at, charged_until) VALUES (?, ?, ?, ?::jsonb, ?, ?, ?)`, [
    tower.userid,
    tower.discord_id,
    message.attack,
    JSON.stringify(alerts),
    Math.max(...alerts.map((alert) => alert.expires_at)),
    now,
    message.budget.endsAt,
  ]);
  await keepWaiting(tx, tower.userid, [], null);
  await keepBudget(tx, tower.userid, message.budget);
  if (message.attack) await tx.execute(`UPDATE bym.radio_tower SET attack_sent_at = ? WHERE userid = ?`, [now, tower.userid]);
};

const keepBudget = (tx: EntityManager, userid: number, { count, endsAt }: Budget): Promise<unknown> =>
  tx.execute(`UPDATE bym.radio_tower SET day_count = ?, day_ends_at = ? WHERE userid = ?`, [count, endsAt, userid]);

/* ── Messages on their way ──────────────────────────────────────────── */

export interface MessageRow {
  readonly id: number;
  readonly userid: number;
  readonly test: boolean;
  /** The Discord account it is for, and no other. */
  readonly account: string;
  readonly expires_at: number;
  readonly tries: number;
  /** The first try that may have arrived. */
  readonly unsure_at: number | null;
  /** The chat kept for that account, or null. */
  readonly channel: string | null;
  /** `next_try_at` while this server has it; once it differs, another one does. */
  lease: number;
}

/** Takes up to `limit` messages to try now, for a minute: a server that stops half way leaves them to the next. */
export const claimMessages = async (em: EntityManager, now: number, limit: number): Promise<MessageRow[]> => {
  const rows = await em.execute<Raw[]>(
    `WITH taken AS (
       UPDATE bym.radio_message SET next_try_at = ? WHERE id IN (
         SELECT id FROM bym.radio_message WHERE next_try_at <= ? ORDER BY test DESC, urgent DESC, next_try_at LIMIT ? FOR UPDATE SKIP LOCKED)
       RETURNING *)
     SELECT m.id, m.userid, m.test, m.account, m.expires_at, m.tries, m.unsure_at, m.next_try_at, CASE WHEN r.discord_id = m.account THEN r.channel_id END AS channel
       FROM taken m LEFT JOIN bym.radio_tower r ON r.userid = m.userid
      ORDER BY m.test DESC, m.urgent DESC, m.id`,
    [now + LEASE_SECONDS, now, limit]
  );
  return rows.map((row) => ({
    id: Number(row.id),
    userid: Number(row.userid),
    test: row.test,
    account: row.account,
    expires_at: Number(row.expires_at),
    tries: Number(row.tries),
    unsure_at: num(row.unsure_at),
    channel: row.channel ?? null,
    lease: Number(row.next_try_at),
  }));
};

export interface TakenMessage {
  readonly tower: TowerRow;
  /** The dashboard's switch, read now. */
  readonly on: boolean;
  /** Its player may still get it on that Discord account, in that chat. */
  readonly wanted: boolean;
  readonly content: string | null;
  readonly alerts: readonly AlertRow[];
  /** The player's day without this message in it. */
  readonly budget: Budget;
}

/** Locks the player's tower and reads the message as it is now; null when it is gone or no longer this server's. */
export const takeMessage = async (tx: EntityManager, row: MessageRow, channel: string | null): Promise<TakenMessage | null> => {
  if (!(await lockTower(tx, row.userid))) return null;
  const [raw] = await tx.execute<Raw[]>(
    `SELECT r.*, m.content, m.alerts, m.charged_until, u.discord_verified AND u.discord_id = m.account AND (CASE WHEN m.test THEN r.is_on ELSE ${SENDS} END) AS wanted,
            EXISTS (SELECT 1 FROM bym.game_setting s WHERE s.key = ? AND s.value->>'on' = 'true') AS switched_on
       FROM bym.radio_message m JOIN bym.radio_tower r ON r.userid = m.userid JOIN bym."user" u ON u.userid = m.userid
      WHERE m.id = ? AND m.next_try_at = ?`,
    [SETTING_KEY, row.id, row.lease]
  );
  if (!raw) return null;
  const tower = towerOf(raw);
  const budget = budgetOf(tower);
  return {
    tower,
    on: raw.switched_on === true,
    wanted: raw.wanted === true && (channel === null || tower.channel_id === channel),
    content: raw.content,
    alerts: raw.alerts ?? [],
    budget: num(raw.charged_until) === budget.endsAt ? { ...budget, count: Math.max(0, budget.count - 1) } : budget,
  };
};

/** Just before the call: from here on it may have arrived. A message of alerts takes its place in the day it goes out. */
export const markTrying = async (tx: EntityManager, row: MessageRow, now: number, sending: { alerts: readonly AlertRow[]; attack: boolean; budget: Budget } | null): Promise<void> => {
  await tx.execute(`UPDATE bym.radio_message SET next_try_at = ?, unsure_at = COALESCE(unsure_at, ?) WHERE id = ?`, [now + LEASE_SECONDS, now, row.id]);
  row.lease = now + LEASE_SECONDS;
  if (!sending) return;
  await tx.execute(`UPDATE bym.radio_message SET alerts = ?::jsonb, urgent = ?, charged_until = ? WHERE id = ?`, [JSON.stringify(sending.alerts), sending.attack, sending.budget.endsAt, row.id]);
  await keepBudget(tx, row.userid, sending.budget);
};

/** Asks again at `at`. `row.unsure_at` is from before the last try, which surely did not arrive; `unsure`: that one may have. */
export const retryAt = (em: EntityManager, row: MessageRow, at: number, tries: number, unsure = false): Promise<unknown> =>
  em.execute(`UPDATE bym.radio_message SET next_try_at = ?, tries = ?${unsure ? "" : ", unsure_at = ?"} WHERE id = ? AND next_try_at = ?`, [
    at,
    tries,
    ...(unsure ? [] : [row.unsure_at]),
    row.id,
    row.lease,
  ]);

/** Whether a repeat at `at` could arrive a second time. */
export const pastNonce = (unsureAt: number | null, at: number): boolean => unsureAt !== null && at - unsureAt >= NONCE_SECONDS;

/** `failed`: surely never arrived, so its place in the day is free again. `unsure`: it may have. */
export type End = "arrived" | "failed" | "unsure" | "blocked" | "left";

/**
 * The message is over: it goes, and what follows from that is written with it.
 * False when it was gone already, or another server has it: nothing is written.
 */
export const endMessage = (em: EntityManager, row: Pick<MessageRow, "id" | "userid" | "lease">, how: End, now: number): Promise<boolean> =>
  em.transactional(async (tx) => {
    const tower = await lockTower(tx, row.userid);
    const [gone] = await tx.execute<Raw[]>(`DELETE FROM bym.radio_message WHERE id = ? AND next_try_at = ? RETURNING test, urgent, account, charged_until`, [row.id, row.lease]);
    if (!gone) return false;
    if (!tower) return true;
    if (how === "arrived" && gone.urgent) await tx.execute(`UPDATE bym.radio_tower SET attack_sent_at = ? WHERE userid = ?`, [now, row.userid]);
    if (how !== "arrived" && how !== "unsure") await freePlace(tx, row.userid, num(gone.charged_until), gone.urgent);
    if (gone.test) {
      // Alerts start from now, if it is still that account.
      if (how === "arrived") {
        await tx.execute(
          `UPDATE bym.radio_tower SET tested = true, test_failed = false, paused = NULL, told_to = ?, since = ?, look_at = CASE WHEN kinds && ?::text[] THEN ?::bigint END
            WHERE userid = ? AND discord_id = ?`,
          [now, now, `{${LOOK_KINDS.join(",")}}`, now, row.userid, gone.account]
        );
      } else await tx.execute(`UPDATE bym.radio_tower SET test_failed = true WHERE userid = ?`, [row.userid]);
    }
    // Discord cannot reach the player: nothing more is noted or sent until a test arrives.
    if (how === "blocked" || how === "left") {
      await tx.execute(`UPDATE bym.radio_tower SET paused = ?, look_at = NULL WHERE userid = ?`, [how, row.userid]);
      await dropAllAlerts(tx, row.userid);
    }
    return true;
  });

const freePlace = (tx: EntityManager, userid: number, chargedUntil: number | null, attack: boolean): Promise<unknown> =>
  tx.execute(
    `UPDATE bym.radio_tower SET day_count = GREATEST(0, day_count - CASE WHEN day_ends_at = ? THEN 1 ELSE 0 END)${attack ? ", attack_sent_at = NULL" : ""} WHERE userid = ?`,
    [chargedUntil, userid]
  );

/** The message is taken apart again: `alerts` wait until `until`, each until its own end. Its row is locked by {@link takeMessage}. */
export const backToWaiting = async (tx: EntityManager, tower: TowerRow, row: MessageRow, alerts: readonly AlertRow[], until: number, now: number): Promise<void> => {
  const [gone] = await tx.execute<Raw[]>(`DELETE FROM bym.radio_message WHERE id = ? RETURNING urgent, charged_until`, [row.id]);
  await freePlace(tx, row.userid, num(gone?.charged_until), gone?.urgent === true);
  await addNews(tx, tower, alerts, now);
  await postpone(tx, row.userid, until);
};

/** Keeps an account's chat, or forgets it (null). Only a test message may bring a new account. */
export const keepChannel = (em: EntityManager, row: MessageRow, channel: string | null): Promise<void> =>
  em.transactional(async (tx) => {
    if (!(await lockTower(tx, row.userid))) return;
    await tx.execute(
      `UPDATE bym.radio_tower r SET tested = r.tested AND r.discord_id IS NOT DISTINCT FROM m.account, discord_id = m.account, channel_id = ?
         FROM bym.radio_message m, bym."user" u
        WHERE r.userid = ? AND m.id = ? AND u.userid = r.userid AND u.discord_verified AND u.discord_id = m.account AND (m.test OR r.discord_id = m.account)`,
      [channel, row.userid, row.id]
    );
  });

/* ── Keeping it small ───────────────────────────────────────────────── */

/** Deletes what is past its end, up to `limit` of each. Runs while Discord rests, too. */
export const dropExpired = async (em: EntityManager, now: number, limit: number): Promise<number> => {
  const alerts = await em.execute<Raw[]>(
    `DELETE FROM bym.radio_alert WHERE id IN (SELECT id FROM bym.radio_alert WHERE expires_at <= ? ORDER BY expires_at LIMIT ? FOR UPDATE SKIP LOCKED) RETURNING userid`,
    [now, limit]
  );
  // Who has nothing left waiting need not be asked about. Locked first, so the second statement sees every alert noted before.
  const userids = `{${[...new Set(alerts.map((row) => row.userid))].join(",")}}`;
  if (alerts.length > 0) {
    await em.transactional(async (tx) => {
      const held = await tx.execute<Raw[]>(`SELECT userid FROM bym.radio_tower WHERE userid = ANY (?::int[]) ORDER BY userid FOR UPDATE SKIP LOCKED`, [userids]);
      await tx.execute(
        `UPDATE bym.radio_tower r SET due_at = NULL, urgent = false WHERE userid = ANY (?::int[]) AND NOT EXISTS (SELECT 1 FROM bym.radio_alert a WHERE a.userid = r.userid)`,
        [`{${held.map((row) => row.userid).join(",")}}`]
      );
    });
  }
  const noted = await em.execute<Raw[]>(`DELETE FROM bym.radio_noted WHERE id IN (SELECT id FROM bym.radio_noted WHERE at <= ? ORDER BY at LIMIT ?) RETURNING id`, [now - NOTED_SECONDS, limit]);
  // One a server is trying right now has its next try ahead.
  const messages = await em.execute<Raw[]>(`SELECT id, userid, next_try_at, unsure_at FROM bym.radio_message WHERE expires_at <= ? AND next_try_at <= ? ORDER BY expires_at LIMIT ?`, [now, now, limit]);
  for (const row of messages) {
    await endMessage(em, { id: Number(row.id), userid: Number(row.userid), lease: Number(row.next_try_at) }, row.unsure_at === null ? "failed" : "unsure", now);
  }
  return Math.max(alerts.length, noted.length, messages.length);
};

/** The nearest second something is due, or null. Four index reads. */
export const nextDue = async (em: EntityManager): Promise<number | null> => {
  const [row] = await em.execute<Raw[]>(
    `SELECT LEAST((SELECT min(look_at) FROM bym.radio_tower WHERE look_at IS NOT NULL),
                  (SELECT min(due_at) FROM bym.radio_tower WHERE urgent = true AND due_at IS NOT NULL),
                  (SELECT min(due_at) FROM bym.radio_tower WHERE urgent = false AND due_at IS NOT NULL),
                  (SELECT min(next_try_at) FROM bym.radio_message)) AS next`
  );
  return num(row?.next);
};
