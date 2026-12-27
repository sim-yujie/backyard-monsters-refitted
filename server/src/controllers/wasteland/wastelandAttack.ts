import { LockMode, type EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import { Status } from "../../enums/StatusCodes.js";
import { lastAttackLandingErr } from "../../errors/errors.js";
import { academyRanks, type DefenderForces } from "../../game-rules/combat/index.js";
import { postgres } from "../../server.js";
import type { FrostWindow } from "../../services/events/eventSchedule/scheduleGame.js";
import { brainsOf, healthOf, newAttackSession } from "../../services/base/attackSession.js";
import { mintAttackId } from "../../services/base/claimAttack.js";
import { poolAmounts } from "../../services/base/combat/attackLoot.js";
import { servedDefenderForces } from "../../services/base/combat/defenderForces.js";
import { flingRoomAtStart } from "../../services/base/combat/flingRoomAtStart.js";
import { requirePageRules, stampOf } from "../../services/base/combat/rulesStamp.js";
import { finaliseRowlessAttacksOf } from "../../services/base/finaliseRowlessAttack.js";
import { mapSaveData } from "../../services/base/mapSaveData.js";
import { readRowlessCheckpoint } from "../../services/base/rowlessCheckpoint.js";
import { surfaceArmy } from "../../services/inferno/surfaceLevels.js";
import { recordQuestEvents } from "../../services/quests/record.js";
import { raidFighting } from "../../services/raids/raidLock.js";
import type { WastelandYardStatus } from "../../services/wasteland/wasteland.js";
import type { WastelandLate } from "../../services/wasteland/wastelandLanding.js";
import {
  angryTowers,
  claimWastelandAnswer,
  clearWastelandAngry,
  isFrostmawAnswer,
  markWastelandAngry,
  readWastelandAngry,
  type FrostmawAnswer,
} from "../../services/wasteland/frostmawAnswer.js";
import { releaseWastelandYard, wastelandAttackGate, wastelandViewGate } from "../../services/wasteland/wastelandFight.js";
import { servedWastelandYard, wastelandLookOnly } from "../../services/wasteland/wastelandServe.js";
import { readWastelandFacts, readWastelandSession, startWastelandSession } from "../../services/wasteland/wastelandSession.js";
import { catchUpArmiesForAttack } from "../../services/yard/armies.js";
import { readLandedResult } from "../../services/base/landedResult.js";
import { yardBadRequestErr, yardRaidInProgressErr, yardRefusedErr } from "../../services/yard/yardErrors.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import type { KoaController } from "../../utils/KoaController.js";

/**
 * `POST /api/:apiVersion/bm/wasteland/attack/start` `{ baseid, owner?, rules }`
 * (Frostmaw's Frozen Wasteland): starts an attack on one of the 43 yards of
 * the caller's own map, or of a friend's who called for help (`owner`), and
 * mints its attack session (`wastelandSession.ts`).
 *
 * The map's rules come first (`wastelandAttackGate`, wasteland-map): the run,
 * the rift, the ring's day, the yards feeding it, a friend's call; it takes
 * the yard's lock (one attack at a time on one yard of one map) and hands
 * back the fresh yard and what earlier attacks left. Every refusal is a 409
 * before anything is written. The yard is served with its frost defences on
 * and its damage kept (`wastelandServe.ts`); the Ice Throne with its boss
 * Krampus in the defence.
 *
 * Fought as a Brukkarg event yard or a Map Room 1 tribe is: no row, the
 * engine's `"tribe"` kind, the army the main yard's housing alone, keyed by
 * the attacker, landed by its save (`wastelandLanding.ts`) or, left, by the
 * finaliser from its checkpoint.
 */

/** What the start answers: the yard and everything the client fights it with. */
export interface WastelandAttackStart {
  kind: "wasteland";
  attackid: number;
  /** The yard, as an attack load serves one, with `frostmaw: true` (drawn with the frost looks). */
  base: Partial<Save> & { frostmaw: true };
  defenderforces: DefenderForces;
  attackerbrains: ReturnType<typeof brainsOf>;
  attackerhealth?: ReturnType<typeof healthOf>;
  attackeracademy: Record<string, number>;
  attackerranks?: ReturnType<typeof academyRanks>;
  /** What one fling may carry (the main yard's Flinger), when it has one. */
  flingercapacity?: number;
  /** The attack's start, unix seconds: the session's own clock. */
  currenttime: number;
  /** Whose map: null for the attacker's own. */
  owner: number | null;
  /**
   * A help: the map's owner's player name, as the Friends list shows it, for
   * the helper's words ("<name> lands the final blow", owner 13 Dec 2026).
   * Absent on the player's own map, or when the name could not be read.
   */
  ownerName?: string;
  /** The Ice Throne: its Krampus defends. */
  throne: boolean;
  /**
   * Frostmaw is angry (the player's trash talk after their last battle,
   * `frostmawAnswer.ts`): this yard's towers stand a level higher and its
   * loot pays 25% more. Sent only when true.
   */
  angry?: true;
}

/** A player's name as the Friends list shows it; null when it cannot be read (the helper's words fall back to "your friend"). */
const ownerNameOf = async (em: EntityManager, userid: number): Promise<string | null> => {
  const [row] = await (em as SqlEntityManager).execute<{ username?: unknown }[]>(
    `SELECT username FROM bym."user" WHERE userid = ?`,
    [userid]
  );
  const name = typeof row?.username === "string" ? row.username.trim() : "";
  return name === "" ? null : name;
};

/**
 * Starts the attack (the rules above). The yard lock the gate took is let go
 * again if anything after it refuses.
 *
 * @param now - Unix seconds.
 */
export const startWastelandAttack = async (
  em: EntityManager,
  user: User,
  args: { baseid: string; ownerId: number; now: number }
): Promise<WastelandAttackStart> => {
  const { baseid, ownerId, now } = args;
  await em.populate(user, ["save"]);
  const userSave = user.save!;

  // The last attack on this yard still holds its checkpoint: a new one would
  // replace it and lose that attack.
  if (await readRowlessCheckpoint({ kind: "wasteland", userid: user.userid, baseid })) throw lastAttackLandingErr();

  // A Wasteland attack started on another yard and left with nothing flung
  // holds that yard's lock until its window closes: let it go now.
  const earlier = await readWastelandSession(user.userid);
  const earlierFacts = earlier ? await readWastelandFacts(user.userid, earlier.baseid, earlier.session.attackid) : null;

  const grant = await wastelandAttackGate(em, { attackerId: user.userid, ownerId, baseid, now });
  if (earlier && earlierFacts && (earlier.baseid !== grant.slot.baseid || earlierFacts.ownerId !== ownerId)) {
    await releaseWastelandYard(earlierFacts.ownerId, earlier.baseid, user.userid);
  }
  // The player's trash talk after their last battle (`frostmawAnswer.ts`): this attack's yard is angry.
  const angry = await readWastelandAngry(user.userid);
  try {
    const { yard: calm, krampus, krampusHp } = servedWastelandYard(grant.slot, grant.yard, grant.kept);
    const served = angry ? { ...calm, buildingdata: angryTowers((calm.buildingdata ?? {}) as Record<string, { t?: unknown; l?: unknown }>) } : calm;

    // A wild monster raid or a wave being fought on the main yard holds it
    // (`raidLock.ts`), read afresh under the row's lock.
    const main = await em.transactional((tx) =>
      tx.findOne(Save, { basesaveid: userSave.basesaveid }, { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true })
    );
    if (main && raidFighting(main, now)) throw yardRaidInProgressErr();

    // The main yard caught up and written, and what its housing holds kept in
    // the session (`entryHoused`), as a Map Room 1 attack does.
    const armies = await catchUpArmiesForAttack({
      user,
      defender: Object.assign(new Save(), served),
      cell: null,
      mapversion: MapRoomVersion.V1,
    });
    const yard = armies.defender;
    yard.attackid = mintAttackId(0);
    em.persist(userSave);
    await em.flush();
    await recordQuestEvents(em, userSave.basesaveid, armies.attackerHatched);

    const forces = await servedDefenderForces(yard, userSave, now);
    // Every Wasteland yard's Krampus defends from its Champion Cage, with the health he kept.
    // Its bunkers' monsters are the frost tribe's (owner, 12 Dec 2026, desk bunker-frost B):
    // a Fang bites with frost, the others with a frost look wear it, the rest stay as they are;
    // Krampus is a champion and stays himself.
    const defenderForces: DefenderForces = { ...forces, defenderChampions: [krampus], frostBunkers: true };
    const championBrains = brainsOf(userSave.champion);
    const championHealth = healthOf(userSave.champion);
    // Inferno monsters at their Inferno level and Infernal Lab rank (`surfaceArmy`).
    const { levels: attackerAcademy, ranks: attackerRanks } = await surfaceArmy(userSave, armies.entryHoused);
    const flingRoom = await flingRoomAtStart(userSave, Object.keys(armies.entryHoused ?? {}));

    const session = newAttackSession(
      user.userid,
      yard.attackid,
      armies.entryHoused,
      undefined,
      undefined,
      poolAmounts(userSave.resources),
      defenderForces,
      championBrains,
      attackerAcademy,
      attackerRanks,
      championHealth,
      flingRoom
    );
    await startWastelandSession(
      user.userid,
      { baseid: grant.slot.baseid, flingerCapacity: 0, session },
      { ownerId, runStart: grant.runStart, served, krampusHp, ...(angry && { angry: true as const }), ...(grant.everyday && { everyday: true as const }) }
    );
    // Spent on this attack, whatever becomes of it (owner, 13 Dec 2026: lost or left, it is gone).
    if (angry) await clearWastelandAngry(user.userid);

    // A help: the caller's name for the helper's words (the Friends list's, `bym.user.username`).
    const ownerName = ownerId === user.userid ? null : await ownerNameOf(em, ownerId);
    return {
      kind: "wasteland",
      attackid: yard.attackid,
      base: await wastelandWireYard(yard, user),
      defenderforces: defenderForces,
      attackerbrains: championBrains,
      ...(championHealth && { attackerhealth: championHealth }),
      attackeracademy: attackerAcademy,
      ...(Object.keys(attackerRanks).length > 0 && { attackerranks: attackerRanks }),
      ...(flingRoom !== undefined && { flingercapacity: flingRoom }),
      currenttime: session.startedat,
      owner: ownerId === user.userid ? null : ownerId,
      ...(ownerName && { ownerName }),
      throne: grant.slot.kind === "throne",
      ...(angry && { angry: true as const }),
    };
  } catch (err) {
    await releaseWastelandYard(ownerId, grant.slot.baseid, user.userid);
    throw err;
  }
};

/**
 * The yard as the client is sent it, by the attack's start and the View
 * alike: an attack load's shape (`mapSaveData` with `attack`), drawn with
 * the frost looks. One function, so the two answers cannot drift apart.
 */
export const wastelandWireYard = async (yard: Save, user: User): Promise<Partial<Save> & { frostmaw: true }> => ({
  ...(await mapSaveData(yard, user, { attack: true })),
  frostmaw: true,
});

/** What the View answers: the yard as the next attack would find it, to look at only. */
export interface WastelandViewAnswer {
  kind: "wastelandView";
  /** The attack's own yard ({@link wastelandWireYard}), its bunkers' contents left out (`wastelandLookOnly`). */
  base: Partial<Save> & { frostmaw: true };
  /** Whose map: null for the viewer's own. */
  owner: number | null;
  throne: boolean;
  /** Where the yard stands now: only an `open` one may be attacked from the View. */
  status: WastelandYardStatus;
  /** The damage earlier attacks left, 0-100. */
  damage: number;
}

/**
 * `GET /api/:apiVersion/bm/wasteland/view?baseid=&owner=` (owner, 12 Dec
 * 2026): the Wasteland yard's View. The attack's own yard, read by the same
 * gate's reads (`wastelandViewGate`) and served by the same
 * `servedWastelandYard` and {@link wastelandWireYard}: what earlier attacks
 * left (destroyed buildings down, a dead Krampus gone), the frost looks on.
 * Any yard of the viewer's own map but a cleared one, locked and waiting
 * ones too; of a friend's, only the yard they called for help on. Reads
 * only: no lock (`busy`), no session, no cost, nothing written; the main yard
 * is not caught up either.
 *
 * @param now - Unix seconds.
 * @param window - The Frostmaw run (tests); absent: the one on at `now`.
 */
export const viewWastelandYard = async (
  em: EntityManager,
  user: User,
  args: { baseid: string; ownerId: number; now: number; window?: FrostWindow | null }
): Promise<WastelandViewAnswer> => {
  const { baseid, ownerId, now } = args;
  const grant = await wastelandViewGate(em, {
    viewerId: user.userid,
    ownerId,
    baseid,
    now,
    ...(args.window !== undefined && { window: args.window }),
  });
  const { yard: served, krampus } = servedWastelandYard(grant.slot, grant.yard, grant.kept);
  const base = await wastelandWireYard(Object.assign(new Save(), served), user);
  return {
    kind: "wastelandView",
    base: wastelandLookOnly(base, krampus),
    owner: ownerId === user.userid ? null : ownerId,
    throne: grant.slot.kind === "throne",
    status: grant.status,
    damage: Math.max(0, Math.min(100, Math.round(grant.kept?.damage ?? 0))),
  };
};

const ownerOf = (raw: unknown, self: number): number => {
  const id = Number(raw);
  return raw !== undefined && raw !== null && Number.isSafeInteger(id) && id > 0 ? id : self;
};

export const wastelandAttackStart: KoaController = async (ctx) => {
  const body = (ctx.request.body ?? {}) as { baseid?: unknown; owner?: unknown };
  // A page with older battle rules is refused before anything is read or spent (`rulesStamp.ts`).
  requirePageRules(ctx, ctx.authUser, stampOf(body), "wasteland");
  // An attack on a yard with no row the caller left is landed first (`finaliseRowlessAttack.ts`):
  // a new Wasteland session would replace it.
  await finaliseRowlessAttacksOf(ctx.authUser.userid, "attack-start:wasteland");
  const start = await startWastelandAttack(postgres.em, ctx.authUser, {
    baseid: String(body.baseid ?? ""),
    ownerId: ownerOf(body.owner, ctx.authUser.userid),
    now: getCurrentDateTime(),
  });
  ctx.status = Status.OK;
  ctx.body = { error: 0, ...start };
};

export const wastelandYardView: KoaController = async (ctx) => {
  const query = (ctx.query ?? {}) as Record<string, unknown>;
  const answer = await viewWastelandYard(postgres.em, ctx.authUser, {
    baseid: String(query.baseid ?? ""),
    ownerId: ownerOf(query.owner, ctx.authUser.userid),
    now: getCurrentDateTime(),
  });
  ctx.status = Status.OK;
  ctx.body = { error: 0, ...answer };
};

/** Whether a recorded Wasteland landing cleared its yard (any clear: a yard, a Keep, the Throne, the map). */
export const wastelandLandingCleared = (late: Partial<Pick<WastelandLate, "landed">>): boolean =>
  late.landed?.cleared === true || late.landed?.throneCleared === true;

/** What the answer route answers: whether the player's next Wasteland yard is angry now. */
export interface WastelandAnswerResult {
  readonly answer: FrostmawAnswer;
  /** Frostmaw is angry: the next Wasteland attack the player starts is on a harder, richer yard. */
  readonly angry: boolean;
}

/**
 * The player's answer to Frostmaw after Wasteland attack `attackid` on
 * `baseid` (owner, 13 Dec 2026; `frostmawAnswer.ts`): only after that attack
 * has landed (its landed answer is on record for this player and yard), and
 * once per attack. The trash talk makes the next Wasteland attack's yard
 * angry; the polite answer changes nothing.
 *
 * The answers are offered only after a battle that cleared its yard (owner,
 * Patch 11.4 review): after a loss the popup has one OK. The client is not
 * trusted with that, so a trash talk after a landing that cleared nothing is
 * refused here, before the answer is taken.
 */
export const answerFrostmaw = async (
  userid: number,
  args: { baseid: string; attackid: number; answer: FrostmawAnswer }
): Promise<WastelandAnswerResult> => {
  const { baseid, attackid, answer } = args;
  const landed = await readLandedResult<Partial<WastelandLate>>("wasteland", userid, baseid, attackid, false);
  if (!landed) throw yardRefusedErr("notLanded", "That battle is not over yet.", { baseid });
  if (answer === "trash" && !wastelandLandingCleared(landed)) {
    throw yardRefusedErr("notCleared", "Frostmaw only takes trash talk after you clear his yard.", { baseid });
  }
  if (!(await claimWastelandAnswer(userid, attackid))) {
    throw yardRefusedErr("answered", "You already answered Frostmaw after that battle.", { baseid });
  }
  if (answer === "trash") await markWastelandAngry(userid);
  return { answer, angry: await readWastelandAngry(userid) };
};

export const wastelandAnswer: KoaController = async (ctx) => {
  const body = (ctx.request.body ?? {}) as { baseid?: unknown; attackid?: unknown; answer?: unknown };
  const attackid = Number(body.attackid);
  if (typeof body.baseid !== "string" || !Number.isSafeInteger(attackid) || attackid <= 0 || !isFrostmawAnswer(body.answer)) {
    throw yardBadRequestErr("Send baseid, attackid and answer (trash or polite).");
  }
  const result = await answerFrostmaw(ctx.authUser.userid, { baseid: body.baseid, attackid, answer: body.answer });
  ctx.status = Status.OK;
  ctx.body = { error: 0, ...result };
};
