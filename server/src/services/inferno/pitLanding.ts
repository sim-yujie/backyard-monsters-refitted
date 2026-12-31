import { LockMode } from "@mikro-orm/core";
import type { Context } from "koa";
import type { TypeOf } from "zod";

import { InfernoProgress } from "../../database/models/infernoprogress.model.js";
import type { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { BaseType } from "../../enums/Base.js";
import { attackResultPendingErr } from "../../errors/errors.js";
import type { ClientSafeError } from "../../middleware/clientSafeError.js";
import { RESOURCE_KEYS, type ResourceAmounts } from "../../game-rules/combat/index.js";
import type { BaseSaveSchema } from "../../schemas/BaseSaveSchema.js";
import { postgres } from "../../server.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import { checkpointSession } from "../base/attackCheckpoint.js";
import { noteLandedBattle } from "../base/landedBattle.js";
import { flungOf, type AbandonedOutcome } from "../base/combat/abandonedAttack.js";
import { awardLootPoints } from "../base/combat/lootPoints.js";
import { replayAbandonedInWorker } from "../base/combat/replayRunner.js";
import { isAttackActive } from "../base/isAttackActive.js";
import { isLateRefusal, lateRowlessAnswer, recordLandedResult, submittedAttackId } from "../base/landedResult.js";
import { endRowlessAttack, landRowlessOnce, type RowlessCheckpoint } from "../base/rowlessCheckpoint.js";
import { recordMonsterUsage } from "../stats/monsterUsage.js";
import { countsOf, flungPerYard, subtractHoused, type Counts } from "../yard/attackRoster.js";
import { catchUpYard } from "../yard/catchUp.js";
import { unlockedSlices } from "../yard/locker.js";
import { fundPurse } from "../yard/surfaceInferno.js";
import { descentFightableLog, purseAmounts, servedDescentYard } from "./descent.js";
import { requireInfernoEnabled } from "./infernoGate.js";
import { syncInfernoCap } from "./infernoLoad.js";
import { progressRecordOf, readInfernoProgress, type InfernoProgressRecord } from "./infernoProgress.js";
import { defendersAfterBattle } from "./infernoPvp.js";
import {
  lockArmyYard,
  lockMain,
  requireTribeBinding,
  tribeBattle,
  tribeReplayInput,
} from "./infernoTribeLanding.js";
import {
  acquireInfernoTribeFinalLock,
  releaseInfernoTribeFinalLock,
  type InfernoTribeSession,
} from "./infernoTribeSession.js";
import { nextPitFloor, pitFloorOf, pitFloorYardOf, pitLootLeft, pitPlaytest, pitProgressAfter, withPitStorage } from "./pit.js";

type BaseSaveData = TypeOf<typeof BaseSaveSchema>;

/**
 * The result of an attack on a pit floor (beta 12, `pit.ts`): a `/base/save`
 * naming a floor, `"401"`…, which has no row. Fought and bound exactly as a
 * Moloch tribe attack (`infernoTribeLanding.ts`, whose session, lock, replay
 * and checkpoint it shares: one tribe or floor attack at a time), with the
 * Descent's outcome rule (`pitProgressAfter`):
 *
 * - 90% damage or more clears the floor: the rest of its loot is paid, and
 *   its milestone (Shiny to the main row, a monster unlock), once;
 * - less keeps the floor as the fight left it, its health, defenders and
 *   loot given, for the next attack to go on from.
 *
 * What lands, in one transaction under the main and Inferno yards' locks
 * (and the progress row's): the monsters that fought leave the Inferno
 * yard's Compound; the loot (this attack's, plus the clear's) goes into the
 * Inferno purse up to its caps; Shiny onto the main row; the floor's state
 * onto `inferno_progress`. The answer is the tribe's (`tribe`, so the attack
 * screen shows it as one) with a `pit` block.
 */

/** What the landing answers about the floor. */
export interface PitLanded {
  /** The floor was cleared now. */
  won: boolean;
  damage: number;
  /** The loot given up, the clear's included. */
  loot: ResourceAmounts;
  /** What of it the purse took, up to its caps. */
  lootcredited: ResourceAmounts;
  /** The purse now. */
  total: ResourceAmounts;
  /** Never respawns: 0, for the tribe panel. */
  respawnat: 0;
  pit: {
    floor: number;
    cleared: boolean;
    /** The rest of the floor's loot, paid on the clear. */
    clearloot: ResourceAmounts;
    /** What the clear paid once besides. */
    milestone: { shiny: number; monster?: string; storage?: number } | null;
    /** The next floor, or null. */
    next: number | null;
  };
}

export const landPitAttack = async (
  ctx: Context,
  user: User,
  saveData: BaseSaveData
): Promise<{ save: Save; tribe: PitLanded | null; alreadySaved?: true }> => {
  requireInfernoEnabled();
  const finalises = Boolean(saveData.over);
  const { userid } = user;
  if (finalises && !(await acquireInfernoTribeFinalLock(userid))) throw attackResultPendingErr();

  let refused: ClientSafeError;
  try {
    return await land(ctx, user, saveData, finalises);
  } catch (err) {
    if (!finalises || !isLateRefusal(err)) throw err;
    refused = err;
  } finally {
    if (finalises) await releaseInfernoTribeFinalLock(userid);
  }
  const baseid = String(saveData.baseid);
  const tribe = await lateRowlessAnswer<PitLanded>(
    user,
    { kind: "inferno-tribe", userid, baseid },
    submittedAttackId(saveData.attackid),
    refused
  );
  return { save: (await servedPitFloor(user, baseid)).yard, tribe, alreadySaved: true };
};

/** The floor as the start served it, and the player's progress. */
interface ServedPitFloor {
  readonly baseid: string;
  readonly floor: number;
  readonly progress: InfernoProgressRecord;
  readonly yard: Save;
}

const servedPitFloor = async (user: User, baseid: string): Promise<ServedPitFloor> => {
  const floor = pitFloorOf(baseid)!;
  const template = pitFloorYardOf(floor);
  if (!template) throw new Error(`No pit floor ${floor}`);
  const progress = await readInfernoProgress(postgres.em, user.userid);
  return { baseid, floor, progress, yard: servedDescentYard(template, baseid, progress.pitYards[baseid]) };
};

const land = async (ctx: Context, user: User, saveData: BaseSaveData, finalises: boolean) => {
  const now = getCurrentDateTime();
  const baseid = String(saveData.baseid);
  const session = await requireTribeBinding(ctx, user, saveData, now);
  const served = await servedPitFloor(user, baseid);
  if (!finalises) return { save: served.yard, tribe: null };
  const battle = await tribeBattle(ctx, user, saveData, session, served.yard);
  return writePitLanding(user, session, served, battle, battle?.flung ?? null, now);
};

/** The attack's loot the floor gives up: the replay's, capped by what it has left. */
const pitAttackLoot = (sent: unknown, left: ResourceAmounts): ResourceAmounts => {
  const credit = { r1: 0, r2: 0, r3: 0, r4: 0 };
  const amounts = (sent && typeof sent === "object" ? sent : {}) as Record<string, unknown>;
  for (const key of RESOURCE_KEYS) {
    const asked = Math.floor(Number(amounts[key]));
    if (Number.isFinite(asked) && asked > 0) credit[key] = Math.min(asked, left[key]);
  }
  return credit;
};

const writePitLanding = async (
  user: User,
  session: InfernoTribeSession,
  served: ServedPitFloor,
  battle: AbandonedOutcome | null,
  flung: Counts | null,
  now: number
): Promise<{ save: Save; tribe: PitLanded }> => {
  const em = postgres.em;
  const { baseid, floor, yard } = served;
  const ref = { kind: "inferno-tribe" as const, userid: user.userid, baseid };

  const landed = await landRowlessOnce(ref, session.session, () =>
    em.transactional(async (tx) => {
      const main = await lockMain(tx, user);
      const inferno = await lockArmyYard(tx, user, main);
      const row =
        (await tx.findOne(InfernoProgress, { userid: user.userid }, { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true })) ??
        tx.create(InfernoProgress, { userid: user.userid });
      const progress = progressRecordOf(row);

      if (!isAttackActive(inferno)) catchUpYard(inferno, now);
      const taken = flungPerYard({
        cells: [{ baseid: inferno.baseid, housed: countsOf(inferno.monsters?.housed) }],
        sent: {},
        entryHoused: session.session.entryHoused,
        logged: flung,
      });
      if (!pitPlaytest()) inferno.monsters = subtractHoused(inferno.monsters, taken[inferno.baseid]);
      syncInfernoCap(main, inferno);

      const loot = pitAttackLoot(battle?.attackloot, pitLootLeft(floor, progress.pitYards[baseid]?.looted));
      const update = pitProgressAfter(
        progress,
        {
          floor,
          damage: battle?.damage ?? 0,
          health: (battle?.buildinghealthdata ?? progress.pitYards[baseid]?.health ?? {}) as Record<string, number>,
          loot,
          ...(battle && { monsters: defendersAfterBattle(yard, battle) }),
        },
        now
      );
      // More storage counts at once, so this floor's own loot has the room too.
      if (update.milestone?.storage) {
        inferno.storedata = withPitStorage(inferno.storedata, update.pitRewards);
        syncInfernoCap(main, inferno);
      }
      const gain = { r1: 0, r2: 0, r3: 0, r4: 0 };
      for (const key of RESOURCE_KEYS) gain[key] = loot[key] + update.clearLoot[key];
      const funded = fundPurse(main.iresources, gain);
      main.iresources = funded.iresources;
      awardLootPoints(inferno, gain);
      if (update.milestone && update.milestone.shiny > 0) {
        main.credits = (Number(main.credits) || 0) + update.milestone.shiny;
      }
      // A milestone's monster (floor 20: Gobbard, IC9) is unlocked in the
      // Inferno yard's Strongbox at once, at academy level 1, as a finished
      // unlock is (`unlockedSlices`); the Strongbox never sells it.
      const unlocks = update.milestone?.monster;
      if (unlocks && Number((inferno.lockerdata?.[unlocks] as { t?: unknown } | undefined)?.t) !== 2) {
        const slices = unlockedSlices(inferno, unlocks);
        inferno.lockerdata = slices.lockerdata;
        inferno.academy = slices.academy;
      }

      row.pit_destroyed = update.pitDestroyed;
      row.pit_best = update.pitBest;
      row.pit_yards = update.pitYards as InfernoProgress["pit_yards"];
      row.pit_rewards = update.pitRewards;
      row.updated_at = new Date(now * 1000);
      tx.persist(row);
      await tx.flush();
      const after = progressRecordOf(row);
      return {
        update,
        gain,
        credited: funded.credited,
        total: purseAmounts(main.iresources),
        next: nextPitFloor(after),
        monsters: update.won ? undefined : update.pitYards[baseid]?.monsters,
      };
    })
  );

  const { update } = landed;
  const answer: PitLanded = {
    won: update.won,
    damage: Math.max(0, Math.min(100, Math.floor(battle?.damage ?? 0))),
    loot: landed.gain,
    lootcredited: landed.credited,
    total: landed.total,
    respawnat: 0,
    pit: {
      floor,
      cleared: update.won,
      clearloot: update.clearLoot,
      milestone: update.milestone
        ? {
            shiny: update.milestone.shiny,
            ...(update.milestone.monster && { monster: update.milestone.monster }),
            ...(update.milestone.storage && { storage: update.milestone.storage }),
          }
        : null,
      next: landed.next,
    },
  };
  await recordLandedResult("inferno-tribe", user.userid, baseid, session.session.attackid, answer);
  logger.info("Pit floor {floor} landed for userid {userid}: {damage}%, cleared {won}", {
    event: "pit-floor",
    userid: user.userid,
    floor,
    damage: answer.damage,
    won: update.won,
    milestone: update.milestone ? JSON.stringify(update.milestone) : undefined,
  });

  if (battle || flung) {
    void recordMonsterUsage({
      session: session.session,
      arena: "inferno",
      mode: "camp",
      baseType: BaseType.INFERNO_TRIBE,
      tribe: "pit",
      campLevel: floor,
      battle,
      flung,
      damageBefore: served.progress.pitBest[floor - 1] ?? 0,
      damageAfter: answer.damage,
      now,
    });
  }

  await endRowlessAttack(ref, session.session.attackid);
  if (battle) {
    yard.buildinghealthdata = battle.buildinghealthdata as Save["buildinghealthdata"];
    if (landed.monsters) yard.monsters = { ...landed.monsters } as Save["monsters"];
  }
  return { save: yard, tribe: answer };
};

/**
 * Lands a floor attack its attacker left without the final save, from its
 * last checkpoint, as far as its battle had got, as
 * `landInfernoTribeFromCheckpoint` does for a tribe. The caller holds the
 * final lock.
 */
export const landPitFromCheckpoint = async (
  user: User,
  stored: RowlessCheckpoint,
  now: number,
  replay = true
): Promise<{ save: Save; tribe: PitLanded }> => {
  const { checkpoint } = stored;
  const session: InfernoTribeSession = {
    baseid: stored.baseid,
    flingerCapacity: stored.flingerCapacity,
    session: checkpointSession(checkpoint),
  };
  const served = await servedPitFloor(user, stored.baseid);
  const fightable = descentFightableLog(checkpoint.flinglog, session.flingerCapacity, session.session.attackerAcademy);
  let battle: AbandonedOutcome | null = null;
  if (replay && session.session.entryHoused) {
    const input = tribeReplayInput(session, served.yard, checkpoint.flinglog, checkpoint.tick, checkpoint.saved !== "ended");
    if (input) battle = await replayAbandonedInWorker(input);
  }
  await noteLandedBattle(checkpoint, battle);
  return writePitLanding(user, session, served, battle, battle?.flung ?? flungOf(fightable.events), now);
};
