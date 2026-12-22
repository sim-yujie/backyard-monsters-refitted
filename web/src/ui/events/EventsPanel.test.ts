// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import type { DominionView, EventView } from "@/api/events";
import { shortDate } from "@/game/events/eventsModel";
import type { WeekendRun } from "@/game/weekend";
import {
  claimedLine,
  EVENT_EXTRAS,
  EventsPanel,
  goalsBar,
  heroReward,
  nextText,
  trackFocus,
  trackShare,
  rewardBadge,
  type EventsPanelView,
} from "./EventsPanel";

/** The page's own CSS, read as text: jsdom lays nothing out. */
const eventsCss = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "events.css"), "utf8");

const DAYS: EventView["calendar"] = {
  days: [
    [{ kind: "resources", amounts: { r1: 10_000, r2: 10_000 } }],
    [{ kind: "shiny", amount: 10 }],
    [{ kind: "speedup", item: "SP2", count: 1 }],
  ],
  claimed: 1,
  canClaim: true,
  nextAt: null,
};

const event = (over: Partial<EventView> = {}): EventView => ({
  id: "halloween-2026",
  title: "Halloween",
  text: "Spooky.",
  kind: "halloween",
  banner: null,
  status: "active",
  startsAt: 0,
  endsAt: 10 * 86_400,
  calendar: DAYS,
  ladder: null,
  claimUntil: null,
  locked: null,
  krallen: null,
  ...over,
});

const list = (events: EventView[], over: Partial<Extract<EventsPanelView, { kind: "list" }>> = {}): EventsPanelView => ({
  kind: "list",
  events,
  now: 3_600,
  claiming: null,
  refusal: null,
  ...over,
});

const mounted = () => {
  const options = { onClaimCalendar: vi.fn(), onClaimTier: vi.fn(), onRetry: vi.fn(), onClose: vi.fn(), onRegisterDominion: vi.fn() };
  const panel = new EventsPanel(options).mount(document.body);
  return { panel, options };
};

