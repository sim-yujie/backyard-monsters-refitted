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
const seen = vi.hoisted(() => ({ versions: [] as string[] }));
vi.mock("@/game/events/whatsNew", () => ({
  latestRelease: () => undefined,
  localSeen: () => null,
  markSeen: async (version: string) => {
    seen.versions.push(version);
  },
}));

const { newsPosters, newsTab, resetNewsTab } = await import("./newsTab");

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
    classic: () => false,
    phone: () => false,
    isNew: () => true,
    markSeen: () => undefined,
    claiming: () => null,
    claimLogin: async () => null,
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
  it("puts a gift to claim first, then What's new, the other announcements and the past updates", () => {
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
      ["past-updates", "past", null],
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
