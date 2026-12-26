import type { IconName } from "./icons";

/**
 * The dashboard's pages (owner, 8 Nov 2026: rebuilt on Codex astra's
 * mock-up). Seven destinations in the menu: Home, Moderation, Player support,
 * Announcements, Events (30 Nov 2026), Game activity, Server health. A page with more than one
 * part shows its parts as tabs under its title; each part is a view, and the
 * address names the view, so a view can be linked and the browser's Back goes
 * to the view before:
 *
 * - `#chat`: a view.
 * - `#bugs?list=working`: a view with what it should show.
 * - `#support`: a page, shown at its first view.
 * - `?bug=12` (a Telegram alert's link, kept from before): the bug report, in
 *   the Bug reports view.
 * - `#inbox`, `#cases` (older links): the Moderation list.
 *
 * Views stay in the page while hidden, so what was typed, picked or opened in
 * one is still there on coming back; the scroll position is kept per view
 * ({@link ScrollMemory}).
 *
 * Beta 7's extra view Photo reports (player profile photos) is a tab of
 * Moderation, after the list. Events is its own page since 30 Nov 2026 (the
 * owner's "A Agenda" mock-up: one schedule for every event), no longer a tab
 * of Announcements.
 */

export const PAGES = [
  ["home", "Home", "home", ""],
  ["moderation", "Moderation", "shield", "Review reports, read a player’s history, and spot suspicious play."],
  ["support", "Player support", "support", "Help players with bugs, gifts and conversations."],
  ["announcements", "Announcements", "announce", "Write a message for players and see how it will look in the game."],
  ["events", "Events", "calendar", "Every event in one schedule. All times are Singapore time."],
  ["activity", "Game activity", "chart", "Player numbers and gameplay in one place."],
  ["server", "Server health", "server", "Game server, database, disk, backups and errors, each with when it was last checked."],
] as const satisfies readonly (readonly [string, string, IconName, string])[];

export type PageId = (typeof PAGES)[number][0];

/** Every view: its id, its tab's name, and its page. A page opens at its first view. */
export const VIEWS = [
  ["home", "Home", "home"],
  ["moderation", "Review", "moderation"],
  ["photos", "Photo reports", "moderation"],
  ["find", "Find a player", "moderation"],
  ["attacks", "Attack log", "moderation"],
  ["flagged", "Flagged", "moderation"],
  ["suspicious", "Suspicious play", "moderation"],
  // Player watch (owner 12 Dec 2026): live feeds of watched players, and the mouse check's switch.
  ["watch", "Watch", "moderation"],
  ["moderators", "Moderators", "moderation"],
  ["chatfilter", "Chat filter", "moderation"],
  ["modmail", "Moderator mail", "moderation"],
  ["bugs", "Bug reports", "support"],
  // The Discord bot (owner 26 Dec 2026): players' suggestions, then its switch and the tickets that are no bugs.
  ["suggestions", "Suggestions", "support"],
  ["discord", "Discord bot", "support"],
  ["shiny", "Give Shiny", "support"],
  ["chat", "Game chat", "support"],
  // The service account (owner 22 Dec 2026): its switch, what it left for the owner and everything it did.
  ["service", "Service account", "support"],
  ["announcements", "Announcements", "announcements"],
  // Server fund (owner 15 Dec 2026): the donations and server cost the Notice Board's News tab shows.
  ["serverfund", "Server fund", "announcements"],
  ["events", "Events", "events"],
  ["players", "Players", "activity"],
  ["activity", "Gameplay", "activity"],
  ["monsters", "Monsters", "activity"],
  ["health", "Server health", "server"],
] as const satisfies readonly (readonly [string, string, PageId])[];

export type ViewId = (typeof VIEWS)[number][0];

/**
 * Tabs kept under "More" at the end of a page's tab row, so Moderation's nine
 * fit on one line (neon, 1 Dec 2026): the lookups and settings used less
 * often. {@link PHONE_MORE_VIEWS} join them on a phone, where the row holds
 * three tabs and More.
 */
export const MORE_VIEWS: ReadonlySet<ViewId> = new Set<ViewId>(["attacks", "moderators", "chatfilter", "modmail"]);
export const PHONE_MORE_VIEWS: ReadonlySet<ViewId> = new Set<ViewId>(["photos", "find", "watch", "discord", "shiny", "chat", "service"]);

