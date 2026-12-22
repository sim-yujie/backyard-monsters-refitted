// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventView, Mr2WelcomeStatus } from "@/api/events";
import type { WeekendRun } from "@/game/weekend";
import type { YardMounts } from "@/game/yard/yardPlugins";
import type { EventsPanelOptions, EventsPanelView } from "@/ui/events/EventsPanel";
import type { BoardContext, PosterSpec } from "../contract";
import { NoticeBoard } from "../NoticeBoard";
import { registerBoardTab, resetBoardTabs } from "../contract";
import { eventsChanged, eventsSource, resetEventsSource, setEventsSource, tickEventsBoard, tickRoot, type EventsSource } from "./eventsSource";

const wave = vi.hoisted(() => ({ calls: 0 }));
vi.mock("@/game/yard/plugins/waves", () => ({ callNextWave: () => (wave.calls += 1) }));

const { eventPosters, eventsTab, resetEventsTab } = await import("./eventsTab");
const { setWaveFeed, resetWaveFeed } = await import("@/game/waves/waveFeed");

/**
 * The Notice Board's Events tab (beta 12): one poster per event in the right
 * order, each with the real action the Events page had (claims, check-in,
 * Start wave, Map Room 2, the clear pick), NEW keys that change when there is
 * something new, and its login pop-ups taken over.
 */

const NOW = Date.UTC(2030, 0, 7, 9) / 1000;
const DAY = 86_400;

const event = (over: Partial<EventView> = {}): EventView => ({
  id: "christmas-2030",
  title: "Christmas",
  text: "Presents in the yard.",
  kind: "christmas",
  banner: null,
  status: "active",
  startsAt: NOW - DAY,
  endsAt: NOW + 5 * DAY,
  claimUntil: null,
  locked: null,
  calendar: null,
  ladder: null,
  krallen: null,
  ...over,
});

const calendarEvent = event({
  calendar: { days: Array.from({ length: 14 }, () => [{ kind: "shiny", amount: 5 }]), claimed: 2, canClaim: true, nextAt: null },
  ladder: {
    label: "Presents found",
    counter: 30,
    tiers: [
      { need: 10, rewards: [{ kind: "eventCoins", amount: 10 }], claimed: true },
      { need: 25, rewards: [{ kind: "shiny", amount: 10 }], claimed: false },
      { need: 50, rewards: [{ kind: "shiny", amount: 20 }], claimed: false },
    ],
  },
});

const brukwar = event({ id: "brukwar-1", kind: "yards", title: "Brukkarg War", calendar: null, ladder: null });
const upcoming = event({ id: "madness-1", kind: "monster-madness", title: "Monster Madness", status: "upcoming", startsAt: NOW + 3 * DAY, endsAt: NOW + 9 * DAY });

const weekendRun: WeekendRun = {
  id: "builders",
  title: "Builders' Weekend",
  line: "Upgrades cost 30% less",
  percent: 30,
  key: "2030-01-05",
  startsAt: NOW - DAY,
  endsAt: NOW + DAY,
  announceAt: NOW - 2 * DAY,
  forced: false,
  checkinCoins: 50,
};

const welcome: Mr2WelcomeStatus = {
  startsAt: NOW - 2 * DAY,
  endsAt: NOW + 8 * DAY,
  daysLeft: 8,
  sets: 7,
  takeover: true,
  kit: false,
  takeoverLeft: 5,
  kitLeft: 6,
  takeoverToday: false,
  kitToday: true,
  nextDayAt: NOW + 3600,
  takeoverUses: [],
  kitUses: [],
} as unknown as Mr2WelcomeStatus;

const options = (): EventsPanelOptions & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    onClaimCalendar: (e) => calls.push(`calendar:${e.id}`),
    onClaimTier: (e, tier) => calls.push(`tier:${e.id}:${tier}`),
    onRetry: () => calls.push("retry"),
    onClose: () => undefined,
    onGoToMapRoom2: () => calls.push("mr2"),
    onOpenWeekend: () => calls.push("weekend-popup"),
    onCheckInWeekend: () => calls.push("checkin"),
    onOpenClearPick: () => calls.push("pick"),
  };
};

