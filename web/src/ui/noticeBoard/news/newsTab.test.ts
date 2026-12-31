// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Announcement } from "@/api/announcements";
import type { ChangelogRelease } from "@/data/changelog";
import type { YardMounts } from "@/game/yard/yardPlugins";
import type { BoardContext } from "../contract";

const api = vi.hoisted(() => ({ dismissed: [] as number[], claimed: [] as number[], list: [] as unknown[] }));
vi.mock("@/api/announcements", () => ({
  fetchAnnouncements: async () => ({ error: 0, announcements: api.list }),
  dismissAnnouncement: async (id: number) => {
    api.dismissed.push(id);
    return { error: 0 };
  },
  claimAnnouncementGift: async (id: number) => {
    api.claimed.push(id);
    return { error: 0, shiny: 25, already: false };
  },
  announcementImageUrl: (id: number) => `/img/${id}`,
}));
const fundApi = vi.hoisted(() => ({ fund: null as unknown }));
vi.mock("@/api/serverFund", () => ({ fetchServerFund: async () => ({ error: 0, fund: fundApi.fund }) }));
const support = vi.hoisted(() => ({ opened: 0 }));
vi.mock("@/ui/support/SupportPanel", () => ({
  openSupportPanel: () => {
    support.opened++;
    return {};
  },
}));
const seen = vi.hoisted(() => ({ versions: [] as string[] }));
vi.mock("@/game/events/whatsNew", () => ({
  latestRelease: () => undefined,
  localSeen: () => null,
  markSeen: async (version: string) => {
    seen.versions.push(version);
  },
}));

const { PAST_BUGLES, dollars, fundWords, newsPosters, newsTab, resetNewsTab } = await import("./newsTab");

/**
 * The Notice Board's News tab (beta 12): What's new as a newspaper that marks
 * the release seen when shown, each announcement as a poster (its picture or
 * a template, its gift's Claim) dismissed when shown, and Past updates.
 */

const release = (version: string, cards = 4): ChangelogRelease => ({
  version,
  title: `Beta ${version}`,
  cards: Array.from({ length: cards }, (_, i) => ({ image: `/whats-new/${version}-${i}.webp`, title: `Card ${i}`, text: "Words." })),
});

const announcement = (over: Partial<Announcement> = {}): Announcement => ({
  id: 7,
  title: "Sorry for the hiccup!",
  body: "The server was down.\nHere is a thank-you.",
  imageIds: [],
  shownFrom: "2030-01-07T08:00:00Z",
  endsAt: null,
  dismissed: false,
  ...over,
});

const ctxOf = (): BoardContext => {
  const modal = document.createElement("div");
  document.body.append(modal);
  return {
    mounts: { overlay: { modal } } as unknown as YardMounts,
    view: null,
    quests: null,
    now: () => 0,
    phone: () => false,
    isNew: () => true,
    markSeen: () => undefined,
    claiming: () => null,
    claimLogin: async () => null,
    claimAll: async () => undefined,
    claimQuest: async () => null,
    claimBonus: async () => null,
    swapQuest: async () => null,
    alerts: { list: [], failed: false, unread: 0, load: async () => undefined, markRead: async () => undefined },
    open: () => undefined,
    close: () => undefined,
    changed: () => undefined,
  };
};

afterEach(() => {
  resetNewsTab();
  api.dismissed = [];
  api.claimed = [];
  seen.versions = [];
  document.body.replaceChildren();
});

