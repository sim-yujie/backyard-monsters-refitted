// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Profile } from "@/api/profile";
import { ApiError } from "@/api/http";
import { cropSquare, MAX_ZOOM } from "./PhotoCropper";
import {
  BIO_SAVED,
  LOAD_FAILED,
  NO_BIO,
  PHOTO_HIDDEN,
  REPORT_ASK,
  REPORTED,
  openProfile,
  photoNote,
  pictureOf,
  type ProfileApi,
} from "./ProfileDialog";

/**
 * The profile window, driven through its DOM with the calls stubbed: the
 * critter when there is no photo, the photo when there is, stats as icons,
 * the own bio editor and photo buttons with their notes, and the report step
 * on someone else's photo.
 */

const profileOf = (extra: Partial<Profile> = {}): Profile => ({
  userid: 2503,
  username: "yardtester",
  pic: null,
  bio: "Hello there",
  photoVersion: null,
  stats: {
    level: 34,
    townHall: 8,
    empirePoints: 123456,
    achievements: { earned: 5, total: 22 },
    friends: 3,
    joined: "2026-03-04T00:00:00.000Z",
    alliance: null,
  },
  own: false,
  reported: false,
  photoState: null,
  ...extra,
});

const ownState = {
  hidden: false,
  blocked: false,
  canUpload: true,
  reason: null,
  nextAt: null,
  minLevel: 10,
} as const;

let container: HTMLElement;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const apiWith = (profile: Profile | Error, extra: Partial<ProfileApi> = {}): ProfileApi => ({
  fetchProfile: vi.fn(() => (profile instanceof Error ? Promise.reject(profile) : Promise.resolve(profile))),
  saveBio: vi.fn((bio: string) => Promise.resolve(bio.trim())),
  uploadPhoto: vi.fn(() => Promise.resolve(profileOf({ own: true, photoVersion: 1, photoState: ownState }))),
  removePhoto: vi.fn(() => Promise.resolve(profileOf({ own: true, photoState: ownState }))),
  reportPhoto: vi.fn(() => Promise.resolve(false)),
  ...extra,
});

const open = async (api: ProfileApi, userid = 2503) => {
  const dialog = openProfile({ container, userid, api });
  await flush();
  return dialog;
};

const q = <T extends Element = HTMLElement>(selector: string): T | null => container.querySelector<T>(selector);

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
});

afterEach(() => {
  container.remove();
});

