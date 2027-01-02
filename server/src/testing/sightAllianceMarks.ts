import { setLiveMarkSink } from "../services/maproom/live/liveMarks.js";

/**
 * Records the alliances whose shared sight a write announced
 * (`markSightAlliances`, raised by `sightService.ts`'s `invalidateSight` and
 * `invalidateAllianceSight` together with telling the in-memory union,
 * `allianceSight.ts`). Since patch 11.8 the union is no longer a Redis key
 * that a test can watch being dropped. Call `setLiveMarkSink(null)` after.
 *
 * @returns The alliance ids, in the order they were announced (kept up to date).
 */
export const recordSightAlliances = (): number[] => {
  const seen: number[] = [];
  const ignore = (): void => {};
  setLiveMarkSink({
    saves: ignore,
    saveOwners: ignore,
    homes: ignore,
    cells: ignore,
    users: ignore,
    alliances: ignore,
    sightUsers: ignore,
    sightAlliances: (ids) => void seen.push(...ids),
    relations: ignore,
    revealsOf: ignore,
    plans: ignore,
  });
  return seen;
};