const listView = (over: Partial<Extract<EventsPanelView, { kind: "list" }>> = {}): EventsPanelView => ({
  kind: "list",
  events: [calendarEvent, brukwar, upcoming],
  now: NOW,
  claiming: null,
  refusal: null,
  mr2Welcome: welcome,
  weekend: {
    on: weekendRun,
    next: null,
    checkin: { key: weekendRun.key, day: 2, claimedToday: false, amount: 50, nextAt: null, marks: [{ day: 1, claimed: true }, { day: 2, claimed: false }] },
  } as unknown as NonNullable<Extract<EventsPanelView, { kind: "list" }>["weekend"]>,
  clearsWaiting: 1,
  ...over,
});

const sourceOf = (view: EventsPanelView): EventsSource & { options: ReturnType<typeof options> } => ({
  view: () => view,
  options: options(),
  load: vi.fn(async () => undefined),
});

const ctxOf = (): BoardContext & { closed: number; changes: number } => {
  const modal = document.createElement("div");
  document.body.append(modal);
  const ctx = {
    closed: 0,
    changes: 0,
    mounts: { overlay: { modal } } as unknown as YardMounts,
    view: null,
    quests: null,
    now: () => NOW,
    phone: () => false,
    isNew: (key: string | null | undefined) => typeof key === "string",
    markSeen: () => undefined,
    claiming: () => null,
    claimLogin: async () => null,
    claimQuest: async () => null,
    claimBonus: async () => null,
    swapQuest: async () => null,
    alerts: { list: [], failed: false, unread: 0, load: async () => undefined, markRead: async () => undefined },
    open: () => undefined,
    close: () => (ctx.closed += 1),
    changed: () => (ctx.changes += 1),
  };
  return ctx;
};

const byId = (posters: readonly PosterSpec[], id: string): PosterSpec => {
  const poster = posters.find((one) => one.id === id);
  if (!poster) throw new Error(`no poster ${id}: ${posters.map((one) => one.id).join(", ")}`);
  return poster;
};

const press = (root: HTMLElement, words: string | RegExp): void => {
  const button = [...root.querySelectorAll<HTMLButtonElement>("button")].find((one) =>
    typeof words === "string" ? one.textContent?.trim() === words : words.test(one.textContent ?? ""),
  );
  if (!button) throw new Error(`no button ${String(words)} in ${root.textContent}`);
  button.click();
};

beforeEach(() => {
  wave.calls = 0;
  resetWaveFeed();
});

afterEach(() => {
  resetEventsTab();
  resetEventsSource();
  document.body.replaceChildren();
});

