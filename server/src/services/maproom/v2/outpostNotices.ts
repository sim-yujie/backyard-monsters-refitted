import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";
import { Message, type AttackStats } from "../../../database/models/message.model.js";
import { Thread } from "../../../database/models/thread.model.js";
import { Save } from "../../../database/models/save.model.js";
import { BaseType } from "../../../enums/Base.js";
import { MapRoomVersion } from "../../../enums/MapRoom.js";
import { cellCoordsFromBaseId } from "./rangeCheck.js";
import { SYSTEM_SENDER } from "../../mail/systemSender.js";
import { nudgeMail } from "../../mail/mailNudge.js";
import { nextThreadId } from "../../mail/nextThreadId.js";
import { signalAttack } from "../../radio/signal.js";

/**
 * Telling a player when one of their Map Room 2 outposts is attacked or taken
 * (outposts WP8, #187; the owner's answer to Q3, 2026-09-28).
 *
 * Flash told the owner nothing: a lost outpost simply vanished from their list.
 * Each event now leaves the outpost's owner one message in the mailbox (the
 * `thread` and `message` tables the Flash-era mail routes read), from the game
 * rather than from the attacker, so the attacker and everyone else see nothing
 * of it. The owner's next own main yard load hands the unshown ones back in
 * its `completed` list, for the "While you were away" notice, and marks them
 * read (`takeOutpostNotices`); they stay in the mailbox.
 *
 * The text is written once, here, and stored whole. An attack notice also
 * stores its numbers (`attackstats`: damage and loot), which the bell, the
 * away notice and the mailbox show as icons, with the text kept for screen
 * readers and for notices older than the numbers (less-text job 3, 28 Oct).
 */

export { SYSTEM_SENDER } from "../../mail/systemSender.js";

export const OUTPOST_ATTACKED = "outpostattacked";
export const OUTPOST_TAKEN = "outposttaken";
/**
 * A Map Room 1 main yard was attacked (bot neighbours §4.8, #242): written in
 * this same form by the after-defence hook (WP8) and handed back here with the
 * outpost notices. Map Room 1 has no cells, so the web mailbox offers no
 * "Show on map" for it.
 */
export const YARD_ATTACKED = "yardattacked";
/**
 * Another player attacked the player's Inferno yard (`docs/design/inferno.md`
 * §2.7, WP 3.4): written by the landing, or by the server closing an attack
 * its attacker left (`services/inferno/infernoPlayerLanding.ts`). No cell.
 */
export const INFERNO_ATTACKED = "infernoattacked";

/** The notices' kinds in the away notice, the load's `completed` list. */
export type OutpostNoticeKind = "outpostAttacked" | "outpostTaken" | "yardAttacked" | "infernoAttacked";

const KIND_OF: Readonly<Record<string, OutpostNoticeKind>> = {
  [OUTPOST_ATTACKED]: "outpostAttacked",
  [OUTPOST_TAKEN]: "outpostTaken",
  [YARD_ATTACKED]: "yardAttacked",
  [INFERNO_ATTACKED]: "infernoAttacked",
};

/** A resource amount per key, as the loot is counted. */
export type ResourceAmounts = Partial<Record<"r1" | "r2" | "r3" | "r4", number>>;

const RESOURCE_NAMES: Readonly<Record<string, string>> = {
  r1: "Twigs",
  r2: "Pebbles",
  r3: "Putty",
  r4: "Goo",
};

/** The Inferno's own resources, in the same keys (`docs/design/inferno.md` §2.3). */
const INFERNO_RESOURCE_NAMES: Readonly<Record<string, string>> = {
  r1: "Bone",
  r2: "Coal",
  r3: "Sulfur",
  r4: "Magma",
};

/** "1,234 Twigs and 500 Goo", or "" when nothing was taken. */
const amountsText = (amounts: ResourceAmounts, names = RESOURCE_NAMES): string => {
  const parts = (["r1", "r2", "r3", "r4"] as const).flatMap((key) => {
    const amount = Math.floor(Number(amounts[key] ?? 0));
    return amount > 0 ? [`${amount.toLocaleString("en-GB")} ${names[key]}`] : [];
  });
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
};

export interface OutpostCell {
  readonly x: number;
  readonly y: number;
}

/**
 * "Bramble attacked your outpost at (243, 206)" and what it cost: the damage
 * it was left at and the loot taken from the owner's pool. The housed
 * monsters a fallen Housing took (issue #160) are not told (owner, 27 Oct).
 */
export const attackNoticeText = (
  attacker: string,
  cell: OutpostCell,
  damage: number,
  loot: ResourceAmounts,
): { subject: string; message: string } => ({
  subject: `${attacker} attacked your outpost at (${cell.x}, ${cell.y})`,
  message: costText(damage, loot),
});

