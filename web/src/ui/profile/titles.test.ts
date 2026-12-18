// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Profile } from "@/api/profile";
import type { TitleEntry, TitleList } from "@/api/titles";
import { ApiError } from "@/api/http";
import { openProfile, type ProfileApi } from "./ProfileDialog";
import { LOCKED_SHOWN, TITLE_ART, TITLE_TEXT, openTitlePicker, ownTitleRow, titlePlate, type TitlesApi } from "./titles";

/**
 * Player titles in the profile (beta 12): the plate under the name in every
 * profile, the own profile's Change row, and the picker (earned titles to
 * pick, the shown one marked "Showing", No title, a few locked ones with how
 * to earn them and More for the rest).
 */

const entry = (id: string, name: string, earned: boolean): TitleEntry => ({
  id,
  name,
  how: `How to earn ${name}`,
  group: "event",
  earned,
  ...(earned && { earnedAt: 1 }),
});

const LIST: TitleList = {
  shown: "deep-diver",
  titles: [
    entry("wave-breaker", "Wave Breaker", true),
    entry("overtimer", "Overtimer", false),
    entry("last-one-standing", "Last One Standing", false),
    entry("brukkarg-breaker", "Brukkarg Breaker", false),
    entry("madness-master", "Madness Master", false),
    entry("frostmaw-slayer", "Frostmaw Slayer", false),
    entry("pumpkin-king", "Pumpkin King", false),
    entry("deep-diver", "Deep Diver", true),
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

describe("the title plate", () => {
  it("shows the art and the name", () => {
    const plate = titlePlate({ id: "deep-diver", name: "Deep Diver" });
    expect(plate.querySelector(".title-plate__name")?.textContent).toBe("Deep Diver");
    expect(plate.querySelector(".title-art img")).not.toBeNull();
    expect(plate.dataset["title"]).toBe("deep-diver");
  });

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
      "beastmaster",
      "juice-master",
      "top-of-the-heap",
      "empire-builder",
      "big-bang",
      "party-monster",
      "landlord",
    ]) {
      expect(TITLE_ART[id], id).toBeDefined();
    }
  });
});

describe("the picker", () => {
  it("lists earned titles to pick, the shown one marked, No title, and a few locked ones", async () => {
    openTitlePicker({ container, api: titlesApi() });
    await flush();
    const picks = all(".title-picker__pick");
    expect(picks.map((pick) => pick.querySelector(".title-picker__name")?.textContent)).toEqual([
      "Wave Breaker",
      "Deep Diver",
      TITLE_TEXT.none,
    ]);
    const on = q(".title-picker__pick--on");
    expect(on?.dataset["title"]).toBe("deep-diver");
    expect(on?.getAttribute("aria-pressed")).toBe("true");
    expect(on?.textContent).toContain(TITLE_TEXT.showing);
    expect(all(".title-picker__item--locked")).toHaveLength(LOCKED_SHOWN);
    expect(q(".title-picker__how")?.textContent).toBe("How to earn Overtimer");
    // Locked titles are not buttons.
    expect(q(".title-picker__item--locked button")).toBeNull();
  });

  it("More shows the rest of the locked titles", async () => {
    openTitlePicker({ container, api: titlesApi() });
    await flush();
    const more = q<HTMLButtonElement>(".title-picker__more")!;
    expect(more.textContent).toBe(TITLE_TEXT.more(2));
    more.click();
    expect(all(".title-picker__item--locked")).toHaveLength(6);
    expect(q(".title-picker__more")).toBeNull();
  });

  it("picking a title shows it, tells the profile and closes", async () => {
    const api = titlesApi();
    const changed = vi.fn();
    openTitlePicker({ container, api, onChanged: changed });
    await flush();
    q<HTMLButtonElement>('.title-picker__pick[data-title="wave-breaker"]')!.click();
    await flush();
    expect(api.showTitle).toHaveBeenCalledWith("wave-breaker");
    expect(changed).toHaveBeenCalledWith({ id: "wave-breaker", name: "Wave Breaker" });
    expect(q(".title-picker-popup")).toBeNull();
  });

  it("No title clears it", async () => {
    const api = titlesApi();
    const changed = vi.fn();
    openTitlePicker({ container, api, onChanged: changed });
    await flush();
    q<HTMLButtonElement>(".title-picker__pick--none")!.click();
    await flush();
    expect(api.showTitle).toHaveBeenCalledWith(null);
    expect(changed).toHaveBeenCalledWith(null);
  });

  it("the shown one again just closes, without a call", async () => {
    const api = titlesApi();
    openTitlePicker({ container, api });
    await flush();
    q<HTMLButtonElement>(".title-picker__pick--on")!.click();
    await flush();
    expect(api.showTitle).not.toHaveBeenCalled();
    expect(q(".title-picker-popup")).toBeNull();
  });

  it("a refusal stays open with the server's words", async () => {
    const api = titlesApi(LIST, {
      showTitle: vi.fn(() => Promise.reject(new ApiError("You have not earned that title yet.", { status: 400 }))),
    });
    openTitlePicker({ container, api });
    await flush();
    q<HTMLButtonElement>('.title-picker__pick[data-title="wave-breaker"]')!.click();
    await flush();
    const note = q(".title-picker__note")!;
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe("You have not earned that title yet.");
    expect(q(".title-picker-popup")).not.toBeNull();
  });

  it("a list that will not load says so", async () => {
    const api = titlesApi(LIST, { fetchTitles: vi.fn(() => Promise.reject(new Error("Could not reach the server"))) });
    openTitlePicker({ container, api });
    await flush();
    expect(q(".title-picker__status--error")?.textContent).toBe(TITLE_TEXT.loadFailed);
  });
});

