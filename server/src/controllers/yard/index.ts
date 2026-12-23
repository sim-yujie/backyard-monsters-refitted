import type { Middleware } from "koa";
import { wallLineLimiter } from "../../middleware/rateLimiters.js";
import type { KoaController } from "../../utils/KoaController.js";
import {
  yardAcademyCancelAction,
  yardAcademyFinishAction,
  yardAcademyInstantAction,
  yardAcademyTrainAction,
} from "./academy.js";
import { yardBankAction } from "./bank.js";
import { yardBuildAction, yardCancelBuildAction, yardInstantBuildAction } from "./build.js";
import { yardBuildWallsAction } from "./buildWalls.js";
import { yardBunkerFillAction, yardBunkerRemoveAction } from "./bunker.js";
import { yardCancelFortifyAction, yardFortifyAction } from "./fortify.js";
import { yardChampionFreezeAction, yardChampionThawAction } from "./chamber.js";
import {
  yardChampionCancelEggAction,
  yardChampionCrystalAction,
  yardChampionEvolveAction,
  yardChampionFeedAction,
  yardChampionHealAction,
  yardChampionJuiceAction,
  yardChampionRaiseAction,
  yardChampionRenameAction,
  yardChampionStanceAction,
  yardChampionForgetAction,
} from "./champion.js";
import {
  yardHatcheryAddAction,
  yardHccOutpostsAction,
  yardHccPresetSaveAction,
  yardHccPresetSendAction,
  yardHatcheryClearAction,
  yardHatcheryFinishAction,
  yardHatcheryRemoveAction,
} from "./hatchery.js";
import { yardInstantUpgradeAction } from "./instantUpgrade.js";
import { yardJuiceAction } from "./juice.js";
import {
  yardLabCancelAction,
  yardLabFinishAction,
  yardLabInstantAction,
  yardLabStartAction,
} from "./lab.js";
import {
  yardLockerCancelAction,
  yardLockerFinishAction,
  yardLockerInstantAction,
  yardLockerStartAction,
} from "./locker.js";
import { yardMushroomPickAction } from "./mushrooms.js";
import { yardRecycleAction } from "./recycle.js";
import { yardArmTrapsAction } from "./armTraps.js";
import { yardMoveAction } from "./move.js";
import { yardRepairAction, yardRepairInstantAction } from "./repair.js";
import { yardShopBuyAction } from "./shopBuy.js";
import {
  yardSiegeFactoryCancelAction,
  yardSiegeFactoryFinishAction,
  yardSiegeFactoryInstantAction,
  yardSiegeFactoryStartAction,
  yardSiegeLabCancelAction,
  yardSiegeLabFinishAction,
  yardSiegeLabInstantAction,
  yardSiegeLabStartAction,
} from "./siege.js";
import { yardStarterKitAction } from "./starterKit.js";
import { yardSpeedupAction } from "./speedup.js";
import { yardStateAction } from "./state.js";
import { yardBuyDecorationAction, yardPlaceDecorationAction } from "./decor.js";
import { yardRoute } from "./yardRoute.js";
import { yardCancelUpgradeAction, yardUpgradeAction } from "./upgrade.js";
import { goalsRoutes } from "./goals.js";
import { guideRoutes } from "./guide.js";
import { tipsRoutes } from "./tips.js";
import { achievementsRoutes } from "./achievements.js";
import { eventsRoutes } from "./events.js";
import { questsRoutes } from "./quests.js";
import { noticeBoardRoutes } from "./noticeBoard.js";

/**
 * Every yard action route, mounted by `app.routes.ts` as
 * `POST /api/:apiVersion/bm/yard/<path>` behind `apiVersion`, `verifyUserAuth`
 * and `logRequest` (`docs/design/yard-buildings.md` §2.1).
 *
 * Append-only: each work package adds its own lines at the end, so parallel
 * branches merge without touching each other's entries.
 *
 * Every route also takes an optional `baseid`, one of the caller's Map Room 2
 * outposts, and then acts on that outpost if the route allows it
 * (`YardAction.outposts`, outposts WP3).
 */
export interface YardRouteEntry {
  /** Path under `/bm/yard/`, e.g. `state` or `upgrade/cancel`. */
  path: string;
  controller: KoaController;
  /** A rate limiter, run after the login check and before the action. */
  limiter?: Middleware;
}

