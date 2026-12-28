import { LockMode, type EntityManager } from "@mikro-orm/core";
import type { Context } from "koa";
import type { TypeOf } from "zod";

import { combatConfig } from "../../../config/CombatConfig.js";
import { monsterUpdateHandler } from "../../../controllers/base/save/handlers/monsterUpdateHandler.js";
import { Save } from "../../../database/models/save.model.js";
import type { User } from "../../../database/models/user.model.js";
import { attackNotBoundErr, attackResultPendingErr, baseGoneErr } from "../../../errors/errors.js";
import type { ClientSafeError } from "../../../middleware/clientSafeError.js";
import { yardEventByKey, type YardEventDefinition } from "../../../game-data/events/yardEvents.js";
import { bonusNumberOf, EVENT_BONUS_YARDS, EVENT_OF_YARD, eventYardOrder, mainYardCount } from "../../../game-data/tribes/events/index.js";
import { RESOURCE_KEYS, brukkargPowersOf, derivedDestroyed, type FlingLog, type ResourceAmounts } from "../../../game-rules/combat/index.js";
import { BaseSaveSchema } from "../../../schemas/BaseSaveSchema.js";
import { postgres } from "../../../server.js";
import type { JsonObject } from "../../../types/JsonObject.js";
import type { SaveData } from "../../../types/EntityData.js";
import { extractTownHall } from "../../../utils/extractTownHall.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { logger } from "../../../utils/logger.js";
import { checkpointSession, parseFlingLog } from "../../base/attackCheckpoint.js";
import { noteLandedBattle } from "../../base/landedBattle.js";
import { checkAttackBinding, type AttackSession } from "../../base/attackSession.js";
import type { AbandonedOutcome } from "../../base/combat/abandonedAttack.js";
import { bankAttackLoot, krallenBuffOf } from "../../base/combat/attackLoot.js";
import { championsAfterAttack, championsAfterBattle, siegeAfterAttack } from "../../base/combat/attackerRow.js";
import { battleReplayInput, battleTick } from "../../base/combat/battle.js";
import { bombSpendOf, catapultLevelOf, chargeBombSpend, type BombSpend } from "../../base/combat/bombSpend.js";
import { championsAfterLessons } from "../../base/combat/championBrain.js";
import { recordBombSpend } from "../../base/combat/recordBombSpend.js";
import { requireFlingsInRoom } from "../../base/combat/recordFlingRoom.js";
import { replayAbandonedInWorker } from "../../base/combat/replayRunner.js";
import { startedOnOldPage, stampOf } from "../../base/combat/rulesStamp.js";
import { recordBattleMismatches, replayBattleForSave } from "../../base/combat/saveBattle.js";
import { keepDeferredSave } from "../../base/deferredSave.js";
import { endRowlessAttack, landRowlessOnce, type RowlessCheckpoint } from "../../base/rowlessCheckpoint.js";
import { isLateRefusal, lateRowlessAnswer, recordLandedResult, submittedAttackId } from "../../base/landedResult.js";
import { storedDamage } from "../../base/storedDamage.js";
import { creditableMR1Loot, mr1TribePool } from "../../maproom/v1/mr1TribeRules.js";
import { recordQuestEvents } from "../../quests/record.js";
import { flungInLog, recordMonsterUsage } from "../../stats/monsterUsage.js";
import { acquireEventYardFinalLock, readEventYardSession, releaseEventYardFinalLock } from "./eventYardSession.js";
import { fightTemplateOf } from "./yardEventGate.js";
import { yardEventForRun, yardRunIdAt } from "./yardEventRun.js";
import { payYardPrizes, type PaidPrize } from "./yardPrizes.js";
import {
  championsLeftAfter,
  landedState,
  readYardState,
  readYardStates,
  standingChampions,
  standingHealth,
  writeYardState,
  yardStanding,
  type ChampionsLeft,
  type YardState,
} from "./yardStore.js";

type BaseSaveData = TypeOf<typeof BaseSaveSchema>;

