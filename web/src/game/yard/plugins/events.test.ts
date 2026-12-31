// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DominionView, EventReward, EventsActions, EventsApi, EventView, Mr2WelcomeStatus } from "@/api/events";
import { noteHuntCount, notePumpkins, PRESENT_HUNT_KIND, TURKEY_HUNT_KIND } from "@/game/events/pumpkinHunt";
import { resetWeekend, setWeekend, setWeekendCheckin, type WeekendCheckin, type WeekendRun } from "@/game/weekend";
import { Notices } from "@/ui/maproom/Notices";
import type { YardMounts } from "../yardPlugins";
import type { WaveStatus } from "@/api/waves";
import { resetWaveFeed, setWaveFeed } from "@/game/waves/waveFeed";
import { setNoticeBoardOn } from "@/ui/noticeBoard/contract";
import { EventsDoor } from "./events";

// The "What's new" pop-up is another test's business; keep it quiet here.
vi.mock("@/game/events/whatsNew", () => ({
  latestRelease: () => null,
  localSeen: () => null,
  markSeen: () => Promise.resolve(),
  whatsNewDecision: () => "none",
}));

/**
 * Bug report #10 (4 Nov 2026): a player picked pumpkins and never found the
 * Shiny the ladder pays, because its Claim waits on the Events page under
 * the 14 calendar days, below the fold on a phone. A pumpkin that reaches a
 * tier now says so with a Claim button, and the page opens at the Claim.
 */

const hunt = (counter: number, claimed: readonly boolean[] = [false, false]): EventView => ({
  id: "halloween-2026",
  title: "Halloween",
  text: "Spooky.",
  kind: "halloween",
  banner: null,
  status: "active",
  startsAt: 0,
  endsAt: 10 * 86_400,
  calendar: null,
  ladder: {
    label: "Pumpkins found",
    counter,
    tiers: [
      { need: 10, rewards: [{ kind: "shiny", amount: 10 }], claimed: claimed[0] ?? false },
      { need: 25, rewards: [{ kind: "resources", amounts: { r1: 25_000 } }], claimed: claimed[1] ?? false },
    ],
  },
  claimUntil: null,
  locked: null,
  krallen: null,
});

let doors: EventsDoor[];

const setup = async (
  events: EventView[],
  mr2Welcome: Mr2WelcomeStatus | null = null,
  checkIn: () => Promise<string | null> = vi.fn(() => Promise.resolve(null)),
  apiOverrides: Partial<EventsApi> = {},
) => {
  const notices = new Notices();
  const dock = document.body.appendChild(document.createElement("div"));
  const content = document.body.appendChild(document.createElement("div"));
  const modal = document.body.appendChild(document.createElement("div"));
  const mounts = {
    store: { save: { onboarding: { guide: { state: "done" } } } },
    dock: { element: dock },
    overlay: { content, modal },
    notices,
    scene: { openMap: vi.fn() },
  } as unknown as YardMounts;
  const api = {
    list: vi.fn(() => Promise.resolve({ now: 3_600, events, whatsNewSeen: null, mr2Welcome })),
    ...apiOverrides,
  } as unknown as EventsApi;
  const actions: EventsActions = { claimCalendar: vi.fn(), claimTier: vi.fn() };
  const door = new EventsDoor(mounts, api, actions, checkIn);
  doors.push(door);
  await door.load();
  return { door, notices, content, mounts };
};

const readyNotice = (notices: Notices) => notices.element.querySelector(".events-ready");
const claimButton = (notices: Notices) =>
  [...notices.element.querySelectorAll("button")].find((button) => button.textContent === "Claim");

beforeEach(() => {
  doors = [];
  document.body.replaceChildren();
  // These tests are about the Events button itself, which the Notice Board hides while it is on (beta 12).
  setNoticeBoardOn(false);
});

afterEach(() => {
  for (const door of doors) door.destroy();
  setNoticeBoardOn(true);
  resetWeekend();
  resetWaveFeed();
  try {
    window.localStorage.removeItem("bymr.waveMarkSnooze");
  } catch {
    /* none */
  }
  // jsdom has no scrollIntoView; the tests that spy on it add their own.
  delete (Element.prototype as Partial<Element>).scrollIntoView;
});

