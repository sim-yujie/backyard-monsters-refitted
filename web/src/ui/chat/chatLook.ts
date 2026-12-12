/**
 * Beta 12 chat redesign, round 1 (owner 12 Dec 2026): two or three new looks
 * for a chat line (picture, level, title chip, alliance), built for the owner
 * to pick from on the Review Desk. Only a DEV build reads the switch
 * (`?chatlook=a|b|c`); a player's build always gets today's line ("off").
 *
 * Titles and alliance tags do not exist on the wire yet (round 2), so a look
 * shows the demo speakers' made-up titles and alliances below; everyone else
 * shows no title and no alliance.
 */

export const CHAT_LOOKS = ["a", "b", "c"] as const;
export type ChatLook = (typeof CHAT_LOOKS)[number] | "off";

/** The look `search` asks for, honoured only when `dev` (a dev build). */
export const chatLookFrom = (search: string, dev: boolean): ChatLook => {
  if (!dev) return "off";
  const asked = new URLSearchParams(search).get("chatlook")?.trim().toLowerCase();
  return (CHAT_LOOKS as readonly string[]).includes(asked ?? "") ? (asked as ChatLook) : "off";
};

/** This page's look: "off" in every player's build. */
export const chatLook = (): ChatLook =>
  chatLookFrom(typeof location === "undefined" ? "" : location.search, import.meta.env.DEV === true);

/** A chat line's `[level] name` split in two; a name without a level keeps it whole. */
export const splitName = (display: string): { level: number | null; name: string } => {
  const match = /^\[(\d{1,3})\]\s+(.+)$/.exec(display);
  return match ? { level: Number(match[1]), name: match[2]! } : { level: null, name: display };
};

export interface SpeakerDecor {
  /** The one title the speaker chose to show; absent for none. */
  readonly title?: string;
  /** The speaker's alliance: its name and painted shield (1-41). */
  readonly alliance?: { readonly name: string; readonly image: number };
}

/**
 * Made-up titles and alliances for the design shots (the chat history the
 * helper seeds in its own database copy uses these user ids). The busiest
 * mix: long names, a 30-letter alliance, GM with a title, speakers with
 * neither.
 */
const DEMO: Readonly<Record<number, SpeakerDecor>> = {
  2503: { title: "Deep Diver", alliance: { name: "Backyard Brawlers", image: 5 } },
  2505: { title: "Pumpkin King", alliance: { name: "The Very Long Alliance Name X", image: 7 } },
  9101: { title: "Wave Breaker", alliance: { name: "Goo Gang", image: 3 } },
  9104: { title: "Last One Standing", alliance: { name: "Lava Lords United Forever!!", image: 18 } },
  9105: { title: "Turkey Wrangler" },
  9106: { alliance: { name: "Bone Traders", image: 12 } },
  9108: { title: "Frostmaw Slayer", alliance: { name: "Ice", image: 15 } },
  9109: { title: "Brukkarg Breaker", alliance: { name: "Mighty Monster Mashers Guild", image: 9 } },
};

/** What a look shows for `userId` besides the name: demo data only, until round 2. */
export const decorOf = (userId: number): SpeakerDecor => DEMO[userId] ?? {};

/** The demo titles the profile mock offers the player to pick from. */
export const DEMO_EARNED_TITLES: readonly string[] = ["Deep Diver", "Wave Breaker", "Pumpkin King", "Krallen Keeper"];
