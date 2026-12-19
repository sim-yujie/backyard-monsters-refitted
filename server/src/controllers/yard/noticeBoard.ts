import type { YardRouteEntry } from "./index.js";
import { noticeBoardActions } from "./noticeBoardActions.js";
import { yardRoute } from "./yardRoute.js";

/**
 * The Notice Board's yard routes (beta 12, `noticeBoardActions.ts`), under
 * `/bm/yard/`: the read, "opened" and "seen". Main yard only.
 */

const actions = noticeBoardActions();

export const noticeBoardRoutes: YardRouteEntry[] = [
  { path: "noticeboard/state", controller: yardRoute(actions.state) },
  { path: "noticeboard/opened", controller: yardRoute(actions.opened) },
  { path: "noticeboard/seen", controller: yardRoute(actions.seen) },
];
