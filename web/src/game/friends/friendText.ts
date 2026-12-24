import type { Friend, FriendOnline } from "@/api/friends";
import type { FriendsOpenTab } from "@/game/friends/friendsView";
import type { BaiterView } from "@/game/yard/yardIntent";
import { buildingName } from "@/game/yard/buildingArt";
import { formatAmount, formatCountdown } from "@/ui/format";

/**
 * How the friends screens and the bell word things (`docs/design/friends.md`
 * §3, issue #370). All plain English, like the other panels.
 */

/**
 * The five "last seen" steps in words (owner, 25 Nov 2026: Online, Today,
 * This week, 1-4 weeks, Over a month); empty when hidden. Shared by the
 * friends lists and the alliance Members tab.
 */
export const onlineText = (online: FriendOnline): string => {
  switch (online) {
    case "online":
      return "Online";
    case "today":
      return "Today";
    case "week":
      return "This week";
    case "weeks":
      return "1-4 weeks";
    case "month":
      return "Over a month";
    default:
      return "";
  }
};

/** The longer hover and screen-reader words: "Last seen 1-4 weeks ago"; empty when hidden. */
export const seenTitle = (online: FriendOnline): string => {
  switch (online) {
    case "online":
      return "Online now";
    case "today":
      return "Last seen today";
    case "week":
      return "Last seen this week";
    case "weeks":
      return "Last seen 1-4 weeks ago";
    case "month":
      return "Last seen over a month ago";
    default:
      return "";
  }
};

/** Whether the player could help this friend today: the wrench on the bar and the list. */
export const canHelp = (friend: Friend): boolean => !!friend.help && (friend.help.speedup || friend.help.repair);

/** "12 of 100 friends". */
export const friendCountText = (count: number, max: number): string =>
  `${formatAmount(count)} of ${formatAmount(max)} ${max === 1 ? "friend" : "friends"}`;

/** "Level 12"; empty for a level the server did not send. */
export const levelLabel = (level: number): string => (level > 0 ? `Level ${level}` : "");

/** "3 waiting", the Account menu's count in words. */
export const waitingText = (count: number): string => `${formatAmount(count)} waiting`;

/**
 * One `friend` notification's payload, as the server writes it (§6.1): the
 * event and the other player, with a speed-up's `seconds` and the
 * `building` a help was about.
 */
export interface FriendNotice {
  readonly event?: unknown;
  readonly username?: unknown;
  readonly seconds?: unknown;
  readonly building?: unknown;
  readonly [detail: string]: unknown;
}

const nameOf = (notice: FriendNotice): string =>
  typeof notice.username === "string" && notice.username.trim() !== "" ? notice.username : "Someone";

/**
 * The building a help was about: its name as the server sent it, or the name
 * of its type number, else a plain stand-in.
 */
const buildingOf = (notice: FriendNotice): string => {
  const building = notice.building;
  if (typeof building === "string" && building.trim() !== "") return building;
  if (typeof building === "number") return buildingName(building) ?? "a building";
  if (typeof building === "object" && building !== null) {
    const { name, type } = building as { name?: unknown; type?: unknown };
    if (typeof name === "string" && name.trim() !== "") return name;
    if (typeof type === "number") return buildingName(type) ?? "a building";
  }
  return "a building";
};

/**
 * A `friend` notification's line (§6.1), the short ones without a sentence
 * (owner, 27 Oct: fewer words): "Friend request from Bob", "Now friends
 * with Bob", "Gift from Bob"; "Bob took 6m 30s off your Storage Silo.",
 * "Bob repaired your Cannon Tower." An event the client does not know yet
 * gets a general line.
 */
export const friendNoticeText = (notice: FriendNotice): string => {
  const name = nameOf(notice);
  switch (notice.event) {
    case "request":
      return name === "Someone" ? "Friend request" : `Friend request from ${name}`;
    case "accepted":
      return `Now friends with ${name}`;
    case "gift":
      return name === "Someone" ? "Gift from a friend" : `Gift from ${name}`;
    case "helpSpeedup": {
      const seconds = Math.floor(Number(notice.seconds) || 0);
      const building = buildingOf(notice);
      const place = building === "a building" ? "a job in your yard" : `your ${building}`;
      return seconds > 0 ? `${name} took ${formatCountdown(seconds)} off ${place}.` : `${name} sped up ${place}.`;
    }
    case "helpRepair": {
      const building = buildingOf(notice);
      return building === "a building" ? `${name} repaired a building in your yard.` : `${name} repaired your ${building}.`;
    }
    // Friend tests of a yard (beta 9 #4).
    case "baiterInvite":
      return `${name} invited you to test their yard (24 h).`;
    // Fame (beta 13): "Ark gave you fame: Helped me in battle", told to its receiver alone.
    case "fame":
      return typeof notice.reason === "string" && notice.reason !== "" ? `${name} gave you fame: ${notice.reason}` : `${name} gave you fame`;
    case "baiterTest": {
      const damage = Math.max(0, Math.floor(Number(notice.damage) || 0));
      return `${name} tested your yard: ${damage}% damage. Watch it in your Baiter.`;
    }
    default:
      return name === "Someone" ? "News from your friends." : `News from ${name}.`;
  }
};

/** A `friend` row's line: its one entry's words, or one line per entry if several came together. */
export const friendLineText = (jobs: readonly unknown[]): string => {
  const notices = jobs.filter((job): job is FriendNotice => typeof job === "object" && job !== null);
  if (notices.length === 0) return "News from your friends.";
  return notices.map(friendNoticeText).join(" · ");
};

/** The Friends tab a `friend` row opens when clicked: "gifts" for a gift, else none. */
/** The Baiter window tab a friend-test notice leads to, or null for any other notice (beta 9 #4). */
export const friendLineBaiter = (jobs: readonly unknown[]): BaiterView | null => {
  const events = jobs.map((job) => (typeof job === "object" && job !== null ? (job as FriendNotice).event : null));
  if (events.includes("baiterTest")) return "results";
  if (events.includes("baiterInvite")) return "invitedMe";
  return null;
};

export const friendLineTab = (jobs: readonly unknown[]): FriendsOpenTab | null =>
  jobs.some((job) => typeof job === "object" && job !== null && (job as FriendNotice).event === "gift") ? "gifts" : null;

/** Whether a "friend" line is all fame (beta 13): it wears the star, not the friends' faces. */
export const isFameLine = (jobs: readonly unknown[]): boolean =>
  jobs.length > 0 && jobs.every((job) => typeof job === "object" && job !== null && (job as FriendNotice).event === "fame");
