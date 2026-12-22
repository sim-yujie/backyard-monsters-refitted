import type { PracticeView } from "@/api/dominionTypes";
import type { HatchWalk } from "@/game/yard/HatchWalkLayer";
import { hatcheryIds, production } from "./hatchProduction";

/** Dominion reports net Housing counts, with the completed slots already refilled or cleared.
 * Match gains against the previous queue. A practice time jump can cover several batches. */
export function hatchWalks(before: PracticeView, after: PracticeView): HatchWalk[] {
  const tile = before.yard;
  if (!tile?.mine || tile.kind !== "main" || !after.yard?.mine || after.yard.id !== tile.id ||
      before.preparing || after.preparing || after.now >= after.endsAt || after.now < before.now) return [];
  const walks: HatchWalk[] = [];
  const ids = hatcheryIds(Object.values(tile.buildingdata).map(b => ({ id: b.id, type: b.t })));
  const { lines, waiting } = production(before.army);
  const due = lines.flatMap(({ row, working }, i) => {
    const id = ids[i];
    return id !== undefined && row && row.readyAt > 0 && row.readyAt <= after.now && (working || row.readyAt > before.now)
      ? [{ id, row }] : [];
  }).sort((a, b) => a.row.readyAt - b.row.readyAt);
  for (const [monster, housed] of Object.entries(after.army.housed)) {
    const cap = before.army.housed[monster] ?? 0;
    const count = housed - cap;
    if (count <= 0) continue;
    const sources = due.filter(slot => slot.row.id === monster).map(slot => slot.id);
    if (!sources.length && waiting.some(row => row.id === monster)) sources.push(...due.map(slot => slot.id));
    const n = Math.min(sources.length, count);
    for (let i = 0; i < n; i++) {
      walks.push({ monster, cap, hatcheries: [sources[i]!], count: Math.floor(count / n) + Number(i < count % n) });
    }
  }
  return walks;
}
