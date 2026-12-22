/**
 * Player titles (beta 12, owner 12 Dec 2026 decision 7, desk 18 Dec
 * "titles=now"): a player earns titles from event clears, seasonal ladders,
 * Inferno feats and rare achievements, and picks ONE to show under their name
 * in their profile, or none. The names are round 2's, short and loud like
 * Valorant's (owner 18 Dec 2026, `review-desk/drafts/titles-r2.md`, "New
 * name" column); the ids are round 1's and never change, so a rename never
 * takes a title away. The client shows them in caps on the player card.
 *
 * Most titles are worked out from data the game already keeps
 * (`services/titles/titles.ts`), so players who earned one before titles
 * existed have it the first time they look (backfill). Once worked out, a
 * title is stored for good in `bym.player_title`, so a source that is later
 * reset (Frostmaw's Wasteland starts afresh each run) cannot take it away.
 *
 * GM and Mod are not titles: they stay their own chips, never picked.
 */

/** How a title is earned, in the game's own data. */
export type TitleRule =
  /** An authoritative event writes the award to `bym.player_title` directly. */
  | { readonly kind: "awarded" }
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
  /**
   * The title needs content that ships behind `INFERNO_NEXT` (Moloch's Pit
   * and its floors). While that switch is off the title is not listed, not
   * earned and not counted for rarity ({@link titlesInPlay}); a player who
   * already holds one keeps it (owner, 18 Dec 2026: beta 12 hides the new
   * Inferno work).
   */
  readonly infernoNext?: true;
}

/** Longest id, for the columns' checks (`20270107_CreatePlayerTitles.ts`). */
export const TITLE_ID_MAX = 32;
export const DOMINION_CHAMPION_TITLE_ID = "dominion-champion";

export const TITLES: readonly TitleDef[] = [
  { id: "wave-breaker", name: "Wave Breaker", how: "Beat wave 30 of Wild Monster Invasion", group: "event", rule: { kind: "eventClear", events: ["wmi1", "wmi2"] } },
  { id: "overtimer", name: "Overtime", how: "Beat Bonus wave 1 of Wild Monster Invasion", group: "event", rule: { kind: "waveBeaten", events: ["wmi1", "wmi2"], wave: 31 } },
  { id: "last-one-standing", name: "Unbreakable", how: "Beat Bonus wave 2 of Wild Monster Invasion", group: "event", rule: { kind: "waveBeaten", events: ["wmi1", "wmi2"], wave: 32 } },
  { id: "brukkarg-breaker", name: "Tuskbreaker", how: "Beat the 5th yard of Brukkarg War", group: "event", rule: { kind: "eventClear", events: ["brukwar"] } },
  { id: "madness-master", name: "100M Club", how: "Reach 100M points in Monster Madness", group: "event", rule: { kind: "eventClear", events: ["monster-madness"] } },
  { id: "frostmaw-slayer", name: "Frostbane", how: "Clear Frostmaw's throne yard", group: "event", rule: { kind: "frostmawThrone" } },
  { id: DOMINION_CHAMPION_TITLE_ID, name: "Dominion Champion", how: "Finish first in a Monster Dominion world", group: "event", rule: { kind: "awarded" } },
  { id: "pumpkin-king", name: "Pumpkin King", how: "Find 100 pumpkins at Halloween", group: "season", rule: { kind: "ladderTop", prefix: "halloween-" } },
  { id: "turkey-wrangler", name: "Turkey Tamer", how: "Catch 200 turkeys at Thanksgiving", group: "season", rule: { kind: "ladderTop", prefix: "thanksgiving-" } },
  { id: "present-hoarder", name: "Sleigh Boss", how: "Find 200 presents at Christmas", group: "season", rule: { kind: "ladderTop", prefix: "christmas-" } },
  { id: "krallen-keeper", name: "Krallen Tamer", how: "Win Krallen (or level her up) in a Krallen Hunt", group: "season", rule: { kind: "ladderClaimed", prefix: "krallen-", tier: 0 } },
  { id: "deep-diver", name: "Fireproof", how: "Pass the whole Inferno Descent", group: "inferno", rule: { kind: "descentPassed" } },
  { id: "pit-boss", name: "Pit Boss", how: "Clear floor 10 of Moloch's Pit", group: "inferno", rule: { kind: "pitFloor", floor: 10 }, infernoNext: true },
  { id: "monster-mentor", name: "Champ Maker", how: "Fully evolve one champion", group: "feat", rule: { kind: "achievement", id: 4 } },
  { id: "beastmaster", name: "Beastmaster", how: "Fully evolve all three champions", group: "feat", rule: { kind: "achievement", id: 5 } },
  { id: "juice-master", name: "Blender Boss", how: "Juice 5,000 monsters", group: "feat", rule: { kind: "achievement", id: 11 } },
  { id: "top-of-the-heap", name: "Heap King", how: "Upgrade your Town Hall to level 10", group: "feat", rule: { kind: "achievement", id: 22 } },
  { id: "empire-builder", name: "Conqueror", how: "Take 5 outposts from other players", group: "feat", rule: { kind: "achievement", id: 8 } },
  { id: "big-bang", name: "Kaboom", how: "Fire the biggest Putty catapult bomb", group: "feat", rule: { kind: "achievement", id: 9 } },
  { id: "party-monster", name: "Party Monster", how: "Have 80 friends", group: "feat", rule: { kind: "achievement", id: 25 } },
  { id: "landlord", name: "Emperor", how: "Hold 100 outposts at once", group: "feat", rule: { kind: "achievement", id: 27 } },
];

export const titleById = (id: string): TitleDef | undefined => TITLES.find((title) => title.id === id);

/**
 * The titles in play: every title, less those that need `INFERNO_NEXT`
 * content while `infernoNext` (`infernoConfig.next`) is off.
 */
export const titlesInPlay = (infernoNext: boolean): readonly TitleDef[] =>
  infernoNext ? TITLES : TITLES.filter((title) => !title.infernoNext);
