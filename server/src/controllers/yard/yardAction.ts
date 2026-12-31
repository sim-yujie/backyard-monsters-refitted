import { LockMode, type EntityManager } from "@mikro-orm/core";
import type z from "zod";
import { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { lockManyYards, lockYards, yardIdOf, type LockedSecond } from "../../services/base/lockYards.js";
import { emitLevelChange } from "../../chat/levelChangeBus.js";
import { BaseType } from "../../enums/Base.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import { Status } from "../../enums/StatusCodes.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { YardTargetSchema } from "../../schemas/YardSchemas.js";
import { RESOURCE_KEYS, type ResourceKey } from "../../services/base/economy/resourceBudget.js";
import { bookOutpostPoints } from "../../services/maproom/v2/outpostEarned.js";
import { playerLevelOf, playerPointsOf } from "../../services/base/calculateBaseLevel.js";
import { isAttackActive } from "../../services/base/isAttackActive.js";
import { addEvents, builtEvents, recordAchievements, unseenAchievements } from "../../services/achievements/record.js";
import type { AchievementEvents } from "../../services/achievements/evaluate.js";
import { autobankYard, outpostIncomeOwed } from "../../services/maproom/v2/autobank.js";
import { allianceBonusesOfUser, type AllianceBonuses } from "../../services/alliance/allianceBonuses.js";
import { countAfterCommit } from "../../services/alliance/allianceProgress.js";
import { productionScheduleOfUser, settleProductionHistory, type FactorSchedule } from "../../services/alliance/productionHistory.js";
import { isShinyLocked } from "../../services/user/shinyLock.js";
import { coinNotes, coinStore } from "../../services/events/eventCoins.js";
import { catchUpYard, type CompletedJob } from "../../services/yard/catchUp.js";
import { catchUpDamage } from "../../services/yard/catchUpDamage.js";
import { creditResources } from "../../services/yard/credit.js";
import { withAccountFreeSpeedups } from "../../services/yard/freeSpeedups.js";
import { infernoYardLevel, infernoYardPoints } from "../../services/inferno/infernoTribes.js";
import { flingerClockOf, syncBaseValue, syncDerivedLevels, type FlingerClock } from "../../services/yard/derivedLevels.js";
import { joinMapRoom2 } from "../../services/yard/mapRoom.js";
import { moveMushroomsOffBuildings } from "../../services/yard/mushrooms.js";
import { outpostCarryover, outpostProblems } from "../../services/yard/outpostYard.js";
import { infernoView, poolView } from "../../services/yard/poolView.js";
import { requireInfernoEnabled } from "../../services/inferno/infernoGate.js";
import { syncInfernoCap } from "../../services/inferno/infernoLoad.js";
import {
  notInInfernoErr,
  notInOutpostErr,
  notMainYardErr,
  notYourYardErr,
  yardBadRequestErr,
  yardRefusedErr,
  yardRaidInProgressErr,
  yardUnderAttackErr,
} from "../../services/yard/yardErrors.js";
import { raidFighting } from "../../services/raids/raidLock.js";
import { yardState } from "../../services/yard/yardState.js";
import { onboardingSummary } from "../../services/onboarding/summary.js";
import { updateOnboarding } from "../../services/onboarding/state.js";
import { INFERNO_QUESTS, markDone } from "../../services/goals/goalRules.js";
import { townHallLevel, type ResourceAmounts } from "../../services/yardplanner/costs.js";
import { jobQuestEvents } from "../../services/quests/hooks.js";
import { addQuestEvents, claimableCount, readQuests, recordQuests, type QuestEvents } from "../../services/quests/state.js";
import { refreshQuestFacts } from "../../services/quests/facts.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import { pruneFiredTraps } from "../../services/yardplanner/firedTraps.js";

/**
 * The yard action wrapper every `POST /bm/yard/<action>` runs
 * through (`docs/design/yard-buildings.md` §2.1, decision D2).
 *
 * A route is a zod schema plus a `run` function. `run` gets the caller's main
 * yard already locked and caught up, decides, and returns what should change;
 * it never touches the database or the clock. The wrapper does the rest, the
 * same way for every route:
 *
 * 1. Parse the body with the route's schema: `400 badRequest` if it fails.
 *    (Done before the lock so a malformed request never holds the row; the
 *    design lists it third, but nothing it reads depends on the order.)
 * 2. Inside one transaction, re-read `user.save` with `SELECT … FOR UPDATE`
 *    (T4), so two requests for the same player run one after the other and
 *    the second sees what the first wrote. `409 notMainYard` unless it is the
 *    caller's own main yard, `409 underAttack` while `isAttackActive`, and
 *    `409 raidInProgress` while a wild monster raid is being fought on it
 *    (#226, `services/raids/raidLock.ts`).
 * 3. `catchUpYard(save, now)`: finish every job that ended, award its points,
 *    move `savetime` to `now` (§2.3); then, if that left a level 2 Map Room
 *    on a yard not yet on Map Room 2, join a world (`joinMapRoom2`, §5.7);
 *    then pay the player's outpost income into the main pool
 *    (`autobankYard`, outposts WP4). On an outpost the income is paid first,
 *    from the outpost as last saved, and its catch-up runs after: the payout
 *    replays that outpost's harvesters itself.
 * 4. `run({ save, user, body, now, completed })`.
 * 5. Check and apply its {@link YardOutcome}: Shiny (`409 shinyLocked`,
 *    `409 credits`), resources (`409 shortfall`), then the new slices, the
 *    debit, the credit clamped to the cap (T3), the points; re-derive
 *    `flinger`/`catapult` and, on the main yard, raise `basevalue` (#209);
 *    move any mushroom a building now stands on to free ground (#263: a
 *    mushroom never blocks a build or a decoration, it pops up elsewhere);
 *    evaluate the account's achievements on the main row
 *    (`recordAchievements`, issue #204): the Blocks and Heavy Traps the
 *    catch-up finished plus the outcome's `achievementEvents`, paying what
 *    unlocks when rewards are on; one flush; commit.
 * 6. Answer `{ error: 0, ...yardState, completed, report, playerlevel }`, the last
 *    the player's level from their main save (the yard HUD's, #192). The yard
 *    state's `onboarding` is the account's tutorial summary, read from the
 *    main row after the action (issue #227). `achievements` lists the
 *    account's paid unlocks not yet shown, when there are any (§9.3 of
 *    `docs/design/achievements.md`).
 *
 * Any `ClientSafeError` thrown along the way rolls the transaction back — the
 * catch-up included, so a refused action writes nothing — and answers in the
 * planner's flat shape, `{ error: message, reason, ...detail }` with the
 * error's real HTTP status (`controllers/yardplanner/layoutRoute.ts`). Other
 * errors go to the global interceptor as usual.
 *
 * This module never imports `server.ts`, so it runs under test with a stand-in
 * entity manager; `yardRoute.ts` binds it to Koa and `postgres.em`.
 *
 * ## Outposts (outposts WP3, issue #184)
 *
 * A body with a `baseid` naming one of the caller's own Map Room 2 outposts
 * acts on that outpost instead ({@link lockOwnYard}). Step 2 then locks the
 * main row first and the outpost row second, the order every route that
 * touches both keeps, so two requests for the same player (one on the main
 * yard, one on an outpost, or two on outposts) run one after the other and
 * cannot spend the one pool twice. `run` gets the outpost seen through the
 * main yard (`services/yard/poolView.ts`): its own buildings, the main yard's
 * pool, caps, Shiny and points, so every charge, credit and point lands on the
 * main row. The catch-up is the outpost's (`catchUpOutpost`), Map Room 2 is
 * never joined from one, and a route refuses unless its `outposts` says
 * `"allow"` (Flash's list: recycle, banking and the player-level buildings
 * are refused; cancelling a construction is allowed since 21 Dec 2026).
 *
 * ## The Inferno yard (`docs/design/inferno.md` §5, WP 1.15)
 *
 * A body whose `baseid` is the caller's own Inferno yard (the main save's
 * `baseid_inferno`) acts on that yard, while the new Inferno is switched on
 * (`403 infernoOff` otherwise). The main row is locked first, then the Inferno
 * row, as for an outpost. `run` gets the Inferno yard seen through the main
 * yard (`infernoView`, `services/yard/poolView.ts`): its own buildings, store
 * data and points, the main save's `iresources` as its purse, the Inferno cap,
 * and the player's Shiny. Its `type` stays `inferno`, so the rules price and
 * gate from the Inferno table. The catch-up is the Inferno's
 * (`catchUpInferno`), Map Room 2 is never joined and no outpost income is paid
 * from one, and nothing built there counts for an achievement. A
 * route refuses (`409 notInInferno`) unless its `inferno` says `"allow"`.
 *
 * FROZEN (2026-09-27): later work packages build routes against
 * `defineYardAction` / `YardAction` / `YardOutcome` here and `yardRoute` there.
 * WP3 added `YardAction.outposts` (optional) and {@link lockOwnYard}.
 * The tutorial's WP0 (issue #227, `docs/design/tutorial.md` §9.2) added
 * `onboarding` to {@link YardSlices}, `em` to {@link YardActionInput}, and the
 * `onboarding` summary to the answer. Achievements' WP2 (issue #204,
 * `docs/design/achievements.md` §7.2) added `achievements` to
 * {@link YardSlices}, `achievementEvents` to {@link YardOutcome}, and the
 * unseen unlocks to the answer; its WP4 added
 * {@link YardAction.reportAfterAchievements}. Events (2026-10-20) added
 * `grantShiny` to {@link YardOutcome}. The Inferno's WP 1.15 added
 * `YardAction.inferno` (optional) and `OwnYard.inferno`. Free speed-ups
 * outside the main yard (9 Dec 2026) added `mainStoredata` to
 * {@link YardOutcome}, and the main yard's free speed-up entries to an
 * outpost's or the Inferno's answered `storedata`. Outpost juice (desk
 * outpost-juice1, 15 Dec 2026) added `mainIresources` to {@link YardOutcome}.
 */

/** Save columns an action may replace wholesale. */
export type YardSlices = Partial<
  Pick<
    Save,
    | "buildingdata"
    | "buildinghealthdata"
    | "storedata"
    | "monsters"
    | "lockerdata"
    | "academy"
    | "champion"
    // Event prizes kept in the yard (crystals, `services/events/championCrystals.ts`).
    | "rewards"
    | "mushrooms"
    | "researchdata"
    | "firedtraps"
    | "protected"
    // Which Starter Kit an outpost last took (issue #334); see the column's
    // own comment on `Save`.
    | "starterkit"
    // An outpost's main points paid for counted steps (patch 8.1): a Starter
    // Kit lowers it (`earnedAfterKit`). Not a pool field, so the outpost's own.
    | "mainpointsearned"
    // The tutorial's record (`services/onboarding/state.ts`); always written
    // whole, through `updateOnboarding`. On an outpost it lands on the main row.
    | "onboarding"
    // The achievements' record (`services/achievements/state.ts`); always
    // written whole, through `updateAchievements`. On an outpost it lands on
    // the main row. The wrapper evaluates it again after the slices land.
    | "achievements"
    // The HCC's presets (beta 9, `hccPresets.ts`): on the main row from an outpost too.
    | "hccpresets"
    // The Siege Lab and Factory (Inferno WP 6.3, `services/yard/siege.ts`):
    // the weapons, and the Inferno purse they are paid from, which the plans
    // charge and fund themselves (the wrapper's pool is the surface one).
    | "siege"
    | "iresources"
    // The quests' record (`services/quests/state.ts`), main yard only; the
    // wrapper counts the request's progress on it after the slices land.
    | "dailyquests"
    // The Notice Board's record (`services/noticeBoard/state.ts`), main yard only.
    | "noticeboard"
  >
>;

/** What `run` is handed. */
export interface YardActionInput<Body> {
  /**
   * The caller's main yard, or the outpost the request names seen through it
   * (`poolView`): locked, caught up to `now`. Treat as read-only; return
   * changes as `slices`.
   */
  save: Save;
  user: User;
  /** The body, as the route's schema parsed it. */
  body: Body;
  /** Unix seconds; the moment the whole request happens at. */
  now: number;
  /** Jobs the catch-up finished in this request, before `run`. */
  completed: readonly CompletedJob[];
  /**
   * The request's transaction, for the rare route that must change another
   * table in the same commit as the yard (the tutorial's practice camp lives
   * in the player's `Maproom` row, `docs/design/tutorial.md` §5.5). Anything
   * persisted through it is flushed with the yard, and rolled back with it on
   * a refusal. Never use it to write the save itself: return `slices`.
   */
  em: EntityManager;
  /**
   * The caller's main yard row, locked: `save` itself on the main yard. A
   * route acting on an outpost reads the main yard's buildings from it (the
   * HCC's level 3 runs outposts from home, `hccRemote.ts`). Read-only.
   * Optional so tests may leave it out.
   */
  main?: Save;
  /**
   * The player's alliance strengths and weaknesses (`allianceBonuses.ts`),
   * all zeros outside an alliance. Optional so tests may leave it out.
   */
  bonuses?: AllianceBonuses;
}

/** What `run` returns. Every field but `report` is optional. */
export interface YardOutcome<Report> {
  /** Route-specific result, sent back as `report`. */
  report: Report;
  /** Columns to replace. */
  slices?: YardSlices;
  /**
   * The main row's `storedata`, replaced whole, for a route on an outpost or
   * the Inferno that spends something the account keeps on the main yard: a
   * free speed-up (`services/yard/freeSpeedups.ts`). On the main yard use
   * `slices.storedata`. Applied after every check, like the slices.
   */
  mainStoredata?: JsonObject;
  /**
   * The main row's Inferno purse (`iresources`), replaced whole, for a route
   * on an outpost that pays into it: an Inferno monster juiced there
   * (`controllers/yard/juice.ts`, desk outpost-juice1). Written in the same
   * transaction as the outpost's slices. On the main yard use
   * `slices.iresources`.
   */
  mainIresources?: JsonObject;
  /** Resources to take. The wrapper refuses `409 shortfall` if the yard holds less. */
  debit?: Partial<ResourceAmounts>;
  /** Resources to give, each clamped to the storage cap (T3); a pool already over the cap is not reduced. */
  credit?: Partial<ResourceAmounts>;
  /** Shiny to take. Refused `409 shinyLocked` for a locked account, `409 credits` if short. */
  shiny?: number;
  /**
   * Shiny to give: an event reward (`services/events/grant.ts`). Added after
   * any `shiny` is taken; never refused, a Shiny-locked account included
   * (the lock stops spending, not receiving).
   */
  grantShiny?: number;
  /**
   * Event coins to take (`services/events/eventCoins.ts`): the decorations
   * shop. Refused `409 coins` if short. The Shiny lock does not apply: coins
   * are earned, never bought.
   */
  coins?: CoinChange;
  /** Event coins to give: an event reward, or several (Claim All), each its own line in the coin log. Never refused. */
  grantCoins?: CoinChange | readonly CoinChange[];
  /** Empire points to add. */
  points?: number;
  /**
   * The part of {@link points} paid for building steps the empire board's
   * outpost formula counts (`boardPointsOf`: every building but a trap). On
   * an outpost the wrapper books it on the outpost's `mainpointsearned`, so
   * the board counts those levels once (patch 8.1, `outpostEarned.ts`). Left
   * out, nothing is booked: a resource pack, a trap.
   */
  boardPoints?: number;
  /**
   * Achievement event stats the action brought about (issue #204): a Block or
   * Heavy Trap it placed finished, a Starter Kit. The catch-up's finished
   * builds are counted by the wrapper; do not repeat them here.
   */
  achievementEvents?: AchievementEvents;
  /**
   * Quest progress the action brought about (`services/quests/hooks.ts`): an
   * upgrade started, a bank, a mushroom. The catch-up's finished hatches are
   * counted by the wrapper; do not repeat them here.
   */
  questEvents?: QuestEvents;
}

/**
 * What a route does when the request names an outpost: `"allow"`, or refuse
 * with this message (`409 notInOutpost`).
 */
export type OutpostPolicy = "allow" | { refuse: string };

/** One yard route: a body schema and the decision. */
export interface YardAction<Schema extends z.ZodType, Report> {
  schema: Schema;
  run: (
    input: YardActionInput<z.output<Schema>>
  ) => YardOutcome<Report> | Promise<YardOutcome<Report>>;
  /** Whether the route works on an outpost; refused with a plain message when absent. */
  outposts?: OutpostPolicy;
  /**
   * Whether the route works on the Inferno yard (WP 1.15); refused
   * `409 notInInferno` when absent, so a route is closed there until it is
   * checked against Flash's Inferno rules.
   */
  inferno?: "allow";
  /**
   * Builds the report again once the wrapper has evaluated the account's
   * achievements (issue #204), for a route that answers with that record, so
   * the answer holds this request's backfill and unlocks. `save` is the one
   * `run` saw, with the outcome applied; `report` is the one `run` returned,
   * which this replaces.
   */
  // Method syntax keeps `YardAction<..., Report>` assignable to `YardAction<..., unknown>`.
  reportAfterAchievements?(save: Save, report: Report): Report;
}

/** An event coin change and why, for the coin log. */
export interface CoinChange {
  amount: number;
  /** Short, e.g. `decor-55`, `calendar`. */
  reason: string;
}

/**
 * Takes and gives the outcome's event coins, in the action's transaction
 * (after {@link applyOutcome}, so a yard refusal comes first; a coin refusal
 * rolls everything back). The coin row is locked after the main yard's, as
 * everywhere (`eventCoins.ts`).
 */
export const applyCoins = async (tx: EntityManager, user: User, outcome: YardOutcome<unknown>): Promise<void> => {
  const spend = amount(outcome.coins?.amount);
  if (spend > 0) {
    const left = await coinStore().spend(tx, user.userid, spend, outcome.coins!.reason);
    if (left === null) {
      const have = await coinStore().balance(tx, user.userid);
      throw yardRefusedErr("coins", "You do not have enough Glimmers for that.", {
        coins: { have, need: spend },
      });
    }
  }
  for (const change of [outcome.grantCoins ?? []].flat()) {
    const give = amount(change.amount);
    if (give > 0) await coinStore().grant(tx, user.userid, give, change.reason);
  }
};

/** Identity helper so `run`'s `body` is typed from `schema`. */
export const defineYardAction = <Schema extends z.ZodType, Report>(
  action: YardAction<Schema, Report>
): YardAction<Schema, Report> => action;

/** A non-negative whole amount, 0 for anything else. */
const amount = (raw: number | undefined): number =>
  Number.isFinite(raw) && raw! > 0 ? Math.floor(raw!) : 0;

/** All four resources, each through {@link amount}. */
const amountsOf = (raw: Partial<ResourceAmounts> | undefined): ResourceAmounts => ({
  r1: amount(raw?.r1),
  r2: amount(raw?.r2),
  r3: amount(raw?.r3),
  r4: amount(raw?.r4),
});

/**
 * Checks and applies an outcome to the locked save. Every check runs before
 * anything is written, so a refusal leaves the save as `run` saw it.
 */
export const applyOutcome = (save: Save, user: User, outcome: YardOutcome<unknown>): void => {
  const shiny = amount(outcome.shiny);
  if (shiny > 0) {
    if (isShinyLocked(user)) {
      throw yardRefusedErr("shinyLocked", "Shiny spending is switched off for this account.");
    }
    if (save.credits < shiny) {
      throw yardRefusedErr("credits", "You do not have enough Shiny for that.", {
        credits: { have: save.credits, need: shiny },
      });
    }
  }

  const held = (key: ResourceKey): number => {
    const value = Number(save.resources?.[key]);
    return Number.isFinite(value) ? value : 0;
  };

  const debit = amountsOf(outcome.debit);
  const credit = amountsOf(outcome.credit);
  const short = amountsOf({
    r1: debit.r1 - held("r1"),
    r2: debit.r2 - held("r2"),
    r3: debit.r3 - held("r3"),
    r4: debit.r4 - held("r4"),
  });
  if (RESOURCE_KEYS.some((key) => short[key] > 0)) {
    throw yardRefusedErr("shortfall", "You do not have enough resources for that.", {
      shortfall: short,
    });
  }

  if (outcome.slices) Object.assign(save, outcome.slices);
  // A trap built by hand on a fired trap's spot (or anything else put there)
  // answers that entry: the re-arm list must not keep offering it.
  if (outcome.slices?.buildingdata) pruneFiredTraps(save);

  if (RESOURCE_KEYS.some((key) => debit[key] > 0)) {
    const resources = { ...(save.resources ?? {}) };
    for (const key of RESOURCE_KEYS) resources[key] = held(key) - debit[key];
    save.resources = resources;
  }
  // Credited after the slices land (a silo the action changed moves the cap)
  // and after the debit, through the one clamp every credit takes (T3).
  creditResources(save, credit);

  if (shiny > 0) save.credits -= shiny;
  const granted = amount(outcome.grantShiny);
  if (granted > 0) save.credits += granted;

  const points = amount(outcome.points);
  if (points > 0) save.points = String(Number(save.points ?? "0") + points);
  // A no-op off an outpost; never more than the points actually added.
  bookOutpostPoints(save, Math.min(points, amount(outcome.boardPoints)));

  syncDerivedLevels(save);
  // A no-op on an outpost: the view keeps the outpost's `type`.
  syncBaseValue(save);
};

/**
 * Re-reads the caller's main yard under a row lock and checks it may be acted
 * on. The transaction's fork shares the request's identity map, so `refresh`
 * is what makes the read come from the locked row rather than from whatever
 * this request already held.
 *
 * @param outpostId - An outpost to lock with it, in the one order (`lockYards.ts`).
 */
const lockMainYard = async (em: EntityManager, user: User, outpostId: number | null = null): Promise<Save> => {
  const basesaveid = user.save?.basesaveid;
  if (basesaveid == null) throw notMainYardErr();

  const save = (await lockYards(em, [basesaveid, outpostId])).get(basesaveid);

  if (!save || save.type !== BaseType.MAIN || save.userid !== user.userid) throw notMainYardErr();
  if (isAttackActive(save)) throw yardUnderAttackErr();
  if (raidFighting(save, getCurrentDateTime())) throw yardRaidInProgressErr();

  return save;
};

/** `SELECT … FOR UPDATE` on one save row, refreshed into the identity map. */
const lockRow = (em: EntityManager, basesaveid: number) =>
  em.findOne(Save, { basesaveid }, { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true });

/** The yard a request acts on, locked. */
export interface OwnYard {
  /** What the rules get: the main yard, or the outpost seen through it (`poolView`). */
  save: Save;
  /** The main yard row, which holds the pool. */
  main: Save;
  /** The outpost row, or null when the request acts on the main yard. */
  outpost: Save | null;
  /** The Inferno yard row, or null unless the request acts on it. */
  inferno: Save | null;
}

/**
 * Locks the yard a request acts on: the caller's main yard, or, when `baseid`
 * names another yard, the main yard and that outpost together, in the one
 * order yards are locked in (`lockYards.ts`). The outpost must be one of the caller's own Map Room 2 outposts: listed in the main yard's
 * `outposts`, owned by the caller, in the main yard's world and not a Map
 * Room 3 structure (`403 notYourYard` otherwise). `409 underAttack` while
 * either row is being attacked: an attack on an outpost loots the main pool
 * too.
 *
 * A `baseid` that is the main yard's `baseid_inferno` locks the caller's
 * Inferno yard instead ({@link lockInfernoRow}).
 *
 * @param em - The transaction's entity manager.
 * @param user - The caller.
 * @param baseid - `baseid` from the request; absent for the main yard.
 */
export const lockOwnYard = async (
  em: EntityManager,
  user: User,
  baseid?: string
): Promise<OwnYard> => {
  // Only the caller's own row is waited for, never one they merely name.
  const outpostId =
    baseid === undefined || baseid === String(user.save?.baseid)
      ? null
      : await yardIdOf(em, { baseid, saveuserid: user.userid, type: BaseType.OUTPOST });
  const main = await lockMainYard(em, user, outpostId);
  if (baseid === undefined || baseid === String(main.baseid)) {
    return { save: main, main, outpost: null, inferno: null };
  }
  if (Number(main.baseid_inferno) > 0 && baseid === String(main.baseid_inferno)) {
    const inferno = await lockInfernoRow(em, user, baseid);
    return { save: infernoView(inferno, main), main, outpost: null, inferno };
  }

  const listed = (main.outposts ?? []).some(([, , id]) => String(id) === baseid);
  if (!listed) throw notYourYardErr();

  const outpost = outpostId === null ? null : await em.findOne(Save, { basesaveid: outpostId });
  if (
    !outpost ||
    outpost.type !== BaseType.OUTPOST ||
    outpost.mapversion === MapRoomVersion.V3 ||
    outpost.userid !== user.userid ||
    outpost.saveuserid !== user.userid ||
    !outpost.worldid ||
    outpost.worldid !== main.worldid
  ) {
    throw notYourYardErr();
  }
  if (isAttackActive(outpost)) throw yardUnderAttackErr();

  return { save: poolView(outpost, main), main, outpost, inferno: null };
};

/**
 * Locks the caller's Inferno yard, the one their main save names: `403
 * infernoOff` while the new Inferno is switched off, `403 notYourYard` unless
 * the row is an Inferno yard and theirs, `409 underAttack` while it is being
 * attacked.
 */
export const lockInfernoRow = async (em: EntityManager, user: User, baseid: string): Promise<Save> => {
  requireInfernoEnabled();
  const inferno = await em.findOne(
    Save,
    { baseid },
    { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true }
  );
  if (!inferno || inferno.type !== BaseType.INFERNO || inferno.userid !== user.userid) {
    throw notYourYardErr();
  }
  if (isAttackActive(inferno)) throw yardUnderAttackErr();
  return inferno;
};

/** Outposts whose old-data problems this process has logged already. */
const checkedOutposts = new Set<number>();

/**
 * Logs, once per outpost per process, where an outpost row breaks the outpost
 * props (`outpostProblems`): Flash-era owner saves wrote whatever the client
 * sent. Nothing is changed.
 */
const logOutpostProblems = (outpost: Save): void => {
  if (checkedOutposts.has(outpost.basesaveid)) return;
  checkedOutposts.add(outpost.basesaveid);

  const problems = outpostProblems(outpost.buildingdata);
  if (problems.length > 0) {
    logger.warn("Outpost {basesaveid} does not match the outpost props: {problems}", {
      basesaveid: outpost.basesaveid,
      problems: JSON.stringify(problems),
    });
  }

  // Main-yard data a copied row carries (#191): the catch-up drops the
  // mushrooms and keeps the expansion (`outpostCarryover`).
  const carried = outpostCarryover(outpost);
  if (carried.mushrooms > 0 || carried.expansion > 0) {
    logger.warn(
      "Outpost {basesaveid} carries main-yard data: {mushrooms} mushrooms (dropped), expansion {expansion} (kept)",
      { basesaveid: outpost.basesaveid, ...carried }
    );
  }
};

/**
 * Catches a main yard up under the row lock and writes it: the owner's
 * build-mode `/base/load` (§2.3 "Where it runs"). The same locked read and the
 * same `catchUpYard` an action does, in one flush, so a plain load cannot
 * overwrite an action that committed after the load first read the row.
 * The account's achievements are evaluated in the same flush, with the
 * Blocks and Heavy Traps the catch-up finished (issue #204).
 * Skipped while the yard is under attack (the attack save owns the row then).
 *
 * @param em - The request's entity manager.
 * @param save - The main yard the load is about to answer with.
 * @param alsoUnderLock - More to write on the locked row in the same flush,
 *   under attack too: the load's raid session count (`countRaidSession`,
 *   passed in because this module reads no Redis and so cannot import it).
 *   It may be async, and gets the transaction: the Krallen Hunt's penalty
 *   writes its progress row in it (`services/events/krallenPenalty.ts`).
 * @param tell - Tells what finished in the same transaction, for a caller whose own answer does not.
 * @returns The caught-up save to answer with (the same entity in practice,
 *   since the transaction shares the request's identity map) and what the
 *   catch-up finished, which the load sends as `completed` so the client can
 *   say what finished while the player was away (issue #135); `[]` when it
 *   was skipped.
 */
export const catchUpLockedYard = async (
  em: EntityManager,
  save: Save,
  alsoUnderLock?: (locked: Save, now: number, tx: EntityManager) => void | Promise<void>,
  tell?: (tx: EntityManager, completed: readonly CompletedJob[]) => Promise<void>
): Promise<{ save: Save; completed: CompletedJob[] }> =>
  countAfterCommit(() => em.transactional(async (tx) => {
    const locked = await lockRow(tx, save.basesaveid);
    if (!locked) return { save, completed: [] };
    const now = getCurrentDateTime();
    if (alsoUnderLock) await alsoUnderLock(locked, now, tx);
    if (isAttackActive(locked)) {
      if (alsoUnderLock) await tx.flush();
      return { save: locked, completed: [] };
    }

    const completed = await catchUpLockedRow(tx, locked, now);
    await recordAchievements(tx, locked, now, builtEvents(completed));
    await tx.flush();
    await tell?.(tx, completed);
    return { save: locked, completed };
  }));

/**
 * Drops the alliance factor steps (`productionHistory.ts`) both the main
 * yard's catch-up and its outpost income have now passed: up to `now`, or up
 * to the last outpost income tick for a Map Room 2 yard, whose income may stop
 * short of `now`.
 */
const settleFactorSteps = async (tx: EntityManager, main: Save, schedule: FactorSchedule, now: number) => {
  const paid = Number((main.buildingresources as { t?: unknown } | null | undefined)?.t);
  const autobanks = Number(main.mapversion) === MapRoomVersion.V2 && Number.isFinite(paid) && paid > 0;
  await settleProductionHistory(tx, main.saveuserid, schedule, autobanks ? Math.min(now, paid) : now);
};

/**
 * The main yard's catch-up on a row the caller has locked, not yet flushed:
 * `catchUpYard`, then Map Room 2 if it now qualifies, then the outpost income.
 * {@link catchUpLockedYard}'s, and a wild monster raid's at its start and its
 * finish (#226, `services/raids/raidFlow.ts`).
 *
 * @returns What the catch-up finished.
 */
export const catchUpLockedRow = async (tx: EntityManager, locked: Save, now: number): Promise<CompletedJob[]> => {
  const onMain = locked.type === BaseType.MAIN;
  const factor = onMain ? await productionScheduleOfUser(tx, locked.saveuserid) : 1;
  const completed = catchUpYard(locked, now, factor);
  await joinMapRoom2(tx, locked);
  await autobankYard(tx, locked, now, completed);
  if (onMain) await settleFactorSteps(tx, locked, factor as FactorSchedule, now);
  // Hatches that finished while the player was away count for
  // quests, on every path that catches the main row up (a load, a raid, a
  // friend's help or gift). The first of a day reads what only the database
  // knows first, so the day's pick offers only quests doable today (`facts.ts`).
  if (locked.type === BaseType.MAIN) {
    await refreshQuestFacts(tx, locked, now);
    recordQuests(locked, now, jobQuestEvents(completed));
  }
  return completed;
};

/**
 * Catches an owner's outpost up under the row locks and writes it: the
 * build-mode `/base/load` of an own outpost, as {@link catchUpLockedYard} is
 * for the main yard. The main row is locked first (the order of
 * {@link lockOwnYard}), because the catch-up credits it: points, the HCC's
 * goo refund, the player's outpost income (`autobankYard`), and the
 * achievements it finishes Blocks or Heavy Traps towards (issue #204). An
 * empty outpost gets its core here. Skipped, and the row
 * answered as it is, when {@link lockOwnYard} refuses (an attack is running,
 * or the row is not one of the caller's listed outposts).
 *
 * @returns The outpost row and what the catch-up finished.
 */
export const catchUpLockedOutpost = async (
  em: EntityManager,
  user: User,
  outpost: Save
): Promise<{ save: Save; completed: CompletedJob[] }> =>
  countAfterCommit(() => em.transactional(async (tx) => {
    let yard: OwnYard;
    try {
      yard = await lockOwnYard(tx, user, String(outpost.baseid));
    } catch (err) {
      if (err instanceof ClientSafeError) return { save: outpost, completed: [] };
      throw err;
    }
    if (!yard.outpost) return { save: yard.main, completed: [] };

    logOutpostProblems(yard.outpost);
    // The catch-up re-derives the outpost's own Flinger level (its reach) too.
    const now = getCurrentDateTime();
    // The income first, from the outpost as last saved: the payout replays its
    // timers itself, so a harvester finished while away pays from its finish.
    await autobankYard(tx, yard.main, now, [], yard.outpost);
    const completed = catchUpYard(yard.save, now);
    await recordAchievements(tx, yard.main, now, builtEvents(completed), yard.outpost);
    await refreshQuestFacts(tx, yard.main, now);
    recordQuests(yard.main, now, jobQuestEvents(completed));
    await tx.flush();
    return { save: yard.outpost, completed };
  }));

/**
 * Brings an outpost up to now on rows the caller has locked, whoever is
 * asking: what finished is paid to `main`, its owner's main yard. Not flushed.
 * For an outpost about to be attacked (`settleAndClaim.ts`), taken over
 * (`takeoverCell.ts`) or given away (`migrateToFriend.ts`). The owner's main
 * yard may be under attack itself: their outpost income is then left for
 * later, as `autobankOwner` leaves it.
 *
 * @returns What finished.
 */
export const settleLockedOutpost = async (
  tx: EntityManager,
  main: Save,
  outpost: Save,
  now: LockedSecond
): Promise<CompletedJob[]> => {
  // The income first, from the outpost as last saved, as in `catchUpLockedOutpost`.
  if (!isAttackActive(main) && outpostIncomeOwed(main, now)) await autobankYard(tx, main, now, [], outpost);
  const completed = catchUpYard(poolView(outpost, main), now);
  await recordAchievements(tx, main, now, builtEvents(completed), outpost);
  await refreshQuestFacts(tx, main, now);
  recordQuests(main, now, jobQuestEvents(completed));
  return completed;
};

/** An outpost settled with others of its owner's. */
export interface SettledOutpost {
  baseid: string;
  completed: CompletedJob[];
  /** Its Flinger level moved, which the map's sight has to hear of. */
  flingerMoved: boolean;
}

/**
 * {@link settleLockedOutpost} for many of a player's outposts at once: the
 * income and the player's records are worked out once, the yards read a few
 * at a time, since a player can own 1,000. The rows are locked, the main yard
 * not under attack. An outpost under attack is left alone. Flushed.
 *
 * No outpost stays with the entity manager, which compares every row it holds
 * at every query: with 1,000 of them a move took over a minute.
 *
 * @param leaving - The outposts are about to be deleted: paid for, not written.
 */
export const settleOutposts = async (
  tx: EntityManager,
  main: Save,
  ids: readonly number[],
  now: LockedSecond,
  { leaving }: { leaving: boolean }
): Promise<SettledOutpost[]> => {
  const settled: SettledOutpost[] = [];
  if (ids.length === 0) return settled;
  if (outpostIncomeOwed(main, now)) await autobankYard(tx, main, now, []);
  // The first count of the player's achievements, if it was never made, from the yards as stored; what ends now is added below.
  await recordAchievements(tx, main, now);
  for (let i = 0; i < ids.length; i += SETTLED_AT_ONCE) {
    const outposts = await tx.find(
      Save,
      { basesaveid: { $in: ids.slice(i, i + SETTLED_AT_ONCE) }, saveuserid: main.saveuserid, type: BaseType.OUTPOST },
      leaving ? { disableIdentityMap: true } : { refresh: true }
    );
    for (const outpost of outposts) {
      if (isAttackActive(outpost)) continue;
      const flinger = outpost.flinger;
      const completed = catchUpYard(poolView(outpost, main), now);
      settled.push({ baseid: String(outpost.baseid), completed, flingerMoved: outpost.flinger !== flinger });
    }
    if (leaving) continue;
    await tx.flush();
    for (const outpost of outposts) tx.getUnitOfWork().unsetIdentity(outpost);
  }
  const all = settled.flatMap(({ completed }) => completed);
  await recordAchievements(tx, main, now, builtEvents(all));
  await refreshQuestFacts(tx, main, now);
  recordQuests(main, now, jobQuestEvents(all));
  await tx.flush();
  return settled;
};

/** How many outposts {@link settleOutposts} reads at once. */
const SETTLED_AT_ONCE = 50;

/**
 * Finishes what has ended on the player's outposts, unopened, as they open
 * their main yard (`YARD_CLOCK_AWAY`): paid as opening each would, for one
 * notice about them all, which the caller writes in this same transaction. An
 * outpost under attack, no longer theirs, or a main yard under attack is left
 * for later.
 *
 * @param due - From `dueOutposts`: only which to look at. What has ended is asked again under the locks.
 */
export const settleDueOutposts = async (tx: EntityManager, user: User, due: readonly number[]): Promise<SettledOutpost[]> => {
  const mainId = user.save!.basesaveid;
  const now = await lockManyYards(tx, [mainId, ...due]);
  const main = await tx.findOne(Save, { basesaveid: mainId }, { refresh: true });
  if (!main || isAttackActive(main)) return [];
  return settleOutposts(tx, main, due, now, { leaving: false });
};

/**
 * Marks the Inferno quests met now done on the Inferno yard's view, writing
 * the account's `onboarding` (on the main row) only when one changed.
 */
const markInfernoQuestsDone = (save: Save, now: number): void => {
  let changed = false;
  const onboarding = updateOnboarding(save, (record) => {
    changed = markDone(save, record, now, INFERNO_QUESTS);
  });
  if (changed) save.onboarding = onboarding;
};

/** What {@link runYardAction} answers: the HTTP status and the body. */
export interface YardAnswer {
  status: number;
  body: Record<string, unknown>;
  /**
   * The outpost or the Inferno yard the action ran on (its `baseid`), null
   * for the main yard; set on a success only, for the notification list
   * (`yardRoute`, issue #257), so an alert names the yard its jobs finished
   * in (the Inferno's since the Notice Board came there, 15 Dec 2026).
   */
  outpost?: string | null;
  /**
   * The acted-on save's Flinger level and countdown finish
   * (`flingerClockOf`) just before the catch-up and the action ran, and once
   * they and the transaction committed; set on a success only. `yardRoute`
   * compares them to invalidate the Map Room 2 fog of war sight cache
   * (issue #329, #330 WP1; a finish moved without a level change, map-lag
   * fix) — kept out of this module so it stays drivable without a server
   * (the file comment).
   */
  flingerBefore?: FlingerClock;
  flingerAfter?: FlingerClock;
  /** The `baseid` of the yard those two clocks are of (the alliance sight reads only that Flinger again). */
  flingerYard?: string;
}

/**
 * Runs one yard action end to end (the steps in the file comment) and returns
 * the answer rather than writing it to a Koa context, so it can be driven
 * without a server. `yardRoute` is the Koa binding.
 *
 * @param em - The request's entity manager.
 * @param user - The authenticated caller (`ctx.authUser`).
 * @param action - The route.
 * @param rawBody - The request body, before parsing.
 * @throws Anything that is not a `ClientSafeError`, for the global interceptor.
 */
export const runYardAction = async <Schema extends z.ZodType, Report>(
  em: EntityManager,
  user: User,
  action: YardAction<Schema, Report>,
  rawBody: unknown
): Promise<YardAnswer> => {
  try {
    const parsed = action.schema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      throw yardBadRequestErr("That request could not be read.", {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      });
    }
    const target = YardTargetSchema.safeParse(rawBody ?? {});
    if (!target.success) throw yardBadRequestErr("That yard could not be read.", { field: "baseid" });

    // Read under the lock, before the catch-up or the action itself might
    // move it; compared against the post-action value once the transaction
    // commits, to invalidate the Map Room 2 fog of war sight cache only when
    // it actually changed (issue #329, #330 WP1).
    let flingerBefore: FlingerClock | undefined;

    // Goal progress the action noted counts only once this commits.
    const answer = await countAfterCommit(() => em.transactional(async (tx) => {
      const yard = await lockOwnYard(tx, user, target.data.baseid);
      if (yard.outpost && action.outposts !== "allow") {
        throw notInOutpostErr(action.outposts?.refuse);
      }
      if (yard.inferno && action.inferno !== "allow") throw notInInfernoErr();
      const onMain = !yard.outpost && !yard.inferno;

      const save = yard.save;
      const now = getCurrentDateTime();
      flingerBefore = flingerClockOf(save, now);
      // Outpost income up to now lands before the action decides (outposts
      // WP4): it can pay for it, and a rate the action changes (a harvester
      // upgrade on an outpost) only counts from here on. Never from the
      // Inferno, whose purse no outpost fills. On an outpost it is paid before
      // the outpost's own catch-up, from the row as last saved: the payout
      // replays its timers itself, so a harvester finished while away pays
      // from its finish, not from now. On the main yard it is paid after the
      // catch-up, which tells it when a Production Overdrive ran out.
      if (yard.outpost) await autobankYard(tx, yard.main, now, [], yard.outpost);
      const bonuses = await allianceBonusesOfUser(tx, user.userid);
      const schedule = onMain ? await productionScheduleOfUser(tx, user.userid) : 1;
      const completed = catchUpYard(save, now, schedule);
      if (onMain) await joinMapRoom2(tx, save, user);
      if (onMain) await autobankYard(tx, yard.main, now, completed);
      if (onMain) await settleFactorSteps(tx, yard.main, schedule as FactorSchedule, now);
      // Before the action, which may pick the day's quests (`quests/state`),
      // and before they are counted below (`services/quests/facts.ts`).
      if (!yard.inferno) await refreshQuestFacts(tx, yard.main, now);

      const outcome = await action.run({ save, user, body: parsed.data, now, completed, em: tx, bonuses, main: yard.main });
      applyOutcome(save, user, outcome);
      if (outcome.mainStoredata) yard.main.storedata = outcome.mainStoredata;
      if (outcome.mainIresources) yard.main.iresources = outcome.mainIresources;
      await applyCoins(tx, user, outcome);
      // A Resource Pod built, finished or recycled moves the main yard's
      // Inferno caps (`syncInfernoCap`).
      if (yard.inferno) syncInfernoCap(yard.main, yard.inferno);
      moveMushroomsOffBuildings(save);
      // An instant or paid repair shows on the map now, not at the next catch-up (#182 B).
      catchUpDamage(save);
      save.savetime = now;
      // The Inferno quests met by now are marked done, as Flash's
      // `QUESTS.Check` did on every tick there (`docs/design/inferno.md`
      // WP 4.1): the badge counts them and achievement 21 reads them.
      if (yard.inferno) markInfernoQuestsDone(save, now);
      // The account's, so on the main row from an outpost too (issue #204).
      // Nothing built in the Inferno counts towards the surface's stats (the
      // Blocks and Heavy Traps are the surface's; Flash's Inferno builds were
      // not checked against them, `docs/design/inferno.md` §5); the Under
      // Hall's level is achievement 20's (`BUILDING14.Constructed`).
      // Quests: the account's, on the main row; nothing in the Inferno counts.
      // Before the achievements so `reportAfterAchievements` sees them.
      if (!yard.inferno) recordQuests(yard.main, now, addQuestEvents(jobQuestEvents(completed), outcome.questEvents));
      const events: AchievementEvents = yard.inferno
        ? { underhall: townHallLevel(save.buildingdata, "inferno") }
        : addEvents(builtEvents(completed), outcome.achievementEvents);
      // Big Spender (beta 13): the running total, read only when this action spent some.
      if (amount(outcome.coins?.amount) > 0) events.coinsspent = await coinStore().spent(tx, user.userid);
      await recordAchievements(tx, yard.main, now, events, yard.outpost);
      const report = action.reportAfterAchievements
        ? action.reportAfterAchievements(save, outcome.report)
        : outcome.report;

      await tx.flush();
      return {
        save,
        now,
        flingerAfter: flingerClockOf(save, now),
        flingerYard: save.baseid,
        completed,
        report,
        playerlevel: playerLevelOf(yard.main),
        playerpoints: playerPointsOf(yard.main),
        // The Inferno yard's own level (beta 10), for the top bar there; the
        // main level above stays the account's (chat, profile, map).
        inferno: yard.inferno
          ? { level: infernoYardLevel(yard.inferno), points: infernoYardPoints(yard.inferno) }
          : null,
        // The HCC's presets (beta 9): the player's, from the main row.
        hccpresets: yard.main.hccpresets ?? null,
        // The account's, so from the main row on an outpost's answer too. On
        // the Inferno the badge counts the Inferno quests (`goalBookOf`).
        onboarding: onboardingSummary(yard.inferno ? save : yard.main),
        achievements: unseenAchievements(yard.main),
        questsClaimable: yard.main.dailyquests ? claimableCount(readQuests(yard.main.dailyquests), now) : null,
        // The yard the catch-up ran in, for its alerts: an outpost's or the Inferno's.
        outpost: yard.outpost
          ? String(yard.outpost.baseid)
          : yard.inferno
            ? String(yard.inferno.baseid)
            : null,
        // The main row's store, for the account's free speed-ups shown on an
        // outpost or in the Inferno (`withAccountFreeSpeedups`); null on the main yard.
        mainStore: onMain ? null : (yard.main.storedata ?? {}),
        // Event coins changed in this request (a buy, a claim, a weekend's coins).
        coins: coinNotes(tx),
      };
    }));

    // After the commit, so a rolled-back action never announces a level it
    // did not save. The account's level, so this fires from an outpost
    // action too (issue #232); a no-op (in chat) if it is not the level last
    // broadcast, or if chat is not even loaded, per `levelChangeBus.ts`.
    emitLevelChange(user.userid, user.username, answer.playerlevel);

    const state = yardState(answer.save, answer.now, isShinyLocked(user), answer.onboarding);
    if (answer.mainStore) state.storedata = withAccountFreeSpeedups(state.storedata, answer.mainStore);
    return {
      status: Status.OK,
      body: {
        error: 0,
        ...state,
        completed: answer.completed,
        report: answer.report,
        playerlevel: answer.playerlevel,
        playerpoints: answer.playerpoints,
        ...(answer.inferno && { infernolevel: answer.inferno.level, infernopoints: answer.inferno.points }),
        // Once the player has saved one (the column starts NULL).
        ...(answer.hccpresets != null && { hccpresets: answer.hccpresets }),
        ...(answer.achievements.length > 0 && { achievements: answer.achievements }),
        // The quest window's red number (`services/quests/state.ts`).
        ...(answer.questsClaimable !== null && { questsClaimable: answer.questsClaimable }),
        // The purse after this request's coin changes, and what was paid (`eventCoins.ts`).
        ...(answer.coins && { eventcoins: answer.coins.balance }),
        ...(answer.coins && answer.coins.gained.length > 0 && { coinsGained: answer.coins.gained }),
      },
      outpost: answer.outpost,
      flingerBefore,
      flingerAfter: answer.flingerAfter,
      flingerYard: answer.flingerYard,
    };
  } catch (err) {
    if (!(err instanceof ClientSafeError)) throw err;
    return { status: err.status, body: { error: err.message, ...err.data } };
  }
};