describe("the News tab's posters", () => {
  it("puts a gift to claim first, then What's new, the other announcements and the past Bugles", () => {
    const posters = newsPosters(
      [announcement({ id: 2, imageIds: [5] }), announcement(), announcement({ id: 8, shiny: 5 })],
      false,
      [release("12"), release("11")],
    );
    expect(posters.map((one) => [one.id, one.kind, one.newKey ?? null])).toEqual([
      ["news-8", "gift", "news:8"],
      ["whats-new", "whatsnew", "whatsnew:12"],
      ["news-2", "notice", "news:2"],
      ["news-7", "notice", "news:7"],
      ["bugle-11", "whatsnew", null],
    ]);
    expect(posters[2]!.size).toBe("wide");
  });

  it("marks the release seen once when its newspaper is shown, as the pop-up did", () => {
    const ctx = ctxOf();
    const [paper] = newsPosters(null, false, [release("12")]);
    const body = paper!.build(ctx);
    paper!.build(ctx);
    expect(seen.versions).toEqual(["12"]);
    expect(body.querySelector(".nb-paper__headline")?.textContent).toBe("Card 0");
    expect(body.querySelectorAll(".nb-paper__small").length).toBe(3);
    expect(body.textContent).toContain("Read");
  });

  it("dismisses an announcement once when its poster is shown, not one dismissed already", () => {
    const ctx = ctxOf();
    const posters = newsPosters([announcement({ id: 1 }), announcement({ id: 2, dismissed: true })], false, []);
    for (const poster of posters) poster.build(ctx);
    posters[0]!.build(ctx);
    expect(api.dismissed).toEqual([1]);
  });

  it("draws a gift's Claim on its poster, which claims it", async () => {
    const ctx = ctxOf();
    const [gift] = newsPosters([announcement({ shiny: 25, glimmers: 100 })], false, []);
    expect(gift!.kind).toBe("gift");
    const body = gift!.build(ctx);
    expect(body.querySelector(".nb-notice__art--gift")).not.toBeNull();
    body.querySelector<HTMLButtonElement>(".announcement-gift__claim")!.click();
    await vi.waitFor(() => expect(api.claimed).toEqual([7]));
  });

  it("shows an announcement's own picture, or the sealed letter without one", () => {
    const ctx = ctxOf();
    const [picture, letter] = newsPosters([announcement({ id: 3, imageIds: [9] }), announcement({ id: 4 })], false, []);
    expect(picture!.build(ctx).querySelector<HTMLImageElement>(".nb-notice__photo")?.getAttribute("src")).toBe("/img/9");
    expect(letter!.build(ctx).querySelector(".nb-notice__art--letter")).not.toBeNull();
  });
});

describe("the announcement's small card (owner, 20 Dec 2026)", () => {
  const LONG = "First words.\n\nMore of them.\n\nThe very last words.";
  /** A page where the card's words need `lines` lines of 20 px and the card shows two. */
  const card = async (lines: number, over: Partial<Announcement> = {}) => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly run: () => void) {}
        observe(target: HTMLElement): void {
          Object.defineProperty(target, "scrollHeight", { value: lines * 20 });
          Object.defineProperty(target, "clientHeight", { value: Math.min(2, lines) * 20 });
          this.run();
        }
        disconnect(): void {}
      },
    );
    api.list = [announcement({ id: 21, title: "3 months!", body: LONG, ...over })];
    const ctx = ctxOf();
    newsTab.posters(ctx);
    await vi.waitFor(() => expect(newsTab.posters(ctx).some((one) => one.id === "news-21")).toBe(true));
    const body = newsTab.posters(ctx).find((one) => one.id === "news-21")!.build(ctx);
    const board = document.createElement("div");
    board.className = "nb__board";
    const frame = document.createElement("div");
    frame.className = "nb";
    frame.append(board);
    board.append(body);
    ctx.mounts.overlay.modal.append(frame);
    return { body, more: body.querySelector<HTMLButtonElement>(".nb-notice__more")! };
  };
  const big = (): HTMLElement | null => document.querySelector(".nb-notice-big");
  afterEach(() => vi.unstubAllGlobals());

  it("has Read more when the words are cut off, and it opens them in full", async () => {
    const { more } = await card(5);
    expect(more.hidden).toBe(false);
    expect(big()).toBeNull();
    more.click();
    expect(document.querySelectorAll(".nb-notice-big")).toHaveLength(1);
    expect(big()!.textContent).toContain("The very last words.");
  });

  it("has no button when the words fit", async () => {
    const { more } = await card(2);
    expect(more.hidden).toBe(true);
  });

  it("opens from anywhere on it, but not from Claim", async () => {
    const { body } = await card(1, { shiny: 200 });
    body.querySelector<HTMLButtonElement>(".announcement-gift__claim")!.click();
    expect(big()).toBeNull();
    body.querySelector<HTMLElement>(".nb-notice__text")!.click();
    expect(big()).not.toBeNull();
  });
});

