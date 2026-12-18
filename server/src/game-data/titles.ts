/**
 * Player titles (beta 12, owner 12 Dec 2026 decision 7, desk 18 Dec
 * "titles=now"): a player earns titles from event clears, seasonal ladders,
 * Inferno feats and rare achievements, and picks ONE to show under their name
 * in their profile, or none. The list and the names are the round-1 draft's
 * (`review-desk/drafts/titles.md`, first name of each row) until the owner
 * confirms them on the desk.
 *
 * Every title is worked out from data the game already keeps
 * (`services/titles/titles.ts`), so players who earned one before titles
 * existed have it the first time they look (backfill). Once worked out, a
 * title is stored for good in `bym.player_title`, so a source that is later
 * reset (Frostmaw's Wasteland starts afresh each run) cannot take it away.
 *
 * GM and Mod are not titles: they stay their own chips, never picked.
 */

/** How a title is earned, in the game's own data. */
export type TitleRule =
  /** A clear of any run of these battle events (`bym.event_clear.event_key`, `services/events/eventClears.ts`). */
  | { readonly kind: "eventClear"; readonly events: readonly string[] }
  /**
   * Wave `wave` beaten in any run of these wave events: their runs' rows in
   * `bym.event_progress` are `<event>-<start>`, `counter` the waves beaten
   * (`services/events/waves/waveProgress.ts`). Wave 31 and 32 are Bonus 1 and 2.
   */
  | { readonly kind: "waveBeaten"; readonly events: readonly string[]; readonly wave: number }
  /**
   * The top step of a seasonal collection ladder: the counter of any event
   * whose id starts with `prefix` (`halloween-` covers every year's) at or
   * past that event's last ladder tier (`game-data/events/events.ts`).
   */
  | { readonly kind: "ladderTop"; readonly prefix: string }
  /** Ladder tier `tier` (by index) claimed in any event whose id starts with `prefix` (the Krallen Hunts). */
  | { readonly kind: "ladderClaimed"; readonly prefix: string; readonly tier: number }
  /** The whole Descent passed (`bym.inferno_progress.descent_passed_at`). */
  | { readonly kind: "descentPassed" }
  /** Moloch's Pit floor `floor` cleared (`bym.inferno_progress.pit_destroyed`, 1 per cleared floor). */
  | { readonly kind: "pitFloor"; readonly floor: number }
  /** Frostmaw's throne yard cleared in a Wasteland run (`bym.frostmaw_wasteland.throne_cleared_at`). */
  | { readonly kind: "frostmawThrone" }
  /** Achievement `id` earned (`save.achievements`, as the Achievements window counts it). */
  | { readonly kind: "achievement"; readonly id: number };

/** Where a title comes from, for the picker's order and art. */
export type TitleGroup = "event" | "season" | "inferno" | "feat";

export interface TitleDef {
  /** Stored in `player_profile.title` and `player_title.title_id`: never change one once live. */
  readonly id: string;
  readonly name: string;
  /** How it is earned, a few words for the locked list. */
  readonly how: string;
  readonly group: TitleGroup;
  readonly rule: TitleRule;
}

/** Longest id, for the columns' checks (`20270107_CreatePlayerTitles.ts`). */
export const TITLE_ID_MAX = 32;

export const TITLES: readonly TitleDef[] = [
  { id: "wave-breaker", name: "Wave Breaker", how: "Beat wave 30 of Wild Monster Invasion", group: "event", rule: { kind: "eventClear", events: ["wmi1", "wmi2"] } },
  { id: "overtimer", name: "Overtimer", how: "Beat Bonus wave 1 of Wild Monster Invasion", group: "event", rule: { kind: "waveBeaten", events: ["wmi1", "wmi2"], wave: 31 } },
  { id: "last-one-standing", name: "Last One Standing", how: "Beat Bonus wave 2 of Wild Monster Invasion", group: "event", rule: { kind: "waveBeaten", events: ["wmi1", "wmi2"], wave: 32 } },
  { id: "brukkarg-breaker", name: "Brukkarg Breaker", how: "Beat the 5th yard of Brukkarg War", group: "event", rule: { kind: "eventClear", events: ["brukwar"] } },
  { id: "madness-master", name: "Madness Master", how: "Reach 100M points in Monster Madness", group: "event", rule: { kind: "eventClear", events: ["monster-madness"] } },
  { id: "frostmaw-slayer", name: "Frostmaw Slayer", how: "Clear Frostmaw's throne yard", group: "event", rule: { kind: "frostmawThrone" } },
  { id: "pumpkin-king", name: "Pumpkin King", how: "Find 100 pumpkins at Halloween", group: "season", rule: { kind: "ladderTop", prefix: "halloween-" } },
  { id: "turkey-wrangler", name: "Turkey Wrangler", how: "Catch 200 turkeys at Thanksgiving", group: "season", rule: { kind: "ladderTop", prefix: "thanksgiving-" } },
  { id: "present-hoarder", name: "Present Hoarder", how: "Find 200 presents at Christmas", group: "season", rule: { kind: "ladderTop", prefix: "christmas-" } },
  { id: "krallen-keeper", name: "Krallen Keeper", how: "Win Krallen (or level her up) in a Krallen Hunt", group: "season", rule: { kind: "ladderClaimed", prefix: "krallen-", tier: 0 } },
  { id: "deep-diver", name: "Deep Diver", how: "Pass the whole Inferno Descent", group: "inferno", rule: { kind: "descentPassed" } },
  { id: "pit-boss", name: "Pit Boss", how: "Clear floor 10 of Moloch's Pit", group: "inferno", rule: { kind: "pitFloor", floor: 10 } },
  { id: "monster-mentor", name: "Monster Mentor", how: "Fully evolve one champion", group: "feat", rule: { kind: "achievement", id: 4 } },
  { id: "beastmaster", name: "Beastmaster", how: "Fully evolve all three champions", group: "feat", rule: { kind: "achievement", id: 5 } },
  { id: "juice-master", name: "Juice Master", how: "Juice 5,000 monsters", group: "feat", rule: { kind: "achievement", id: 11 } },
  { id: "top-of-the-heap", name: "Top of the Heap", how: "Upgrade your Town Hall to level 10", group: "feat", rule: { kind: "achievement", id: 22 } },
  { id: "empire-builder", name: "Empire Builder", how: "Take 5 outposts from other players", group: "feat", rule: { kind: "achievement", id: 8 } },
  { id: "big-bang", name: "Big Bang", how: "Fire the biggest Putty catapult bomb", group: "feat", rule: { kind: "achievement", id: 9 } },
  { id: "party-monster", name: "Party Monster", how: "Have 80 friends", group: "feat", rule: { kind: "achievement", id: 25 } },
  { id: "landlord", name: "Landlord", how: "Hold 100 outposts at once", group: "feat", rule: { kind: "achievement", id: 27 } },
];

export const titleById = (id: string): TitleDef | undefined => TITLES.find((title) => title.id === id);