describe("EventsPanel", () => {
  it("puts Dominion registration above the visible starting yard and season rules", () => {
    const { panel } = mounted();
    panel.render(list([], { dominion: {
      startsAt: 4_000,
      endsAt: 4_000 + 14 * 86_400,
      nextAt: 4_000,
      phase: "registration",
      registered: false,
      world: null,
      players: [],
    } }));

    const card = panel.element.querySelector(".events-card--dominion")!;
    const rules = card.querySelector(".dominion-rules")!;
    const register = card.querySelector(".dominion-register")!;
    expect(register.compareDocumentPosition(rules) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card.textContent).toContain("14-day free-for-all on Map Room 2");
    expect(rules.querySelector(".dominion-rules__yard")?.textContent).toContain("max-level buildings and blocks");
    expect(rules.querySelector(".dominion-rules__yard")?.textContent).toContain("full resource storage");
    expect(Array.from(rules.querySelectorAll(".dominion-rules__stat"), (stat) => stat.textContent)).toEqual([
      "10×Hatching speed",
      "5×Resource production",
      "100Attacks per day",
      "72 hoursFinal scoring window",
    ]);
    expect(rules.textContent).toContain("PvP opens on Day 2.");
    expect(rules.textContent).toContain("Level 5 Krallen");
    expect(rules.textContent).toContain("10M storage per resource");
    expect(rules.textContent).toContain("your average Empire Points");
    panel.close();
  });

  it("shows the practice shortcut before registration only when the server enables it", () => {
    const { panel } = mounted();
    const dominion: DominionView = {
      startsAt: 4_000, endsAt: 8_000, nextAt: 4_000, phase: "registration",
      registered: false, world: null, players: [],
    };
    panel.render(list([], { dominion }));
    expect(panel.element.querySelector(".dominion-play")).toBeNull();
    panel.render(list([], { dominion: { ...dominion, practice: true } }));
    expect(panel.element.querySelector(".dominion-play")?.textContent).toBe("Play vs bots");
    expect(panel.element.querySelector(".dominion-register")?.textContent).toBe("Register");
    panel.close();
  });

  it("offers preparation to registered players and limits world entry to the assigned season", () => {
    const { panel } = mounted();
    const season: DominionView = {
      startsAt: 4_000, endsAt: 8_000, nextAt: 4_000, phase: "registration",
      registered: true, world: null, players: [],
    };
    const show = (dominion: DominionView) => panel.render(list([], { dominion }));
    show(season);
    expect(panel.element.querySelector(".dominion-prepare")?.textContent).toBe("Prepare yard");
    expect(panel.element.querySelector(".dominion-world-entry")).toBeNull();
    show({ ...season, phase: "battle" });
    expect(panel.element.querySelector(".dominion-world-entry")).toBeNull();
    show({ ...season, phase: "battle", world: 4 });
    expect(panel.element.querySelector(".dominion-prepare")).toBeNull();
    expect(panel.element.querySelector(".dominion-world-entry")?.textContent).toBe("Enter world");
    show({ ...season, phase: "results", world: 4 });
    expect(panel.element.querySelector(".dominion-world-entry")?.textContent).toBe("View standings");
    panel.close();
  });

  it("keeps Dominion's roster private until the server reports results", () => {
    const { panel, options } = mounted();
    const season: DominionView = {
      startsAt: 4_000,
      endsAt: 8_000,
      nextAt: 4_000,
      phase: "registration",
      registered: false,
      world: 5,
      players: [{ alias: "Redfang", username: "<b>Player 1</b>", you: false }],
    };
    panel.render(list([], { dominion: season }));
    const root = panel.element;
    expect(root.textContent).toContain("Monster Dominion");
    expect(root.textContent).not.toContain("World 5");
    expect(root.textContent).not.toContain("Redfang");
    root.querySelector<HTMLButtonElement>(".dominion-register")?.click();
    expect(options.onRegisterDominion).toHaveBeenCalledWith(season.startsAt);

    panel.render(list([], { dominion: { ...season, phase: "finale", nextAt: season.endsAt, registered: true } }));
    panel.tick(season.endsAt + 1);
    expect(root.textContent).toContain("Redfang");
    expect(root.textContent).not.toContain("Player 1");
    expect(root.textContent).toContain("Updating event status");

    panel.render(list([], { dominion: { ...season, phase: "results", nextAt: null, registered: true } }));
    const roster = root.querySelector(".dominion-roster");
    expect(roster?.textContent).toContain("Redfang");
    expect(roster?.textContent).toContain("<b>Player 1</b>");
    expect(roster?.querySelector("a,b")).toBeNull();
    panel.close();
  });

  it("shows the event, its countdown and every calendar day in its state", () => {
    const { panel } = mounted();
    panel.render(list([event()]));
    const root = panel.element;
    expect(root.querySelector(".events-card__title")?.textContent).toBe("Halloween");
    expect(root.querySelector(".events-card__countdown")?.textContent).toBe("Ends in 9d 23h");
    const states = [...root.querySelectorAll(".events-day")].map((day) => day.className.replace("events-day events-day--", ""));
    expect(states).toEqual(["claimed", "today", "locked"]);
    expect(root.querySelector(".events-calendar__count")?.textContent).toBe("1 / 3 claimed");
    panel.close();
  });

  it("wears the junkyard kit and folds an event's words to a tap (batch 9)", () => {
    const { panel } = mounted();
    panel.render(list([event()]));
    const root = panel.element;
    expect(root.classList.contains("kit")).toBe(true);
    expect(root.classList.contains("win-events")).toBe(true);
    const text = root.querySelector<HTMLElement>(".events-card__text")!;
    expect(text.getAttribute("aria-expanded")).toBe("false");
    text.click();
    expect(text.getAttribute("aria-expanded")).toBe("true");
    text.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(text.getAttribute("aria-expanded")).toBe("false");
    panel.close();
  });

  it("draws the banner picture only when there is one, and drops it if the file fails", () => {
    const { panel } = mounted();
    panel.render(list([event(), event({ id: "with-picture", banner: "/events/halloween-2026-banner.png" })]));
    const cards = [...panel.element.querySelectorAll<HTMLElement>(".events-card")];
    expect(cards[0]?.querySelector(".events-card__banner")).toBeNull();
    const band = cards[1]?.querySelector(".events-card__banner");
    expect(band?.querySelector("img")?.getAttribute("src")).toBe("/events/halloween-2026-banner.png");
    band?.querySelector("img")?.dispatchEvent(new Event("error"));
    expect(cards[1]?.querySelector(".events-card__banner")).toBeNull();
    panel.close();
  });

  it("claims today's day from the button, which names the reward", () => {
    const { panel, options } = mounted();
    panel.render(list([event()]));
    const button = panel.element.querySelector<HTMLButtonElement>(".events-claim")!;
    // The reward as its picture and figure, not words, so a phone's button keeps to two lines; the words are its name.
    expect(button.querySelector(".events-claim__label")!.textContent).toBe("Claim day 2");
    expect(button.querySelector(".events-claim__what .events-reward .res-icon")).not.toBeNull();
    expect(button.querySelector(".events-claim__what .events-reward__figure")!.textContent).toBe("10");
    expect(button.getAttribute("aria-label")).toBe("Claim day 2: 10 Shiny");
    button.click();
    expect(options.onClaimCalendar).toHaveBeenCalledWith(expect.objectContaining({ id: "halloween-2026" }));
    panel.close();
  });

  it("waits while a claim runs and shows a refusal under the calendar", () => {
    const { panel } = mounted();
    panel.render(
      list([event()], {
        claiming: "calendar:halloween-2026",
        refusal: { key: "calendar:halloween-2026", message: "Come back tomorrow!" },
      }),
    );
    expect(panel.element.querySelector<HTMLButtonElement>(".events-claim")!.disabled).toBe(true);
    expect(panel.element.querySelector(".events-refusal")?.textContent).toBe("Come back tomorrow!");
    panel.close();
  });

  it("counts down to the next day once today's is claimed, and ticks", () => {
    const { panel } = mounted();
    panel.render(list([event({ calendar: { ...DAYS, canClaim: false, nextAt: 7_200 } })]));
    expect(panel.element.querySelector(".events-claim")).toBeNull();
    const note = panel.element.querySelector(".events-calendar__note")!;
    expect(note.textContent).toBe("Next treat in 1h 0m");
    panel.tick(7_140);
    expect(note.textContent).toBe("Next treat in 1m 0s");
    expect(panel.element.querySelector(".events-card__countdown")?.textContent).toBe(
      "Ends in 9d 22h",
    );
    panel.close();
  });

  it("draws Christmas's presents as one prize track and one dock (owner, 28 Nov 2026)", () => {
    const { panel, options } = mounted();
    const ladder = {
      label: "Presents found",
      counter: 160,
      tiers: [
        { need: 25, rewards: [{ kind: "shiny" as const, amount: 10 }, { kind: "eventCoins" as const, amount: 20 }], claimed: true },
        { need: 50, rewards: [{ kind: "eventCoins" as const, amount: 135 }], claimed: false },
        { need: 150, rewards: [{ kind: "decoration" as const, type: 235, count: 1 }, { kind: "shiny" as const, amount: 20 }], claimed: false },
        { need: 200, rewards: [{ kind: "decoration" as const, type: 236, count: 1 }, { kind: "shiny" as const, amount: 30 }], claimed: false },
      ],
    };
    panel.render(list([event({ id: "christmas-2026", kind: "christmas", ladder })]));
    const section = panel.element.querySelector(".events-ladder--track")!;
    expect(section.querySelectorAll(".events-tier")).toHaveLength(0);
    const nodes = [...section.querySelectorAll<HTMLButtonElement>(".events-track__node")];
    expect(nodes.map((node) => node.className.match(/--(claimed|ready|locked)/)?.[1])).toEqual(["claimed", "ready", "ready", "locked"]);
    expect(nodes.map((node) => node.style.left)).toEqual(["25%", "50%", "75%", "100%"]);
    expect(section.querySelector(".events-calendar__count")?.textContent).toBe("160 / 200");
    // The dock opens on the first goal ready, says two are waiting, and claims it.
    const dock = section.querySelector<HTMLElement>(".events-track__dock")!;
    expect(dock.dataset["tier"]).toBe("1");
    expect(dock.querySelector(".events-track__end .events-track__more")?.textContent).toBe("2 ready");
    // Each ready goal says so on its tile; one not reached yet shows a lock.
    expect(section.querySelectorAll(".events-track__badge--ready")).toHaveLength(2);
    expect(nodes[3]!.querySelector(".events-track__badge--locked")).not.toBeNull();
    // The hint sits under the title, above the bar.
    expect(section.querySelector(".events-calendar__head + .events-card__extra")).not.toBeNull();
    expect(dock.querySelector("[data-claim]")?.textContent).toBe("Claim 50");
    dock.querySelector<HTMLButtonElement>("[data-claim]")!.click();
    expect(options.onClaimTier).toHaveBeenCalledWith(expect.objectContaining({ id: "christmas-2026" }), 1);
    // A tap on the last goal shows how many are left, with no Claim.
    nodes[3]!.click();
    expect(dock.dataset["tier"]).toBe("3");
    expect(dock.querySelector("[data-claim]")).toBeNull();
    expect(dock.querySelector(".events-track__state")?.textContent).toBe("40 left");
    expect(nodes[3]!.getAttribute("aria-pressed")).toBe("true");
    panel.close();
  });

  it("keeps the turkey hunt's rows: only Christmas draws the track", () => {
    const { panel } = mounted();
    const ladder = { label: "Turkeys caught", counter: 0, tiers: [{ need: 25, rewards: [{ kind: "shiny" as const, amount: 10 }], claimed: false }] };
    panel.render(list([event({ id: "thanksgiving-2026", kind: "thanksgiving", ladder })]));
    expect(panel.element.querySelector(".events-ladder--track")).toBeNull();
    expect(panel.element.querySelectorAll(".events-tier")).toHaveLength(1);
    panel.close();
  });

  it("draws a ladder when the event has one, with Claim on reached tiers", () => {
    const { panel, options } = mounted();
    const ladder = {
      label: "Pumpkins found",
      counter: 6,
      tiers: [
        { need: 5, rewards: [{ kind: "shiny" as const, amount: 5 }], claimed: false },
        { need: 10, rewards: [{ kind: "shiny" as const, amount: 10 }], claimed: false },
      ],
    };
    panel.render(list([event({ ladder })]));
    const tiers = panel.element.querySelectorAll(".events-tier");
    expect(tiers).toHaveLength(2);
    expect(tiers[0]!.classList.contains("events-tier--ready")).toBe(true);
    tiers[0]!.querySelector<HTMLButtonElement>(".events-tier__claim")!.click();
    expect(options.onClaimTier).toHaveBeenCalledWith(expect.objectContaining({ id: "halloween-2026" }), 0);
    expect(tiers[1]!.querySelector(".events-tier__claim")).toBeNull();
    panel.close();
  });

  it("has a slot an event's own feature can fill", () => {
    EVENT_EXTRAS.set("halloween", () => {
      const box = document.createElement("p");
      box.textContent = "Hunt!";
      return box;
    });
    const { panel } = mounted();
    panel.render(list([event()]));
    expect(panel.element.querySelector('.events-card__extra[data-event="halloween-2026"]')?.textContent).toBe("Hunt!");
    EVENT_EXTRAS.clear();
    panel.close();
  });

  it("lists what is coming up with a countdown to its start", () => {
    const { panel } = mounted();
    panel.render(list([event({ id: "winter", title: "Winter", status: "upcoming", startsAt: 3_600 + 2 * 86_400 })]));
    expect(panel.element.querySelector(".events-status")?.textContent).toBe("No event is on right now.");
    expect(panel.element.querySelector(".events-upcoming__title")?.textContent).toBe("Winter");
    expect(panel.element.querySelector(".events-upcoming .events-card__countdown")?.textContent).toBe("Starts in 2d 0h");
    panel.close();
  });

  it("offers a retry when the list could not be read", () => {
    const { panel, options } = mounted();
    panel.render({ kind: "error", message: "Could not load." });
    panel.element.querySelector<HTMLButtonElement>(".events-status__retry")!.click();
    expect(options.onRetry).toHaveBeenCalled();
    panel.close();
  });

  it("says when the next treat is ready", () => {
    expect(nextText(0)).toBe("Next treat is ready: reopen Events");
  });
});