describe("the past updates (owner, 15 Dec 2026)", () => {
  const releases = Array.from({ length: 9 }, (_, i) => release(String(12 - i)));

  it("gives each of the 6 releases before the newest its own Bugle, newest first, and piles the rest", () => {
    const ids = newsPosters([], false, releases).map((one) => one.id);
    expect(PAST_BUGLES).toBe(6);
    expect(ids).toEqual(["whats-new", "bugle-11", "bugle-10", "bugle-9", "bugle-8", "bugle-7", "bugle-6", "older-updates"]);
  });

  it("today's 8 releases: What's new, 6 past Bugles and a pile of one", () => {
    const eight = releases.slice(1);
    const posters = newsPosters([], false, eight);
    expect(posters.filter((one) => one.id.startsWith("bugle-")).length).toBe(6);
    const pile = posters.at(-1)!;
    expect(pile.id).toBe("older-updates");
    expect(pile.build(ctxOf()).querySelector(".nb-poster__sub")?.textContent).toBe("Beta 4");
  });

  it("no pile while there are 7 releases or fewer", () => {
    expect(newsPosters([], false, releases.slice(0, 7)).map((one) => one.id).at(-1)).toBe("bugle-6");
  });

  it("a past Bugle is the same newspaper, never NEW, and does not mark its release seen", () => {
    const [, past] = newsPosters(null, false, releases);
    expect(past!.newKey ?? null).toBeNull();
    expect(past!.size).toBe("big");
    const body = past!.build(ctxOf());
    expect(body.querySelector(".nb-paper__name")?.textContent).toBe("The Backyard Bugle");
    expect(body.querySelector(".nb-paper__issue")?.textContent).toBe("Beta 11");
    expect(body.querySelectorAll(".nb-paper__small").length).toBe(3);
    expect(seen.versions).toEqual([]);
  });
});

describe("the server fund (owner, 15 Dec 2026)", () => {
  const fund = (donated: number, goal = 30) => ({ goal, donated, month: "2026-12" });

  it("says how far short this month is", () => {
    expect(fundWords(fund(18))).toEqual({ paid: false, line: "$18 of $30 this month — $12 short", extra: null });
    expect(fundWords(fund(0))).toEqual({ paid: false, line: "$0 of $30 this month — $30 short", extra: null });
    expect(fundWords(fund(12.5))).toEqual({ paid: false, line: "$12.50 of $30 this month — $17.50 short", extra: null });
  });

  it("paid for: thanks, and any extra toward next month", () => {
    expect(fundWords(fund(30))).toEqual({ paid: true, line: "This month's server is paid for. Thank you!", extra: null });
    expect(fundWords(fund(42))).toEqual({ paid: true, line: "This month's server is paid for. Thank you!", extra: "+$12 toward next month" });
    expect(dollars(5.5)).toBe("$5.50");
  });

  it("comes right after What's new, before the announcements; none without a goal", () => {
    const list = [announcement({ id: 2 })];
    expect(newsPosters(list, false, [release("12")], fund(18)).map((one) => one.id)).toEqual(["whats-new", "server-fund", "news-2"]);
    expect(newsPosters(list, false, [release("12")], null).map((one) => one.id)).toEqual(["whats-new", "news-2"]);
    expect(newsPosters(list, false, [release("12")], fund(5, 0)).map((one) => one.id)).toEqual(["whats-new", "news-2"]);
  });

  it("draws the bar full and gold when paid, and its button opens the Support panel", () => {
    const [, paid] = newsPosters(null, false, [release("12")], fund(42));
    const body = paid!.build(ctxOf());
    expect(body.classList.contains("nb-fund--paid")).toBe(true);
    expect(body.querySelector<HTMLElement>(".nb-bar__fill")?.style.width).toBe("100%");
    expect(body.querySelector(".nb-fund__extra")?.textContent).toBe("+$12 toward next month");
    const [, short] = newsPosters(null, false, [release("12")], fund(18));
    const shortBody = short!.build(ctxOf());
    expect(shortBody.querySelector<HTMLElement>(".nb-bar__fill")?.style.width).toBe("60%");
    shortBody.querySelector<HTMLButtonElement>(".nb-fund__help")!.click();
    expect(support.opened).toBe(1);
  });

  it("the tab reads the fund with the news and shows its card", async () => {
    fundApi.fund = fund(18);
    const ctx = ctxOf();
    newsTab.posters(ctx);
    await vi.waitFor(() => expect(newsTab.posters(ctx).some((one) => one.id === "server-fund")).toBe(true));
    fundApi.fund = null;
  });
});

describe("the News tab", () => {
  it("takes over the What's new and announcement pop-ups", () => {
    expect(newsTab.takesOver).toEqual(["whatsNew", "announcements"]);
  });

  it("reads the announcements when first counted, then shows them", async () => {
    api.list = [announcement({ id: 11 })];
    const ctx = ctxOf();
    newsTab.posters(ctx);
    await vi.waitFor(() => expect(newsTab.posters(ctx).some((one) => one.id === "news-11")).toBe(true));
  });
});
