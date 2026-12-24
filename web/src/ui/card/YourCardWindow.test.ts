// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BannerList } from "@/api/banners";
import { ownCard, recordOwnProfile, resetOwnPhoto } from "@/api/ownPhoto";
import type { Profile } from "@/api/profile";
import type { TitleList } from "@/api/titles";
import { ApiError } from "@/api/http";
import { openYourCard, YOUR_CARD_TEXT, type BannersApi } from "./YourCardWindow";
import type { ShowcaseApi } from "./showcase";
import type { TitlesApi } from "@/ui/profile/titles";

/**
 * "Your card" (beta 12): the card large on top, Titles, Banners and (beta 13)
 * Showcase tabs; a
 * change redraws the card, tells the HUD's chip and the opener.
 */

const PROFILE: Profile = {
  userid: 2503,
  username: "yardtester",
  pic: null,
  bio: "",
  photoVersion: null,
  stats: { level: 38, townHall: 8, empirePoints: 1, achievements: null, friends: 0, joined: null, alliance: "Justice League" },
  own: true,
  reported: false,
  photoState: null,
  title: { id: "deep-diver", name: "Fireproof", rarity: "common" },
  banner: "backyard",
};

const TITLES: TitleList = {
  shown: "deep-diver",
  titles: [
    { id: "deep-diver", name: "Fireproof", how: "Pass the Descent", group: "inferno", rarity: "common", earned: true, earnedAt: 1 },
    { id: "overtimer", name: "Overtime", how: "Beat Bonus wave 1", group: "event", rarity: "legendary", earned: true, earnedAt: 2 },
    { id: "beastmaster", name: "Beastmaster", how: "Evolve all three", group: "feat", rarity: "legendary", earned: false },
  ],
};

const BANNERS: BannerList = {
  equipped: "backyard",
  banners: [
    { id: "backyard", name: "The Backyard", how: "Every player's first banner", owned: true },
    { id: "frost-throne", name: "Frost Throne", how: "Clear Frostmaw's throne", owned: false },
  ],
};

let container: HTMLElement;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const q = <T extends Element = HTMLElement>(selector: string): T | null => container.querySelector<T>(selector);

const titlesApi = (): TitlesApi => ({
  fetchTitles: vi.fn(() => Promise.resolve(TITLES)),
  showTitle: vi.fn((id: string | null) => Promise.resolve(id)),
});
const bannersApi = (extra: Partial<BannersApi> = {}): BannersApi => ({
  fetchBanners: vi.fn(() => Promise.resolve(BANNERS)),
  equipBanner: vi.fn((id: string) => Promise.resolve(id)),
  ...extra,
});

const showcaseApi = (): ShowcaseApi => ({
  state: vi.fn(() =>
    Promise.resolve({
      achievements: [{ id: 22, name: "Top of the Heap", description: "", shiny: 25, status: "earned" as const, progress: { value: 1, target: 1 } }],
      earned: 1,
      total: 1,
      shinyEarned: 25,
      fresh: [],
    }),
  ),
  save: vi.fn(() => Promise.resolve([])),
});

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
});

afterEach(() => {
  container.remove();
  resetOwnPhoto();
});

const open = async (options: Partial<Parameters<typeof openYourCard>[0]> = {}) => {
  const window = openYourCard({ container, userid: 2503, profile: PROFILE, titlesApi: titlesApi(), bannersApi: bannersApi(), showcaseApi: showcaseApi(), ...options });
  await window.load();
  await flush();
  return window;
};