/**
 * The result of an attack on a Brukkarg event yard (beta 10, bruk-port): a
 * `/base/save` naming an event yard, which has no row. Built on the Map Room
 * 1 tribe landing (`scaledMR1Tribes.ts`), whose rules it keeps:
 *
 * - Bound to the attack the load minted for this caller on this yard
 *   (`eventYardSession.ts`); anything else is refused before anything is
 *   written, and only the save carrying `over` lands, once, under a lock.
 * - The battle is the server's: the fling log replayed over the yard as the
 *   load served it (the engine's `"tribe"` kind, the yard's standing health).
 * - The army leaves the main yard's housing by the fling log; bombs, siege
 *   and champions settle as on Map Room 1.
 * - The loot is the replay's, capped by what the yard has left to give over
 *   the whole run (`looted`, kept across the 24-hour repair so a repaired yard
 *   gives nothing twice), banked up to the storage cap.
 *
 * What it does NOT do, on purpose (lead to confirm): the event loot counts
 * for no other event (no Krallen Hunt ladder, `countAttackLoot`), takes no
 * Tribe Plunder or wild-tribe Goo bonus, earns no loot points and no tribe
 * goals. The Brukkarg yards hold 4-14 million of each resource; any of those would make
 * them the best farm in the game.
 *
 * The yard is beaten when the attack wrecks it as the end panel counts a
 * camp defeated (`derivedDestroyed`, 90%): so the panel's "Victory!" always
 * means the yard is beaten. In Creature Carnage it is beaten too when its Town
 * Hall falls (Flash, upstream `getBaseDestroyed`; `townHallWins`); in Brukkarg
 * War only the 90% counts (owner, 23 Dec 2026). Then it stays wrecked for the run, the next yard opens
 * and the prizes for that many yards are paid in the same landing
 * (`yardPrizes.ts`). Otherwise it keeps its damage until 24 hours after its
 * first hit.
 *
 * An attack left without its final save lands from its last checkpoint
 * through {@link landEventYardFromCheckpoint} (`finaliseRowlessAttack.ts`).
 */

/** What the landing answers about the event yard, for the result and prize pop-ups. */
export interface EventYardLanded {
  readonly event: string;
  readonly baseid: string;
  /** The yard is beaten ({@link yardWon}). */
  readonly won: boolean;
  readonly damage: number;
  /** Yards of the event beaten now, without its bonus yards. */
  readonly beaten: number;
  readonly total: number;
  /** Which bonus yard this was, 1 first; absent for the event's own yards. */
  readonly bonus?: number;
  /** The bonus yard this win opened, if any. */
  readonly bonusOpen?: number;
  readonly prizes: readonly PaidPrize[];
}

/** What a late final save of a landed attack is answered with (`landedResult.ts`). */
interface EventYardLate {
  readonly credited: ResourceAmounts;
  readonly landed: EventYardLanded;
  /** When the attack began: which run of the event it fought. */
  readonly startedat: number;
}

/** What an event yard save is answered with (`baseSave.ts`). */
export interface EventYardAnswer {
  readonly save: Save;
  readonly credited: ResourceAmounts | null;
  readonly landed: EventYardLanded | null;
  /** A late save of an attack that had already landed, answered with that landing. */
  readonly alreadySaved?: true;
}

export const landEventYardAttack = async (ctx: Context, user: User, saveData: BaseSaveData): Promise<EventYardAnswer> => {
  const finalises = Boolean(saveData.over);
  const { userid } = user;
  const baseid = String(saveData.baseid);

  // Another copy of this save, or the finaliser, is landing it right now: the
  // web client sends its save again in a few seconds (`replayTimeout`), and
  // that copy is told it is saved.
  if (finalises && !(await acquireEventYardFinalLock(userid, baseid))) throw attackResultPendingErr();

  let refused: ClientSafeError;
  try {
    return await saveYardAttack(ctx, user, saveData, finalises);
  } catch (err) {
    if (!finalises || !isLateRefusal(err)) throw err;
    refused = err;
  } finally {
    if (finalises) await releaseEventYardFinalLock(userid, baseid);
  }
  // A final save that comes after its attack has landed (a phone that slept
  // through the fight, or a copy of a save that landed) is told it is saved,
  // with that landing's result (owner's fix A, patch 10.2). Outside the lock:
  // landing it now takes the lock itself.
  const late = await lateRowlessAnswer<EventYardLate>(
    user,
    { kind: "event", userid, baseid },
    submittedAttackId(saveData.attackid),
    refused
  );
  const now = getCurrentDateTime();
  const served = await servedYard(user, baseid, { startedat: late.startedat } as AttackSession, now);
  return {
    save: yardAsStored(served, served.state?.health ?? served.health),
    credited: late.credited,
    landed: late.landed,
    alreadySaved: true,
  };
};

