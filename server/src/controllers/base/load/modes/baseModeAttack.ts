import { BaseMode, BaseType } from "../../../../enums/Base.js";
import { recordQuestEvents, recordUserQuestEvents } from "../../../../services/quests/record.js";
import { AttackPermission, MapRoomCell, MapRoomVersion } from "../../../../enums/MapRoom.js";
import { World } from "../../../../database/models/world.model.js";
import { WorldMapCell } from "../../../../database/models/worldmapcell.model.js";
import { postgres } from "../../../../server.js";
import { damageProtection } from "../../../../services/maproom/v2/damageProtection.js";
import { guideHolds } from "../../../../services/onboarding/state.js";
import { Save } from "../../../../database/models/save.model.js";
import { User } from "../../../../database/models/user.model.js";
import { tribeSaveHandler } from "../../../../services/maproom/tribeSaveHandler.js";
import { isWildMonsterExpired } from "../../../../services/maproom/wildMonsterExpiry.js";
import { isCampInPlay } from "../../../../services/maproom/campInPlay.js";
import { regrowCamp } from "../../../../services/maproom/v2/regrowCamp.js";
import { getCurrentDateTime } from "../../../../utils/getCurrentDateTime.js";
import { validateRange } from "../../../../services/maproom/v2/validateRange.js";
import { cellCoordsFromBaseId } from "../../../../services/maproom/v2/rangeCheck.js";
import { generateBaseId } from "../../../../utils/generateBaseId.js";
import { createAttackLog } from "../../../../services/base/createAttackLog.js";
import { isAttackActive } from "../../../../services/base/isAttackActive.js";
import { claimAttack, mintAttackId } from "../../../../services/base/claimAttack.js";
import { claimsOnClock, lastAttacks, settleAndClaim } from "../../../../services/base/settleAndClaim.js";
import { raidFighting } from "../../../../services/raids/raidLock.js";
import { baseNotFoundErr, baseUnderAttackErr, baseProtectedErr, userOnlineErr, truceActiveErr, mapRoom3ClosedErr, lastAttackLandingErr } from "../../../../errors/errors.js";
import { checkpointExpired } from "../../../../services/base/attackCheckpoint.js";
import { unlandedAttackOn } from "../../../../services/base/finaliseAttack.js";
import { readRowlessCheckpoint } from "../../../../services/base/rowlessCheckpoint.js";
import { ATTACK_ONLINE_SECONDS, isPlayerOnline } from "../../../../services/user/online.js";
import { isTruceActive } from "../../../../services/mail/isTruceActive.js";
import { MR1_TRIBE_IDS } from "../../../../game-data/tribes/v1/index.js";
import { isEventYardId } from "../../../../game-data/tribes/events/index.js";
import { startEventYardAttack } from "../../../../services/events/yards/eventYardAttack.js";
import { flingRoomAtStart } from "../../../../services/base/combat/flingRoomAtStart.js";
import { registerAttacker } from "../../../../services/maproom/v1/registerAttacker.js";
import { splitOneSidedNewcomer } from "../../../../services/maproom/v1/newcomerSplit.js";
import { logger } from "../../../../utils/logger.js";
import { requireMr1Attack } from "../../../../services/maproom/v1/mr1AttackCheck.js";
import { requireAttackableMR1Tribe } from "../../../../services/maproom/v1/mr1TribeAttack.js";
import { startMR1TribeSession } from "../../../../services/maproom/v1/mr1TribeSession.js";
import { servedDefenderForces } from "../../../../services/base/combat/defenderForces.js";
import { brainsOf, healthOf, newAttackSession } from "../../../../services/base/attackSession.js";
import { startAttackSession } from "../../../../services/base/attackSessionStore.js";
import { catchUpArmiesForAttack } from "../../../../services/yard/armies.js";
import { getOutpostOwnerSave } from "../../../../services/base/getOutpostOwnerSave.js";
import { poolAmounts } from "../../../../services/base/combat/attackLoot.js";
import { autobankOwner } from "../../../../services/maproom/v2/autobank.js";
import { surfaceArmy } from "../../../../services/inferno/surfaceLevels.js";
import { mr2NeighbourBonusMode } from "../../../../config/MapRoom2Config.js";
import { loadFriendlyNeighbourCount } from "../../../../services/maproom/v2/neighbourDefence.js";
import { activeLandFeature } from "../../../../services/maproom/v2/landFeature.js";
import { underAttackShout } from "../../../../services/alliance/underAttack.js";
import { allianceDefenceApplies, allianceDefenceOfOwner } from "../../../../services/alliance/allianceBonuses.js";
import { announceShout } from "../../../../services/alliance/allianceMessages.js";
import {
  generateNoise,
  getTerrainHeight,
} from "../../../../services/maproom/v2/generateMap.js";