/** "Your outposts were attacked 12 times", the worst of it and the loot of all of them. */
export const attackCountText = (attacks: number, worst: number, loot: ResourceAmounts): { subject: string; message: string } => {
  const taken = amountsText(loot);
  return {
    subject: `your outposts were attacked ${attacks} times`,
    message: `The worst attack left one ${damagePercent(worst)}% damaged. ${taken === "" ? "Nothing was looted" : `${taken} were looted in all`}.`,
  };
};

/**
 * "Bramble attacked your yard" and what it cost, in an outpost notice's words
 * (bot neighbours §4.8, #241). The same words whoever the attacker was.
 */
export const yardAttackNoticeText = (
  attacker: string,
  damage: number,
  loot: ResourceAmounts,
): { subject: string; message: string } => ({
  subject: `${attacker} attacked your yard`,
  message: costText(damage, loot),
});

/**
 * "Bramble attacked your Inferno yard" and what it cost, in Inferno words:
 * "It was left 30% damaged. 1,200 Bone and 300 Coal were looted." (WP 3.4).
 */
export const infernoAttackNoticeText = (
  attacker: string,
  damage: number,
  loot: ResourceAmounts,
): { subject: string; message: string } => ({
  subject: `${attacker} attacked your Inferno yard`,
  message: costText(damage, loot, INFERNO_RESOURCE_NAMES),
});

/**
 * "It was left 63% damaged. 1,234 Twigs were looted." The damage is a
 * sentence of its own, so a list of resources never runs on after it (S3
 * browser check: "100% damaged, 4,837 Bone, 4,546 Coal, ... were looted").
 */
const costText = (damage: number, loot: ResourceAmounts, names = RESOURCE_NAMES): string => {
  const taken = amountsText(loot, names);
  return `It was left ${damagePercent(damage)}% damaged. ${taken === "" ? "Nothing was looted" : `${taken} were looted`}.`;
};

/** A yard's damage as the notices give it: a whole percent, never below 0. */
const damagePercent = (damage: number): number => Math.max(0, Math.round(damage));

/**
 * An attack notice's numbers, as `message.attackstats` keeps them: the damage
 * as {@link costText} words it, the loot in whole units with nothing for a
 * resource not taken, and the housed monsters lost (kept, not told).
 */
export const attackStats = (damage: number, loot: ResourceAmounts, housedLost = 0): AttackStats => {
  const taken: Partial<Record<"r1" | "r2" | "r3" | "r4", number>> = {};
  for (const key of ["r1", "r2", "r3", "r4"] as const) {
    const amount = Math.floor(Number(loot[key] ?? 0));
    if (amount > 0) taken[key] = amount;
  }
  return { damage: damagePercent(damage), loot: taken, housedLost: Math.max(0, Math.floor(housedLost)) };
};

/** "Bramble took your outpost at (243, 206)". */
export const takenNoticeText = (taker: string, cell: OutpostCell): { subject: string; message: string } => ({
  subject: `${taker} took your outpost at (${cell.x}, ${cell.y})`,
  message: "It is theirs now, with every building on it.",
});

/** The notices about an attack or a takeover, which name the player who did it (`byuserid`, #378). */
export const ATTACK_NOTICE_TYPES: ReadonlySet<string> = new Set([
  OUTPOST_ATTACKED,
  OUTPOST_TAKEN,
  YARD_ATTACKED,
  INFERNO_ATTACKED,
]);

export interface OutpostNoticeInput {
  /** The outpost's owner, who is told. */
  readonly ownerId: number;
  /** The attacker, the taker, or the player who answered an invitation: never told, and never the owner. */
  readonly byUserId: number;
  /** `outpostattacked`, `outposttaken`, or an invitation's answer (`inviteaccepted`, `invitedeclined`, #205). */
  readonly type: string;
  readonly text: { subject: string; message: string };
  /** An attack notice's numbers ({@link attackStats}); none on any other. */
  readonly stats?: AttackStats | null;
  /** Where it happened; null for a Map Room 1 yard, which has no cell. */
  readonly cell: OutpostCell | null;
  readonly baseid: string;
  readonly now: number;
  /** The defence replay a yard attack notice opens (defence replays, #359); none on any other. */
  readonly replayid?: number | null;
}

/**
 * Leaves the owner one unread message in a thread of its own, from the game,
 * and brings their unread count up to date. Nothing when the "owner" is the
 * attacker. Flushes `em`; inside a transaction it lands with it.
 */
