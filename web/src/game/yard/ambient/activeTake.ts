import { devLookId } from "./devOverrides";
import type { YardLookTake } from "./lookTake";
import { DEFAULT_TAKE_ID, takeById, YARD_LOOK_TAKES } from "./takes";

/**
 * The look take on show: `?yardlook=<id>` in a development build when that
 * take exists, else {@link DEFAULT_TAKE_ID}. Read once per page.
 */
export const pickTake = (asked: string | null = devLookId()): YardLookTake =>
  (asked !== null ? takeById(asked) : null) ?? takeById(DEFAULT_TAKE_ID) ?? YARD_LOOK_TAKES[0]!;

let chosen: YardLookTake | null = null;

/** The take this page shows. */
export const activeTake = (): YardLookTake => (chosen ??= pickTake());

/** Pins a take for tests (null: pick again). */
export const setActiveTakeForTests = (take: YardLookTake | null): void => {
  chosen = take;
};
