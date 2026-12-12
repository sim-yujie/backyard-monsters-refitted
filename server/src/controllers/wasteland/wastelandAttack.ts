import { LockMode, type EntityManager } from "@mikro-orm/core";

import { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import { Status } from "../../enums/StatusCodes.js";
import { lastAttackLandingErr } from "../../errors/errors.js";
import { academyRanks, type DefenderForces } from "../../game-rules/combat/index.js";
import { postgres } from "../../server.js";
import { brainsOf, healthOf, newAttackSession } from "../../services/base/attackSession.js";
import { mintAttackId } from "../../services/base/claimAttack.js";
import { poolAmounts } from "../../services/base/combat/attackLoot.js";
import { servedDefenderForces } from "../../services/base/combat/defenderForces.js";
import { flingRoomAtStart } from "../../services/base/combat/flingRoomAtStart.js";
import { requirePageRules, stampOf } from "../../services/base/combat/rulesStamp.js";
import { finaliseRowlessAttacksOf } from "../../services/base/finaliseRowlessAttack.js";
import { mapSaveData } from "../../services/base/mapSaveData.js";
import { readRowlessCheckpoint } from "../../services/base/rowlessCheckpoint.js";
import { surfaceArmyLevels } from "../../services/inferno/surfaceLevels.js";
import { recordQuestEvents } from "../../services/quests/record.js";
import { raidFighting } from "../../services/raids/raidLock.js";
import { releaseWastelandYard, wastelandAttackGate } from "../../services/wasteland/wastelandFight.js";
import { servedWastelandYard } from "../../services/wasteland/wastelandServe.js";
import { readWastelandFacts, readWastelandSession, startWastelandSession } from "../../services/wasteland/wastelandSession.js";
import { catchUpArmiesForAttack } from "../../services/yard/armies.js";
import { yardRaidInProgressErr } from "../../services/yard/yardErrors.js";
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
  /** The Ice Throne: its Krampus defends. */
  throne: boolean;
}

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
  try {
    const { yard: served, krampus, krampusHp } = servedWastelandYard(grant.slot, grant.yard, grant.kept);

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
    const attackerAcademy = await surfaceArmyLevels(userSave, armies.entryHoused);
    const attackerRanks = academyRanks(userSave.academy);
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
      { ownerId, runStart: grant.runStart, served, krampusHp }
    );

    return {
      kind: "wasteland",
      attackid: yard.attackid,
      base: { ...(await mapSaveData(yard, user, { attack: true })), frostmaw: true },
      defenderforces: defenderForces,
      attackerbrains: championBrains,
      ...(championHealth && { attackerhealth: championHealth }),
      attackeracademy: attackerAcademy,
      ...(Object.keys(attackerRanks).length > 0 && { attackerranks: attackerRanks }),
      ...(flingRoom !== undefined && { flingercapacity: flingRoom }),
      currenttime: session.startedat,
      owner: ownerId === user.userid ? null : ownerId,
      throne: grant.slot.kind === "throne",
    };
  } catch (err) {
    await releaseWastelandYard(ownerId, grant.slot.baseid, user.userid);
    throw err;
  }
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
