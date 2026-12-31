import { sqlProgressStore } from "../../services/events/progressStore.js";
import { clearPickAction } from "./clearPick.js";
import { eventsActions } from "./eventsActions.js";
import { checklistDiscordAction, rookieClaimAction } from "./rookiePass.js";
import { weekendCheckinAction } from "./weekendCheckin.js";
import { krampusClaimAction } from "../wasteland/wasteland.js";
import type { YardRouteEntry } from "./index.js";
import { yardRoute } from "./yardRoute.js";

/**
 * The event claims' yard routes (`eventsActions.ts`), under `/bm/yard/`.
 * Main yard only (no `outposts` policy). The read-only list of events and
 * the player's progress is `GET /bm/events` (`controllers/events/eventsState.ts`).
 */

const actions = eventsActions(sqlProgressStore);

export const eventsRoutes: YardRouteEntry[] = [
  { path: "events/calendar/claim", controller: yardRoute(actions.calendarClaim) },
  { path: "events/ladder/claim", controller: yardRoute(actions.ladderClaim) },
  // The Notice Board's Claim All on its Events tab (`services/events/claimAll.ts`).
  { path: "events/claim-all", controller: yardRoute(actions.claimAll) },
  // A battle event clear's prize, the Spurtz Cannon's next tier or a crystal (`clearPick.ts`).
  { path: "events/clear/pick", controller: yardRoute(clearPickAction()) },
  // The weekend event's daily check-in (`weekendCheckin.ts`).
  { path: "events/weekend/checkin", controller: yardRoute(weekendCheckinAction()) },
  // The Rookie Pass's daily coupon and the starter checklist's Discord tap (`rookiePass.ts`).
  { path: "events/rookie/claim", controller: yardRoute(rookieClaimAction) },
  { path: "events/checklist/discord", controller: yardRoute(checklistDiscordAction) },
  // The Frozen Wasteland's Ice Throne prize: an owned Krampus (`controllers/wasteland/wasteland.ts`).
  { path: "wasteland/krampus/claim", controller: yardRoute(krampusClaimAction) },
];
