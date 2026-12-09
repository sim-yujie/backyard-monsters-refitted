import { FREE_SPEEDUP_ITEMS, FREE_SPEEDUP_KEYS, type FreeSpeedupItem } from "../../game-data/events/eventRewards.js";
import type { JsonObject } from "../../types/JsonObject.js";

/**
 * Free −1 h / −2 h speed-ups (event and quest rewards) belong to the account.
 * They are granted to the main yard (`services/events/grant.ts`), kept in its
 * `storedata` (`FREESP2.q`, `FREESP3.q`) and spent from there whichever yard
 * the job is in: the main yard, an outpost or the Inferno (owner, 9 Dec 2026).
 * An outpost's or the Inferno yard's own `storedata` never holds them.
 */

/** How many free `item` speed-ups a `storedata` keeps; 0 for any other item. */
export const freeSpeedupsHeld = (storedata: JsonObject | null | undefined, item: string): number => {
  if (!Object.hasOwn(FREE_SPEEDUP_KEYS, item)) return 0;
  const entry = storedata?.[FREE_SPEEDUP_KEYS[item as FreeSpeedupItem]] as JsonObject | undefined;
  const held = Number(entry?.q);
  return Number.isFinite(held) && held > 0 ? Math.floor(held) : 0;
};

/**
 * An outpost's or the Inferno yard's `storedata` as its owner is served it:
 * the yard's own entries, with the main yard's free speed-up entries in
 * place of any the yard has. So the client, which reads the count off the
 * yard it shows, offers the account's free speed-ups there too. Display only:
 * never write the result back to the yard's row.
 *
 * @param storedata - The yard's own `storedata`.
 * @param main - The owner's main yard's `storedata`.
 */
export const withAccountFreeSpeedups = (
  storedata: JsonObject | null | undefined,
  main: JsonObject | null | undefined
): JsonObject => {
  const served: JsonObject = { ...(storedata ?? {}) };
  for (const item of FREE_SPEEDUP_ITEMS) {
    const key = FREE_SPEEDUP_KEYS[item];
    const entry = main?.[key] as JsonObject | undefined;
    if (entry === undefined) delete served[key];
    else served[key] = entry;
  }
  return served;
};