/** The yard as the attack load served it, and the player's stored state of it. */
interface ServedYard {
  readonly baseid: string;
  readonly event: YardEventDefinition;
  readonly runId: string;
  readonly template: SaveData;
  readonly state: YardState | null;
  /** The health the attack began with. */
  readonly health: JsonObject;
  /** The champions' health it began with, where not full. */
  readonly champions: ChampionsLeft;
}

const servedYard = async (user: User, baseid: string, session: AttackSession, now: number): Promise<ServedYard> => {
  const key = EVENT_OF_YARD.get(baseid);
  const runId = key ? yardRunIdAt(key, session.startedat) : null;
  const event = key && runId ? yardEventForRun(key, runId) : key ? yardEventByKey(key) : null;
  const template = runId ? await fightTemplateOf(postgres.em, user.userid, runId, baseid) : null;
  if (!event || !runId || !template) {
    logger.warn("Save refused for {username} (userid {userid}): event yard {baseid} gone", {
      event: "save-base-gone",
      userid: user.userid,
      username: user.username,
      baseid,
      saveType: "attack",
      cause: "eventYardGone",
    });
    throw baseGoneErr("eventYardGone");
  }
  const state = await readYardState(postgres.em, user.userid, runId, baseid);
  // The health the load served: as it stood when the attack began.
  const from = session.startedat || now;
  return { baseid, event, runId, template, state, health: standingHealth(state, from), champions: standingChampions(state, from) };
};

/** The yard as the response shows it. */
const yardAsStored = (served: ServedYard, health: JsonObject = served.health, champions: ChampionsLeft = served.champions): Save =>
  Object.assign(new Save(), yardStanding(served.template, served.baseid, health, champions));

const saveYardAttack = async (ctx: Context, user: User, saveData: BaseSaveData, finalises: boolean) => {
  const userSave = user.save!;
  const now = getCurrentDateTime();
  const baseid = String(saveData.baseid);

  const session = await requireYardBinding(ctx, user, saveData, now);
  const served = await servedYard(user, baseid, session, now);

  if (!finalises) return { save: yardAsStored(served), credited: null, landed: null };

  const yardSave = yardAsStored(served);
  const bombs = recordBombSpend(ctx, user, userSave, yardSave, saveData.flinglog, combatConfig.mode, session.attackerResources);
  await requireFlingsInRoom(
    ctx,
    user,
    { baseid, rowless: "event-yard" },
    saveData.flinglog,
    session,
    combatConfig.mode,
    "save"
  );

  const battle = await yardBattle(ctx, user, saveData, session, served);
  const entries = Array.isArray(saveData.monsterupdate) ? saveData.monsterupdate : [];
  return writeYardLanding(
    user,
    session,
    served,
    battle,
    {
      entries: entries.filter((entry: { baseid?: unknown }) => String(entry?.baseid) === String(userSave.baseid)),
      attackerchampion: saveData.attackerchampion,
      flinglog: saveData.flinglog,
      bombs,
    },
    now
  );
};

/**
 * The server's battle for an event yard attack: `destroyed` is the client's
 * own figure for a wild yard (`derivedDestroyed`, the camp threshold), which
 * the save is checked against; `won` is the event's rule ({@link yardWon}).
 */