describe("profile window", () => {
  it("shows the critter, name, bio and stats of another player", async () => {
    await open(apiWith(profileOf()));
    // The head is their player card (beta 12): name, then level on the card, not in the stats.
    expect(q(".pcard__name-text")?.textContent).toBe("yardtester");
    expect(q<HTMLImageElement>(".pcard__portrait .profile__image")?.src).toContain("/avatars/");
    expect(q(".profile__picture--photo")).toBeNull();
    expect(q(".profile__bio")?.textContent).toBe("Hello there");
    const stats = [...container.querySelectorAll(".profile__stat")].map((item) => item.getAttribute("aria-label"));
    expect(stats).not.toContain("Level: 34");
    expect(q(".pcard__lv")?.getAttribute("aria-label")).toBe("Level 34");
    expect(stats).toContain("Town Hall: 8");
    expect(stats).toContain("Friends: 3");
    // No achievements count, though the answer carries one (owner, 19 Nov).
    expect(stats.some((label) => label?.startsWith("Achievements"))).toBe(false);
    expect(q(".profile__stat--achievements")).toBeNull();
    expect(q(".profile__stats .ach-badge")).toBeNull();
    // Every stat is a painted icon, never a line icon (owner, 7 Nov).
    const icons = [...container.querySelectorAll<HTMLImageElement>(".profile__stat-icon .game-icon")];
    expect(icons.map((icon) => icon.dataset["icon"])).toEqual(["townhall", "empire", "friends", "time"]);
    expect(q(".profile__stat-icon svg")).toBeNull();
    // No photo, so nothing to report; no editor on someone else's profile.
    expect(q(".profile__report")).toBeNull();
    expect(q(".profile__bio-input")).toBeNull();
  });

  it("shows one empire points row for a player with no outposts", async () => {
    await open(apiWith(profileOf({ stats: { ...profileOf().stats, outpostPoints: 0 } })));
    const stats = [...container.querySelectorAll(".profile__stat")].map((item) => item.getAttribute("aria-label"));
    expect(stats.filter((label) => label?.includes("points"))).toEqual(["Empire points: 123,456"]);
  });

  it("adds the outposts' points into the one empire points row, as the leaderboard ranks (beta 8)", async () => {
    await open(apiWith(profileOf({ stats: { ...profileOf().stats, empirePoints: 479_849_665, outpostPoints: 153_448_466 } })));
    const stats = [...container.querySelectorAll(".profile__stat")].map((item) => item.getAttribute("aria-label"));
    // One row, the total; no main yard or outpost split.
    expect(stats.filter((label) => label?.includes("points"))).toEqual(["Empire points: 633,298,131"]);
    expect(q(".profile__stat--main-yard-points")).toBeNull();
    expect(q(".profile__stat--outpost-points")).toBeNull();
    expect(container.querySelector('.profile__stats .game-icon[data-icon="outpost"]')).toBeNull();
  });

  it("says when another player has no bio", async () => {
    await open(apiWith(profileOf({ bio: "" })));
    expect(q(".profile__bio--empty")?.textContent).toBe(NO_BIO);
  });

  it("shows the photo by its versioned address when there is one", async () => {
    await open(apiWith(profileOf({ photoVersion: 4 })));
    expect(q<HTMLImageElement>(".profile__image")?.src).toMatch(/\/profile\/photos\/2503\?v=4$/);
    expect(q(".profile__picture--photo")).not.toBeNull();
    expect(pictureOf(profileOf({ photoVersion: null })).photo).toBe(false);
  });

  it("asks before reporting a photo, then marks it reported", async () => {
    const api = apiWith(profileOf({ photoVersion: 2 }));
    await open(api);
    q<HTMLButtonElement>(".profile__report-open")?.click();
    expect(api.reportPhoto).not.toHaveBeenCalled();
    q<HTMLButtonElement>(".profile__report-yes")?.click();
    await flush();
    expect(api.reportPhoto).toHaveBeenCalledWith(2503);
    expect(q(".profile__reported")?.textContent).toBe(REPORTED);
  });

  it("asks on its own line above the two plates, and shows a failed report in that line", async () => {
    const api = apiWith(profileOf({ photoVersion: 2 }), {
      reportPhoto: vi.fn(() => Promise.reject(new Error("Too many reports"))),
    });
    await open(api);
    q<HTMLButtonElement>(".profile__report-open")?.click();
    const row = q(".profile__report");
    // Only the question and the two plates: no empty status box to push Cancel onto a new line.
    expect([...(row?.children ?? [])].map((child) => child.className)).toEqual([
      "profile__note profile__report-ask",
      "btn btn--primary profile__report-yes",
      "btn btn--outline profile__report-no",
    ]);
    expect(q(".profile__report-ask")?.textContent).toBe(REPORT_ASK);
    q<HTMLButtonElement>(".profile__report-yes")?.click();
    await flush();
    expect(q(".profile__report-ask")?.textContent).toBe("Too many reports");
    expect(q(".profile__report-ask")?.classList.contains("profile__note--error")).toBe(true);
    expect(row?.children).toHaveLength(3);
    expect(q<HTMLButtonElement>(".profile__report-yes")?.disabled).toBe(false);
  });

  it("Cancel puts the Report button back", async () => {
    await open(apiWith(profileOf({ photoVersion: 2 })));
    q<HTMLButtonElement>(".profile__report-open")?.click();
    q<HTMLButtonElement>(".profile__report-no")?.click();
    expect(q(".profile__report-open")).not.toBeNull();
  });

  it("shows Reported straight away for a photo already reported", async () => {
    await open(apiWith(profileOf({ photoVersion: 2, reported: true })));
    expect(q(".profile__reported")?.textContent).toBe(REPORTED);
    expect(q(".profile__report-open")).toBeNull();
  });

  it("says so when the profile will not load", async () => {
    await open(apiWith(new Error("Could not reach http://x")));
    expect(q(".profile__status--error")?.textContent).toBe(LOAD_FAILED);
  });

  it("shows the server's own words for a refusal", async () => {
    await open(apiWith(new ApiError("That player could not be found.", { status: 404 })));
    expect(q(".profile__status--error")?.textContent).toBe("That player could not be found.");
  });
});

