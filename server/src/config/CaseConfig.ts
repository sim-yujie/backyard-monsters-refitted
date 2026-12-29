/** Settings of the dashboard's cases that think along (`services/cases/`, docs/design/new-dashboard.md). */

/** Claude is asked this long after a report or a player's answer came in, so a second message or repair right after is the same question. */
export const CASE_SETTLE_MS = 60_000;
/** The owner can ask for a new draft this many times per case. */
export const OWNER_ASKS_PER_CASE = 3;
/** Questions asked by themselves about one player's reports in 24 hours; after that only on the owner's press. */
export const AUTO_ASKS_PER_PLAYER = 6;
/** After this many answers that could not be used, the case waits for the owner's press. */
export const CASE_ATTEMPTS = 3;
/** How long one server has a case to itself: longer than two questions take. */
export const CASE_CLAIM_MS = 10 * 60_000;
/** The waits after Claude could not be reached. */
export const CASE_RETRY_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000] as const;
/** The longest note to the lead, and the longest answer back. */
export const MAX_HAND_NOTE = 1000;