type YardBattle = AbandonedOutcome & { destroyed: number; won: boolean; log: FlingLog };

interface YardAttackerSide {
  readonly entries: readonly unknown[];
  readonly attackerchampion: unknown;
  readonly flinglog: unknown;
  readonly bombs: BombSpend | null;
}

/** The Town Hall is down in `health` (0 health). */
export const townHallDown = (buildingdata: unknown, health: JsonObject): boolean => {
  const hall = extractTownHall((buildingdata ?? {}) as JsonObject);
  if (!hall) return false;
  const left = health[String(hall.id)];
  return left !== undefined && Number(left) <= 0;
};

/**
 * Whether an attack that left the yard so beat it: 90% damage, or in an event
 * whose Town Halls win (Creature Carnage) the Town Hall down.
 */
export const yardWon = (
  event: Pick<YardEventDefinition, "townHallWins">,
  damage: number,
  buildingdata: unknown,
  health: JsonObject
): boolean => derivedDestroyed(damage, "wild") === 1 || (event.townHallWins === true && townHallDown(buildingdata, health));

/** Every resource the yard gives up now added to what it gave before. */
const addLooted = (looted: Partial<ResourceAmounts>, credit: ResourceAmounts): Partial<ResourceAmounts> => {
  const out = { ...looted };
  for (const key of RESOURCE_KEYS) out[key] = (out[key] ?? 0) + credit[key];
  return out;
};

const writeYardLanding = async (
  user: User,
  session: AttackSession,
  served: ServedYard,
  battle: YardBattle | null,
  attacker: YardAttackerSide,
  now: number
): Promise<{ save: Save; credited: ResourceAmounts; landed: EventYardLanded }> => {
  const userSave = user.save!;
  const { baseid, event, runId, template, state } = served;
  const ref = { kind: "event" as const, userid: user.userid, baseid };
  const wasDestroyed = Boolean(state?.destroyed);

  const { credited, hatched, landed, health, champions } = await landRowlessOnce(ref, session, () =>
    postgres.em.transactional(async (tx) => {
      // The attacker's main row as it stands now, locked: whatever was saved
      // on it while the replay ran (a build, a spend, a claim, a raid's
      // landing) stays, and the attack's results are added to it, never
      // written over it from the copy this request loaded first (B10-01).
      const main = await lockAttackerMain(tx, userSave.basesaveid);
      const hatched = await monsterUpdateHandler([...attacker.entries], main, {
        session,
        finalises: true,
        flinglog: attacker.flinglog,
        now,
        mapRoom3: false,
      });

      const krallenBuff = krallenBuffOf(parseFlingLog(attacker.flinglog), main.champion);
      if (attacker.attackerchampion) {
        main.champion = championsAfterAttack(main.champion, attacker.attackerchampion as never, attacker.flinglog);
      }
      if (battle) main.champion = championsAfterBattle(main.champion, battle, session.championHealth);
      if (battle) main.champion = championsAfterLessons(main.champion, battle.lessons, battle.log) ?? main.champion;
      main.siege = siegeAfterAttack(main.siege, attacker.flinglog);
      if (attacker.bombs) main.resources = chargeBombSpend(attacker.bombs.spend, main.resources);

      // The replay's gain, capped by what the yard has left to give this run.
      const credit = creditableMR1Loot(battle?.attackloot, mr1TribePool(template), state?.looted);
      const credited: ResourceAmounts = bankAttackLoot(main, credit, krallenBuff).credited;

      // The yard: a battle's health and win; without one (a replay that kept
      // failing) only the loot count moves, nothing is won.
      const won = wasDestroyed || Boolean(battle?.won);
      const health = battle ? (battle.buildinghealthdata as JsonObject) : served.health;
      // Its champions keep their wounds for the next attack, as a player's do.
      const champions = battle ? championsLeftAfter(served.champions, battle.defenderChampions) : served.champions;
      const next = landedState(
        state,
        {
          health,
          champions,
          destroyed: won,
          damage: battle ? (storedDamage(battle.damage) ?? 0) : (state?.damage ?? 0),
          looted: addLooted(state?.looted ?? {}, credit),
        },
        now
      );
      await writeYardState(tx, user.userid, runId, baseid, next);

      const states = await readYardStates(tx, user.userid, runId);
      const beaten = [...states.values()].filter((one) => one.destroyed).length;
      const prizes = won && !wasDestroyed ? await payYardPrizes(tx, user.userid, runId, event, beaten, main, now) : [];

      tx.persist(main);
      await tx.flush();
      // The page's "n of 5 yards" leaves the optional ones out.
      const own = mainYardCount(event.key);
      const bonus = bonusNumberOf(baseid);
      const opens = beaten - own + 1;
      const bonusOpen = won && !wasDestroyed && opens >= 1 && opens <= (EVENT_BONUS_YARDS[event.key]?.length ?? 0) ? opens : 0;
      const landed: EventYardLanded = {
        event: event.key,
        baseid,
        won,
        damage: next.damage,
        beaten: Math.min(beaten, own),
        total: own,
        ...(bonus ? { bonus } : {}),
        ...(bonusOpen ? { bonusOpen } : {}),
        prizes,
      };
      return { credited, hatched, landed, health, champions };
    })
  );

  // What a late final save of this attack is answered with (`landEventYardAttack`).
  const late: EventYardLate = { credited, landed, startedat: session.startedat };
  await recordLandedResult("event", user.userid, baseid, session.attackid, late);

  // Quests: only the monsters that hatched on the main yard during the attack
  // (no tribe or loot quests: see the file comment).
  await recordQuestEvents(postgres.em, userSave.basesaveid, hatched, now);

  if (landed.won && !wasDestroyed) {
    logger.info("Event yard beaten", { event: "event-yard-beaten", userid: user.userid, baseid, run: runId, beaten: landed.beaten });
  }

  // The army sent, for balancing the event (owner, 23 Dec 2026).
  void recordMonsterUsage({
    session,
    arena: "event",
    mode: "camp",
    baseType: "event-yard",
    tribe: event.key,
    campLevel: eventYardOrder(event.key).indexOf(baseid) + 1,
    battle,
    flung: flungInLog(attacker.flinglog),
    log: attacker.flinglog,
    // A yard repaired since its last attack stands whole again.
    damageBefore: Object.keys(served.health).length > 0 ? (state?.damage ?? 0) : 0,
    damageAfter: landed.damage,
    now,
  });

  await endRowlessAttack(ref, session.attackid);
  return { save: yardAsStored(served, health, champions), credited, landed };
};