export const yardRoutes: YardRouteEntry[] = [
  { path: "state", controller: yardRoute(yardStateAction) },
  { path: "upgrade", controller: yardRoute(yardUpgradeAction) },
  { path: "upgrade/cancel", controller: yardRoute(yardCancelUpgradeAction) },
  { path: "speedup", controller: yardRoute(yardSpeedupAction) },
  { path: "upgrade/instant", controller: yardRoute(yardInstantUpgradeAction) },
  { path: "shop/buy", controller: yardRoute(yardShopBuyAction) },
  { path: "locker/start", controller: yardRoute(yardLockerStartAction) },
  { path: "locker/cancel", controller: yardRoute(yardLockerCancelAction) },
  { path: "locker/finish", controller: yardRoute(yardLockerFinishAction) },
  { path: "locker/instant", controller: yardRoute(yardLockerInstantAction) },
  { path: "hatchery/add", controller: yardRoute(yardHatcheryAddAction) },
  { path: "hatchery/remove", controller: yardRoute(yardHatcheryRemoveAction) },
  { path: "hatchery/clear", controller: yardRoute(yardHatcheryClearAction) },
  { path: "hatchery/finish", controller: yardRoute(yardHatcheryFinishAction) },
  { path: "hatchery/preset/save", controller: yardRoute(yardHccPresetSaveAction) },
  { path: "hatchery/preset/send", controller: yardRoute(yardHccPresetSendAction) },
  { path: "hatchery/outposts", controller: yardRoute(yardHccOutpostsAction) },
  { path: "bank", controller: yardRoute(yardBankAction) },
  { path: "mushroom/pick", controller: yardRoute(yardMushroomPickAction) },
  { path: "build", controller: yardRoute(yardBuildAction) },
  { path: "build/cancel", controller: yardRoute(yardCancelBuildAction) },
  { path: "build/instant", controller: yardRoute(yardInstantBuildAction) },
  { path: "academy/train", controller: yardRoute(yardAcademyTrainAction) },
  { path: "academy/cancel", controller: yardRoute(yardAcademyCancelAction) },
  { path: "academy/finish", controller: yardRoute(yardAcademyFinishAction) },
  { path: "academy/instant", controller: yardRoute(yardAcademyInstantAction) },
  { path: "repair", controller: yardRoute(yardRepairAction) },
  { path: "repair/instant", controller: yardRoute(yardRepairInstantAction) },
  { path: "recycle", controller: yardRoute(yardRecycleAction) },
  { path: "juice", controller: yardRoute(yardJuiceAction) },
  { path: "bunker/fill", controller: yardRoute(yardBunkerFillAction) },
  { path: "bunker/remove", controller: yardRoute(yardBunkerRemoveAction) },
  { path: "lab/start", controller: yardRoute(yardLabStartAction) },
  { path: "lab/cancel", controller: yardRoute(yardLabCancelAction) },
  { path: "lab/finish", controller: yardRoute(yardLabFinishAction) },
  { path: "lab/instant", controller: yardRoute(yardLabInstantAction) },
  { path: "champion/raise", controller: yardRoute(yardChampionRaiseAction) },
  { path: "champion/crystal", controller: yardRoute(yardChampionCrystalAction) },
  { path: "champion/cancel-egg", controller: yardRoute(yardChampionCancelEggAction) },
  { path: "champion/feed", controller: yardRoute(yardChampionFeedAction) },
  { path: "champion/evolve", controller: yardRoute(yardChampionEvolveAction) },
  { path: "champion/heal", controller: yardRoute(yardChampionHealAction) },
  { path: "champion/rename", controller: yardRoute(yardChampionRenameAction) },
  { path: "champion/stance", controller: yardRoute(yardChampionStanceAction) },
  { path: "champion/forget", controller: yardRoute(yardChampionForgetAction) },
  { path: "champion/juice", controller: yardRoute(yardChampionJuiceAction) },
  { path: "champion/freeze", controller: yardRoute(yardChampionFreezeAction) },
  { path: "champion/thaw", controller: yardRoute(yardChampionThawAction) },
  { path: "fortify", controller: yardRoute(yardFortifyAction) },
  { path: "fortify/cancel", controller: yardRoute(yardCancelFortifyAction) },
  { path: "starterkit", controller: yardRoute(yardStarterKitAction) },
  { path: "decor/place", controller: yardRoute(yardPlaceDecorationAction) },
  { path: "decor/buy", controller: yardRoute(yardBuyDecorationAction) },
  // The new-player tutorial (issue #227): each package fills its own file.
  ...goalsRoutes,
  ...guideRoutes,
  ...tipsRoutes,
  // Achievements (issue #204, WP4).
  ...achievementsRoutes,
  // Events: the login calendar and collection ladder claims (`events.ts`).
  ...eventsRoutes,
  ...questsRoutes,
  ...noticeBoardRoutes,
  // One building moved (the Inferno's WP 1.15; the main yard and outposts too).
  { path: "move", controller: yardRoute(yardMoveAction) },
  // Used traps armed again on their spot (Beta 13).
  { path: "traps/arm", controller: yardRoute(yardArmTrapsAction) },
  // The Siege Lab and Siege Factory (Inferno WP 6.3, `siege.ts`).
  { path: "siege/lab/start", controller: yardRoute(yardSiegeLabStartAction) },
  { path: "siege/lab/cancel", controller: yardRoute(yardSiegeLabCancelAction) },
  { path: "siege/lab/finish", controller: yardRoute(yardSiegeLabFinishAction) },
  { path: "siege/lab/instant", controller: yardRoute(yardSiegeLabInstantAction) },
  { path: "siege/factory/start", controller: yardRoute(yardSiegeFactoryStartAction) },
  { path: "siege/factory/cancel", controller: yardRoute(yardSiegeFactoryCancelAction) },
  { path: "siege/factory/finish", controller: yardRoute(yardSiegeFactoryFinishAction) },
  { path: "siege/factory/instant", controller: yardRoute(yardSiegeFactoryInstantAction) },
  // A drawn line or L of wall Blocks in one request (walls Option B, `buildWalls.ts`).
  { path: "build/walls", controller: yardRoute(yardBuildWallsAction), limiter: wallLineLimiter },
];