describe("EventsPanel: the Krallen Hunt", () => {
  const hunt = (counter: number, over: Partial<EventView> = {}): EventView =>
    event({
      id: "krallen-2026-11",
      title: "Krallen Hunt",
      kind: "krallen",
      calendar: null,
      ladder: { label: "Loot taken", counter, tiers: [{ need: 100_000_000, rewards: [{ kind: "krallen" }], claimed: false }] },
      claimUntil: 10 * 86_400 + 7 * 86_400,
      krallen: { level: 0, maxLevel: 5 },
      ...over,
    });

  it("draws a bar toward the goal, the prize with her portrait, and no claim before the goal", () => {
    const { panel } = mounted();
    panel.render(list([hunt(25_000_000)]));
    const root = panel.element;
    const bar = root.querySelector<HTMLElement>(".events-krallen__bar")!;
    expect(bar.getAttribute("aria-valuenow")).toBe("25000000");
    expect(root.querySelector<HTMLElement>(".events-krallen__fill")!.style.width).toBe("25%");
    expect(root.querySelector(".events-krallen .events-calendar__count")?.textContent).toBe("25M / 100M");
    expect(root.querySelector(".events-krallen__prize-text")?.textContent).toBe("Win Krallen, a champion of your own");
    expect(root.querySelector<HTMLImageElement>(".events-krallen__portrait")!.src).toContain("portraits/G5.webp");
    expect(root.querySelector(".events-krallen__claim")).toBeNull();
    expect(root.querySelector(".events-ladder")).toBeNull();
    panel.close();
  });

  it("claims at the goal, naming the next level", () => {
    const { panel, options } = mounted();
    panel.render(list([hunt(120_000_000, { krallen: { level: 2, maxLevel: 5 } })]));
    const button = panel.element.querySelector<HTMLButtonElement>(".events-krallen__claim")!;
    expect(button.textContent).toBe("Raise Krallen to level 3Goal reached!");
    expect(panel.element.querySelector<HTMLElement>(".events-krallen__fill")!.style.width).toBe("100%");
    button.click();
    expect(options.onClaimTier).toHaveBeenCalledWith(expect.objectContaining({ id: "krallen-2026-11" }), 0);
    panel.close();
  });

  it("at level 5: the polite note and no claim", () => {
    const { panel } = mounted();
    panel.render(list([hunt(120_000_000, { krallen: { level: 5, maxLevel: 5 } })]));
    expect(panel.element.querySelector(".events-krallen__prize-text")?.textContent).toContain("already level 5");
    expect(panel.element.querySelector(".events-krallen__claim")).toBeNull();
    panel.close();
  });

  it("locked below Town Hall 6: the reason, no bar", () => {
    const { panel } = mounted();
    panel.render(list([hunt(0, { locked: "Reach Town Hall 6 to take part." })]));
    expect(panel.element.querySelector(".events-krallen__locked")?.textContent).toBe("Reach Town Hall 6 to take part.");
    expect(panel.element.querySelector(".events-krallen__bar")).toBeNull();
    panel.close();
  });

  it("ended: listed with the ones on now, counting down to the claim deadline", () => {
    const { panel } = mounted();
    panel.render(list([hunt(100_000_000, { status: "ended" })], { now: 11 * 86_400 }));
    const card = panel.element.querySelector(".events-card--ended")!;
    expect(card.querySelector(".events-card__countdown")?.textContent).toMatch(/^Ended: claim by .+ \(6d 0h left\)$/);
    expect(card.querySelector(".events-krallen__claim")).not.toBeNull();
    panel.tick(12 * 86_400);
    expect(card.querySelector(".events-card__countdown")?.textContent).toMatch(/\(5d 0h left\)$/);
    panel.close();
  });

  it("claimed: a tick and when the next hunt starts", () => {
    const { panel } = mounted();
    const claimed = hunt(100_000_000);
    claimed.ladder!.tiers[0]!.claimed = true;
    panel.render(list([claimed]));
    expect(panel.element.querySelector(".events-krallen__done")?.textContent).toBe("Prize claimed. The next hunt starts on the 15th.");
    panel.close();
  });

  describe("the 3x mark: Krallen's loot aura (owner, 13 Nov 2026)", () => {
    /** 1 March 2030, as the server sends it (unix s). */
    const UNTIL = Date.UTC(2030, 2, 1) / 1000;
    const twoMarks = (counter: number, level: number, claimed: [boolean, boolean] = [false, false], auraUntil = 0) =>
      hunt(counter, {
        ladder: {
          label: "Loot taken",
          counter,
          tiers: [
            { need: 150_000_000, rewards: [{ kind: "krallen" }], claimed: claimed[0] },
            { need: 450_000_000, rewards: [{ kind: "krallenAura", until: UNTIL }], claimed: claimed[1] },
          ],
        },
        krallen: { level, maxLevel: 5, auraUntil },
      });
    const auraRow = (panel: EventsPanel) => panel.element.querySelector<HTMLElement>(".events-krallen__aura")!;

    const notes = (panel: EventsPanel) =>
      [...auraRow(panel).querySelectorAll<HTMLElement>(".events-krallen__aura-note")].map((one) => one.textContent);

    it("before 3x: loot 3x the goal, the aura until when, its x number at the level she will have, and a lock", () => {
      const { panel } = mounted();
      // Level 2 at the start, raised to 3 by the first mark.
      panel.render(list([twoMarks(200_000_000, 3, [true, false])]));
      const row = auraRow(panel);
      expect(row.querySelector(".events-krallen__aura-need")?.textContent).toBe("Loot 450M (3x goal)");
      expect(row.querySelector(".events-krallen__aura-what")?.textContent).toBe(`Krallen's loot aura until ${shortDate(UNTIL)}`);
      expect(notes(panel)).toEqual(["Nearby monsters loot up to x2"]);
      expect(row.querySelector(".events-tier__claim")).toBeNull();
      expect(row.querySelector(".events-tier__mark")).not.toBeNull();
      expect(panel.element.querySelector(".events-krallen .events-calendar__count")?.textContent).toBe("200M / 450M");
      expect(panel.element.querySelector(".events-krallen__done")?.textContent).toBe("Prize claimed.");
      panel.close();
    });

    it("at 3x: Claim pays the aura tier", () => {
      const { panel, options } = mounted();
      const view = twoMarks(450_000_000, 4, [true, false]);
      panel.render(list([view]));
      const button = auraRow(panel).querySelector<HTMLButtonElement>(".events-tier__claim")!;
      expect(button.textContent).toBe("Claim");
      expect(notes(panel)).toEqual(["Nearby monsters loot up to x2.8"]);
      button.click();
      expect(options.onClaimTier).toHaveBeenCalledWith(expect.objectContaining({ id: "krallen-2026-11" }), 1);
      panel.close();
    });

    it("claimed and running: a tick, 'On until' its end and the green row", () => {
      const { panel } = mounted();
      panel.render(list([twoMarks(450_000_000, 4, [true, true], UNTIL)]));
      const row = auraRow(panel);
      expect(row.classList.contains("events-krallen__aura--on")).toBe(true);
      expect(row.querySelector(".events-krallen__aura-what")?.textContent).toBe("Krallen's loot aura");
      expect(row.querySelector(".events-krallen__aura-note--on")?.textContent).toMatch(/^On until /);
      expect(row.querySelector(".events-tier__claim")).toBeNull();
      expect(panel.element.querySelector(".events-krallen__done")?.textContent).toBe("Prize claimed. The next hunt starts on the 15th.");
      panel.close();
    });

    it("at levels 1 and 2 it works too: x1.4 or x1.7, no level note (levels 1-2 added 15 Nov 2026)", () => {
      const { panel } = mounted();
      // No Krallen yet: the first mark makes her level 1.
      panel.render(list([twoMarks(50_000_000, 0)]));
      expect(notes(panel)).toEqual(["Nearby monsters loot up to x1.4"]);
      // Level 1, raised to 2 by the first mark.
      panel.render(list([twoMarks(50_000_000, 1)]));
      expect(notes(panel)).toEqual(["Nearby monsters loot up to x1.7"]);
      expect(auraRow(panel).textContent).not.toMatch(/level 3/i);
      // A level 1 Krallen at 3x, the first mark claimed: Claim.
      panel.render(list([twoMarks(450_000_000, 1, [true, false])]));
      expect(auraRow(panel).querySelector(".events-tier__claim")).not.toBeNull();
      expect(notes(panel)).toEqual(["Nearby monsters loot up to x1.4"]);
      panel.close();
    });

    it("no Krallen yet at 3x: the aura stays locked and says to claim Krallen first", () => {
      const { panel } = mounted();
      panel.render(list([twoMarks(500_000_000, 0)]));
      expect(auraRow(panel).querySelector(".events-tier__claim")).toBeNull();
      expect(auraRow(panel).querySelector(".events-krallen__aura-note--first")?.textContent).toBe("Claim Krallen first");
      expect(panel.element.querySelector(".events-krallen__claim")).not.toBeNull();
      // Not reached yet: no such note.
      panel.render(list([twoMarks(100_000_000, 0)]));
      expect(auraRow(panel).querySelector(".events-krallen__aura-note--first")).toBeNull();
      panel.close();
    });

    it("at level 5 the first mark has no claim, but the 3x mark does", () => {
      const { panel } = mounted();
      panel.render(list([twoMarks(900_000_000, 5)]));
      expect(panel.element.querySelector(".events-krallen__claim")).toBeNull();
      expect(auraRow(panel).querySelector(".events-tier__claim")).not.toBeNull();
      expect(notes(panel)).toEqual(["Nearby monsters loot up to x3.6"]);
      panel.close();
    });
  });

  describe("the minimum: half the goal, or she loses a level (owner, 13 Nov 2026)", () => {
    const withMinimum = (
      counter: number,
      level: number,
      minimum: number,
      over: Partial<EventView> = {},
      penalty: { from: number; to: number } | null = null,
    ) =>
      hunt(counter, {
        ladder: {
          label: "Loot taken",
          counter,
          tiers: [
            { need: minimum * 2, rewards: [{ kind: "krallen" }], claimed: false },
            { need: minimum * 6, rewards: [{ kind: "krallenAura", until: 1 }], claimed: false },
          ],
        },
        krallen: { level, maxLevel: 5, auraUntil: 0, startLevel: penalty ? penalty.from : level, minimum, penalty },
        ...over,
      });
    const line = (panel: EventsPanel) => panel.element.querySelector(".events-krallen__minimum");
    const minMark = (panel: EventsPanel) => panel.element.querySelector<HTMLElement>(".events-goals__mark--min");

    it("below it: a red mark at half the goal and what the end will cost", () => {
      const { panel } = mounted();
      panel.render(list([withMinimum(40_000_000, 2, 75_000_000)]));
      expect(minMark(panel)?.textContent).toBe("75M");
      expect(minMark(panel)?.style.left).toBe("16.7%");
      expect(minMark(panel)?.classList.contains("events-goals__mark--done")).toBe(false);
      expect(panel.element.querySelectorAll(".events-goals__tick--min")).toHaveLength(1);
      expect(line(panel)?.textContent).toBe("▼Below 75M: −1 level");
      expect(line(panel)?.querySelector("img.events-krallen__minimum-icon")).not.toBeNull();
      // The top goal stays the last figure, kept inside the bar's end.
      expect(panel.element.querySelector(".events-goals__marks")?.lastElementChild?.textContent).toBe("450M");
      panel.close();
    });

    it("a level 1 Krallen: she leaves", () => {
      const { panel } = mounted();
      panel.render(list([withMinimum(0, 1, 45_000_000)]));
      expect(line(panel)?.textContent).toBe("▼Below 45M: Krallen leaves");
      panel.close();
    });

    it("at or above it: the mark turns green and the line goes", () => {
      const { panel } = mounted();
      panel.render(list([withMinimum(75_000_000, 2, 75_000_000)]));
      expect(minMark(panel)?.classList.contains("events-goals__mark--done")).toBe(true);
      expect(line(panel)).toBeNull();
      panel.close();
    });

    it("no Krallen at the hunt's start: no mark, no line", () => {
      const { panel } = mounted();
      panel.render(list([withMinimum(0, 0, 0, { krallen: { level: 0, maxLevel: 5, auraUntil: 0, startLevel: 0, minimum: 0, penalty: null } })]));
      expect(minMark(panel)).toBeNull();
      expect(line(panel)).toBeNull();
      panel.close();
    });

    it("an older server without the minimum: no mark, no line", () => {
      const { panel } = mounted();
      panel.render(list([withMinimum(0, 2, 75_000_000, { krallen: { level: 2, maxLevel: 5 } })]));
      expect(minMark(panel)).toBeNull();
      expect(line(panel)).toBeNull();
      panel.close();
    });

    it("an ended hunt says what its end took", () => {
      const { panel } = mounted();
      panel.render(list([withMinimum(10, 2, 125_000_000, { status: "ended", claimUntil: 99_999 }, { from: 3, to: 2 })]));
      expect(line(panel)?.textContent).toBe("▼Krallen lost a level: 3 → 2");
      panel.render(list([withMinimum(10, 0, 45_000_000, { status: "ended", claimUntil: 99_999 }, { from: 1, to: 0 })]));
      expect(line(panel)?.textContent).toBe("▼Krallen left");
      panel.close();
    });
  });
});

