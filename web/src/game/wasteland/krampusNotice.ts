/**
 * "Krampus unlocked" (patch 11.10; owner 16 Dec 2026 "follow the prompt for
 * Korath"): shown once, on the main yard's next load after the Ice Throne
 * falls (`krampusnotice`), then reported with `POST /bm/wasteland/krampus/seen`.
 * Since patch 14.2 (owner, 1 Jan 2027) he is raised in the Champion Cage like
 * Korath, so its line is Korath's next step (`game/inferno/korathNotice.ts`).
 */

export const KRAMPUS_UNLOCKED_TITLE = "Krampus unlocked";

/** Above the line. */
export const KRAMPUS_UNLOCKED_LINE = "The Ice Throne fell. Krampus is yours!";

/** The pop-up's one button: it only closes the pop-up. */
export const KRAMPUS_NICE = "Nice!";