export const writeOutpostNotice = async (em: EntityManager, input: OutpostNoticeInput): Promise<void> => {
  const { ownerId, byUserId, type, text, stats, cell, baseid, now, replayid } = input;
  if (!ownerId || ownerId === byUserId) return;

  const thread = new Thread();
  thread.threadid = await nextThreadId(em);
  thread.userid = SYSTEM_SENDER;
  thread.targetid = ownerId;
  thread.messagecount = 1;
  const message = em.create(Message, {
    threadid: thread.threadid,
    userid: SYSTEM_SENDER,
    targetid: ownerId,
    messagetype: type,
    userUnread: 0,
    targetUnread: 1,
    subject: text.subject,
    message: text.message,
    coords: cell ? [cell.x, cell.y] : null,
    baseid,
    updatetime: now,
    ...(replayid != null && { replayid }),
    ...(stats != null && { attackstats: stats }),
    // The attacker or taker, for the notice's Add friend (#378); not who answered an invitation.
    ...(ATTACK_NOTICE_TYPES.has(type) && byUserId > 0 && { byuserid: byUserId }),
  });
  thread.lastMessage = message;
  em.persist(thread);
  await em.flush();

  await refreshUnread(em, ownerId);
  // The Radio Tower's alert on Discord is made from this notice once it is committed (`services/radio/signal.ts`).
  if (ATTACK_NOTICE_TYPES.has(type)) signalAttack(message.id, now);
};

/** One notice as the away notice takes it, in the load's `completed` list. */
export interface OutpostNoticeJob {
  kind: OutpostNoticeKind;
  /** The outpost's base id. */
  id: string;
  t: null;
  at: number;
  /**
   * `text` is the whole sentence. An attack notice written since 28 Oct also
   * gives its `subject` ("Bramble attacked your yard") and its numbers
   * (`stats`), which the away notice shows as icons after the subject.
   */
  detail: { text: string; x: number | null; y: number | null; subject?: string; stats?: AttackStats };
}

/**
 * The owner's outpost notices not shown yet, oldest first, marked read as
 * they are handed over: the away notice shows each once, and the mailbox
 * keeps them. Taken and marked in one step, so of two loads at once each
 * notice goes to one; one that is just being taken is passed over, not waited for.
 *
 * @param em - The transaction that also writes the away notice, so a notice is taken only if it is told.
 */
export const takeOutpostNotices = async (em: EntityManager, userid: number): Promise<OutpostNoticeJob[]> => {
  const types = [...ATTACK_NOTICE_TYPES];
  const taken = await (em as SqlEntityManager).execute<{ id: string }[]>(
    `UPDATE bym.message SET target_unread = 0
      WHERE id IN (
        SELECT id FROM bym.message
         WHERE targetid = ? AND target_unread = 1 AND userid = ? AND messagetype IN (${types.map(() => "?").join(", ")})
         FOR UPDATE SKIP LOCKED
      )
      RETURNING id`,
    [userid, SYSTEM_SENDER, ...types],
  );
  if (taken.length === 0) return [];
  const unread = await em.find(
    Message,
    { id: { $in: taken.map(({ id }) => id) } },
    { orderBy: { updatetime: "ASC" }, disableIdentityMap: true },
  );
  await refreshUnread(em, userid);

  return unread.map((message) => ({
    kind: KIND_OF[message.messagetype] ?? "outpostAttacked",
    id: message.baseid ?? "",
    t: null,
    at: message.updatetime,
    detail: {
      text: `${message.subject}. ${message.message}`,
      x: message.coords?.[0] ?? null,
      y: message.coords?.[1] ?? null,
      ...(message.attackstats && { subject: message.subject, stats: message.attackstats }),
    },
  }));
};

/**
 * The owner's main save's `unreadmessages`, as `sendMessage.ts` keeps it
 * (`countUnreadMessage.ts`'s query), counted through `em` so a notice written
 * inside a transaction is counted with it.
 */
export const refreshUnread = async (em: EntityManager, userid: number): Promise<void> => {
  const count = await em.count(Message, {
    $or: [
      { userid, userUnread: 1 },
      { targetid: userid, targetUnread: 1 },
    ],
  });
  await em.nativeUpdate(Save, { saveuserid: userid, type: BaseType.MAIN }, { unreadmessages: count });
  // Their game asks what came (`mailNudge.ts`); inside a transaction it may ask a moment early and see it at the next check.
  nudgeMail(userid);
};

/** Most a single attack can take of one resource (`defenderLootHandler.ts`). */
const MAX_LOOT_PER_RESOURCE = 10_000_000;

/**
 * At the end of an attack on a Map Room 2 outpost, live or finished by the
 * server: tells its owner who attacked it, the damage it was left at and what
 * was looted. `defenderDelta` is the owner's loss as the attack landed it
 * (never positive), taken as `defenderLootHandler` takes it.
 */