describe("the Events tab's posters", () => {
  it("confirms registration on the pinned Dominion card without leaving the board", () => {
    const ctx = ctxOf();
    const season = {
      startsAt: NOW + DAY, endsAt: NOW + 15 * DAY, nextAt: NOW + DAY,
      phase: "registration" as const, registered: false, world: null, players: [],
    };
    const source = sourceOf(listView({ dominion: season }));
    const register = vi.fn(() => {
      season.registered = true;
      eventsChanged();
    });
    source.options.onRegisterDominion = register;
    setEventsSource(source);
    registerBoardTab(eventsTab);
    const board = new NoticeBoard({ container: ctx.mounts.overlay.modal, ctx, tab: "events" });
    ctx.changed = () => board.update();
    try {
      const card = () => board.element.querySelector<HTMLElement>('[data-poster="monster-dominion"]')!;
      expect(card().querySelector("a")).toBeNull();
      press(card(), "Rules");
      const details = board.element.querySelector(".nb-big__sheet")!;
      expect(details.textContent).toContain("Level 10 Town Hall");
      expect(details.textContent).toContain("10×Hatching speed");
      expect(details.textContent).toContain("5×Resource production");
      expect(details.textContent).toContain("PvP opens on Day 2");
      expect(register).not.toHaveBeenCalled();
      board.element.querySelector<HTMLButtonElement>(".nb-big__close")!.click();
      expect(card().querySelector("img")?.src).toContain("poster-dominion-modern.webp");
      press(card(), "Register");
      expect(register).toHaveBeenCalledExactlyOnceWith(season.startsAt);
      expect(board.tab).toBe("events");
      expect(card().textContent).toContain("You're registered");
      expect(card().textContent).toContain("Event starts in");
      expect(card().querySelector(".dominion-register")).toBeNull();
      expect(ctx.closed).toBe(0);
    } finally {
      board.close();
      resetBoardTabs();
    }
  });

  it("lets players register for Monster Dominion and displays aliases when the season is live", () => {
    const ctx = ctxOf();
    const dominion = {
      startsAt: NOW + DAY,
      endsAt: NOW + 15 * DAY,
      nextAt: NOW + DAY,
      phase: "registration" as const,
      registered: false,
      world: null,
      players: [],
    };
    const source = sourceOf(listView({ dominion }));
    source.options.onRegisterDominion = vi.fn();
    const poster = byId(eventPosters(ctx, source), "monster-dominion");
    expect(poster.title).toBe("Monster Dominion");
    const root = poster.build(ctx);
    expect(root.textContent).toContain("Only your world sees your username after the event.");
    press(root, "Register");
    expect(source.options.onRegisterDominion).toHaveBeenCalledWith(dominion.startsAt);
    expect(root.querySelector(".dominion-play")).toBeNull();

    const live = sourceOf(listView({ dominion: {
      ...dominion,
      phase: "battle",
      registered: true,
      world: 8,
      players: [{ alias: "Muckjaw", username: "Private Name", you: true }],
    } }));
    const board = document.createElement("div");
    board.className = "nb";
    const cork = document.createElement("div");
    cork.className = "nb__board";
    board.append(cork);
    ctx.mounts.overlay.modal.append(board);
    const liveRoot = byId(eventPosters(ctx, live), "monster-dominion").build(ctx);
    press(liveRoot, "View");
    expect(cork.textContent).toContain("World 8 roster");
    expect(cork.textContent).toContain("Muckjaw");
    expect(cork.textContent).not.toContain("Private Name");
  });

  it("offers Play vs bots on the Dominion poster and in Rules before registration", () => {
    const ctx = ctxOf();
    const source = sourceOf(listView({ dominion: {
      startsAt: NOW + DAY,
      endsAt: NOW + 15 * DAY,
      nextAt: NOW + DAY,
      phase: "registration",
      registered: false,
      practice: true,
      world: null,
      players: [],
    } }));
    const board = document.createElement("div");
    board.className = "nb";
    const cork = document.createElement("div");
    cork.className = "nb__board";
    board.append(cork);
    ctx.mounts.overlay.modal.append(board);
    const poster = byId(eventPosters(ctx, source), "monster-dominion").build(ctx);
    expect(poster.querySelector(".dominion-play")?.textContent).toBe("Play vs bots");
    press(poster, "Rules");
    expect(cork.querySelector(".dominion-play")?.textContent).toBe("Play vs bots");
  });

  it("replaces registration with preparation, world entry and results as the season progresses", () => {
    const ctx = ctxOf();
    const dominion = {
      startsAt: NOW, endsAt: NOW + 14 * DAY, nextAt: NOW + DAY, phase: "registration" as const,
      registered: true, practice: true, world: null, players: [],
    };
    const labels = (season: NonNullable<Extract<EventsPanelView, { kind: "list" }>["dominion"]>) => {
      const poster = byId(eventPosters(ctx, sourceOf(listView({ dominion: season }))), "monster-dominion").build(ctx);
      return [...poster.querySelectorAll<HTMLButtonElement>(".nb-ev__foot button")].map((button) => button.textContent);
    };
    expect(labels(dominion)).toEqual(["Prepare yard", "Play vs bots", "Rules"]);
    expect(labels({ ...dominion, phase: "battle", world: 1 })).toEqual(["Enter world", "Play vs bots", "View"]);
    expect(labels({ ...dominion, phase: "results", world: 1 })).toEqual(["View standings", "Play vs bots", "View"]);
  });

  it("puts the prize, the wave event, the weekend, the pass, the other events and Coming up in that order", () => {
    const posters = eventPosters(ctxOf(), sourceOf(listView()));
    expect(posters.map((one) => one.id)).toEqual([
      "clear-prize",
      "event-brukwar-1",
      "weekend",
      "frontier-pass",
      "event-christmas-2030",
      "coming-up",
    ]);
    expect(byId(posters, "event-brukwar-1")).toMatchObject({ painted: true, size: "big" });
    expect(byId(posters, "event-christmas-2030").size).toBe("normal");
  });

  it("claims today's treat and the first ladder tier ready from the event's poster", () => {
    const source = sourceOf(listView());
    const ctx = ctxOf();
    const body = byId(eventPosters(ctx, source), "event-christmas-2030").build(ctx);
    press(body, "Claim day 3");
    press(body, "Claim");
    expect(source.options.calls).toEqual(["calendar:christmas-2030", "tier:christmas-2030:1"]);
  });

  it("holds the claims while one is on its way", () => {
    const source = sourceOf(listView({ claiming: "calendar:christmas-2030" }));
    const ctx = ctxOf();
    const body = byId(eventPosters(ctx, source), "event-christmas-2030").build(ctx);
    const buttons = [...body.querySelectorAll<HTMLButtonElement>("button[data-claim]")];
    expect(buttons.length).toBe(2);
    expect(buttons.every((one) => one.disabled)).toBe(true);
  });

  it("shows a refusal under its claim", () => {
    const source = sourceOf(listView({ refusal: { key: "calendar:christmas-2030", message: "Already claimed today." } }));
    const ctx = ctxOf();
    const body = byId(eventPosters(ctx, source), "event-christmas-2030").build(ctx);
    expect(body.querySelector(".nb-poster__refusal")?.textContent).toBe("Already claimed today.");
  });

  it("checks in on the weekend's poster and opens its pop-up from the picture and View", () => {
    const source = sourceOf(listView());
    const ctx = ctxOf();
    const body = byId(eventPosters(ctx, source), "weekend").build(ctx);
    press(body, /Check in/);
    body.querySelector<HTMLElement>(".nb-ev__band")!.click();
    press(body, "View");
    expect(source.options.calls).toEqual(["checkin", "weekend-popup", "weekend-popup"]);
  });

  it("opens the big view from every View but the weekend's, weekend or not (the layout check's big poster case)", () => {
    // The selector of e2e/layout/windows.ts "notice-board-big": on a weekend the weekend
    // poster comes first and its View opens the Weekend pop-up, so the case skips it.
    const BIG_VIEW_BUTTONS = '.nb-poster:not([data-poster="weekend"]) .nb-btn--view';
    for (const weekend of [true, false]) {
      const source = sourceOf(weekend ? listView() : listView({ weekend: null }));
      const ctx = ctxOf();
      const board = document.createElement("div");
      board.className = "nb";
      const cork = document.createElement("div");
      cork.className = "nb__board";
      board.append(cork);
      ctx.mounts.overlay.modal.append(board);
      for (const poster of eventPosters(ctx, source)) {
        const card = document.createElement("div");
        card.className = "nb-poster";
        card.dataset["poster"] = poster.id;
        card.append(poster.build(ctx));
        cork.append(card);
      }
      const views = [...cork.querySelectorAll<HTMLButtonElement>(BIG_VIEW_BUTTONS)];
      expect(views.length).toBeGreaterThan(0);
      for (const view of views) {
        view.click();
        expect(cork.querySelector(".nb-big__frame"), view.closest<HTMLElement>(".nb-poster")?.dataset["poster"]).not.toBeNull();
      }
      expect(source.options.calls).not.toContain("weekend-popup");
      board.remove();
    }
  });

  it("sends the Frontier Pass to Map Room 2 and the clear's prize to its pick", () => {
    const source = sourceOf(listView());
    const ctx = ctxOf();
    const posters = eventPosters(ctx, source);
    press(byId(posters, "frontier-pass").build(ctx), "Go to Map Room 2");
    press(byId(posters, "clear-prize").build(ctx), "Pick");
    expect(source.options.calls).toEqual(["mr2", "pick"]);
  });

  it("starts the next wave from Brukkarg War's poster, leaving the board for the fight", () => {
    setWaveFeed({
      event: "brukwar",
      title: "Brukkarg War",
      run: "brukwar-1",
      endsAt: NOW + DAY,
      waves: 25,
      firstBonusWave: 26,
      beaten: 6,
      lost: 0,
      next: 7,
      preview: [],
      size: 10,
      prize: { glimmers: 5 },
      totemType: null,
      totemLevel: 0,
      banner: { modern: "", classic: "" },
    });
    const ctx = ctxOf();
    const body = byId(eventPosters(ctx, sourceOf(listView())), "event-brukwar-1").build(ctx);
    expect(body.querySelector(".nb-wave__count")?.textContent).toBe("6/25");
    expect(body.querySelectorAll(".nb-wave__yard--open").length).toBe(1);
    press(body, "Start wave 7");
    expect(wave.calls).toBe(1);
    expect(ctx.closed).toBe(1);
  });

  it("makes a poster NEW again when a new treat, tier or wave day comes", () => {
    const ctx = ctxOf();
    const before = eventPosters(ctx, sourceOf(listView())).map((one) => one.newKey);
    const claimed = event({ ...calendarEvent, calendar: { ...calendarEvent.calendar!, claimed: 3, canClaim: false, nextAt: NOW + 3600 } });
    const after = eventPosters(ctx, sourceOf(listView({ events: [claimed, brukwar, upcoming] }))).map((one) => one.newKey);
    expect(before[4]).toBe("event:christmas-2030:treat:3:tier:1");
    expect(after[4]).toBe("event:christmas-2030:tier:1");
  });

  it("gives a new kind of event a template poster with its time, treat and ladder", () => {
    const fresh = event({ ...calendarEvent, id: "spring-2031", kind: "spring-fling", title: "Spring Fling" });
    const ctx = ctxOf();
    const body = byId(eventPosters(ctx, sourceOf(listView({ events: [fresh] }))), "event-spring-2031").build(ctx);
    expect(body.querySelector(".nb-ev__band--template")).not.toBeNull();
    expect(body.querySelectorAll(".nb-ev__band-monster").length).toBe(2);
    expect(body.querySelector("[data-countdown]")?.textContent).toBe("Ends in 5d 0h");
    expect(body.querySelector(".nb-treat")).not.toBeNull();
    expect(body.querySelector(".nb-ladder")).not.toBeNull();
  });

  it("lists the coming events and the next weekend on Coming up", () => {
    const next = { ...weekendRun, key: "2030-01-12", startsAt: NOW + 5 * DAY, endsAt: NOW + 7 * DAY };
    const ctx = ctxOf();
    const view = listView({ weekend: { on: null, next } });
    const body = byId(eventPosters(ctx, sourceOf(view)), "coming-up").build(ctx);
    expect(body.querySelector(".nb-soon__title")?.textContent).toBe("Monster Madness");
    expect(body.querySelector(".nb-soon__name")?.textContent).toBe("Builders' Weekend");
    // Every row's picture is a square thumb, never the event's wide banner.
    expect(body.querySelector(".nb-soon__row > .nb-soon__art")?.classList.contains("nb-ev__band--thumb")).toBe(true);
  });

  it("shows the next weekend's painting on Coming up, the amount on it, no SOON stamp", () => {
    const next = { ...weekendRun, id: "plunder" as const, title: "Tribe Plunder", key: "2030-01-12", startsAt: NOW + DAY, endsAt: NOW + 3 * DAY };
    const ctx = ctxOf();
    const view = listView({ events: [upcoming], weekend: { on: null, next } as never });
    const body = byId(eventPosters(ctx, sourceOf(view)), "coming-up").build(ctx);
    expect(body.querySelector(".nb-soon__title")?.textContent).toBe("Tribe Plunder");
    const art = body.querySelector(".nb-soon__pic > .nb-soon__art");
    expect(art?.classList.contains("nb-ev__band--painted")).toBe(true);
    expect(art?.classList.contains("nb-weekend--plunder")).toBe(true);
    expect(art?.querySelector("img")?.getAttribute("src")).toMatch(/poster-weekend-modern\.webp$/);
    expect(art?.querySelector(".nb-weekend__pct")?.textContent).toBe("+30%");
    // "Starts in" says it: no SOON stamp (window layout rule 9).
    expect(body.querySelector(".nb-soon__stamp")).toBeNull();
    expect(body.querySelector(".nb-soon__row .nb-soon__name")?.textContent).toBe("Monster Madness");
  });

  it("claims the Rookie Pass's speed-up from its poster, first among the passes", () => {
    const rookie = {
      startsAt: NOW - 2 * DAY,
      endsAt: NOW + 8 * DAY,
      daysLeft: 8,
      days: 10,
      sets: 7,
      ready: true,
      left: 6,
      claimedToday: false,
      nextDayAt: NOW + 3600,
      claims: [NOW - 2 * DAY + 60],
    };
    const source = sourceOf(listView({ rookiePass: rookie }));
    source.options.onClaimRookie = () => source.options.calls.push("rookie");
    const ctx = ctxOf();
    const posters = eventPosters(ctx, source);
    expect(posters.map((one) => one.id).indexOf("rookie-pass")).toBe(posters.map((one) => one.id).indexOf("frontier-pass") - 1);
    const body = byId(posters, "rookie-pass").build(ctx);
    expect(body.querySelectorAll(".nb-treat__day--claimed").length).toBe(1);
    expect(body.querySelector(".nb-rookie__left")?.textContent).toBe("×6");
    press(body, "Claim -1h speed-up");
    expect(source.options.calls).toEqual(["rookie"]);
  });

  it("shows Frostmaw's steps while his window is on, and opens the Frozen Wasteland once the rift is open", () => {
    const frost = event({ id: "frostmaw-1", kind: "frostmaw", title: "Frostmaw" });
    const opened: string[] = [];
    const ctx = ctxOf();
    const save = { frostchain: { step: 2, played: null, footprints: true, nextAt: NOW + 3600 } };
    Object.assign(ctx, {
      mounts: { ...ctx.mounts, store: { save }, scene: { openWasteland: () => opened.push("wasteland") } },
    });
    const source = sourceOf(listView({ events: [frost] }));
    const before = byId(eventPosters(ctx, source), "event-frostmaw-1");
    expect(before).toMatchObject({ kind: "frostmaw", newKey: "event:frostmaw-1:step2" });
    const body = before.build(ctx);
    expect(body.querySelectorAll(".nb-frost__step--done").length).toBe(2);
    expect(body.querySelector(".nb-frost__next")?.textContent).toBe("Next: Frost raid in 1h 0m");
    expect(body.textContent).not.toContain("Frozen Wasteland");

    Object.assign(save, { frostchain: { step: 5, played: null, footprints: false, nextAt: null, rift: true } });
    const after = byId(eventPosters(ctx, source), "event-frostmaw-1");
    expect(after.newKey).toBe("event:frostmaw-1:rift");
    press(after.build(ctx), "Frozen Wasteland");
    expect(opened).toEqual(["wasteland"]);
    expect(ctx.closed).toBe(1);
  });

  it("says so while the list loads, and offers Try again when it could not", () => {
    const ctx = ctxOf();
    expect(eventPosters(ctx, sourceOf({ kind: "loading" }))[0]!.build(ctx).textContent).toContain("Loading events");
    const source = sourceOf({ kind: "error", message: "Could not load the events." });
    press(eventPosters(ctx, source)[0]!.build(ctx), "Try again");
    expect(source.options.calls).toEqual(["retry"]);
  });
});