describe("rewardBadge: event coins (beta 7)", () => {
  it("the coin and the amount; claimed, a green +N", () => {
    const offer = rewardBadge({ kind: "eventCoins", amount: 15 });
    expect(offer.querySelector("[data-icon='eventcoin'], img")).not.toBeNull();
    // Drawn like the other painted reward icons (speed-up, Overdrive), so a Thanksgiving day tile lines up.
    expect(offer.querySelector("img.events-reward__icon")).not.toBeNull();
    expect(offer.querySelector(".events-reward__figure")!.textContent).toBe("15");
    const gained = rewardBadge({ kind: "eventCoins", amount: 15 }, true);
    expect(gained.querySelector(".events-reward__figure")!.textContent).toBe("+15");
    expect(gained.classList.contains("events-reward--gain")).toBe(true);
  });
});

describe("claimedLine: a claim's notice", () => {
  it("shows the rewards as badges, the full words on hover and for a screen reader", () => {
    const line = claimedLine("Day 1 claimed", DAYS!.days[0]!);
    expect(line.getAttribute("aria-label")).toBe("Day 1 claimed, gained 10,000 Twigs, 10,000 Pebbles");
    expect(line.title).toBe(line.getAttribute("aria-label"));
    expect(line.querySelector(".events-claimed__title")!.textContent).toBe("Day 1 claimed");
    expect(line.querySelectorAll(".events-reward .res-icon")).toHaveLength(2);
    // Claimed is a gain: "+10K" in green (owner, 28 Oct).
    expect(line.querySelector(".events-reward__figure")!.textContent).toBe("+10K");
    expect(line.querySelector(".events-reward--gain")).not.toBeNull();
  });

  it("leaves the calendar's rewards on offer plain, with no sign", () => {
    const { panel } = mounted();
    panel.render(list([event()]));
    const figures = [...panel.element.querySelectorAll(".events-reward__figure")].map((figure) => figure.textContent);
    expect(figures.length).toBeGreaterThan(0);
    expect(figures.every((figure) => !figure?.startsWith("+"))).toBe(true);
    expect(panel.element.querySelector(".events-reward--gain")).toBeNull();
    panel.close();
  });
});

