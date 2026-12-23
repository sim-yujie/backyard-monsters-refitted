// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Profile } from "@/api/profile";
import type { TitleEntry, TitleList } from "@/api/titles";
import { ApiError } from "@/api/http";
import { ownCard } from "@/api/ownPhoto";
import { openProfile, type ProfileApi } from "./ProfileDialog";
import { LOCKED_SHOWN, TITLE_ART, TITLE_TEXT, TitleChooser, type TitlesApi } from "./titles";

/**
 * Player titles (beta 12): the title on every player card (caps, its
 * rarity's colour), the own card that opens "Your card", and the title list
 * there (earned titles to pick, the worn one marked "Equipped", No title, a
 * few locked ones with how to earn them and More for the rest).
 */

const entry = (id: string, name: string, earned: boolean, rarity: TitleEntry["rarity"] = "common"): TitleEntry => ({
  id,
  name,
  how: `How to earn ${name}`,
  group: "event",
  rarity,
  earned,
  ...(earned && { earnedAt: 1 }),
});

const LIST: TitleList = {
  shown: "deep-diver",
  titles: [
    entry("wave-breaker", "Wave Breaker", true, "rare"),
    entry("overtimer", "Overtime", false, "legendary"),
    entry("last-one-standing", "Last One Standing", false),
    entry("brukkarg-breaker", "Brukkarg Breaker", false),
    entry("madness-master", "Madness Master", false),
    entry("frostmaw-slayer", "Frostmaw Slayer", false),
    entry("pumpkin-king", "Pumpkin King", false),
    entry("deep-diver", "Fireproof", true),
  ],
};

let container: HTMLElement;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const q = <T extends Element = HTMLElement>(selector: string): T | null => container.querySelector<T>(selector);
const all = (selector: string): HTMLElement[] => [...container.querySelectorAll<HTMLElement>(selector)];

const titlesApi = (list: TitleList = LIST, extra: Partial<TitlesApi> = {}): TitlesApi => ({
  fetchTitles: vi.fn(() => Promise.resolve(list)),
  showTitle: vi.fn((id: string | null) => Promise.resolve(id)),
  ...extra,
});

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
});

afterEach(() => {
  container.remove();
});

describe("title art", () => {
  it("every title in the catalogue has art", () => {
    for (const id of [
      "wave-breaker",
      "overtimer",
      "last-one-standing",
      "brukkarg-breaker",
      "madness-master",
      "frostmaw-slayer",
      "pumpkin-king",
      "turkey-wrangler",
      "present-hoarder",
      "krallen-keeper",
      "deep-diver",
      "pit-boss",
      "monster-mentor",
      "madness-king",
      "warchief",
      "last-bastion",
      "frostlord",
      "beastmaster",
      "juice-master",
      "top-of-the-heap",
      "empire-builder",
      "big-bang",
      "party-monster",
      "landlord",
      "night-watch",
      "warpath",
      "raider",
      "warlord",
      "veteran",
      "gold-cap",
      "moneybags",
      "zookeeper",
      "mad-scientist",
      "yard-saint",
      "gift-machine",
      "always-on",
      "nosy",
      "kozus-bane",
      "founder",
      "architect",
      "warden",
    ]) {
      expect(TITLE_ART[id], id).toBeDefined();
    }
  });
});

/** Opens the chooser in the container, loaded. */
const openChooser = async (api: TitlesApi, onChanged?: (title: unknown) => void): Promise<TitleChooser> => {
  const chooser = new TitleChooser({ api, ...(onChanged && { onChanged }) });
  container.append(chooser.element);
  await chooser.load();
  return chooser;
};