describe("the Events tab", () => {
  it.each(["outpost", "inferno"])("on an %s (no events plugin there): one poster that goes to the main yard; on the main yard, nothing", (kind) => {
    const openYard = vi.fn();
    const ctx = ctxOf();
    const away = { ...ctx, mounts: { ...ctx.mounts, store: { kind }, scene: { openYard } } } as unknown as typeof ctx;
    const posters = eventsTab.posters(away);
    expect(posters.map((one) => one.id)).toEqual(["events-main-yard"]);
    const body = posters[0]!.build(away);
    expect(body.textContent).toContain("On your main yard");
    press(body, "Go to main yard");
    expect(openYard).toHaveBeenCalledWith(expect.objectContaining({ kind: "main" }));
    resetEventsTab();
    const main = { ...ctx, mounts: { ...ctx.mounts, store: { kind: "main" } } } as unknown as typeof ctx;
    expect(eventsTab.posters(main)).toEqual([]);
  });

  it("takes over the weekend and wave intro pop-ups", () => {
    expect(eventsTab.takesOver).toEqual(["weekend", "waveIntro"]);
  });

  it("follows the events plugin: a change redraws the board", () => {
    const ctx = ctxOf();
    setEventsSource(sourceOf(listView()));
    expect(eventsTab.posters(ctx).length).toBe(6);
    const before = ctx.changes;
    setEventsSource(eventsSource());
    expect(ctx.changes).toBe(before + 1);
  });

  it("moves its countdowns on with the plugin's tick", () => {
    const ctx = ctxOf();
    const body = byId(eventPosters(ctx, sourceOf(listView())), "event-christmas-2030").build(ctx);
    document.body.append(body);
    tickRoot(body);
    tickEventsBoard(NOW + DAY);
    expect(body.querySelector("[data-countdown]")?.textContent).toBe("Ends in 4d 0h");
  });
});