describe("Events: Monster Dominion", () => {
  it("registers from the Events window and refreshes into the world from the server clock", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    try {
      vi.setSystemTime(0);
      const startsAt = 3_605;
      const endsAt = startsAt + 14 * 86_400;
      let dominion: DominionView = {
        startsAt, endsAt, nextAt: startsAt, phase: "registration", registered: false, world: null, players: [],
      };
      let now = 3_600;
      const list = vi.fn(async () => ({ error: 0 as const, now, events: [], whatsNewSeen: null, dominion }));
      const registerDominion = vi.fn(async () => {
        dominion = { ...dominion, registered: true };
        return { error: 0 as const, now, dominion };
      });
      const { door, content } = await setup([], null, undefined, { list, registerDominion });
      expect(door.button.hidden).toBe(false);
      door.toggle();
      content.querySelector<HTMLButtonElement>(".dominion-register")?.click();
      await vi.advanceTimersByTimeAsync(1);
      expect(registerDominion).toHaveBeenCalledWith(startsAt);
      expect(content.textContent).toContain("You're registered");

      now = startsAt;
      dominion = {
        ...dominion,
        phase: "expansion",
        nextAt: startsAt + 86_400,
        world: 2,
        players: [{ alias: "Redfang", you: true }],
      };
      await vi.advanceTimersByTimeAsync(5_000);
      expect(content.textContent).toContain("World 2 roster");
      expect(content.textContent).toContain("Redfang");
      expect(content.querySelector(".dominion-register")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Events: a pumpkin that reaches a ladder tier", () => {
  it("shows the tier's rewards with a Claim button, only when a tier newly opens", async () => {
    const { notices } = await setup([hunt(8)]);
    notePumpkins(9);
    expect(readyNotice(notices)).toBeNull();

    notePumpkins(10);
    const line = readyNotice(notices);
    expect(line?.getAttribute("aria-label")).toBe("10 pumpkins: 10 Shiny to claim in Events");
    expect(line?.querySelector(".events-reward--shiny")).not.toBeNull();
    expect(claimButton(notices)).toBeDefined();

    notices.clear("events-ready");
    notePumpkins(11);
    expect(readyNotice(notices)).toBeNull();
  });

  it("says nothing for a tier already claimed", async () => {
    const { notices } = await setup([hunt(9, [true, false])]);
    notePumpkins(10);
    expect(readyNotice(notices)).toBeNull();
  });

  it("its Claim opens the Events page and scrolls to the Claim there", async () => {
    const scrolled: Element[] = [];
    const scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    Element.prototype.scrollIntoView = scrollIntoView;
    const { notices, content } = await setup([hunt(9)]);
    notePumpkins(10);
    claimButton(notices)?.click();

    const claim = content.querySelector<HTMLButtonElement>("button[data-claim]");
    expect(claim?.textContent).toBe("Claim");
    expect(scrolled).toContain(claim);
    expect(readyNotice(notices)).toBeNull();
  });
});

/** The Christmas presents' and Thanksgiving turkeys' ladders, as the pumpkins' (B10-12). */
const huntOf = (kind: "christmas" | "thanksgiving", counter: number): EventView => ({
  ...hunt(counter),
  id: `${kind}-2026`,
  title: kind === "christmas" ? "Christmas" : "Thanksgiving",
  kind,
  ladder: { ...hunt(counter).ladder!, label: kind === "christmas" ? "Presents found" : "Turkeys caught" },
});

describe("Events: a present or a turkey picked in its yard hunt (B10-12)", () => {
  it("a present raises the badge and the open window's count at once", async () => {
    const { door, mounts, content } = await setup([huntOf("christmas", 8)]);
    const badge = mounts.dock.element.querySelector<HTMLElement>(".events-badge")!;
    expect(badge.hidden).toBe(true);
    door.toggle();
    expect(content.querySelector("button[data-claim]")).toBeNull();

    noteHuntCount(PRESENT_HUNT_KIND, 10);
    expect(badge.hidden).toBe(false);
    expect(badge.textContent).toBe("1");
    expect(content.querySelector(".events-calendar__count")?.textContent).toBe("10 / 25");
    expect(content.querySelector("button[data-claim]")).not.toBeNull();
  });

  it("a present that reaches a tier shows its Claim notice, with the present", async () => {
    const { notices } = await setup([huntOf("christmas", 9)]);
    noteHuntCount(PRESENT_HUNT_KIND, 10);
    const line = readyNotice(notices);
    expect(line?.getAttribute("aria-label")).toBe("10 presents: 10 Shiny to claim in Events");
    expect(line?.querySelector(".events-ready__present")).not.toBeNull();
    expect(line?.querySelector(".events-reward--shiny")).not.toBeNull();
    expect(claimButton(notices)).toBeDefined();
  });

  it("a turkey moves the turkey ladder alone, never the pumpkins'", async () => {
    const { mounts, notices } = await setup([hunt(9), huntOf("thanksgiving", 9)]);
    noteHuntCount(TURKEY_HUNT_KIND, 10);
    expect(readyNotice(notices)?.getAttribute("aria-label")).toBe("10 turkeys: 10 Shiny to claim in Events");
    expect(mounts.dock.element.querySelector(".events-badge")?.textContent).toBe("1");

    // The pumpkin ladder still stands at 9: a pumpkin's own count opens its tier.
    notices.clear("events-ready");
    notePumpkins(10);
    expect(readyNotice(notices)?.getAttribute("aria-label")).toBe("10 pumpkins: 10 Shiny to claim in Events");
    expect(mounts.dock.element.querySelector(".events-badge")?.textContent).toBe("2");
  });
});

describe("Events: opening the page", () => {
  it("scrolls to the first Claim when a reward waits", async () => {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    const { door, content } = await setup([hunt(12)]);
    door.toggle();
    expect(scrolled).toEqual([content.querySelector("button[data-claim]")]);
  });

  it("opens at the top on a computer, with the Frontier Pass in view", async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const matchMedia = vi.fn((query: string) => ({ matches: query.includes("min-width: 620.02px") }) as MediaQueryList);
    vi.stubGlobal("matchMedia", matchMedia);
    try {
      const { door } = await setup([hunt(12)]);
      door.toggle();
      expect(scrollIntoView).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("leaves the scroll alone when nothing waits", async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const { door } = await setup([hunt(3)]);
    door.toggle();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

/** No wave bar on the yard (owner, 27 Nov 2026): the Events button says a wave is ready. */
describe("Events: a wave event's wave ready", () => {
  const invasion: EventView = { ...hunt(0), id: "wmi1-1", title: "Wild Monster Invasion", kind: "wave", ladder: null };
  const wave = (extra: Partial<WaveStatus> = {}): WaveStatus => ({
    event: "wmi1",
    title: "Wild Monster Invasion",
    run: "wmi1-1",
    endsAt: 2_000_000_000,
    waves: 32,
    firstBonusWave: 31,
    beaten: 9,
    lost: 0,
    next: 10,
    preview: [],
    size: 60,
    prize: { glimmers: 20, totemLevel: 2 },
    totemType: 121,
    totemLevel: 1,
    banner: { modern: "", classic: "" },
    ...extra,
  });
  const mark = (door: EventsDoor) => door.button.querySelector<HTMLElement>(".events-door__wave")!;

  it("shows crossed swords apart from the reward count while a wave can be started", async () => {
    const { door } = await setup([invasion]);
    expect(mark(door).hidden).toBe(true);
    setWaveFeed(wave());
    expect(mark(door).hidden).toBe(false);
    expect(door.button.querySelector<HTMLElement>(".events-badge")!.hidden).toBe(true);
    expect(door.button.getAttribute("aria-label")).toBe("Events. a wave is ready");
    setWaveFeed(wave(), false, true);
    expect(mark(door).hidden).toBe(true);
    setWaveFeed(wave({ beaten: 32, next: null }));
    expect(mark(door).hidden).toBe(true);
  });

  it("opening the page for it rests the mark, opens on the invasion's card, and the card starts the wave", async () => {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    const { door, content } = await setup([invasion, hunt(12)]);
    setWaveFeed(wave());
    door.toggle();
    // The card, then its Start button (astra r2: in sight on a short screen too).
    expect(scrolled).toEqual([content.querySelector(".events-card--wave"), content.querySelector(".wave-card__start")]);
    expect(content.querySelector(".wave-card__start")?.textContent).toContain("Start wave 10");
    door.toggle();
    expect(mark(door).hidden).toBe(true);
    // Opened again, nothing due: the old way (a phone scrolls to the first Claim).
    scrolled.length = 0;
    door.toggle();
    expect(scrolled).toEqual([content.querySelector("button[data-claim]")]);
  });
});

/**
 * Tester, 9 Nov: on a phone the open sheet's top reached the Events button,
 * whose label showed beside the sheet's title and ran under its close button.
 * The button is marked open while its page is, and a phone's CSS hides it then.
 */
describe("Events: the button while its page is open", () => {
  /** The page's own CSS, read as text: jsdom lays nothing out. */
  const eventsCss = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../../ui/events/events.css"), "utf8");

  it("is marked open, and shut again when the page's own close is used", async () => {
    const { door, content } = await setup([hunt(3)]);
    door.toggle();
    expect(door.button.getAttribute("aria-expanded")).toBe("true");
    content.querySelector<HTMLButtonElement>('button[aria-label^="Close"]')?.click();
    expect(content.querySelector(".events-panel")).toBeNull();
    expect(door.button.getAttribute("aria-expanded")).toBe("false");
  });

  it("is hidden then on a phone, upright or on its side, and only there", () => {
    const hide = /@media ([^{]+)\{\s*\.events-door\[aria-expanded="true"\] \{\s*visibility: hidden;/.exec(eventsCss);
    expect(hide?.[1]?.trim()).toBe("(max-width: 620px), (max-height: 500px)");
  });
});

/** New to Map Room 2 (owner, 9 Nov 2026): the card alone keeps the Events button on the yard. */
describe("Events: the New to Map Room 2 card", () => {
  const welcome: Mr2WelcomeStatus = {
    startsAt: 0,
    endsAt: 10 * 86_400,
    daysLeft: 10,
    sets: 7,
    takeover: true,
    kit: true,
    takeoverLeft: 7,
    kitLeft: 7,
    takeoverToday: false,
    kitToday: false,
    nextDayAt: 86_400,
    takeoverUses: [],
    kitUses: [],
  };

  it("shows the Events button for the card when no event is on, and hides it with neither", async () => {
    const { door } = await setup([], welcome);
    expect(door.button.hidden).toBe(false);
    const { door: none } = await setup([]);
    expect(none.button.hidden).toBe(true);
  });

  it("its Go to Map Room 2 closes the page and opens the map", async () => {
    const { door, content, mounts } = await setup([], welcome);
    door.toggle();
    content.querySelector<HTMLButtonElement>(".events-welcome__go")?.click();
    expect(content.querySelector(".events-panel")).toBeNull();
    expect(mounts.scene.openMap).toHaveBeenCalledOnce();
  });

  it("read before its first reset (owner, 28 Nov): read again once it starts", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    try {
      vi.setSystemTime(0);
      // The door's clock reads 3,600; the pass starts 5 s later.
      const ahead = { ...welcome, startsAt: 3_605, endsAt: 3_605 + 10 * 86_400, takeover: false, kit: false };
      const { door, content } = await setup([], ahead);
      door.toggle();
      expect(content.querySelector(".events-welcome__days-text")?.textContent).toBe("Starts in 5s");
      const list = vi.mocked((door as unknown as { api: EventsApi }).api.list);
      // Opening the page reads it too; let that settle, then pass the start.
      await vi.advanceTimersByTimeAsync(1_000);
      const before = list.mock.calls.length;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(list.mock.calls.length).toBeGreaterThan(before);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Events: the weekend event (owner, 13 Nov: in Events, not a banner on the yard)", () => {
  // The door's clock reads 3,600 (the list's `now`).
  const builders: WeekendRun = {
    id: "builders",
    title: "Builder's Weekend",
    line: "Upgrades cost 30% less",
    percent: 30,
    key: "2026-11-14",
    startsAt: 0,
    endsAt: 2 * 86_400,
    announceAt: -86_400,
    forced: false,
  };
  const later: WeekendRun = { ...builders, key: "2026-11-21", startsAt: 7 * 86_400, endsAt: 9 * 86_400, announceAt: 6 * 86_400 };

  it("shows the button while it runs, even with no other event, and its card on the page", async () => {
    setWeekend({ active: builders, next: later }, 3_600);
    const { door, content } = await setup([]);
    expect(door.button.hidden).toBe(false);
    door.toggle();
    expect(content.querySelector(".events-card--weekend .events-weekend__title")?.textContent).toBe("Builder's Weekend");
    // The next one waits for this one to end.
    expect(content.querySelector(".events-upcoming")).toBeNull();
    expect(content.querySelector(".events-status")).toBeNull();
  });

  it("its card opens the weekend pop-up, once at a time", async () => {
    setWeekend({ active: builders, next: null }, 3_600);
    const { door, mounts } = await setup([]);
    door.toggle();
    const card = document.querySelector<HTMLButtonElement>("button.events-weekend")!;
    card.click();
    card.click();
    const popups = mounts.overlay.modal.querySelectorAll(".weekend-popup");
    expect(popups).toHaveLength(1);
    expect(popups[0]!.querySelector(".weekend-popup__title")?.textContent).toBe("Builder's Weekend");
  });

  it("none running: no button for a weekend not yet announced, and the next one under Coming up", async () => {
    setWeekend({ active: null, next: later }, 3_600);
    const quiet = await setup([]);
    expect(quiet.door.button.hidden).toBe(true);
    const other: EventView = { ...hunt(0), id: "later-event", status: "upcoming", startsAt: 20 * 86_400 };
    const { door, content } = await setup([other]);
    expect(door.button.hidden).toBe(false);
    door.toggle();
    expect(content.querySelector(".events-card--weekend")).toBeNull();
    const items = [...content.querySelectorAll<HTMLElement>(".events-upcoming__item")].map((item) => item.dataset["event"]);
    expect(items).toEqual(["weekend", other.id]);
  });

  it("draws the card when the weekend starts while the page is open", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    try {
      vi.setSystemTime(0);
      setWeekend({ active: null, next: { ...later, startsAt: 3_605 } }, 3_600);
      const { door, content } = await setup([]);
      door.toggle();
      expect(content.querySelector(".events-card--weekend")).toBeNull();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(content.querySelector(".events-card--weekend")).not.toBeNull();
      expect(door.button.hidden).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  describe("its daily check-in (owner, 13 Nov 2026: 50 Glimmers a day)", () => {
    const waiting: WeekendCheckin = {
      key: builders.key,
      amount: 50,
      day: 1,
      days: 2,
      claimedToday: false,
      marks: [
        { day: 1, claimed: false },
        { day: 2, claimed: false },
      ],
      nextAt: 86_400,
    };
    const done: WeekendCheckin = { ...waiting, claimedToday: true, marks: [{ day: 1, claimed: true }, waiting.marks[1]!] };

    it("a waiting check-in lights the Events badge; checking in on the card clears it", async () => {
      setWeekend({ active: builders, next: null }, 3_600);
      setWeekendCheckin(waiting);
      const checkIn = vi.fn(async () => {
        setWeekendCheckin(done);
        return null;
      });
      const { door, content } = await setup([], null, checkIn);
      const badge = door.button.querySelector<HTMLElement>(".events-badge")!;
      expect(badge.hidden).toBe(false);
      expect(badge.textContent).toBe("1");
      door.toggle();
      const button = content.querySelector<HTMLButtonElement>(".events-card--weekend .weekend-checkin__button")!;
      expect(button.textContent).toBe("Check in50");
      button.click();
      await vi.waitFor(() => expect(content.querySelector(".events-card--weekend .weekend-checkin__done")).not.toBeNull());
      expect(checkIn).toHaveBeenCalledOnce();
      expect(badge.hidden).toBe(true);
      expect(content.querySelector(".events-card--weekend .weekend-checkin__button")).toBeNull();
    });

    it("a check-in for another weekend, or none heard, lights nothing", async () => {
      setWeekend({ active: builders, next: null }, 3_600);
      setWeekendCheckin({ ...waiting, key: "2026-11-07" });
      const { door, content } = await setup([]);
      expect(door.button.querySelector<HTMLElement>(".events-badge")!.hidden).toBe(true);
      door.toggle();
      expect(content.querySelector<HTMLElement>(".events-card--weekend .weekend-checkin")?.dataset["checkin"]).toBe("unknown");
    });

    it("a failed check-in says why on the card", async () => {
      setWeekend({ active: builders, next: null }, 3_600);
      setWeekendCheckin(waiting);
      const { door, content } = await setup([], null, () => Promise.resolve("Could not reach the server."));
      door.toggle();
      content.querySelector<HTMLButtonElement>(".weekend-checkin__button")!.click();
      await vi.waitFor(() =>
        expect(content.querySelector(".weekend-checkin__error")?.textContent).toBe("Could not reach the server."),
      );
    });
  });
});

describe("Events: claims raise no toast for what the bar shows (owner, 13 Nov 2026)", () => {
  type Claims = {
    claimCalendar(event: EventView): Promise<void>;
    claimTier(event: EventView, tier: number): Promise<void>;
  };
  const claimsOf = (door: EventsDoor) => door as unknown as Claims;

  const daily = (days: EventReward[][]): EventView => ({
    ...hunt(0),
    id: "thanksgiving-2026",
    calendar: { days, claimed: 0, canClaim: true, nextAt: null },
  });

  it("a calendar day of resources and Glimmers: no 'Day 1 claimed'", async () => {
    const event = daily([[{ kind: "resources", amounts: { r1: 10_000 } }, { kind: "eventCoins", amount: 15 }]]);
    const { door, notices } = await setup([event]);
    const actions = (door as unknown as { actions: EventsActions }).actions;
    vi.mocked(actions.claimCalendar).mockResolvedValue({
      ok: true,
      report: { event: event.id, day: 1, granted: [], nextAt: null },
      completed: [],
    });
    const before = notices.element.childElementCount;
    await claimsOf(door).claimCalendar(event);
    expect(actions.claimCalendar).toHaveBeenCalledWith(event.id);
    expect(notices.element.childElementCount).toBe(before);
  });

  it("Claim All: one request, one notice, the prizes merged and the list read again", async () => {
    const { door, notices, mounts } = await setup([hunt(30)]);
    const mergeWrite = vi.fn();
    (mounts.store as unknown as { mergeWrite: unknown }).mergeWrite = mergeWrite;
    const inside = door as unknown as { actions: EventsActions; api: EventsApi; claimAll(): Promise<void> };
    const claimAll = vi.fn(async () => ({
      ok: true as const,
      report: { claimed: ["tier:halloween-2026:0", "tier:halloween-2026:1"], granted: [{ kind: "shiny" as const, amount: 10 }], rewards: { crystals: 1 } },
      completed: [],
    }));
    inside.actions.claimAll = claimAll;
    await Promise.all([inside.claimAll(), inside.claimAll()]);
    expect(claimAll.mock.calls).toEqual([["ask"]]);
    expect(notices.element.textContent).toContain("2 rewards claimed");
    expect(mergeWrite).toHaveBeenCalledWith({ rewards: { crystals: 1 } });
    expect(inside.api.list).toHaveBeenCalledTimes(2);
  });

  it("a calendar day with a decoration still names the decoration", async () => {
    const event = daily([[{ kind: "resources", amounts: { r1: 10_000 } }, { kind: "decoration", type: 41, count: 1 }]]);
    const { door, notices } = await setup([event]);
    const actions = (door as unknown as { actions: EventsActions }).actions;
    vi.mocked(actions.claimCalendar).mockResolvedValue({
      ok: true,
      report: { event: event.id, day: 1, granted: [], nextAt: null },
      completed: [],
    });
    await claimsOf(door).claimCalendar(event);
    const line = notices.element.querySelector(".events-claimed");
    expect(line?.getAttribute("aria-label")).toMatch(/^Day 1 claimed, gained /);
    expect(line?.getAttribute("aria-label")).not.toContain("Twigs");
  });

  it("a ladder tier of Shiny: no 'Claimed'; Krallen's news stays; her aura says it is on (owner, 15 Nov 2026)", async () => {
    const event = hunt(30);
    const { door, notices } = await setup([event]);
    const actions = (door as unknown as { actions: EventsActions }).actions;
    const claimTier = vi.mocked(actions.claimTier);
    const before = notices.element.childElementCount;

    claimTier.mockResolvedValue({ ok: true, report: { event: event.id, tier: 0, granted: [{ kind: "shiny", amount: 10 }] }, completed: [] });
    await claimsOf(door).claimTier(event, 0);
    expect(notices.element.childElementCount).toBe(before);

    claimTier.mockResolvedValue({
      ok: true,
      report: { event: event.id, tier: 1, granted: [{ kind: "krallenAura", until: 864_000, level: 4, hasKrallen: true }] },
      completed: [],
    });
    await claimsOf(door).claimTier(event, 1);
    expect(notices.element.textContent).toContain("Loot aura on until ");
    expect(notices.element.textContent).toContain("nearby monsters loot up to x2.8.");

    claimTier.mockResolvedValue({
      ok: true,
      report: { event: event.id, tier: 1, granted: [{ kind: "krallenAura", until: 0, level: 0, hasKrallen: false }] },
      completed: [],
    });
    await claimsOf(door).claimTier(event, 1);
    expect(notices.element.textContent).toContain("Claim Krallen first, then her loot aura.");

    claimTier.mockResolvedValue({
      ok: true,
      report: { event: event.id, tier: 1, granted: [{ kind: "krallen", level: 1, raised: true }] },
      completed: [],
    });
    await claimsOf(door).claimTier(event, 1);
    expect(notices.element.textContent).toContain("Krallen joined your yard!");
  });
});

describe("Events: a list gone stale that a read does not fix (server fix 1, 29 Nov 2026)", () => {
  const ending = (): EventView => ({ ...hunt(0), endsAt: 3_605 });

  const run = async (answer: "fail" | "stillStale") => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    try {
      vi.setSystemTime(0);
      const { door } = await setup([ending()]);
      const list = vi.mocked((door as unknown as { api: EventsApi }).api.list);
      list.mockImplementation(() =>
        answer === "fail"
          ? Promise.reject(new Error("Could not reach the server."))
          : // The server still lists the event that just ended (its claims stay open).
            Promise.resolve({ error: 0, now: 3_700, events: [ending()], whatsNewSeen: null, mr2Welcome: null } as never),
      );
      const before = list.mock.calls.length;
      // Two minutes, the event over after the first 5 s.
      for (let second = 0; second < 120; second++) await vi.advanceTimersByTimeAsync(1_000);
      return list.mock.calls.length - before;
    } finally {
      vi.useRealTimers();
    }
  };

  it("a failing read waits longer each time instead of asking every second", async () => {
    const reads = await run("fail");
    // Before: about 115 (every second once the event ended). Now: at 5 s, then 5, 10, 20, 40 s apart.
    expect(reads).toBeGreaterThanOrEqual(3);
    expect(reads).toBeLessThanOrEqual(6);
  });

  it("a read that comes back still stale backs off the same way", async () => {
    const reads = await run("stillStale");
    expect(reads).toBeGreaterThanOrEqual(3);
    expect(reads).toBeLessThanOrEqual(6);
  });
});
