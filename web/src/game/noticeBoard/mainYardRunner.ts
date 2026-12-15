import { yardApi, yardRefusal } from "@/api/yard";
import type { YardActionResult, YardStore, YardStoreAction } from "@/game/yard/YardStore";

/**
 * Where the Notice Board's routes go from the yard the player is in (owner,
 * 15 Dec 2026: the board's button on outposts too, opening on Today).
 *
 * The board's routes (`noticeboard/*`) and the quests' (`quests/*`) act on the
 * main yard only: they send no `baseid`, and the server refuses them on an
 * outpost. On the main yard they go through the yard's store as before, whose
 * queue merges each answer. On an outpost they must not: an answer is the
 * main yard's (its buildings, its jobs), and merged into the outpost's store
 * it would draw the main yard there. So on an outpost each one is sent
 * straight to the main yard, its report handed back as the store would, and
 * nothing of its yard kept. When it may have paid something (a claim, a
 * swap: `refreshAfter`), the outpost's store reads its own yard again, whose
 * pool, Shiny and points are the main yard's (`services/yard/poolView.ts`),
 * so the top bar shows the reward.
 */

export type MainYardRunner = Pick<YardStore, "run">;

export interface MainYardRunnerOptions {
  /** Read the outpost again after an answer that may have paid the player. */
  readonly refreshAfter: boolean;
}

export const mainYardRunner = (
  store: Pick<YardStore, "kind" | "run" | "refresh">,
  options: MainYardRunnerOptions,
): MainYardRunner => {
  if (store.kind === "main") return store;
  return {
    run: async <Report>(action: YardStoreAction<Report>): Promise<YardActionResult<Report>> => {
      try {
        // No yard arguments: the main yard, as these routes are on the main yard.
        const response = await action.send(yardApi);
        if (options.refreshAfter) void store.refresh();
        return { ok: true, report: response.report, completed: [] };
      } catch (caught) {
        return { ok: false, refusal: yardRefusal(caught) };
      }
    },
  };
};
