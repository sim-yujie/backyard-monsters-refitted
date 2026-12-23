import type { EntityManager } from "@mikro-orm/postgresql";

import { DefenceReplay } from "../../database/models/defencereplay.model.js";
import { InfernoMaproom } from "../../database/models/infernomaproom.model.js";
import type { AttackStats } from "../../database/models/message.model.js";
import { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { BaseType } from "../../enums/Base.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import { TruceStatus } from "../../enums/TruceStatus.js";
import { rulesPlay } from "../../game-rules/combat/rulesCompat.js";
import { RULES_VERSION } from "../defences/rulesVersion.js";
import { cardOf, CARD_COLUMNS, CARD_JOIN, placeholders, type CardRow } from "../friends/friendViews.js";
import { attackedAt, liveInfernoYards } from "../inferno/infernoNeighbours.js";
import { infernoAttackPermission, permitsAttack, vengeanceLeft } from "../inferno/infernoPvp.js";
import { infernoYardLevel } from "../inferno/infernoTribes.js";
import { playerMapVersion } from "../maproom/playerMapVersion.js";
import { mr1AttackVerdict } from "../maproom/v1/mr1AttackCheck.js";
import { ATTACK_NOTICE_TYPES, INFERNO_ATTACKED } from "../maproom/v2/outpostNotices.js";
import { rangeCheckV2 } from "../maproom/v2/validateRange.js";
import { guideHolds } from "../onboarding/state.js";
import { SYSTEM_SENDER } from "./systemSender.js";

/**
 * "See all attacks" on the Notice Board (beta 13): the player's own attack
 * notices of the last {@link ATTACK_DAYS} days, which left the Messages tab.
 * They are still the mail notices the game writes (`outpostNotices.ts`), so
 * nothing new is stored and an older page still finds them in its mailbox.
 *
 * Each row says what the notice said and no more: an attacker is named as the
 * notice named them, and their face is added only while the account the
 * notice carries still exists. `replay` is set only for a defence this server
 * can still play. `revenge` says which map to open on them, and only when the
 * attack rules of that map would let the player at them (level, neighbours,
 * reach, protection, truce); passing states such as "online now" are the
 * map's to say, as today.
 */

export const ATTACK_DAYS = 14;
/** The most rows an answer holds, the newest. */
export const ATTACK_LIMIT = 100;
/** The most attackers an answer works revenge out for, the newest. */
export const REVENGE_LIMIT = 30;

/** Where the player can hit back: the Map Room 2 cell, or the Map Room 1 or Inferno map. */
export type Revenge =
  | { map: "mr2"; cell: [number, number] }
  | { map: "mr1"; baseid: string }
  | { map: "inferno"; baseid: string };

export interface AttackRow {
  id: string;
  /** `outpostattacked`, `outposttaken`, `yardattacked` or `infernoattacked`. */
  type: string;
  /** Unix seconds. */
  time: number;
  subject: string;
  text: string;
  stats: AttackStats | null;
  /** The player's outpost it happened at. */
  cell: [number, number] | null;
  attacker: { userid: number; name: string; pic: string | null; photo: number | null; level: number } | null;
  /** The defence to replay (`/defences/:id/replay`), or null. */
  replay: number | null;
  revenge: Revenge | null;
}

interface NoticeRow {
  id: string;
  messagetype: string;
  updatetime: number | string;
  subject: string | null;
  message: string | null;
  attackstats: AttackStats | null;
  coords: number[] | null;
  replayid: number | string | null;
  byuserid: number | string | null;
}

/** The player's attacks, newest first. `user` is the signed-in player, their main save loaded. */
export const listAttacks = async (em: EntityManager, user: User, now: number): Promise<AttackRow[]> => {
  const types = [...ATTACK_NOTICE_TYPES];
  const notices = await em.execute<NoticeRow[]>(
    `SELECT id, messagetype, updatetime, subject, message, attackstats, coords, replayid, byuserid
       FROM bym.message
      WHERE targetid = ? AND userid = ${SYSTEM_SENDER} AND messagetype IN (${placeholders(types)}) AND updatetime >= ?
      ORDER BY updatetime DESC, created_at DESC
      LIMIT ${ATTACK_LIMIT}`,
    [user.userid, ...types, now - ATTACK_DAYS * 86_400],
  );
  if (notices.length === 0) return [];

  const attackerIds = [...new Set(notices.map((row) => Number(row.byuserid)).filter((id) => id > 0 && id !== user.userid))];
  const [cards, playable] = await Promise.all([
    attackerIds.length
      ? em.execute<CardRow[]>(`SELECT ${CARD_COLUMNS} FROM ${CARD_JOIN} WHERE u.userid IN (${placeholders(attackerIds)})`, attackerIds)
      : [],
    playableOf(em, user.userid, notices.map((row) => Number(row.replayid)).filter((id) => id > 0)),
  ]);
  const people = new Map(cards.map(cardOf).map(({ username, ...card }) => [card.userid, { ...card, name: username }]));
  const known = attackerIds.filter((id) => people.has(id)).slice(0, REVENGE_LIMIT);
  const surfaceIds = idsOf(notices, known, (type) => type !== INFERNO_ATTACKED);
  const infernoIds = idsOf(notices, known, (type) => type === INFERNO_ATTACKED);
  const truces = await trucesWith(em, user.userid, surfaceIds, now);
  const [surface, inferno] = await Promise.all([
    surfaceRevenge(em, user, surfaceIds.filter((id) => !truces.has(id)), now),
    infernoRevenge(em, user, infernoIds, now),
  ]);

  return notices.map((row) => {
    const by = Number(row.byuserid);
    const [x, y] = row.coords ?? [];
    return {
      id: row.id,
      type: row.messagetype,
      time: Number(row.updatetime) || 0,
      subject: row.subject ?? "",
      text: row.message ?? "",
      stats: row.attackstats ?? null,
      cell: Number.isInteger(x) && Number.isInteger(y) ? [x!, y!] : null,
      attacker: people.get(by) ?? null,
      replay: playable.has(Number(row.replayid)) ? Number(row.replayid) : null,
      revenge: (row.messagetype === INFERNO_ATTACKED ? inferno : surface).get(by) ?? null,
    };
  });
};

const idsOf = (notices: readonly NoticeRow[], known: readonly number[], wanted: (type: string) => boolean): number[] => {
  const ids = new Set(notices.filter((row) => wanted(row.messagetype)).map((row) => Number(row.byuserid)));
  return known.filter((id) => ids.has(id));
};

/** Which of `ids` are the player's own defences that this server can still play. */
const playableOf = async (em: EntityManager, me: number, ids: readonly number[]): Promise<Set<number>> => {
  if (ids.length === 0) return new Set();
  const rows = await em.find(
    DefenceReplay,
    { id: { $in: [...ids] } as never, defender_userid: me },
    { fields: ["id", "replay_bytes", "rules_version"] },
  );
  return new Set(
    rows.filter((row) => Number(row.replay_bytes) > 0 && rulesPlay(row.rules_version, RULES_VERSION)).map((row) => Number(row.id)),
  );
};

/** Which of `ids` have a truce running with the player. */
const trucesWith = async (em: EntityManager, me: number, ids: readonly number[], now: number): Promise<Set<number>> => {
  if (ids.length === 0) return new Set();
  const list = placeholders(ids);
  const rows = await em.execute<{ other: number | string }[]>(
    `SELECT CASE WHEN initiator_userid = ? THEN recipient_userid ELSE initiator_userid END AS other
       FROM bym.truce
      WHERE status = ? AND expires_at > ?
        AND ((initiator_userid = ? AND recipient_userid IN (${list})) OR (recipient_userid = ? AND initiator_userid IN (${list})))`,
    [me, TruceStatus.ACCEPTED, now, me, ...ids, me, ...ids],
  );
  return new Set(rows.map((row) => Number(row.other)));
};

/** Map Rooms 1 and 2: the attackers whose main yard the player's own map lets them attack. */
const surfaceRevenge = async (em: EntityManager, user: User, ids: readonly number[], now: number): Promise<Map<number, Revenge>> => {
  const found = new Map<number, Revenge>();
  const mine = user.save;
  if (!mine || ids.length === 0) return found;
  const version = playerMapVersion(mine);
  if (version === MapRoomVersion.V3) return found;
  const yards = await em.find(
    Save,
    { userid: { $in: [...ids] }, type: BaseType.MAIN },
    { fields: ["userid", "saveuserid", "baseid", "mapversion", "worldid", "homebase", "protected", "points", "basevalue", "onboarding"] },
  );
  await Promise.all(
    yards.map(async (yard) => {
      if (playerMapVersion(yard) !== version || Number(yard.protected) > now || guideHolds(yard)) return;
      if (version === MapRoomVersion.V1) {
        const verdict = await mr1AttackVerdict(user.userid, mine, yard.userid, yard, now);
        if (verdict.ok) found.set(yard.userid, { map: "mr1", baseid: yard.baseid });
        return;
      }
      const [x, y] = (yard.homebase ?? []).map(Number);
      if (!mine.worldid || yard.worldid !== mine.worldid || !Number.isInteger(x) || !Number.isInteger(y)) return;
      const { verdict } = await rangeCheckV2(user, { cell: { x: x!, y: y! } });
      if (verdict.ok) found.set(yard.userid, { map: "mr2", cell: [x!, y!] });
    }),
  );
  return found;
};

/** The Inferno: the neighbours the player may attack now, by level or by the revenge left on them. */
const infernoRevenge = async (em: EntityManager, user: User, ids: readonly number[], now: number): Promise<Map<number, Revenge>> => {
  const found = new Map<number, Revenge>();
  if (ids.length === 0) return found;
  const [yards, maproom] = await Promise.all([
    liveInfernoYards(em, [user.userid, ...ids]),
    em.findOne(InfernoMaproom, { userid: user.userid }),
  ]);
  const own = yards.get(user.userid);
  if (!own) return found;
  const mine = infernoYardLevel(own);
  for (const id of ids) {
    const yard = yards.get(id);
    // Only a neighbour is on the Inferno map to be attacked.
    const entry = maproom?.neighbors?.find((one) => one.userid === id);
    if (!yard || !entry) continue;
    const permission = infernoAttackPermission({
      mine,
      theirs: infernoYardLevel(yard),
      vengeance: vengeanceLeft(entry),
      protectedUntil: Number(yard.protected),
      underAttack: attackedAt(yard, now),
      now,
    });
    if (permitsAttack(permission)) found.set(id, { map: "inferno", baseid: yard.baseid });
  }
  return found;
};
