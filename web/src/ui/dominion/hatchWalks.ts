import type { PracticeView } from "@/api/dominionTypes";
import type { HatchWalk } from "@/game/yard/HatchWalkLayer";
import { armyAt } from "./hatchProduction";

/** Dominion reports net Housing counts, with the completed slots already refilled or cleared.
 * Match gains in the open yard against its previous queues. A practice time jump can cover several batches. */
export function hatchWalks(before: PracticeView, after: PracticeView): HatchWalk[] {
  const tile = before.yard;
  if (!tile?.mine || !after.yard?.mine || after.yard.id !== tile.id ||
      before.preparing || after.preparing || after.now >= after.endsAt || after.now < before.now) return [];
  const was = armyAt(before, tile.id);
  const is = armyAt(after, tile.id);
  if (!was || !is) return [];
  const walks: HatchWalk[] = [];
  const due = was.hatcheries.filter(({ working, hatching }) =>
    hatching && hatching.readyAt > 0 && hatching.readyAt <= after.now && (working || hatching.readyAt > before.now),
  ).sort((a, b) => a.hatching!.readyAt - b.hatching!.readyAt);
  for (const [monster, housed] of Object.entries(is.housed)) {
    const cap = was.housed[monster] ?? 0;
    const count = housed - cap;
    if (count <= 0) continue;
    const waits = (queue: readonly { id: string }[] | undefined) => queue?.some(({ id }) => id === monster) === true;
    const now = due.filter(({ hatching }) => hatching!.id === monster);
    const sources = (now.length ? now : due.filter(({ queue }) => waits(queue) || waits(was.hcc?.queue))).map(({ id }) => id);
    const n = Math.min(sources.length, count);
    for (let i = 0; i < n; i++) {
      walks.push({ monster, cap, hatcheries: [sources[i]!], count: Math.floor(count / n) + Number(i < count % n) });
    }
  }
  return walks;
}