describe("own profile", () => {
  it("edits and saves the bio, with a counter", async () => {
    const api = apiWith(profileOf({ own: true, bio: "", photoState: ownState }));
    await open(api);
    const area = q<HTMLTextAreaElement>(".profile__bio-input");
    const save = q<HTMLButtonElement>(".profile__save");
    expect(save?.disabled).toBe(true);
    area!.value = "  New bio ";
    area!.dispatchEvent(new Event("input"));
    expect(q(".profile__count")?.textContent).toBe("10/150");
    expect(save?.disabled).toBe(false);
    save!.click();
    await flush();
    expect(api.saveBio).toHaveBeenCalledWith("  New bio ");
    expect(area!.value).toBe("New bio");
    expect(q(".profile__bio-foot .profile__note")?.textContent).toBe(BIO_SAVED);
  });

  it("shows the server's refusal of a bio", async () => {
    const api = apiWith(profileOf({ own: true, bio: "", photoState: ownState }), {
      saveBio: () => Promise.reject(new ApiError("That bio has a word that is not allowed.", { status: 400 })),
    });
    await open(api);
    const area = q<HTMLTextAreaElement>(".profile__bio-input")!;
    area.value = "rude";
    area.dispatchEvent(new Event("input"));
    q<HTMLButtonElement>(".profile__save")!.click();
    await flush();
    expect(q(".profile__note--error")?.textContent).toBe("That bio has a word that is not allowed.");
  });

  it("offers New photo when uploads are allowed, and Remove only with a photo", async () => {
    await open(apiWith(profileOf({ own: true, photoState: ownState })));
    expect(q<HTMLButtonElement>(".profile__new-photo")?.disabled).toBe(false);
    expect(q(".profile__remove-photo")).toBeNull();
    expect(q<HTMLInputElement>(".profile__file")?.accept).toBe("image/*");
  });

  it("removes the photo", async () => {
    const api = apiWith(profileOf({ own: true, photoVersion: 3, photoState: ownState }));
    await open(api);
    q<HTMLButtonElement>(".profile__remove-photo")!.click();
    await flush();
    expect(api.removePhoto).toHaveBeenCalled();
    expect(q(".profile__picture--photo")).toBeNull();
  });

  it("explains why a photo cannot go up", async () => {
    await open(
      apiWith(profileOf({ own: true, photoState: { ...ownState, canUpload: false, reason: "lowLevel" } })),
    );
    expect(q<HTMLButtonElement>(".profile__new-photo")?.disabled).toBe(true);
    expect(q(".profile__photo-row .profile__note")?.textContent).toBe("Photos unlock at level 10.");
  });

  it("words each photo note", () => {
    expect(photoNote(ownState)).toBeNull();
    expect(photoNote({ ...ownState, hidden: true })).toBe(PHOTO_HIDDEN);
    expect(photoNote({ ...ownState, canUpload: false, reason: "blocked" })).toMatch(/off/);
    expect(photoNote({ ...ownState, canUpload: false, reason: "tooSoon", nextAt: "2026-11-08T06:05:00Z" })).toMatch(
      /^Next photo: /,
    );
    expect(photoNote({ ...ownState, canUpload: false, reason: "tooSoon", nextAt: null })).toBe("One photo a day.");
  });

  it("a hidden photo shows the critter and keeps Remove", async () => {
    await open(
      apiWith(
        profileOf({ own: true, photoVersion: null, photoState: { ...ownState, hidden: true, canUpload: false, reason: "underReview" } }),
      ),
    );
    expect(q(".profile__picture--photo")).toBeNull();
    expect(q(".profile__remove-photo")).not.toBeNull();
    expect(q(".profile__photo-row .profile__note")?.textContent).toBe(PHOTO_HIDDEN);
  });
});

describe("cropSquare", () => {
  it("is the whole short side at zoom 1, centred", () => {
    expect(cropSquare(400, 200, 1, 200, 100)).toEqual({ x: 100, y: 0, side: 200 });
  });

  it("shrinks with zoom and stays inside the picture", () => {
    expect(cropSquare(400, 200, 2, 0, 0)).toEqual({ x: 0, y: 0, side: 100 });
    expect(cropSquare(400, 200, 2, 999, 999)).toEqual({ x: 300, y: 100, side: 100 });
  });

  it("keeps zoom between 1 and the most", () => {
    expect(cropSquare(300, 300, 0.2, 150, 150).side).toBe(300);
    expect(cropSquare(300, 300, 99, 150, 150).side).toBe(300 / MAX_ZOOM);
    expect(cropSquare(300, 300, Number.NaN, Number.NaN, 0)).toEqual({ x: 0, y: 0, side: 300 });
  });

describe("greyed buttons say why on a tap", () => {
  it("an unchanged bio's Save and a refused New photo carry their reason", async () => {
    await open(apiWith(profileOf({ own: true, bio: "", photoState: { ...ownState, canUpload: false, reason: "lowLevel" } })));
    const save = q<HTMLButtonElement>(".profile__save")!;
    expect(save.disabled).toBe(true);
    expect(save.dataset["why"]).toBe("Write something new first");
    expect(save.parentElement?.classList.contains("why-wrap")).toBe(true);
    const pick = q<HTMLButtonElement>(".profile__new-photo")!;
    expect(pick.disabled).toBe(true);
    expect(pick.dataset["why"]).toBe("Photos unlock at level 10.");
    const area = q<HTMLTextAreaElement>(".profile__bio-input")!;
    area.value = "hi";
    area.dispatchEvent(new Event("input"));
    expect(save.disabled).toBe(false);
    expect(save.dataset["why"]).toBeUndefined();
  });
});
});