export const noticeOutpostAttack = async (
  em: EntityManager,
  input: {
    outpost: Pick<Save, "baseid" | "saveuserid" | "type" | "damage" | "mapversion">;
    attacker: { userid: number; username: string };
    defenderDelta: ResourceAmounts | null | undefined;
    /** Housed monsters lost with the outpost's fallen Housings (issue #160). */
    housedLost?: number;
    now: number;
  },
): Promise<void> => {
  const { outpost, attacker, defenderDelta, housedLost, now } = input;
  if (outpost.type !== BaseType.OUTPOST || outpost.mapversion === MapRoomVersion.V3) return;
  // Its base id carries its cell, as every outpost began as a camp (`rangeCheck.ts`).
  const cell = cellCoordsFromBaseId(outpost.baseid);
  if (!cell) return;

  await writeOutpostNotice(em, {
    ownerId: outpost.saveuserid,
    byUserId: attacker.userid,
    type: OUTPOST_ATTACKED,
    text: attackNoticeText(attacker.username, cell, Number(outpost.damage) || 0, lootTaken(defenderDelta)),
    stats: attackStats(Number(outpost.damage) || 0, lootTaken(defenderDelta), housedLost),
    cell,
    baseid: outpost.baseid,
    now,
  });
};

/**
 * At the end of an attack on a Map Room 1 or 2 main yard, live or finished by
 * the server: tells its owner who attacked it, the damage it was left at and
 * what was looted (bot neighbours §4.8, #241; Map Room 2 by #361); the housed
 * monsters lost are kept in its numbers, not told. Sent for every such defence, so no notice tells one kind of
 * attacker from another. Like Map Room 1's, a Map Room 2 notice has no cell.
 */
export const noticeYardAttack = async (
  em: EntityManager,
  input: {
    yard: Pick<Save, "baseid" | "saveuserid" | "damage">;
    attacker: { userid: number; username: string };
    defenderDelta: ResourceAmounts | null | undefined;
    /** Housed monsters lost with the yard's fallen Housings (issue #160). */
    housedLost?: number;
    now: number;
    /** The defence replay the landing recorded, for the notice's Watch button (#359). */
    replayId?: number | null;
  },
): Promise<void> => {
  const { yard, attacker, defenderDelta, housedLost, now, replayId } = input;
  await writeOutpostNotice(em, {
    ownerId: yard.saveuserid,
    byUserId: attacker.userid,
    type: YARD_ATTACKED,
    text: yardAttackNoticeText(attacker.username, Number(yard.damage) || 0, lootTaken(defenderDelta)),
    stats: attackStats(Number(yard.damage) || 0, lootTaken(defenderDelta), housedLost),
    cell: null,
    baseid: yard.baseid,
    now,
    replayid: replayId ?? null,
  });
};

/** The owner's loss of each resource, from an attack's `defenderDelta` (never positive). */
const lootTaken = (defenderDelta: ResourceAmounts | null | undefined): ResourceAmounts => {
  const loot: ResourceAmounts = {};
  for (const key of ["r1", "r2", "r3", "r4"] as const) {
    const delta = Number(defenderDelta?.[key] ?? 0);
    if (Number.isFinite(delta) && delta < 0) loot[key] = Math.min(-delta, MAX_LOOT_PER_RESOURCE);
  }
  return loot;
};

/**
 * At the end of an attack on a player's Inferno yard, landed by the final
 * save or closed by the server (WP 3.4): tells its owner who attacked it, the
 * damage it was left at and what was looted from their Inferno purse (the
 * housed monsters lost with fallen Housing Bunkers are kept, not told). There are no replays of
 * an Inferno attack (owner, 27 Oct); the notice names the attacker, so the
 * mailbox offers Add friend.
 */
export const noticeInfernoAttack = async (
  em: EntityManager,
  input: {
    yard: Pick<Save, "baseid" | "saveuserid" | "damage">;
    attacker: { userid: number; username: string };
    /** What the defender's purse really lost, whole units. */
    loot: ResourceAmounts;
    housedLost: number;
    now: number;
  },
): Promise<void> => {
  const { yard, attacker, loot, housedLost, now } = input;
  await writeOutpostNotice(em, {
    ownerId: yard.saveuserid,
    byUserId: attacker.userid,
    type: INFERNO_ATTACKED,
    text: infernoAttackNoticeText(attacker.username, Number(yard.damage) || 0, loot),
    stats: attackStats(Number(yard.damage) || 0, loot, housedLost),

    cell: null,
    baseid: yard.baseid,
    now,
  });
};