/** The attacker's main row, locked and read afresh. */
const lockAttackerMain = async (tx: EntityManager, basesaveid: number): Promise<Save> => {
  const main = await tx.findOne(Save, { basesaveid }, { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true });
  if (!main) throw new Error(`Event yard landing: the attacker's main save ${basesaveid} is gone`);
  return main;
};

const yardReplayInput = async (
  user: User,
  session: AttackSession,
  served: ServedYard,
  flinglog: unknown,
  tick: number,
  left: boolean | undefined
) =>
  battleReplayInput({
    flinglog,
    session,
    defender: {
      type: String(served.template.type ?? "tribe"),
      kind: "tribe",
      buildingdata: served.template.buildingdata as JsonObject | undefined,
      buildinghealthdata: served.health,
      resources: served.template.resources as JsonObject | undefined,
    },
    attacker: user.save!,
    tick,
    left,
    // Brukkarg War's Twin Teslas, Burning Lasers and mist: the yard's, by its id.
    brukkarg: brukkargPowersOf(served.baseid),
  });

const yardBattleOf = (fought: AbandonedOutcome, log: FlingLog, served: ServedYard): YardBattle => {
  return {
    ...fought,
    destroyed: derivedDestroyed(fought.damage, "wild") ?? 0,
    won: yardWon(served.event, fought.damage, served.template.buildingdata, fought.buildinghealthdata as JsonObject),
    log,
  };
};