describe("A day's reward tile (Thanksgiving tester faults, 8 Nov)", () => {
  it("puts Day 5's four piles in a 2 x 2 block, and two piles in a tighter pair", () => {
    const four = rewardBadge({ kind: "resources", amounts: { r1: 20_000, r2: 20_000, r3: 20_000, r4: 20_000 } });
    const block = four.querySelector(".events-reward__pictures");
    expect(block?.classList.contains("events-reward__pictures--block")).toBe(true);
    expect(block?.querySelectorAll(".res-icon")).toHaveLength(4);
    const two = rewardBadge({ kind: "resources", amounts: { r1: 30_000, r2: 30_000 } });
    expect(two.querySelector(".events-reward__pictures--pair")).not.toBeNull();
    expect(two.querySelector(".events-reward__pictures--block")).toBeNull();
  });

  it("keeps a small gap between two piles, never overlapping (Days 1 and 8, 9 Nov)", () => {
    const rule = /\.events-reward__pictures--pair > \.res-icon \+ \.res-icon \{([^}]*)\}/.exec(eventsCss)?.[1] ?? "";
    const gap = /margin-left:\s*(-?\d+)px/.exec(rule)?.[1];
    expect(Number(gap)).toBeGreaterThan(0);
  });

  it("draws speed-ups and Production Overdrive as painted icons, not line icons", () => {
    const speedup = rewardBadge({ kind: "speedup", item: "SP2", count: 2 });
    expect(speedup.querySelector("img.game-icon")?.getAttribute("data-icon")).toBe("speedup");
    expect(speedup.querySelector("svg")).toBeNull();
    const overdrive = rewardBadge({ kind: "shopItem", item: "POD" });
    expect(overdrive.querySelector("img.game-icon")?.getAttribute("data-icon")).toBe("overdrive");
    expect(overdrive.querySelector(".events-reward__figure")?.textContent).toBe("12h");
    const tools = rewardBadge({ kind: "shopItem", item: "BST" });
    expect(tools.querySelector("img.game-icon")?.getAttribute("data-icon")).toBe("tools");
  });

  it("names a decoration under its picture: Day 7's Acorn", () => {
    const acorn = rewardBadge({ kind: "decoration", type: 55, count: 1 });
    expect(acorn.querySelector(".events-reward__figure")?.textContent).toBe("Acorn");
    const two = rewardBadge({ kind: "decoration", type: 55, count: 2 });
    expect(two.querySelector(".events-reward__figure")?.textContent).toBe("Acorn x2");
  });
});