describe("the title list (Your card > Titles)", () => {
  it("lists earned titles to pick, the worn one Equipped, No title, and a few locked ones", async () => {
    await openChooser(titlesApi());
    const picks = all(".title-picker__pick");
    expect(picks.map((pick) => pick.querySelector(".title-picker__name")?.textContent)).toEqual([
      // After the winner titles (none here), so it is never below twenty others.
      TITLE_TEXT.none,
      "Wave Breaker",
      "Fireproof",
    ]);
    const on = q(".title-picker__pick--on");
    expect(on?.dataset["title"]).toBe("deep-diver");
    expect(on?.getAttribute("aria-pressed")).toBe("true");
    expect(on?.textContent).toContain(TITLE_TEXT.equipped);
    expect(all(".title-picker__item--locked")).toHaveLength(LOCKED_SHOWN);
    expect(q(".title-picker__how")?.textContent).toBe("How to earn Overtime");
    // Locked titles are not buttons.
    expect(q(".title-picker__item--locked button")).toBeNull();
  });

  it("each earned title wears its rarity's colour and word", async () => {
    await openChooser(titlesApi());
    const rare = q('.title-picker__pick[data-title="wave-breaker"]')!;
    expect(rare.querySelector(".title-picker__name")?.classList.contains("pcard-title--rare")).toBe(true);
    expect(rare.querySelector(".title-picker__rarity")?.textContent).toBe("Rare");
    const common = q('.title-picker__pick[data-title="deep-diver"]')!;
    expect(common.querySelector(".title-picker__name")?.classList.contains("pcard-title--common")).toBe(true);
    expect(common.querySelector(".title-picker__rarity")?.textContent).toBe("Common");
  });

  it("a staff title wears magma red and says Staff", async () => {
    await openChooser(titlesApi({ shown: null, titles: [{ ...entry("warden", "Warden", true, "staff"), group: "staff" }, ...LIST.titles] }));
    const staff = q('.title-picker__pick[data-title="warden"]')!;
    expect(staff.querySelector(".title-picker__name")?.classList.contains("pcard-title--staff")).toBe(true);
    expect(staff.querySelector(".title-picker__rarity")?.textContent).toBe("Staff");
  });

  it("More shows the rest of the locked titles", async () => {
    await openChooser(titlesApi());
    const more = q<HTMLButtonElement>(".title-picker__more")!;
    expect(more.textContent).toBe(TITLE_TEXT.more(2));
    more.click();
    expect(all(".title-picker__item--locked")).toHaveLength(6);
    expect(q(".title-picker__more")).toBeNull();
  });

  it("picking a title wears it at once and tells the card, rarity and all", async () => {
    const api = titlesApi();
    const changed = vi.fn();
    await openChooser(api, changed);
    q<HTMLButtonElement>('.title-picker__pick[data-title="wave-breaker"]')!.click();
    await flush();
    expect(api.showTitle).toHaveBeenCalledWith("wave-breaker");
    expect(changed).toHaveBeenCalledWith({ id: "wave-breaker", name: "Wave Breaker", rarity: "rare" });
    expect(q(".title-picker__pick--on")?.dataset["title"]).toBe("wave-breaker");
  });

  it("No title clears it", async () => {
    const api = titlesApi();
    const changed = vi.fn();
    await openChooser(api, changed);
    q<HTMLButtonElement>(".title-picker__pick--none")!.click();
    await flush();
    expect(api.showTitle).toHaveBeenCalledWith(null);
    expect(changed).toHaveBeenCalledWith(null);
    expect(q(".title-picker__pick--on")?.classList.contains("title-picker__pick--none")).toBe(true);
  });

  it("the worn one again does nothing", async () => {
    const api = titlesApi();
    await openChooser(api);
    q<HTMLButtonElement>(".title-picker__pick--on")!.click();
    await flush();
    expect(api.showTitle).not.toHaveBeenCalled();
  });

  it("a refusal says the server's words and keeps the old title", async () => {
    const api = titlesApi(LIST, {
      showTitle: vi.fn(() => Promise.reject(new ApiError("You have not earned that title yet.", { status: 400 }))),
    });
    await openChooser(api);
    q<HTMLButtonElement>('.title-picker__pick[data-title="wave-breaker"]')!.click();
    await flush();
    const note = q(".title-picker__note")!;
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe("You have not earned that title yet.");
    expect(q(".title-picker__pick--on")?.dataset["title"]).toBe("deep-diver");
  });

  it("a list that will not load says so", async () => {
    const api = titlesApi(LIST, { fetchTitles: vi.fn(() => Promise.reject(new Error("Could not reach the server"))) });
    await openChooser(api);
    expect(q(".title-picker__status--error")?.textContent).toBe(TITLE_TEXT.loadFailed);
  });
});