const yardBattle = async (
  ctx: Context,
  user: User,
  saveData: BaseSaveData,
  session: AttackSession,
  served: ServedYard
): Promise<YardBattle | null> => {
  if (!session.entryHoused) return null;
  const input = await yardReplayInput(user, session, served, saveData.flinglog, battleTick(saveData.tick), saveData.left);
  if (!input) return null;

  const base = { baseid: String(saveData.baseid), rowless: "event-yard" as const };
  const battle = yardBattleOf(
    await replayBattleForSave(ctx, user, base, input, "the finaliser lands it from its checkpoint", (arrivedAt) =>
      keepDeferredSave({ kind: "event", baseid: String(saveData.baseid), flingerCapacity: 0 }, session, saveData, arrivedAt)
    ),
    input.log,
    served
  );
  await recordBattleMismatches(
    ctx,
    user,
    base,
    {
      damage: (ctx.request.body as Record<string, unknown> | undefined)?.damage,
      destroyed: saveData.destroyed,
      buildinghealthdata: saveData.buildinghealthdata,
      buildingdata: saveData.buildingdata,
      attackloot: saveData.attackloot,
      attackerchampion: saveData.attackerchampion,
      attackersiege: saveData.attackersiege,
      // The copy of the player's yard may cage their champion, who defends:
      // its health is checked as a player yard's is (a Brukkarg yard has none).
      champion: saveData.champion,
    },
    battle,
    served.template.buildingdata as JsonObject | undefined,
    combatConfig.mode,
    { oldPage: startedOnOldPage(session.rules), pageRules: stampOf(ctx.request.body) }
  );
  return battle;
};

/**
 * Lands an event yard attack its attacker left without the final save, from
 * the attack's last checkpoint (`finaliseRowlessAttack.ts`), exactly as the
 * Map Room 1 tribe's (`landMR1TribeFromCheckpoint`), as far as
 * its battle had got. The caller holds the
 * yard's final lock.
 */
export const landEventYardFromCheckpoint = async (user: User, stored: RowlessCheckpoint, now: number, replay = true) => {
  const { checkpoint } = stored;
  const userSave = user.save!;
  const session = checkpointSession(checkpoint);
  const served = await servedYard(user, stored.baseid, session, now);

  let battle: YardBattle | null = null;
  if (replay && session.entryHoused) {
    // Up to the moment the attacker was last seen, and no further.
    const input = await yardReplayInput(user, session, served, checkpoint.flinglog, checkpoint.tick, checkpoint.saved !== "ended");
    if (input) battle = yardBattleOf(await replayAbandonedInWorker(input), input.log, served);
  }

  const bombs = bombSpendOf(checkpoint.flinglog, {
    resources: (session.attackerResources as JsonObject | undefined) ?? userSave.resources,
    catapultLevel: catapultLevelOf(userSave),
  });

  await noteLandedBattle(checkpoint, battle);
  return writeYardLanding(
    user,
    session,
    served,
    battle,
    { entries: [{ baseid: userSave.baseid, m: {} }], attackerchampion: battle?.attackerchampion, flinglog: checkpoint.flinglog, bombs },
    now
  );
};

/** Refuses a save that is not the result of this caller's attack on this yard. */
const requireYardBinding = async (ctx: Context, user: User, saveData: BaseSaveData, now: number): Promise<AttackSession> => {
  const session = await readEventYardSession(user.userid, String(saveData.baseid));
  const result = checkAttackBinding({
    session,
    callerid: user.userid,
    storedAttackId: session?.attackid ?? 0,
    submittedAttackId: saveData.attackid ? Number(saveData.attackid) : undefined,
    now,
  });
  if (result.ok) return session!;

  logger.warn("Event yard save refused for {username} (userid {userid}) on yard {baseid}: {reason}", {
    event: "attack-binding-refused",
    reason: result.reason,
    userid: user.userid,
    username: user.username,
    baseid: saveData.baseid,
    submittedAttackId: saveData.attackid ?? null,
    ip: ctx.ip,
  });
  throw attackNotBoundErr(result.reason);
};
