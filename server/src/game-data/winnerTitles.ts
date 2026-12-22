/**
 * Winner titles (owner, 22 Dec 2026, desk "winnertitles1", look B "Prism"):
 * the level above Legendary. Only the best {@link WINNER_PLACES} players of an
 * event get one, and it shows their place and the event under it
 * ("#1 HALLOWEEN 2026").
 *
 * Unlike the titles in `titles.ts`, these are not worked out from a player's
 * own data: an event's places are settled once, when it is over
 * (`services/titles/winners/settleWinners.ts`), and stored for good in
 * `bym.event_winner`. The table is the only proof of one.
 *
 * TO ADD A WINNER TITLE: add it here. With `events`, the runs of those events
 * are settled by themselves. Without (a title another system decides), that
 * system calls `recordWinners` (`services/titles/winners/winnerStore.ts`)
 * with the places when its season ends; nothing else is needed, the profile,
 * the picker and the Prism look all read the table.
 *
 * The Krallen Hunt has none: its counter stops at the column's highest
 * number, and dozens of players tie there.
 */

/** Places that win a title. */
export const WINNER_PLACES = 5;

/** How a run's players are ranked (`services/titles/winners/standings.ts`). */
export type WinnerRanking =
  /** By `bym.event_progress.counter`: pumpkins, turkeys, presents, points. */
  | "counter"
  /** By waves beaten, the same counter; each wave's prize says when it was beaten. */
  | "waves"
  /** By Brukkarg War's score: waves and yards. */
  | "brukwar"
  /** The first to clear Frostmaw's throne yard. */
  | "throne";

export interface WinnerTitleDef {
  /** Stored in `event_winner.title_id` and `player_profile.title`: never change one once live. */
  readonly id: string;
  readonly name: string;
  /** How it is won, a few words for the picker. */
  readonly how: string;
  /** The events whose runs it is settled from; absent when another system records its winners. */
  readonly events?: {
    /** Run ids less their trailing number: `halloween` (`halloween-2026`), `wmi1` (`wmi1-<start>`). */
    readonly keys: readonly string[];
    readonly ranking: WinnerRanking;
    /** The event under the title. */
    readonly label: string;
    /** The run id ends in its year, shown after the label: "Halloween 2026". */
    readonly yearly?: true;
  };
}

export const WINNER_TITLES: readonly WinnerTitleDef[] = [
  { id: "madness-king", name: "Madness King", how: "Finish top 5 in Monster Madness", events: { keys: ["monster-madness"], ranking: "counter", label: "Monster Madness" } },
  { id: "warchief", name: "Warchief", how: "Finish top 5 in Brukkarg War", events: { keys: ["brukwar"], ranking: "brukwar", label: "Brukkarg War" } },
  { id: "last-bastion", name: "Last Bastion", how: "Finish top 5 in Wild Monster Invasion", events: { keys: ["wmi1", "wmi2"], ranking: "waves", label: "Wild Monster Invasion" } },
  { id: "frostlord", name: "Frostlord", how: "Be one of the first 5 to clear Frostmaw's throne", events: { keys: ["frostmaw"], ranking: "throne", label: "Frostmaw's Throne" } },
  { id: "nightmare", name: "Nightmare", how: "Finish top 5 at Halloween", events: { keys: ["halloween"], ranking: "counter", label: "Halloween", yearly: true } },
  { id: "big-gobbler", name: "Big Gobbler", how: "Finish top 5 at Thanksgiving", events: { keys: ["thanksgiving"], ranking: "counter", label: "Thanksgiving", yearly: true } },
  { id: "winter-legend", name: "Winter Legend", how: "Finish top 5 at Christmas", events: { keys: ["christmas"], ranking: "counter", label: "Christmas", yearly: true } },
];

export const winnerTitleById = (id: string): WinnerTitleDef | undefined => WINNER_TITLES.find((title) => title.id === id);

/** The event key and trailing number of a run's id: `wmi1-1764230400` is `wmi1` and `1764230400`. */
const RUN_ID = /^(.+)-(\d+)$/;

/** The title run `runId` awards, with the words shown under it; null for an event without one. */
export const winnerTitleOfRun = (
  runId: string,
): { title: WinnerTitleDef; events: NonNullable<WinnerTitleDef["events"]>; label: string } | null => {
  const [, key, number] = RUN_ID.exec(runId) ?? [];
  if (!key) return null;
  for (const title of WINNER_TITLES) {
    if (!title.events?.keys.includes(key)) continue;
    return { title, events: title.events, label: title.events.yearly ? `${title.events.label} ${number}` : title.events.label };
  }
  return null;
};