/** Older addresses, and page names that are not a view themselves. */
const ALIASES: Readonly<Record<string, ViewId>> = {
  inbox: "moderation",
  cases: "moderation",
  support: "bugs",
  server: "health",
  // Server health is one page since dash-v2c (8 Nov 2026); its old tabs'
  // addresses (Telegram alerts, the problems box) land on it.
  errors: "health",
  backups: "health",
  // Beta 7's Weekend events view was `#weekend`; weekends are on the Events
  // page since 30 Nov 2026.
  weekend: "events",
};

/**
 * Every name the address can carry after `#`: views, pages and older names.
 * No element may have one of these as its id, or a direct link (bookmark,
 * reload, Telegram alert) makes the browser jump down to that element and the
 * page title hides under the top bar (dash-fix, 9 Nov 2026).
 */
export const routeNames = (): string[] => [
  ...new Set([...VIEWS.map(([id]) => id), ...PAGES.map(([id]) => id), ...Object.keys(ALIASES)]),
];

/** A view's element id: `view-chat`, never `chat` (see {@link routeNames}). */
export const viewElementId = (id: ViewId): string => `view-${id}`;

export const isView = (name: string): name is ViewId => VIEWS.some(([id]) => id === name);

export const viewLabel = (id: ViewId): string => VIEWS.find(([v]) => v === id)![1];

export const pageOf = (id: ViewId): PageId => VIEWS.find(([v]) => v === id)![2];

export const pageLabel = (id: PageId): string => PAGES.find(([p]) => p === id)![1];

export const pageIcon = (id: PageId): IconName => PAGES.find(([p]) => p === id)![2];

export const pageLede = (id: PageId): string => PAGES.find(([p]) => p === id)![3];

/** A page's views, in tab order. */
export const pageViews = (id: PageId): ViewId[] => VIEWS.filter(([, , page]) => page === id).map(([v]) => v);

/** The view a page's menu link opens. */
export const pageHome = (id: PageId): ViewId => pageViews(id)[0]!;

export type ViewParams = Readonly<Record<string, string>>;

export interface Route {
  view: ViewId;
  /** What the view should show: `list=working`, `player=12`. */
  params: ViewParams;
  /** A bug report to open (`?bug=12`, or `#bugs?bug=12`). */
  bug: number | null;
}

const wholeId = (raw: string | null | undefined): number | null => {
  const n = Number(raw);
  return raw && Number.isSafeInteger(n) && n > 0 ? n : null;
};

/**
 * What the address asks for. An unknown or empty hash is Home, unless the
 * address names a bug report (then Bug reports).
 */
export const readRoute = (search: string, hash: string): Route => {
  const raw = hash.replace(/^#/, "");
  const at = raw.indexOf("?");
  const name = at >= 0 ? raw.slice(0, at) : raw;
  const params: Record<string, string> = {};
  if (at >= 0) {
    for (const [key, value] of new URLSearchParams(raw.slice(at + 1))) params[key] = value;
  }
  const bug = wholeId(params["bug"]) ?? wholeId(new URLSearchParams(search).get("bug"));
  delete params["bug"];
  const named = isView(name) ? name : (ALIASES[name] ?? null);
  const view: ViewId = named ?? (bug !== null ? "bugs" : "home");
  return { view, params, bug: view === "bugs" ? bug : null };
};

/** The hash for a view with what it should show: `#bugs?list=working`. Empty values are left out. */
export const viewHash = (view: ViewId, params: Readonly<Record<string, string | number | null | undefined>> = {}): string => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== "") query.set(key, String(value));
  }
  const text = query.toString();
  return `#${view}${text ? `?${text}` : ""}`;
};

/** Each view's scroll position, kept while the owner is in another view. */
export class ScrollMemory {
  private readonly at = new Map<ViewId, number>();

  save(view: ViewId, y: number): void {
    this.at.set(view, Math.max(0, Math.round(y)));
  }

  /** Where to put the page on coming back to a view: where it was, or the top. */
  restore(view: ViewId): number {
    return this.at.get(view) ?? 0;
  }
}