export interface AttackDetails {
  fbid?: string;
  name: string;
  pic_square?: string;
  friend: number;
  count: number;
  starttime: number;
  /**
   * The second the yard was brought up to for this attack, on an attack that
   * lands by the yard clock (`settleAndClaim.ts`). Absent: it lands the old
   * way, whatever the switch says by then.
   */
  asof?: number;
  /** Something of it is kept for the server to land (`attackHold.ts`). */
  fought?: boolean;
  seen: boolean;
}

interface BaseModeAttack {
  user: User;
  baseid: string;
  mapversion?: MapRoomVersion;
  /**
   * The attacker's player level (`playerLevelOf`), which the load also serves
   * as `attackerlevel`; kept in the attack session for the loot replay.
   */
  attackerLevel?: number;
  /**
   * Whether Map Room 1's neighbour and level rules (`mr1AttackRules.ts`)
   * apply. They are for a player picking a target from their own Map Room 1
   * list, so on by default; false only for an attack the server starts
   * itself, a bot's revenge (`services/bots/revengeRun.ts`, issue #244): the
   * bot answers a player who attacked it, whatever its own list holds. Such
   * an attack moves no vengeance counters.
   */
  mr1Rules?: boolean;
  /**
   * Repeat attack's putty fee (owner, 20 Nov 2026, `autoAttack/repeatFee.ts`):
   * run on the attacker's main save, caught up, after every refusal above and
   * just before the attack is committed. It may throw to refuse the attack
   * (nothing of the attack is written then), or charge the save, which the
   * commit's own flush writes together with the attack, and which the
   * attack session's pool then holds (the pool the Catapult's shots are
   * priced against). Hand-played attacks pass none.
   */
  beforeCommit?: (attackerSave: Save) => void;
  /**
   * Leave the attacker's shielded outposts out of the roster (desk card
   * pvp-war1, `shieldedYards.ts`): the attack cannot fling from them, so
   * none loses its shield. Repeat attack always does; a hand attack when its
   * page asks (`shields: "keep"`).
   */
  keepShields?: boolean;
}

/**
 * Processes an attack from a user against a specific base.
 *
 * Every refusal — protection, an attack already running, Map Room 1's
 * neighbour and level rules, the defender being online, a truce, and range —
 * is decided before anything is written, so a
 * refused attack leaves the defender exactly as it found them.
 *
 * @param {BaseModeAttack} options - Attack options
 * @returns The base being attacked, the defence it fights with (issue #195),
 *   the attacker's champions' brains the battle is frozen with (issue #219)
 *   and their health,
 *   and the attacker's academy levels it is fought at (issue #201)
 */
