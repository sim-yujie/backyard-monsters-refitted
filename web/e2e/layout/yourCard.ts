import type { Page, Route } from "@playwright/test";

/**
 * "Your card" and the profile at their fullest (beta 13): thirty banners,
 * every title and achievement earned or shown as such, a winner title, three
 * pinned medals and the longest names an account can have. The real answers
 * are changed on their way to the page: no account has all of this, and a new
 * one has nothing (the `your-card` case, the empty state).
 */

/** About how many banners the game will have. */
const BANNERS = 30;

const LONG = {
  // USERNAME_MAX_LENGTH, wide letters.
  username: "MWMWMWMWMWMW",
  alliance: "Wild Monster Wranglers",
  how: "Finish top 5 in Wild Monster Invasion, the last wave and all",
} as const;

/** The achievements with the longest names; 40 waits for its painted medal. */
const PINNED = [
  { id: 5, name: "Champion of Champions", shiny: 25 },
  { id: 36, name: "Mushroom Hunter", shiny: 10 },
  { id: 40, name: "Full Cage", shiny: 20 },
];

interface Listed {
  readonly id: string;
  readonly rarity?: string;
  readonly earned?: boolean;
  readonly [key: string]: unknown;
}

/** The parts of the four answers that change. */
interface Answers {
  readonly profile: { username: string; title: unknown; showcase: unknown; stats: { alliance: string; level: number; fame: number } };
  titles: Listed[];
  shown: string;
  readonly banners: Listed[];
  readonly report: { fresh: unknown[]; readonly achievements: { readonly hidden?: true; status: string }[] };
}

/** The four answers, by address (the yard's calls add a query). */
const PROFILE = /\/bm\/profile\/\d+(\?|$)/;
const TITLES = /\/bm\/titles(\?|$)/;
const OWNED = /\/bm\/banners(\?|$)/;
const EARNED = /\/bm\/yard\/achievements\/state(\?|$)/;

const change =
  (edit: (body: Answers) => void) =>
  async (route: Route): Promise<void> => {
    const response = await route.fetch();
    const body = (await response.json()) as Answers;
    edit(body);
    await route.fulfill({ response, json: body });
  };

export interface BusyCardOptions {
  /** Keep the account's own name and alliance (for pictures). */
  readonly ownNames?: boolean;
}

/** From now on this page's player has the fullest card. */
export const fillCard = async (page: Page, options: BusyCardOptions = {}): Promise<void> => {
  await page.route(PROFILE, change(({ profile }) => {
    if (!options.ownNames) {
      profile.username = LONG.username;
      profile.stats.alliance = LONG.alliance;
    }
    profile.stats.level = 100;
    profile.stats.fame = 1234;
    profile.title = { id: "last-bastion", name: "Last Bastion", rarity: "winner", win: { place: 1, event: "Wild Monster Invasion" } };
    profile.showcase = PINNED;
  }));
  await page.route(TITLES, change((body) => {
    const win = { place: 1, event: "Wild Monster Invasion" };
    body.titles = body.titles.map((title, index) =>
      title.id === "last-bastion" ? { ...title, earned: true, win } : { ...title, earned: title.earned || (title.rarity !== "winner" && index % 2 === 0) },
    );
    body.shown = "last-bastion";
  }));
  await page.route(OWNED, change((body) => {
    for (let index = body.banners.length; index < BANNERS; index += 1) {
      body.banners.push({ id: `layout-${index}`, name: index % 3 === 0 ? "Frostmaw's Throne" : "Golden Mushroom", how: LONG.how, owned: index < 10 });
    }
  }));
  await page.route(EARNED, change(({ report }) => {
    report.fresh = [];
    for (const entry of report.achievements) if (!entry.hidden) entry.status = "earned";
  }));
};

/** The account's own answers again, for the windows after it. */
export const emptyCard = async (page: Page): Promise<void> => {
  for (const url of [PROFILE, TITLES, OWNED, EARNED]) await page.unroute(url);
};
