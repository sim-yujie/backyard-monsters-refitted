/** The longest reason (the owner's own record; the player never sees it). */
export const MAX_REPAIR_REASON = 200;
/** The longest note when a critical ticket is set to solved or not critical. */
export const MAX_CRITICAL_NOTE = 300;

/** A countdown may be this much longer than its step before it counts as stuck: a clock's jitter, never a real wait. */
export const COUNTDOWN_SLACK_SECONDS = 120;
