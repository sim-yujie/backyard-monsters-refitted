/**
 * Titles, round 2 (owner, desk 18 Dec 2026: "It doesnt scream TITLE. Do you
 * see how valorant does their titles?"): a DESIGN ROUND. Three switchable
 * looks for how a title shows, behind the dev flag `?titlelook=a|b|c`
 * (anything else, or none, is today's orange tin plate):
 *
 * - **a Name card**: the profile's head is a wide riveted banner, the name
 *   big, the title its own bold, letter-spaced caps line under it.
 * - **b Title ribbon**: the title on a metal ribbon across the bottom of the
 *   portrait and name, steel / gold / gold with a moving glint by rarity.
 * - **c Billing**: the title above the name like a wrestler's billing, in
 *   big stencilled caps, and the title's medal pinned on the portrait.
 *
 * Each look also puts the Profile window in the junkyard kit (kit.css,
 * root class `win-profile`) and uses the round-2 names below (the owner's
 * draft review-desk/drafts/titles-r2.md); today keeps today's names.
 *
 * Rarity comes from how many players held each title on the live game on
 * 13 Dec (drafts/titles.md); the build-out would count them on the server.
 */

export type TitleLook = "today" | "a" | "b" | "c";

const LOOKS: readonly TitleLook[] = ["a", "b", "c"];

/** The look picked by `?titlelook=` (read once a page). */
export const titleLook = (): TitleLook => {
  try {
    const asked = new URLSearchParams(window.location.search).get("titlelook")?.toLowerCase();
    return LOOKS.find((look) => look === asked) ?? "today";
  } catch {
    return "today";
  }
};

export type TitleTier = "common" | "rare" | "legendary";

/** Players holding each title on the live game, 13 Dec 2026 (drafts/titles.md). */
export const TITLE_HOLDERS: Readonly<Record<string, number>> = {
  "wave-breaker": 69,
  overtimer: 6,
  "last-one-standing": 5,
  "brukkarg-breaker": 0,
  "madness-master": 0,
  "frostmaw-slayer": 0,
  "pumpkin-king": 242,
  "turkey-wrangler": 230,
  "present-hoarder": 0,
  "krallen-keeper": 172,
  "deep-diver": 146,
  "pit-boss": 0,
  "monster-mentor": 3,
  beastmaster: 0,
  "juice-master": 3,
  "top-of-the-heap": 4,
  "empire-builder": 13,
  "big-bang": 32,
  "party-monster": 37,
  landlord: 43,
};

/** 100 players or more: common; 10 to 99: rare; fewer than 10: legendary. */
export const titleTier = (id: string): TitleTier => {
  const holders = TITLE_HOLDERS[id] ?? 0;
  if (holders >= 100) return "common";
  if (holders >= 10) return "rare";
  return "legendary";
};

export const TIER_WORD: Readonly<Record<TitleTier, string>> = {
  common: "Common",
  rare: "Rare",
  legendary: "Legendary",
};

/** The round-2 names (short, loud, caps-friendly); the draft has alternatives. */
export const R2_NAMES: Readonly<Record<string, string>> = {
  "wave-breaker": "Wave Breaker",
  overtimer: "Overtime",
  "last-one-standing": "Unbreakable",
  "brukkarg-breaker": "Tuskbreaker",
  "madness-master": "100M Club",
  "frostmaw-slayer": "Frostbane",
  "pumpkin-king": "Pumpkin King",
  "turkey-wrangler": "Turkey Tamer",
  "present-hoarder": "Sleigh Boss",
  "krallen-keeper": "Krallen Tamer",
  "deep-diver": "Fireproof",
  "pit-boss": "Pit Boss",
  "monster-mentor": "Champ Maker",
  beastmaster: "Beastmaster",
  "juice-master": "Blender Boss",
  "top-of-the-heap": "Heap King",
  "empire-builder": "Conqueror",
  "big-bang": "Kaboom",
  "party-monster": "Party Monster",
  landlord: "Emperor",
};

/** A title's name in the current look: today's name, or the round-2 one. */
export const lookName = (id: string, name: string, look: TitleLook = titleLook()): string =>
  look === "today" ? name : (R2_NAMES[id] ?? name);