describe("Layout faults (picture tester, 9 Nov)", () => {
  const rule = (selector: string): string => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`).exec(eventsCss.replace(/\r\n/g, "\n"))?.[1] ?? "";
  };

  it("pins each day's Glimmers to the tile's foot, so a row's badges line up", () => {
    expect(rule(".events-day__rewards")).toMatch(/flex: 1;/);
    expect(rule(".events-day__rewards > .events-reward--eventCoins")).toMatch(/margin-top: auto;/);
  });

  it("puts a tier's Glimmers in a fixed-width column before a fixed-width end slot", () => {
    const { panel } = mounted();
    const ladder = {
      label: "Turkeys caught",
      counter: 30,
      tiers: [
        { need: 10, rewards: [{ kind: "eventCoins" as const, amount: 20 }], claimed: true },
        { need: 25, rewards: [{ kind: "resources" as const, amounts: { r1: 25_000, r2: 25_000, r3: 25_000, r4: 25_000 } }, { kind: "eventCoins" as const, amount: 35 }], claimed: false },
        { need: 50, rewards: [{ kind: "decoration" as const, type: 55, count: 1 }, { kind: "eventCoins" as const, amount: 55 }], claimed: false },
      ],
    };
    panel.render(list([event({ ladder })]));
    const rows = [...panel.element.querySelectorAll(".events-tier")];
    for (const row of rows) {
      expect(row.querySelector(".events-tier__rewards .events-reward--eventCoins")).toBeNull();
      expect(row.querySelector(".events-tier__coins > .events-reward--eventCoins")).not.toBeNull();
      expect(row.lastElementChild!.classList.contains("events-tier__end")).toBe(true);
    }
    expect(rows[1]!.querySelector(".events-tier__end .events-tier__claim")).not.toBeNull();
    expect(rows[2]!.querySelector(".events-tier__end .events-tier__mark")).not.toBeNull();
    expect(rule(".events-tier__coins")).toMatch(/flex: none;[\s\S]*width: \d+px;/);
    expect(rule(".events-tier__end")).toMatch(/flex: none;[\s\S]*width: \d+px;/);
    panel.close();
  });

  it("keeps every ladder row's lock, tick and Claim inside a 320 px phone", () => {
    // A long name wraps inside the rewards rather than pushing the end slot out.
    expect(rule(".events-tier__rewards")).toMatch(/min-width: 0;/);
    expect(rule(".events-tier__rewards > .events-reward")).toMatch(/min-width: 0;/);
    expect(rule(".events-tier__rewards .events-reward__figure")).toMatch(/white-space: normal;/);
    // The skinned Claim plate's ends and words fit the desktop slot: 2 x cap + 4 + "Claim" (39 px at 13 px).
    const plate = rule(":root[data-skin] .panel .events-tier__end > .events-tier__claim");
    const cap = Number(/--skin-button-cap: (\d+)px;/.exec(plate)?.[1]);
    const slot = Number(/width: (\d+)px;/.exec(rule(".events-tier__end"))?.[1]);
    expect(plate).toMatch(/font-size: var\(--text-sm\);/);
    expect(2 * cap + 4 + 39).toBeLessThanOrEqual(slot);
    // The phone block: what the fixed columns leave for the rewards in a 320 px row (about 246 px inside).
    const css = eventsCss.replace(/\r\n/g, "\n");
    const phone = css.slice(css.indexOf("A phone, down to 320 px"));
    const px = (selector: string, prop: string): number => {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const body = new RegExp(`\\n  ${escaped} \\{([^}]*)\\}`).exec(phone)?.[1] ?? "";
      return Number(new RegExp(`${prop}: (\\d+)px;`).exec(body)?.[1]);
    };
    const phoneSlot = px(".events-tier__end", "width");
    const left = 246 - 3 * 8 - px(".events-tier__need", "min-width") - px(".events-tier__coins", "width") - phoneSlot;
    expect(left).toBeGreaterThanOrEqual(71); // "Scarecrow" at 12 px
    // "Claim" at 12 px is 36 px.
    expect(2 * cap + 4 + 36).toBeLessThanOrEqual(phoneSlot);
  });

  it("sets every figure in a row of badges on the same line (the claim notice's +10K and +15)", () => {
    expect(rule(".events-claimed")).toMatch(/align-items: stretch;/);
    expect(rule(".events-claimed__title")).toMatch(/align-self: center;/);
    expect(rule(".events-reward")).toMatch(/justify-content: flex-end;/);
    expect(rule(".events-reward__pictures")).toMatch(/flex: 1 0 auto;/);
    expect(rule(".events-tier")).toMatch(/align-items: stretch;/);
  });

  it("lays the Claim button's rewards in one row of pictures and figures", () => {
    expect(rule(".events-claim__what")).toMatch(/display: flex;/);
    expect(rule(".events-claim__what .events-reward")).toMatch(/flex-direction: row;/);
  });

  it("gives countdowns the panel's hot text colour (the Classic cream is gone, owner 17 Dec 2026)", () => {
    expect(rule(".events-card__countdown")).toMatch(/color: var\(--events-hot-text\);/);
  });
});

describe("EventsPanel: the New to Map Room 2 card", () => {
  // Day 1: the kit used today, the takeover ready.
  const welcome = {
    startsAt: 0,
    endsAt: 10 * 86_400,
    daysLeft: 10,
    sets: 7,
    takeover: true,
    kit: false,
    takeoverLeft: 7,
    kitLeft: 6,
    takeoverToday: false,
    kitToday: true,
    nextDayAt: 86_400,
    takeoverUses: [],
    kitUses: [60],
  };

  it("puts the card first, before the events, while the days run", () => {
    const { panel } = mounted();
    panel.render(list([event()], { mr2Welcome: welcome }));
    const cards = [...panel.element.querySelectorAll<HTMLElement>(".events-card")];
    expect(cards[0]?.dataset["event"]).toBe("mr2-welcome");
    expect(cards[1]?.querySelector(".events-card__title")?.textContent).toBe("Halloween");
    expect(cards[0]?.querySelector("[data-welcome-ends]")?.textContent).toBe("10 days left");
    expect(cards[0]?.querySelector('[data-reward="takeover"] .events-welcome__state')?.textContent).toBe("Ready today");
    expect(cards[0]?.querySelector('[data-reward="kit"] .events-welcome__state')?.textContent).toBe("Used today, back tomorrow");
    expect(cards[0]?.querySelector(".events-welcome__help-button")?.textContent).toBe("?");
    panel.close();
  });

  it("draws no card when the server sends none, or null", () => {
    const { panel } = mounted();
    panel.render(list([event()]));
    expect(panel.element.querySelector(".events-card--mr2-welcome")).toBeNull();
    panel.render(list([event()], { mr2Welcome: null }));
    expect(panel.element.querySelector(".events-card--mr2-welcome")).toBeNull();
    panel.close();
  });

  it("keeps the card with all 7 of both used", () => {
    const { panel } = mounted();
    panel.render(list([event()], { mr2Welcome: { ...welcome, takeover: false, kit: false, takeoverLeft: 0, kitLeft: 0 } }));
    const card = panel.element.querySelector(".events-card--mr2-welcome");
    expect(card).not.toBeNull();
    expect(card?.querySelectorAll(".events-welcome__state--done")).toHaveLength(2);
    expect(card?.querySelectorAll(".events-welcome__mark")).toHaveLength(10);
    panel.close();
  });

  it("on a computer: the Frontier Pass on top, events in the main column, Coming up at the side", () => {
    const { panel } = mounted();
    const soon = event({ id: "soon", title: "Soon", status: "upcoming", startsAt: 2 * 86_400 });
    panel.render(list([event(), soon], { mr2Welcome: welcome }));
    const page = panel.element.querySelector(".events-page");
    expect([...(page?.children ?? [])].map((child) => child.className.split(" ")[0])).toEqual([
      "events-card",
      "events-page__main",
      "events-upcoming",
    ]);
    expect(page?.classList.contains("events-page--side")).toBe(true);
    expect(page?.querySelector(".events-page__main .events-card__title")?.textContent).toBe("Halloween");
    // Nothing on now: no side column, Coming up under the card.
    panel.render(list([soon], { mr2Welcome: welcome }));
    expect(panel.element.querySelector(".events-page")?.classList.contains("events-page--side")).toBe(false);
    expect(panel.element.querySelector(".events-page__main")).toBeNull();
    const css = eventsCss.replace(/\r\n/g, "\n");
    const desktop = css.slice(css.indexOf("@media (min-width: 620.02px) and (min-height: 500.02px)"));
    expect(desktop).toMatch(/\.events-panel \{\s*width: min\(1000px/);
    const wide = css.slice(css.indexOf("@media (min-width: 1100px) and (min-height: 500.02px)"));
    expect(wide).toMatch(/\.events-page > \.events-card--mr2-welcome \{\s*grid-column: 1 \/ -1;/);
    panel.close();
  });

  it("shows only the card, with no 'No event' line, when no event is on", () => {
    const { panel } = mounted();
    panel.render(list([], { mr2Welcome: welcome }));
    expect(panel.element.querySelector(".events-card--mr2-welcome")).not.toBeNull();
    expect(panel.element.querySelector(".events-status")).toBeNull();
    panel.close();
  });

  it("counts the days down on the tick", () => {
    const { panel } = mounted();
    panel.render(list([], { mr2Welcome: welcome }));
    panel.tick(8 * 86_400 + 30);
    expect(panel.element.querySelector("[data-welcome-ends]")?.textContent).toBe("2 days left");
    // The kit used on day 1 is back after the daily reset.
    expect(panel.element.querySelector('[data-reward="kit"] .events-welcome__state')?.textContent).toBe("Ready today");
    expect(panel.element.querySelector('[data-day="9"]')?.classList.contains("events-welcome__mark--today")).toBe(true);
    expect(panel.element.querySelector('[data-day="1"]')?.classList.contains("events-welcome__mark--gone")).toBe(true);
    panel.close();
  });

  it("goes to Map Room 2 from the card's button", () => {
    const onGoToMapRoom2 = vi.fn();
    const panel = new EventsPanel({ onClaimCalendar: vi.fn(), onClaimTier: vi.fn(), onRetry: vi.fn(), onClose: vi.fn(), onGoToMapRoom2 }).mount(document.body);
    panel.render(list([], { mr2Welcome: welcome }));
    const go = panel.element.querySelector<HTMLButtonElement>(".events-welcome__go");
    expect(go?.textContent).toBe("Go to Map Room 2");
    go?.click();
    expect(onGoToMapRoom2).toHaveBeenCalledOnce();
    panel.close();
  });

  it("hides the closed note and drops the days under the title on a phone", () => {
    const css = eventsCss.replace(/\r\n/g, "\n");
    expect(css).toMatch(/\.events-welcome__help\[hidden\] \{\s*display: none;/);
    const phone = css.slice(css.lastIndexOf("@media (max-width: 620px)"));
    expect(phone).toMatch(/\.events-welcome__days \{\s*grid-row: 2;/);
    expect(css).not.toMatch(/data-skin="flash"/);
  });
});

describe("rewardBadge: Korath's powers (Monster Madness)", () => {
  it("shows Flash's power portrait and its short name", () => {
    const badge = rewardBadge({ kind: "korath", power: 2 });
    expect(badge.classList).toContain("events-reward--korath");
    expect(badge.querySelector<HTMLImageElement>(".events-reward__image--korath")!.getAttribute("src")).toBe(
      "/events/korath-power-2.png",
    );
    expect(badge.querySelector(".events-reward__figure")?.textContent).toBe("Fire");
    expect(rewardBadge({ kind: "korath", power: 3 }).querySelector(".events-reward__figure")?.textContent).toBe("Fists");
  });

  it("is never signed as a gain", () => {
    const gained = rewardBadge({ kind: "korath", power: 1 }, true);
    expect(gained.classList).not.toContain("events-reward--gain");
    expect(gained.querySelector(".events-reward__figure")?.textContent).toBe("Burn");
  });
});

describe("EventsPanel: Monster Madness goals", () => {
  const madness = (counter: number): EventView =>
    event({
      id: "monster-madness-1",
      title: "Monster Madness",
      kind: "monster-madness",
      calendar: null,
      ladder: {
        label: "Takeover points",
        counter,
        tiers: [
          { need: 42_000_000, rewards: [{ kind: "korath", power: 1 }], claimed: false },
          { need: 94_500_000, rewards: [{ kind: "korath", power: 2 }], claimed: false },
          { need: 160_125_000, rewards: [{ kind: "korath", power: 3 }], claimed: false },
        ],
      },
    });

  it("draws one bar to the top goal, with a tick at each goal", () => {
    const bar = goalsBar(madness(50_000_000).ladder!);
    expect(bar.querySelector<HTMLElement>(".events-goals__fill")!.style.width).toBe("31.2%");
    const ticks = [...bar.querySelectorAll<HTMLElement>(".events-goals__tick")];
    expect(ticks.map((tick) => tick.style.left)).toEqual(["26.2%", "59%", "100%"]);
    expect(ticks.map((tick) => tick.classList.contains("events-goals__tick--done"))).toEqual([true, false, false]);
    expect([...bar.querySelectorAll(".events-goals__mark")].map((mark) => mark.textContent)).toEqual([
      "42M",
      "94.5M",
      "160.1M",
    ]);
    expect(bar.querySelector(".events-goals__bar")!.getAttribute("aria-valuenow")).toBe("50000000");
  });

  it("is on the Monster Madness card only", () => {
    const { panel } = mounted();
    panel.render(list([madness(50_000_000)]));
    expect(panel.element.querySelector(".events-ladder--goals .events-goals__bar")).not.toBeNull();
    expect(panel.element.querySelectorAll(".events-tier__claim")).toHaveLength(1);
    expect(panel.element.querySelector(".events-ladder__locked")).toBeNull();
  });

  const withCrystals = (held: number, canSpend: boolean) => {
    const onSpendCrystals = vi.fn();
    const panel = new EventsPanel({
      onClaimCalendar: vi.fn(),
      onClaimTier: vi.fn(),
      onRetry: vi.fn(),
      onClose: vi.fn(),
      crystals: () => held,
      onSpendCrystals,
      canSpendCrystals: () => canSpend,
    }).mount(document.body);
    panel.render(list([madness(50_000_000)]));
    return { panel, onSpendCrystals, line: panel.element.querySelector<HTMLElement>(".events-crystals")! };
  };

  it("offers Spend while an owned champion can take a crystal", () => {
    const { panel, onSpendCrystals, line } = withCrystals(2, true);
    expect(line.querySelector(".events-crystals__words")?.textContent).toBe("2 crystals ready to spend");
    const spend = line.querySelector<HTMLButtonElement>(".events-crystals__spend")!;
    expect(spend.textContent).toBe("Spend ›");
    spend.click();
    expect(onSpendCrystals).toHaveBeenCalledOnce();
    panel.close();
  });

  it("says the crystals are saved, with an outline Abilities button, when none can (owner, 29 Nov 2026)", () => {
    for (const [held, words] of [[2, "2 crystals saved"], [1, "1 crystal saved"]] as const) {
      const { panel, onSpendCrystals, line } = withCrystals(held, false);
      expect(line.querySelector(".events-crystals__words")?.textContent).toBe(words);
      const button = line.querySelector<HTMLButtonElement>(".events-crystals__spend")!;
      expect(button.textContent).toBe("Abilities ›");
      expect(button.classList.contains("btn--outline")).toBe(true);
      button.click();
      expect(onSpendCrystals).toHaveBeenCalledOnce();
      panel.close();
    }
  });

  it("on Map Room 1: says to upgrade the Map Room, before the points", () => {
    const { panel } = mounted();
    panel.render(list([{ ...madness(0), locked: "Upgrade your Map Room to level 2 to take part." }]));
    const note = panel.element.querySelector(".events-ladder--goals .events-ladder__locked");
    expect(note?.textContent).toBe("Upgrade your Map Room to level 2 to take part.");
    expect(note?.previousElementSibling).toBeNull();
    expect(note?.nextElementSibling?.classList.contains("events-calendar__head")).toBe(true);
  });
});

describe("EventsPanel: the weekend event (owner, 13 Nov: in Events, not a banner on the yard)", () => {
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
  const later: WeekendRun = { ...builders, key: "2026-11-21", startsAt: 7 * 86_400, endsAt: 9 * 86_400 };

  it("while it runs: a card first in the main column, icon, name, −30%, its line and the time left", () => {
    const { panel } = mounted();
    panel.render(list([event()], { weekend: { on: builders, next: null } }));
    const main = panel.element.querySelector(".events-page__main")!;
    const card = main.firstElementChild as HTMLElement;
    expect(card.classList.contains("events-card--weekend")).toBe(true);
    expect(card.dataset["event"]).toBe("weekend");
    expect(card.querySelector<HTMLImageElement>(".events-weekend__icon")?.dataset["icon"]).toBe("levelup");
    expect(card.querySelector(".events-weekend__title")?.textContent).toBe("Builder's Weekend");
    expect(card.querySelector(".events-weekend__amount")?.textContent).toBe("−30%");
    expect(card.querySelector(".events-weekend__line")?.textContent).toBe("Upgrades cost 30% less");
    expect(card.querySelector(".events-card__countdown")?.textContent).toBe("Ends in 1d 23h");
    // The Halloween card still follows it; nothing else went.
    expect(main.querySelectorAll(".events-card")).toHaveLength(2);
    expect(panel.element.querySelector(".events-upcoming")).toBeNull();
    panel.close();
  });

  it("Christmas, while it is on, sits above it (owner, 28 Nov 2026: \"First, while Christmas is on\")", () => {
    const { panel } = mounted();
    const christmas = event({ id: "christmas-2026", kind: "christmas", endsAt: 14 * 86_400 });
    const turkey = event({ id: "thanksgiving-2026", kind: "thanksgiving", endsAt: 5 * 86_400 });
    panel.render(list([turkey, christmas], { weekend: { on: builders, next: null } }));
    const cards = [...panel.element.querySelectorAll<HTMLElement>(".events-page__main > .events-card")];
    expect(cards.map((card) => card.dataset["event"])).toEqual(["christmas-2026", "weekend", "thanksgiving-2026"]);
    // Over, with presents still to claim: back where any event sits, after the weekend and the ones on.
    panel.render(list([turkey, { ...christmas, status: "ended" }], { weekend: { on: builders, next: null } }));
    const after = [...panel.element.querySelectorAll<HTMLElement>(".events-page__main > .events-card")];
    expect(after.map((card) => card.dataset["event"])).toEqual(["weekend", "thanksgiving-2026", "christmas-2026"]);
    panel.close();
  });

  it("ticks its time left with the page's other countdowns", () => {
    const { panel } = mounted();
    panel.render(list([], { weekend: { on: builders, next: null } }));
    panel.tick(builders.endsAt - 90 * 60);
    expect(panel.element.querySelector(".events-weekend .events-card__countdown")?.textContent).toBe("Ends in 1h 30m");
    panel.close();
  });

  it("opens the weekend pop-up when pressed", () => {
    const options = { onClaimCalendar: vi.fn(), onClaimTier: vi.fn(), onRetry: vi.fn(), onClose: vi.fn(), onOpenWeekend: vi.fn() };
    const panel = new EventsPanel(options).mount(document.body);
    panel.render(list([], { weekend: { on: builders, next: null } }));
    panel.element.querySelector<HTMLButtonElement>("button.events-weekend")!.click();
    expect(options.onOpenWeekend).toHaveBeenCalledWith(builders);
    panel.close();
  });

  it("no 'No event' line while only the weekend runs", () => {
    const { panel } = mounted();
    panel.render(list([], { weekend: { on: builders, next: null } }));
    expect(panel.element.querySelector(".events-status")).toBeNull();
    expect(panel.element.querySelectorAll(".events-card--weekend")).toHaveLength(1);
    panel.close();
  });

  it("none running: the next one under Coming up, in its place by start, counting down to it", () => {
    const { panel } = mounted();
    const soon = event({ id: "soon", title: "Soon", status: "upcoming", startsAt: 2 * 86_400 });
    const late = event({ id: "late", title: "Late", status: "upcoming", startsAt: 20 * 86_400 });
    panel.render(list([soon, late], { weekend: { on: null, next: later } }));
    expect(panel.element.querySelector(".events-card--weekend")).toBeNull();
    const items = [...panel.element.querySelectorAll<HTMLElement>(".events-upcoming__item")];
    expect(items.map((item) => item.dataset["event"])).toEqual(["soon", "weekend", "late"]);
    const weekend = items[1]!;
    expect(weekend.querySelector(".events-weekend__title")?.textContent).toBe("Builder's Weekend");
    expect(weekend.querySelector(".events-weekend__amount")?.textContent).toBe("−30%");
    expect(weekend.querySelector(".events-upcoming__text")?.textContent).toBe("Upgrades cost 30% less");
    expect(weekend.querySelector(".events-card__countdown")?.textContent).toBe("Starts in 6d 23h");
    expect(panel.element.querySelector(".events-status")?.textContent).toBe("No event is on right now.");
    panel.close();
  });

  it("none running and none known: nothing extra", () => {
    const { panel } = mounted();
    panel.render(list([], { weekend: { on: null, next: null } }));
    expect(panel.element.querySelector("[data-event='weekend']")).toBeNull();
    expect(panel.element.querySelector(".events-upcoming")).toBeNull();
    expect(panel.element.querySelector(".events-status")?.textContent).toBe("No event is on right now.");
    panel.close();
  });
});

describe("the prize track's sums", () => {
  it("spaces the goals evenly and fills straight between them", () => {
    const needs = [25, 50, 150, 200];
    expect(trackShare(0, needs)).toBe(0);
    expect(trackShare(25, needs)).toBe(25);
    expect(trackShare(100, needs)).toBe(62.5);
    expect(trackShare(175, needs)).toBe(87.5);
    expect(trackShare(500, needs)).toBe(100);
    expect(trackShare(5, [])).toBe(0);
  });

  it("opens on the first goal ready, else the next to reach, else the last", () => {
    const tier = (need: number, claimed = false) => ({ need, rewards: [], claimed });
    expect(trackFocus({ label: "", counter: 60, tiers: [tier(25, true), tier(50), tier(150)] })).toBe(1);
    expect(trackFocus({ label: "", counter: 60, tiers: [tier(25, true), tier(50, true), tier(150)] })).toBe(2);
    expect(trackFocus({ label: "", counter: 160, tiers: [tier(25, true), tier(50, true), tier(150, true)] })).toBe(2);
  });

  it("shows a decoration over the bar first, then Shiny, then Glimmers", () => {
    expect(heroReward([{ kind: "shiny", amount: 1 }, { kind: "decoration", type: 235, count: 1 }])?.kind).toBe("decoration");
    expect(heroReward([{ kind: "eventCoins", amount: 1 }, { kind: "shiny", amount: 1 }])?.kind).toBe("shiny");
    expect(heroReward([])).toBeUndefined();
  });
});
