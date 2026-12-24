/**
 * The Architect's holder (`game-data/titles.ts` STAFF_TITLES).
 *
 * - `ARCHITECT_USER_ID`: the owner's account number (`user.userid`), one
 *   only. Unset, empty or anything but one whole number above 0: nobody
 *   holds the title. Apart from `ADMIN_USER_IDS`, which may name several
 *   game team accounts.
 *
 * Read on each call rather than once at import, so tests can change it.
 */
export const architectUserId = (env: Record<string, string | undefined> = process.env): number | null => {
  const raw = (env.ARCHITECT_USER_ID ?? "").trim();
  const id = /^\d+$/.test(raw) ? Number(raw) : 0;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

/**
 * The ids of the given titles `userid` holds (`game-data/titles.ts` GIVEN_TITLES).
 *
 * - `GIVEN_TITLES`: `title-id:userid` pairs, several separated by commas
 *   ("some-title:12,some-title:34"). A pair that is not one is skipped; unset
 *   or empty, nobody holds any. In a setting rather than in the code, so no
 *   player is named there.
 */
export const givenTitleIdsOf = (userid: number, env: Record<string, string | undefined> = process.env): ReadonlySet<string> => {
  const held = new Set<string>();
  for (const pair of (env.GIVEN_TITLES ?? "").split(",")) {
    const match = /^\s*([a-z0-9-]+)\s*:\s*(\d+)\s*$/.exec(pair);
    if (match && Number(match[2]) === userid) held.add(match[1]!);
  }
  return held;
};