describe("Your card", () => {
  it("the card large on top (not a button), then Titles, Banners and Showcase, Titles first", async () => {
    await open();
    const card = q(".ycard__card .pcard--large")!;
    expect(card.tagName).toBe("DIV");
    expect(card.querySelector(".pcard-title")?.textContent).toBe("Fireproof");
    const tabs = [...container.querySelectorAll<HTMLElement>(".ycard__tabs [role=tab]")];
    expect(tabs.map((tab) => tab.textContent)).toEqual([YOUR_CARD_TEXT.titles, YOUR_CARD_TEXT.banners, YOUR_CARD_TEXT.showcase]);
    expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");
    expect(q<HTMLElement>("#ycard-pane-titles")!.hidden).toBe(false);
    expect(q<HTMLElement>("#ycard-pane-banners")!.hidden).toBe(true);
    // The card and the tabs are the window's head: only the list scrolls.
    expect(q(".panel__head .ycard__card")).not.toBeNull();
    expect(q(".panel__head .ycard__tabs")).not.toBeNull();
    expect(q(".panel__body .title-picker")).not.toBeNull();
  });

  it("picking a title redraws the card in its rarity's colour and tells the chip and the opener", async () => {
    recordOwnProfile(PROFILE);
    const changed = vi.fn();
    await open({ onChanged: changed });
    q<HTMLButtonElement>('.title-picker__pick[data-title="overtimer"]')!.click();
    await flush();
    const title = q(".ycard__card .pcard-title")!;
    expect(title.textContent).toBe("Overtime");
    expect(title.classList.contains("pcard-title--legendary")).toBe(true);
    expect(changed).toHaveBeenCalledWith({ title: { id: "overtimer", name: "Overtime", rarity: "legendary" }, banner: "backyard", showcase: [] });
    expect(ownCard()?.title?.id).toBe("overtimer");
  });

  it("a winners' card has its pearl edge in the list too, owned or still to win", async () => {
    const list: BannerList = {
      equipped: "backyard",
      banners: [
        BANNERS.banners[0]!,
        { id: "warchief", name: "Warchief", how: "Finish top 5 in Brukkarg War", owned: true },
        { id: "frostlord", name: "Frostlord", how: "Be one of the first 5", owned: false },
      ],
    };
    await open({ tab: "banners", bannersApi: bannersApi({ fetchBanners: vi.fn(() => Promise.resolve(list)) }) });
    expect([...container.querySelectorAll<HTMLElement>(".ycard-banner--pearl")].map((tile) => tile.dataset["banner"])).toEqual(["warchief", "frostlord"]);
  });

  it("Banners shows the owned banners to equip, then the ones to earn with how, not buttons", async () => {
    await open({ tab: "banners" });
    const tiles = [...container.querySelectorAll<HTMLElement>("button.ycard-banner")];
    expect(tiles.map((tile) => tile.dataset["banner"])).toEqual(["backyard"]);
    expect(tiles[0]!.getAttribute("aria-pressed")).toBe("true");
    expect(tiles[0]!.textContent).toContain(YOUR_CARD_TEXT.equipped);
    const locked = [...container.querySelectorAll<HTMLElement>(".ycard-banner--locked")];
    expect(locked.map((tile) => [tile.tagName, tile.dataset["banner"]])).toEqual([["DIV", "frost-throne"]]);
    expect(locked[0]!.textContent).toContain("Clear Frostmaw's throne");
    expect(q(".ycard-banners__count")?.textContent).toBe("1 / 2 collected");
  });

  it("the showcase: the card invites to pin, its medals open the tab, and a pin shows on the card and to the opener", async () => {
    const changed = vi.fn();
    const window = await open({ showcaseApi: showcaseApi(), onChanged: changed });
    expect(container.querySelectorAll(".ycard__card .sc-medal--empty")).toHaveLength(3);
    q<HTMLButtonElement>(".ycard__card .sc-row--edit")!.click();
    expect(q<HTMLElement>("#ycard-pane-showcase")!.hidden).toBe(false);
    q<HTMLButtonElement>('.sc-pick[data-achievement="22"]')!.click();
    await flush();
    const pinned = [{ id: 22, name: "Top of the Heap", shiny: 25 }];
    expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ showcase: pinned }));
    expect(container.querySelectorAll(".ycard__card .sc-medal")).toHaveLength(1);
    window.popup.close();
  });

  it("equipping a banner sends it, redraws the card, and a refusal says the server's words", async () => {
    const api = bannersApi({
      fetchBanners: vi.fn(() =>
        Promise.resolve({
          equipped: "backyard",
          banners: [BANNERS.banners[0]!, { ...BANNERS.banners[1]!, owned: true }],
        }),
      ),
    });
    const changed = vi.fn();
    await open({ tab: "banners", bannersApi: api, onChanged: changed });
    q<HTMLButtonElement>('.ycard-banner[data-banner="frost-throne"]')!.click();
    await flush();
    expect(api.equipBanner).toHaveBeenCalledWith("frost-throne");
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ banner: "frost-throne" }));
    expect(q('.ycard-banner[data-banner="frost-throne"]')!.getAttribute("aria-pressed")).toBe("true");

    vi.mocked(api.equipBanner).mockRejectedValueOnce(new ApiError("You do not own that banner yet.", { status: 400 }));
    q<HTMLButtonElement>('.ycard-banner[data-banner="backyard"]')!.click();
    await flush();
    expect(q("#ycard-pane-banners .title-picker__note")?.textContent).toBe("You do not own that banner yet.");
  });

  it("reads the profile when the opener has none", async () => {
    const fetchProfile = vi.fn(() => Promise.resolve(PROFILE));
    const window = openYourCard({ container, userid: 2503, titlesApi: titlesApi(), bannersApi: bannersApi(), showcaseApi: showcaseApi(), profileApi: { fetchProfile } });
    await window.load();
    expect(fetchProfile).toHaveBeenCalledWith(2503);
    expect(q(".pcard__name-text")?.textContent).toBe("yardtester");
  });
});
