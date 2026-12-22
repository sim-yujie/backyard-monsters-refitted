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