describe("the own title row", () => {
  it("shows No title, then the picked title after Change", async () => {
    const api = titlesApi({ ...LIST, shown: null });
    const changed = vi.fn();
    container.append(ownTitleRow({ title: null, container, api, onChanged: changed }));
    expect(q(".title-row__none")?.textContent).toBe(TITLE_TEXT.none);
    q<HTMLButtonElement>(".title-row__change")!.click();
    await flush();
    q<HTMLButtonElement>('.title-picker__pick[data-title="deep-diver"]')!.click();
    await flush();
    expect(q(".title-row .title-plate__name")?.textContent).toBe("Deep Diver");
    expect(q(".title-row__none")).toBeNull();
    expect(changed).toHaveBeenCalledWith({ id: "deep-diver", name: "Deep Diver" });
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

  it("another player's title sits under their name; no Change", async () => {
    openProfile({ container, userid: 2503, api: profileApi(profileOf({ title: { id: "deep-diver", name: "Deep Diver" } })) });
    await flush();
    const who = q(".profile__who")!;
    expect(who.children[0]?.classList.contains("profile__name")).toBe(true);
    expect(who.children[1]?.classList.contains("title-plate")).toBe(true);
    expect(q(".title-plate__name")?.textContent).toBe("Deep Diver");
    expect(q(".title-row__change")).toBeNull();
  });

  it("no title: nothing under the name", async () => {
    openProfile({ container, userid: 2503, api: profileApi(profileOf({ title: null })) });
    await flush();
    expect(q(".title-plate")).toBeNull();
    expect(q(".title-row")).toBeNull();
  });

  it("the own profile's editor has the Change row; the preview shows only the plate", async () => {
    const own = profileOf({ own: true, title: { id: "deep-diver", name: "Deep Diver" } });
    openProfile({ container, userid: 2503, api: profileApi(own), titlesApi: titlesApi() });
    await flush();
    expect(q(".title-row .title-plate__name")?.textContent).toBe("Deep Diver");
    expect(q(".title-row__change")).not.toBeNull();
    container.replaceChildren();
    openProfile({ container, userid: 2503, api: profileApi(own), asOthers: true });
    await flush();
    expect(q(".title-row")).toBeNull();
    expect(q(".title-plate__name")?.textContent).toBe("Deep Diver");
  });
});
