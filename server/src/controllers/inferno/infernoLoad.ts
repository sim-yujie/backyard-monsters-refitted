import { LockMode, type EntityManager } from "@mikro-orm/core";

import { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { BaseType } from "../../enums/Base.js";
import { Status } from "../../enums/StatusCodes.js";
import { noInfernoYardErr } from "../../errors/errors.js";
import { postgres } from "../../server.js";
import { isAttackActive } from "../../services/base/isAttackActive.js";
import { requireInfernoEnabled } from "../../services/inferno/infernoGate.js";
import { infernoConfig } from "../../config/InfernoConfig.js";
import { closeBeforeInfernoLoad } from "../../services/inferno/infernoPlayerFinalise.js";
import {
  infernoPurse,
  infernoStorageCap,
  syncInfernoCap,
  type InfernoPurse,
} from "../../services/inferno/infernoLoad.js";
import { infernoYardLevel, infernoYardPoints } from "../../services/inferno/infernoTribes.js";
import { catchUpYard } from "../../services/yard/catchUp.js";
import { withAccountFreeSpeedups } from "../../services/yard/freeSpeedups.js";
import { visibleCredits } from "../../services/user/shinyLock.js";
import { FilterFrontendKeys } from "../../utils/FrontendKey.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import type { KoaController } from "../../utils/KoaController.js";
import { readInfernoProgress } from "../../services/inferno/infernoProgress.js";
import { pitViewOf, underHallLevelOf } from "../../services/inferno/pit.js";
import { awaitOwnLanding } from "../../services/base/awaitOwnLanding.js";
import { countInfernoRaidSession } from "../../services/raids/infernoRaid.js";
import { settleRaidOnYardLoad, type YardLoadRaid } from "../../services/raids/raidFlow.js";
import { logger } from "../../utils/logger.js";
import type { RaidResult } from "../../services/raids/raidLanding.js";
import { readSchedule } from "../../services/raids/raidSchedule.js";
import { cancelRaidOnYardLoad, presenceLapsed } from "../../services/raids/raidStore.js";
import { finaliseRowlessAttacksOf } from "../../services/base/finaliseRowlessAttack.js";

/** What `POST /bm/inferno/load` answers: the yard, caught up, with the purse. */
export type InfernoLoadBody = Record<string, unknown> & {
  error: 0;
  id: number;
  baseid: string;
  currenttime: number;
  credits: number;
  resources: InfernoPurse;
  /**
   * The Inferno yard's own level and the points behind it (beta 10): what the
   * top bar shows in the Inferno. The main level (`playerlevel`) is not sent:
   * chat, the profile and the map keep that one.
   */
  infernolevel: number;
  infernopoints: number;
  /** Moloch's Inferno raid this load landed (beta 11, patch 7.5's rule), for the yard's result popup. */
  raidresult?: RaidResult;
  /** The last Inferno raid landed on this yard ("" for none), as the main yard's load answers its own. */
  lastraid: string;
};

/**
 * Locks the caller's own Inferno yard: the one their main save names
 * (`baseid_inferno`), of the Inferno type and theirs. `409 noInfernoYard`
 * when there is none: the route never makes one (the 13th Descent win does).
 */
const lockInfernoYard = async (em: EntityManager, main: Save, user: User): Promise<Save> => {
  const baseid = Number(main.baseid_inferno);
  if (!(baseid > 0)) throw noInfernoYardErr();
  const yard = await em.findOne(
    Save,
    { baseid: String(baseid) },
    { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true }
  );
  if (!yard || yard.type !== BaseType.INFERNO || yard.userid !== user.userid) throw noInfernoYardErr();
  return yard;
};

/**
 * Loads the caller's Inferno yard (`docs/design/inferno.md` §3.2, WP 1.14):
 * under its row lock, the harvesters catch up to `now` and the row is written
 * (skipped while the yard is being attacked: the attack owns the row then),
 * and the answer carries the purse, the main save's `iresources`, with the
 * Inferno cap. Own yard only: no base id is read from the request.
 */
export const loadInfernoYard = async (
  em: EntityManager,
  user: User,
  now: number,
  keepFight?: string
): Promise<InfernoLoadBody> => {
  await em.populate(user, ["save"]);
  const main = user.save;
  if (!main || !(Number(main.baseid_inferno) > 0)) throw noInfernoYardErr();

  const { yard, purse, mainStore } = await em.transactional(async (tx) => {
    // The main row first, as the yard actions lock them: the main yard's
    // Inferno caps are written into its `iresources` below.
    const lockedMain =
      (await tx.findOne(
        Save,
        { basesaveid: main.basesaveid },
        { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true }
      )) ?? main;
    const locked = await lockInfernoYard(tx, lockedMain, user);
    if (!isAttackActive(locked)) {
      // One more session towards Moloch's next Inferno raid (beta 11), on the
      // player's one more / same / less choice; lifts a raid's fight lock
      // this load left (`cancelRaidOnYardLoad` below), but not `keepFight`'s.
      countInfernoRaidSession(locked, readSchedule(lockedMain.aiattacks).attackPreference, now, keepFight);
      catchUpYard(locked, now);
      syncInfernoCap(lockedMain, locked);
      await tx.flush();
    }
    return { yard: locked, purse: lockedMain.iresources, mainStore: lockedMain.storedata };
  });

  const cap = infernoStorageCap(yard);
  return {
    ...FilterFrontendKeys(yard),
    // The account's free speed-ups, kept on the main yard, count here too.
    storedata: withAccountFreeSpeedups(yard.storedata, mainStore),
    error: 0,
    id: yard.basesaveid,
    baseid: String(yard.baseid),
    currenttime: now,
    // Shiny is the player's, shared with the main yard.
    credits: visibleCredits(user, Number(main.credits) || 0),
    resources: infernoPurse(purse, cap),
    infernolevel: infernoYardLevel(yard),
    infernopoints: infernoYardPoints(yard),
    lastraid: readSchedule(yard.aiattacks).lastRaidId ?? "",
    // The Inferno's next part (`INFERNO_NEXT`), for the page as the main load sends it.
    flags: { infernoNext: infernoConfig.next ? 1 : 0 },
    // The Cinder Pit (beta 12): sealed or open, and its floors; left out while
    // `INFERNO_NEXT` is off, so the page draws no pit.
    ...(infernoConfig.next
      ? { pit: pitViewOf(await readInfernoProgress(em, user.userid), underHallLevelOf(yard.buildingdata)) }
      : {}),
  };
};

export const infernoLoad: KoaController = async (ctx) => {
  requireInfernoEnabled();
  // An attack the player left, or one on their yard whose window closed, lands
  // before the yard is read (`infernoPlayerFinalise.ts`).
  // So does a Descent or Moloch tribe save of theirs still landing (one sent as
  // they left the attack screen), so the purse never shows it undone.
  await awaitOwnLanding(ctx.authUser.userid);
  await closeBeforeInfernoLoad(ctx.authUser.userid);
  // And a Descent or Moloch tribe attack they left (`finaliseRowlessAttack.ts`).
  await finaliseRowlessAttacksOf(ctx.authUser.userid, "inferno-load", false);
  // Moloch's Inferno raids (beta 11), as the main yard's load treats wild
  // raids (patch 7.5): a fight whose finish could already land is landed
  // before the yard is read; one left sooner, or any with the game closed,
  // is called off after (quitting is a cancel).
  // A raid step that fails never fails the load: the raid is left to its finish.
  const user = ctx.authUser as User;
  let gameWasClosed = false;
  let settled: YardLoadRaid = { landed: null };
  try {
    await postgres.em.populate(user, ["save"]);
    gameWasClosed = await presenceLapsed(user.userid);
    settled = await settleRaidOnYardLoad(postgres.em, user, gameWasClosed, getCurrentDateTime());
  } catch (err) {
    logger.warn(`Inferno load: the raid step failed for userid ${user.userid}: ${(err as Error).message}`);
  }
  const body = await loadInfernoYard(postgres.em, user, getCurrentDateTime(), settled.keep);
  await cancelRaidOnYardLoad(user.userid, gameWasClosed, settled.keep).catch((err: unknown) =>
    logger.warn(`Inferno load: the raid cancel failed for userid ${user.userid}: ${(err as Error).message}`)
  );
  ctx.status = Status.OK;
  ctx.body = { ...body, ...(settled.landed ? { raidresult: settled.landed } : {}) };
};