export const baseModeAttack = async ({
  user,
  baseid,
  mapversion,
  attackerLevel,
  mr1Rules = true,
  beforeCommit,
  keepShields = false,
}: BaseModeAttack) => {
  // Map Room 3 is closed (security audit 2026-10-29, C1): it took the attack's
  // cost and result from the client. The load refuses it first; this is the
  // same rule for any other caller.
  if (mapversion === MapRoomVersion.V3) throw mapRoom3ClosedErr();

  // A Brukkarg event yard (beta 10): on no map, from any Map Room, fought as a
  // Map Room 1 tribe is (`services/events/yards/eventYardAttack.ts`).
  if (isEventYardId(baseid)) return startEventYardAttack({ user, baseid, attackerLevel });

  const userSave = user.save!;
  let save: Save | null = null;

  // `mapversion` is the attacker's own Map Room (`playerMapVersion`), and the
  // target has to belong to it (issue #165).
  if (mapversion === MapRoomVersion.V1) {
    if (MR1_TRIBE_IDS.has(baseid)) {
      await requireAttackableMR1Tribe(user, baseid, getCurrentDateTime());
      // The last attack on this tribe still holds its checkpoint: the
      // finaliser could not land it before this load (`finaliseBeforeLoad`).
      // A new attack's first checkpoint would replace it and lose that
      // attack (22 Nov 2026), so this one waits.
      if (await readRowlessCheckpoint({ kind: "mr1", userid: user.userid, baseid })) throw lastAttackLandingErr();
      save = await tribeSaveHandler(baseid, mapversion, null, user);
    } else {
      // Map Room 1 has its own players' main yards and its own tribes, nothing
      // else (its neighbours are Map Room 1 main yards, `findOverworldNeighbours`):
      // an outpost, a camp or a yard on another Map Room is not a Map Room 1
      // target, and so no way round that Map Room's range.
      save = await postgres.em.findOne(Save, { baseid });
      if (save?.type !== BaseType.MAIN || save.mapversion !== MapRoomVersion.V1) throw baseNotFoundErr();
    }
  } else {
    save = await postgres.em.findOne(Save, { baseid });
    // A base on another world is out of everyone's reach here.
    if (save && save.worldid !== userSave.worldid) throw baseNotFoundErr();
  }

  // A wild monster camp heals 12 hours after its last attack
  // (`wildMonsterExpiry.ts`). Attacking it straight from the map, without
  // opening it first, has to fight the healed camp too, as opening it does
  // (`baseModeView`) and the map shows it (`wildMonsterCell`): its row is reset
  // to a fresh camp below, once nothing can refuse the attack any more, with a
  // conditional write only one of two attacks at the same moment can win
  // (`regrowCamp.ts`). Never under someone else's attack (`campInPlay.ts`).
  const regrown =
    mapversion === MapRoomVersion.V2 &&
    save?.type === BaseType.TRIBE &&
    isWildMonsterExpired(save, getCurrentDateTime());
  if (regrown && (await isCampInPlay(save!.basesaveid))) throw baseUnderAttackErr();
  // An attack on the row still has something to land: a new one would put its
  // first checkpoint over that one, and the monsters it flung would never be
  // spent. A camp being fought by another player is refused here too: its row
  // lists no attacks, so `isAttackActive` below cannot tell.
  if (save?.basesaveid && !MR1_TRIBE_IDS.has(baseid)) {
    const unlanded = await unlandedAttackOn(save);
    if (unlanded) throw checkpointExpired(unlanded, getCurrentDateTime()) ? lastAttackLandingErr() : baseUnderAttackErr();
  }
  const readSavetime = save?.savetime ?? 0;
  // The attack id the checks below see, which the claim compares against.
  const readAttackid = save?.attackid ?? 0;
  // What Map Room 1's level rule allowed, for the vengeance counters.
  let mr1Permission = AttackPermission.ATTACKABLE;

  if (save && save.type !== BaseType.TRIBE) {
    if (save.protected > getCurrentDateTime()) throw baseProtectedErr();
    // Nobody attacks a yard whose owner is still in Bob's guided start (owner,
    // 11 Dec 2026): the attack would land on the tutorial. Reads as protected.
    if (guideHolds(save)) throw baseProtectedErr();

    if (isAttackActive(save)) throw baseUnderAttackErr();
    // A wild monster raid being fought locks the yard as an attack does (#226, `raidLock.ts`).
    if (raidFighting(save, getCurrentDateTime())) throw baseUnderAttackErr();

    // Map Room 1 attacks only neighbours, within the level gap or with
    // vengeance (owner, 11 Nov 2026, `services/maproom/v1/mr1AttackRules.ts`).
    // Only player main yards get here on Map Room 1. Not for a bot's revenge
    // (`mr1Rules: false`), which the server starts, not a player's list.
    if (mr1Rules && mapversion === MapRoomVersion.V1 && save.type === BaseType.MAIN) {
      mr1Permission = await requireMr1Attack(user.userid, userSave, save.saveuserid, save, getCurrentDateTime());
    }

    // Online means a game open (a presence mark from the last minute) AND
    // real play in the last ten minutes: a ping alone protects nobody (#271).
    if (save.type === BaseType.MAIN && (await isPlayerOnline(save.userid, getCurrentDateTime(), ATTACK_ONLINE_SECONDS))) {
      throw userOnlineErr();
    }

    const activeTruce = await isTruceActive(user.userid, save.saveuserid);
    
    if (activeTruce) throw truceActiveErr();
  }

  // Range is decided here, before a single field is touched (issue #26). It used
  // to run as the last statement of this function, long after the `attackid`,
  // the appended attack record, the map cell, the attack log and the Map Room 3
  // attack cost had been flushed — so an attack the server then refused still
  // left the defender flagged as under attack for the full attack window of
  // `isAttackActive`, with nobody attacking them and nothing to clear it.
  //
  // The cell row is read now rather than in the block below: a wild monster camp
  // attacked for the first time has no `world_map_cell` row yet, and the old
  // order was what made one exist in time for the check. Its coordinates come
  // from the base id instead, which is the same derivation that block uses, so
  // the check sees exactly the cell it saw before.
  const cell =
    mapversion === MapRoomVersion.V1
      ? null
      : await postgres.em.findOne(WorldMapCell, { baseid });

  const cellCoords = cell ? { x: cell.x, y: cell.y } : cellCoordsFromBaseId(baseid);

  // A Map Room 2 camp with no row yet is known only by its base id, which has
  // to be this world's id for that cell (`generateBaseId`, as `getarea` hands
  // it out), or the range below would be measured to a cell of another world.
  if (!save && mapversion === MapRoomVersion.V2) {
    const ownId = cellCoords && userSave.worldid && generateBaseId(userSave.worldid, cellCoords.x, cellCoords.y);
    if (baseid !== ownId) throw baseNotFoundErr();
  }

  await validateRange(user, mapversion, { baseid, cell: cellCoords });

  if (regrown) {
    save = await regrowCamp(save!, readSavetime, getCurrentDateTime());
    if (!save) throw baseUnderAttackErr();
  }

  // Only an attack in range gives a camp attacked for the first time its save
  // row (issue #165): `em.create` hands the row to the next flush, and the
  // range refusal's report entry used to be that flush.
  if (!save) save = await tribeSaveHandler(baseid, mapversion, userSave.worldid, user);

  if (!save) throw baseNotFoundErr();

  // The defender's pool takes in its outposts' income before the attack
  // snapshots it for the loot (issue #179, outposts WP4): an outpost's owner
  // is paid here; a main yard is paid inside the locked catch-up below.
  // With `YARD_CLOCK_ATTACKS` on, a player's yard is caught up, paid for and
  // claimed in one step further down instead (`settleAndClaim.ts`).
  const claims = await claimsOnClock(save);
  if (save.type === BaseType.OUTPOST && !claims) await autobankOwner(postgres.em, save.saveuserid);

  // Both armies as they are now, before anything below changes either row
  // (docs/design/yard-buildings.md §4.6): the defender's yard and the
  // attacker's own yards are caught up and written, and what each of the
  // attacker's yards houses is kept in the attack session, which caps what
  // the attack save can take from it. A main yard's catch-up autobanks it.
  const armies = await catchUpArmiesForAttack({ user, defender: save, cell: cellCoords, mapversion, keepShields, settled: claims !== null });
  save = armies.defender;

  // What one fling may carry (patch 10.1): the highest Flinger among the
  // yards the roster flings from, as of now, fixed for the whole attack.
  const flingRoom = await flingRoomAtStart(userSave, Object.keys(armies.entryHoused ?? {}));

  // Repeat attack's fee: refused here, or charged in the commit's flush below.
  beforeCommit?.(userSave);

  // Past this point the attack is committed: everything below writes.
  // A player's yard or outpost keeps its list as it is until its claim below.
  const keptAttacks = lastAttacks(save.attacks);
  if (save.type === BaseType.TRIBE) save.attacks = keptAttacks;

  // Track the details of the attack
  const attackDetails: AttackDetails = {
    fbid: "",
    name: user.username,
    pic_square: user.pic_square ?? undefined,
    friend: 0,
    count: 1,
    starttime: getCurrentDateTime(),
    seen: false,
  };

  const attackid = mintAttackId(readAttackid);
  if (claims) {
    // The attacker's own rows first (a Repeat attack's fee, their armies): written inside the claim, they would be
    // locked before the defender's, out of order (`lockYards.ts`).
    await postgres.em.flush();
    save = await settleAndClaim(claims, { saveuserid: save.saveuserid, attackid: readAttackid }, attackid, attackDetails);
    attackDetails.starttime = save.attacks.at(-1)!.starttime;
  } else if (save.type !== BaseType.TRIBE) {
    // Claimed in one conditional write (`claimAttack.ts`): of two attacks
    // started at the same moment, both past every check above, only one
    // finds the row as it read it; the other is refused here, before
    // anything else of it is changed (a Repeat attack's caller flushes the
    // attacker's row to give its fee back).
    const attacks = [...keptAttacks, attackDetails];
    await claimAttack(save.basesaveid, readAttackid, attackid, attacks, getCurrentDateTime());
    save.attacks = attacks;
  }
  save.attackid = attackid;

  if (save.type !== BaseType.TRIBE || mapversion !== MapRoomVersion.V1) {
    await damageProtection(userSave, BaseMode.ATTACK);
  }

  if (mapversion !== MapRoomVersion.V1) {
    let attackCell: WorldMapCell | null = cell;

    if (!attackCell) {
      const { x: cellX, y: cellY } = cellCoords ?? {
        x: parseInt(baseid.slice(-6, -3)),
        y: parseInt(baseid.slice(-3)),
      };

      const world = await postgres.em.findOne(World, { uuid: userSave.worldid });

      if (!world) throw new Error("No world found.");

      const noise = generateNoise(world.uuid);
      const terrainHeight = getTerrainHeight(noise, cellX, cellY);

      attackCell = new WorldMapCell(world, cellX, cellY, terrainHeight);
      attackCell.uid = save.saveuserid;
      attackCell.base_type = MapRoomCell.WM;
      attackCell.map_version = MapRoomVersion.V2;
      attackCell.baseid = baseid;
    }

    save.cell = attackCell;
    postgres.em.persist(attackCell);
  }

  const isMR1Tribe = mapversion === MapRoomVersion.V1 && save.type === BaseType.TRIBE;

  if (!isMR1Tribe) postgres.em.persist(save);

  postgres.em.persist(userSave);
  await postgres.em.flush();

  // Monsters the outposts' catch-ups above hatched count for the hatch quest
  // now that they are written: the attacker's outposts on the attacker's main
  // row, a defending outpost on its owner's (the main yards' locked catch-ups
  // counted their own).
  await recordQuestEvents(postgres.em, userSave.basesaveid, armies.attackerHatched);
  if (save.type === BaseType.OUTPOST && save.saveuserid) {
    await recordUserQuestEvents(postgres.em, save.saveuserid, armies.defenderHatched);
  }

  // Bind this attack to the player who started it (issue #25). Only the account
  // recorded here may post the result to `/base/save`, and only for as long as
  // `isAttackActive` would still call the attack live. The flush above is what
  // gives a freshly created wild-monster row its `basesaveid`. A Map Room 1
  // tribe never gets one: its session is keyed by the attacker and the tribe
  // base instead, and its save is bound to that (issue #161).
  // The defence the battle is fought against, served to the client and kept
  // in the session for the server's replay (issue #195).
  // With both sides' shop boosts as they run now (beta.4): the attacker's off their main yard.
  // With Map Room 2's neighbour bonus switched on, the friendly cells around
  // the target go in too (`docs/mr2-neighbours.md`); switched off, or with no
  // friend next to it, the defence is served exactly as before.
  const bonusMode = mapversion === MapRoomVersion.V2 ? mr2NeighbourBonusMode() : "off";
  const neighbours =
    bonusMode !== "off" && save.cell && userSave.worldid
      ? await loadFriendlyNeighbourCount(save.cell, userSave.worldid, bonusMode === "players")
      : 0;
  const served = await servedDefenderForces(save, userSave);
  // With the land switch on, the target cell's land feature goes in too
  // (`landFeature.ts`): an outpost's or a wild monster camp's, never a main
  // yard's. Open ground, or the switch off, adds nothing.
  const land =
    mapversion === MapRoomVersion.V2 && save.cell && userSave.worldid && save.type !== BaseType.MAIN
      ? activeLandFeature(userSave.worldid, save.cell.x, save.cell.y, save.cell.terrainHeight)
      : 0;
  // The owner's alliance battle stars (beta 7): a player's main yard or
  // outpost only (`allianceDefenceApplies`), frozen with the rest, so every
  // replay fights with the same. None, or every part 0, serves the defence
  // exactly as before.
  const alliance = allianceDefenceApplies(save)
    ? await allianceDefenceOfOwner(postgres.em, save.saveuserid, save.type === BaseType.OUTPOST)
    : undefined;
  const defenderForces = {
    ...served,
    ...(neighbours > 0 && { neighbours }),
    ...(land !== 0 && { land }),
    ...(alliance && { alliance }),
  };
  // The attacker's champions' brains as they stand now, after the load has
  // landed any attack they left (issue #219): frozen into the session, served
  // to the client, and the only brains this battle is ever fought with.
  const championBrains = brainsOf(userSave.champion);
  // Their health the same way: each goes out at what it has now, never at a
  // health a client claims (`ATTACK.as:532`).
  const championHealth = healthOf(userSave.champion);
  // The attacker's academy levels after that catch-up, and whether Declare War
  // runs for them: frozen into the session and served to the client, so the
  // battle is fought with these however either moves meanwhile (issue #201).
  // The Monster Lab ranks are frozen the same way (issue #352). An Inferno
  // monster brought up through the Cavern fights at its Inferno Academy level
  // (beta 10) and its Infernal Lab rank (desk inferno-ranks1, `surfaceArmy`).
  const { levels: attackerAcademy, ranks: attackerRanks } = await surfaceArmy(userSave, armies.entryHoused);

  if (isMR1Tribe) {
    await startMR1TribeSession(
      user.userid,
      baseid,
      newAttackSession(
        user.userid,
        save.attackid,
        armies.entryHoused,
        undefined,
        attackerLevel,
        poolAmounts(userSave.resources),
        defenderForces,
        championBrains,
        attackerAcademy,
        attackerRanks,
        championHealth,
        flingRoom
      )
    );
  } else if (save.basesaveid) {
    // The pool the load serves (`mapSaveData`): an outpost's is its owner's,
    // which is not frozen by the attack, so the loot replay keeps this copy
    // (issue #163, `services/base/combat/attackLoot.ts`).
    const served = (await getOutpostOwnerSave(save, user)) ?? save;
    await startAttackSession(
      save.basesaveid,
      newAttackSession(
        user.userid,
        save.attackid,
        armies.entryHoused,
        poolAmounts(served.resources),
        attackerLevel,
        // The attacker's own pool, which its bombs are priced against (#23, C3).
        poolAmounts(userSave.resources),
        defenderForces,
        championBrains,
        attackerAcademy,
        attackerRanks,
        championHealth,
        flingRoom
      )
    );
  }

  // Daily quest: an attack launched on a player's yard counts, won or not
  // (owner, decision 10). On the attacker's main row, under its own lock.
  if (save.type !== BaseType.TRIBE && save.saveuserid !== user.userid) {
    await recordQuestEvents(postgres.em, userSave.basesaveid, { attackLaunch: 1 });
  }

  // Create an attack log and update neighbour attack counters
  if (save.type !== BaseType.TRIBE) {
    const defender = await postgres.em.findOne(User, {
      userid: save.saveuserid,
    });

    if (!defender) throw new Error("Defender user not found.");

    if (mapversion === MapRoomVersion.V1) await registerAttacker(user, defender, mr1Permission);
    await createAttackLog(user, defender, save)

    // The newcomer split (owner, 14 Dec 2026, `newcomerSplit.ts`): this
    // attack, now in the attack log, may be the 3rd one-sided one in 7 days
    // on a newcomer, which splits the pair for good. Silent, and never in
    // the way of the attack itself, which is already on.
    if (mapversion === MapRoomVersion.V1 && save.type === BaseType.MAIN && save.saveuserid !== user.userid) {
      await splitOneSidedNewcomer(postgres.em, {
        attackerId: user.userid,
        attackerSave: userSave,
        victimId: defender.userid,
        victimSave: save,
      }).catch((caught) => {
        logger.error("Newcomer split check failed", { event: "mr1-newcomer-split-failed", error: String(caught) });
      });
    }

    // The defender's alliance hears of it: "Ana_B's outpost (12, 40) is under
    // attack by Bob!" with Show on map (beta 7 design v5 §12). Never stops the attack.
    const alert = underAttackShout({
      defender,
      attacker: user,
      baseType: save.type,
      mapversion,
      cell: save.cell ? { x: save.cell.x, y: save.cell.y } : cellCoords,
    });
    if (alert) await announceShout(alert);
  }

  return { save, defenderForces, championBrains, championHealth, attackerAcademy, attackerRanks, flingRoom, attackerHoused: armies.entryHoused };
};