describe("fame on a profile (beta 13)", () => {
  const stats = { ...profileOf().stats, fame: 27 };

  it("shows the total on the card and Give fame at the foot, with Report beside it", async () => {
    await open(apiWith(profileOf({ stats, giveFame: { can: true }, photoVersion: 2 })));
    expect(q(".pcard__fame")?.getAttribute("aria-label")).toBe("Fame 27");
    expect([...container.querySelectorAll(".profile__foot .btn")].map((one) => one.textContent)).toEqual(["⚑ Report", "Give fame"]);
    expect(container.querySelectorAll(".profile__report")).toHaveLength(1);
  });

  it("counts it on the card and greys the button once given", async () => {
    const giveFame = vi.fn(() => Promise.resolve({ fame: 28, giveFame: { can: false, reason: "lowLevel" } as const }));
    openProfile({ container, userid: 2503, api: apiWith(profileOf({ stats, giveFame: { can: true } })), giveFame });
    await flush();
    q<HTMLButtonElement>(".fame-button")?.click();
    q<HTMLButtonElement>('[data-reason="trade"]')?.click();
    q<HTMLButtonElement>(".fame-give__yes")?.click();
    await flush();
    expect(giveFame).toHaveBeenCalledWith(2503, "trade");
    expect(q(".pcard__fame")?.getAttribute("aria-label")).toBe("Fame 28");
    expect(q<HTMLButtonElement>(".fame-button")?.disabled).toBe(true);
  });

  it.each([null, { can: false, reason: "unavailable" } as const])("has no foot when it never can be given (%o)", async (giveFame) => {
    await open(apiWith(profileOf({ stats, giveFame, photoVersion: 2 })));
    expect(q(".profile__foot")?.hidden).toBe(true);
    expect(q(".profile .profile__report")).not.toBeNull();
  });
});

describe("the showcase on a profile (beta 13)", () => {
  const showcase = [
    { id: 22, name: "Top of the Heap", shiny: 25, description: "Reach the top." },
    { id: 23, name: "Neighbourly", shiny: 15 },
  ];

  it("a visitor sees the pinned medals with their names, and nothing at all when there are none", async () => {
    await open(apiWith(profileOf({ showcase })));
    const plate = q(".sc-plate")!;
    expect(plate.tagName).toBe("DIV");
    const [heap, secret] = plate.querySelectorAll<HTMLButtonElement>(".sc-cell");
    const about = plate.querySelector<HTMLElement>(".sc-plate__about")!;
    expect(about.hidden).toBe(true);
    heap!.click();
    expect(about.textContent).toBe("Top of the Heap: Reach the top.");
    // A hidden achievement keeps how it is earned to itself.
    secret!.click();
    expect(about.textContent).toBe("Neighbourly");
    secret!.click();
    expect(about.hidden).toBe(true);
    container.replaceChildren();
    await open(apiWith(profileOf({ showcase: [] })));
    expect(q(".profile .pcard")).not.toBeNull();
    expect(q(".sc-plate")).toBeNull();
  });

  it("the own plate invites to pin; the preview shows what others see", async () => {
    const own = profileOf({ own: true, photoState: ownState, showcase: [] });
    await open(apiWith(own));
    expect(q("button.sc-plate--empty")).not.toBeNull();
    container.replaceChildren();
    openProfile({ container, userid: 2503, api: apiWith(own), asOthers: true });
    await flush();
    expect(q(".profile .pcard")).not.toBeNull();
    expect(q(".sc-plate")).toBeNull();
  });
});