describe("titles in the profile window", () => {
  const profileOf = (extra: Partial<Profile> = {}): Profile => ({
    userid: 2503,
    username: "yardtester",
    pic: null,
    bio: "",
    photoVersion: null,
    stats: {
      level: 34,
      townHall: 8,
      empirePoints: 1,
      achievements: null,
      friends: 0,
      joined: null,
      alliance: null,
    },
    own: false,
    reported: false,
    photoState: null,
    ...extra,
  });
  const profileApi = (profile: Profile): ProfileApi => ({
    fetchProfile: vi.fn(() => Promise.resolve(profile)),
    saveBio: vi.fn((bio: string) => Promise.resolve(bio)),
    uploadPhoto: vi.fn(() => Promise.resolve(profile)),
    removePhoto: vi.fn(() => Promise.resolve(profile)),
    reportPhoto: vi.fn(() => Promise.resolve(false)),
  });

  it("another player's card: their name, the title under it in its rarity's colour; not a button", async () => {
    openProfile({
      container,
      userid: 2503,
      api: profileApi(profileOf({ title: { id: "deep-diver", name: "Fireproof", rarity: "legendary" }, banner: "backyard" })),
    });
    await flush();
    const card = q(".profile .pcard")!;
    expect(card.tagName).toBe("DIV");
    expect(card.querySelector(".pcard__name-text")?.textContent).toBe("yardtester");
    const title = card.querySelector(".pcard-title")!;
    expect(title.textContent).toBe("Fireproof");
    expect(title.classList.contains("pcard-title--legendary")).toBe(true);
    expect(card.querySelector<HTMLImageElement>(".pcard__banner")?.dataset["banner"]).toBe("backyard");
    expect(card.querySelector(".pcard__key")).toBeNull();
  });

  it("no title: nothing under the name", async () => {
    openProfile({ container, userid: 2503, api: profileApi(profileOf({ title: null })) });
    await flush();
    expect(q(".pcard-title")).toBeNull();
    expect(q(".pcard__title--none")).toBeNull();
  });

  it("the own card is a button into Your card; the preview is a plain card", async () => {
    const own = profileOf({ own: true, title: null });
    openProfile({ container, userid: 2503, api: profileApi(own), titlesApi: titlesApi() });
    await flush();
    const card = q<HTMLButtonElement>(".profile button.pcard--own")!;
    expect(card).not.toBeNull();
    expect(card.querySelector(".pcard__title--none")?.textContent).toBe("Pick a title");
    expect(card.querySelector(".pcard__key")).not.toBeNull();
    container.replaceChildren();
    openProfile({ container, userid: 2503, api: profileApi(own), asOthers: true });
    await flush();
    expect(q("button.pcard")).toBeNull();
    expect(q(".pcard__title--none")).toBeNull();
  });

  it("a title picked in Your card reaches the HUD chip's card and stays there", async () => {
    const own = profileOf({ own: true, title: null });
    openProfile({ container, userid: 2503, api: profileApi(own), titlesApi: titlesApi() });
    await flush();
    q<HTMLButtonElement>(".profile button.pcard--own")!.click();
    await flush();
    q<HTMLButtonElement>('.title-picker__pick[data-title="wave-breaker"]')!.click();
    await flush();
    expect(ownCard()?.title?.id).toBe("wave-breaker");
  });
});

describe("winner titles in the list", () => {
  const winner = (id: string, name: string, win?: TitleEntry["win"]): TitleEntry => ({
    ...entry(id, name, win !== undefined, "winner"),
    ...(win && { win }),
  });
  const list: TitleList = {
    shown: null,
    titles: [winner("warchief", "Warchief"), winner("last-bastion", "Last Bastion", { place: 2, event: "Wild Monster Invasion" }), ...LIST.titles],
  };

  it("a won one comes first with its place and event; wearing it hands the win on", async () => {
    const onChanged = vi.fn();
    const chooser = new TitleChooser({ api: titlesApi(list), onChanged });
    container.append(chooser.element);
    await chooser.load();
    const pick = all(".title-picker__pick")[0]!;
    expect(pick.dataset["title"]).toBe("last-bastion");
    expect(pick.classList.contains("title-picker__pick--winner")).toBe(true);
    expect(pick.querySelector(".pcard-win")?.textContent).toBe("#2 Wild Monster Invasion");
    pick.click();
    await flush();
    expect(onChanged).toHaveBeenCalledWith({ id: "last-bastion", name: "Last Bastion", rarity: "winner", win: { place: 2, event: "Wild Monster Invasion" } });
  });

  it("those still to win have their own part, apart from the titles to earn", async () => {
    const chooser = new TitleChooser({ api: titlesApi(list) });
    container.append(chooser.element);
    await chooser.load();
    expect(all(".title-picker__head").map((head) => head.textContent)).toEqual([TITLE_TEXT.toEarn, TITLE_TEXT.toWin]);
    const toWin = all(".title-picker__item--to-win");
    expect(toWin.map((row) => row.dataset["title"])).toEqual(["warchief"]);
    expect(toWin[0]!.textContent).toContain("How to earn Warchief");
    expect(all(".title-picker__item--locked")).toHaveLength(LOCKED_SHOWN + 1);
  });
});
