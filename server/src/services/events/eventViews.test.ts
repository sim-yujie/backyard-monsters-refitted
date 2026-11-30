import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { eventsAnswer, WhatsNewSeenSchema } from "../../controllers/events/eventsState.js";
import type { User } from "../../database/models/user.model.js";
import { EVENTS, KRALLEN_AURA_GOALS, KRALLEN_HUNT_GOALS, krallenHunt, type EventDefinition } from "../../game-data/events/events.js";
import { eventView, hasTierToClaim } from "./eventViews.js";
import { memoryProgressStore, NO_PROGRESS } from "./progressStore.js";
import { memoryWelcomeStore, useWelcomeStore } from "./mr2Welcome.js";
import { visibleEvents } from "./schedule.js";

const DAY = 86_400;
const START = Date.UTC(2030, 0, 1) / 1000;
const EVENT: EventDefinition = {
  id: "e",
  title: "E",
  text: "t",
  kind: "test",
  startsAt: new Date(START * 1000).toISOString(),
  endsAt: new Date((START + 3 * DAY) * 1000).toISOString(),
  calendar: [
    { rewards: [{ kind: "shiny", amount: 1 }] },
    { rewards: [{ kind: "shiny", amount: 2 }] },
  ],
};
const window = { startsAt: START, endsAt: START + 3 * DAY };

describe("eventView", () => {
  test("an upcoming event shows its calendar but nothing to claim", () => {
    const view = eventView({ event: EVENT, window, status: "upcoming" }, NO_PROGRESS, START - DAY);
    expect(view).toMatchObject({ id: "e", status: "upcoming", startsAt: START, banner: null, ladder: null });
    expect(view.calendar).toEqual({ days: [[{ kind: "shiny", amount: 1 }], [{ kind: "shiny", amount: 2 }]], claimed: 0, canClaim: false, nextAt: null });
  });

  test("active: claimable until today's is claimed, then the next UTC midnight; nothing after the last day", () => {
    const active = { event: EVENT, window, status: "active" as const };
    expect(eventView(active, NO_PROGRESS, START + 60).calendar).toMatchObject({ canClaim: true, nextAt: null });
    const today = { ...NO_PROGRESS, calendarDays: 1, calendarLast: "2030-01-01" };
    expect(eventView(active, today, START + 60).calendar).toMatchObject({ claimed: 1, canClaim: false, nextAt: START + DAY });
    expect(eventView(active, today, START + DAY).calendar).toMatchObject({ canClaim: true, nextAt: null });
    const done = { ...NO_PROGRESS, calendarDays: 2, calendarLast: "2030-01-02" };
    expect(eventView(active, done, START + 2 * DAY).calendar).toMatchObject({ claimed: 2, canClaim: false, nextAt: null });
  });
});

describe("an event's words before and after its start", () => {
  const halloween = EVENTS.find((event) => event.id === "halloween-2026")!;
  const start = Date.parse(halloween.startsAt) / 1000;
  const shown = (now: number) => visibleEvents(now, EVENTS, new Set()).find((one) => one.event.id === halloween.id)!;

  test("Halloween says it is coming while it counts down, and is here once it starts", () => {
    const before = shown(start - 6 * DAY);
    expect(before.status).toBe("upcoming");
    expect(eventView(before, NO_PROGRESS, start - 6 * DAY).text).toStartWith("Spooky season is coming!");
    const after = shown(start + 60);
    expect(after.status).toBe("active");
    expect(eventView(after, NO_PROGRESS, start + 60).text).toStartWith("Spooky season is here!");
  });

  test("an event without upcoming words shows its text either way", () => {
    expect(eventView({ event: EVENT, window, status: "upcoming" }, NO_PROGRESS, START - DAY).text).toBe("t");
  });
});

describe("the Krallen Hunt's view", () => {
  const hunt = krallenHunt(2030, 1);
  const huntWindow = { startsAt: Date.parse(hunt.startsAt) / 1000, endsAt: Date.parse(hunt.endsAt) / 1000 };
  const scheduled = { event: hunt, window: huntWindow, status: "active" as const };
  const player = (townHall: number, tutorialDone = true, krallenLevel = 0) => ({ townHall, tutorialDone, krallenLevel, mapRoom2: true });

  test("locked below Town Hall 6 or before the guided start is done, with the reason in words", () => {
    expect(eventView(scheduled, NO_PROGRESS, huntWindow.startsAt, player(5)).locked).toBe("Reach Town Hall 6 to take part.");
    expect(eventView(scheduled, NO_PROGRESS, huntWindow.startsAt, player(6, false)).locked).toBe("Finish the guided start to take part.");
    expect(eventView(scheduled, NO_PROGRESS, huntWindow.startsAt, player(9)).locked).toBeNull();
  });

  test("carries the Krallen level and the claim deadline 7 days after the end", () => {
    const view = eventView(scheduled, { ...NO_PROGRESS, counter: 12 }, huntWindow.startsAt, player(6, true, 3));
    expect(view.krallen).toEqual({ level: 3, maxLevel: 5, auraUntil: 0, startLevel: 3, minimum: 125_000_000, penalty: null });
    expect(view.claimUntil).toBe(huntWindow.endsAt + 7 * DAY);
    expect(view.ladder).toMatchObject({
      counter: 12,
      tiers: [
        { need: KRALLEN_HUNT_GOALS[3], claimed: false },
        { need: KRALLEN_AURA_GOALS[3], claimed: false },
      ],
    });
    expect(eventView({ event: EVENT, window, status: "active" }, NO_PROGRESS, START).krallen).toBeNull();
    expect(eventView({ event: EVENT, window, status: "active" }, NO_PROGRESS, START).claimUntil).toBeNull();
  });

  test("shows each player their own goal, in the bar and in the words", () => {
    const goalOf = (level: number) => eventView(scheduled, NO_PROGRESS, huntWindow.startsAt, player(6, true, level));
    expect([0, 1, 2, 3, 4, 5].map((level) => goalOf(level).ladder!.tiers[0]!.need)).toEqual([
      60_000_000, 90_000_000, 150_000_000, 250_000_000, 300_000_000, 300_000_000,
    ]);
    expect(goalOf(0).text).toStartWith("Take 60 million loot in attacks");
    expect(goalOf(3).text).toStartWith("Take 250 million loot in attacks");
    expect(goalOf(3).text).not.toContain("{goal}");
  });

  test("a goal claimed this month keeps the goal it was claimed at, though she is a level higher now", () => {
    const claimed = { ...NO_PROGRESS, counter: 160_000_000, claimedTiers: [0] };
    const view = eventView(scheduled, claimed, huntWindow.startsAt, player(6, true, 3));
    expect(view.ladder!.tiers[0]).toMatchObject({ need: 150_000_000, claimed: true });
    expect(view.text).toStartWith("Take 150 million loot");
  });

  test("the 3x mark is 3x the goal she began the hunt with: 180/270/450/750/900 million", () => {
    const auraOf = (level: number, claimedTiers: number[] = []) =>
      eventView(scheduled, { ...NO_PROGRESS, claimedTiers }, huntWindow.startsAt, player(6, true, level)).ladder!.tiers[1]!;
    expect([0, 1, 2, 3, 4, 5].map((level) => auraOf(level).need)).toEqual([
      180_000_000, 270_000_000, 450_000_000, 750_000_000, 900_000_000, 900_000_000,
    ]);
    // The first mark raised her from 2 to 3: the 3x mark stays 450 million, not 750.
    expect(auraOf(3, [0]).need).toBe(450_000_000);
    // Raised from 4 to the top: still 900 million.
    expect(auraOf(5, [0]).need).toBe(900_000_000);
    // Only the 3x mark claimed: it raised nothing, so her level now is her level at the start.
    expect(auraOf(3, [1]).need).toBe(750_000_000);
    expect(auraOf(3, [1]).rewards).toEqual([{ kind: "krallenAura", until: Date.UTC(2030, 2, 1) / 1000 }]);
  });

  test("carries when her aura runs out", () => {
    const view = eventView(scheduled, NO_PROGRESS, huntWindow.startsAt, { ...player(6, true, 4), krallenAuraUntil: 1_900_000_000 });
    expect(view.krallen).toEqual({
      level: 4,
      maxLevel: 5,
      auraUntil: 1_900_000_000,
      startLevel: 4,
      minimum: 150_000_000,
      penalty: null,
    });
  });

  test("a Krallen at the top still has the 3x mark to claim, but never the first", () => {
    const at = (counter: number, claimedTiers: number[] = []) =>
      hasTierToClaim(eventView(scheduled, { ...NO_PROGRESS, counter, claimedTiers }, huntWindow.startsAt, player(6, true, 5)));
    expect(at(300_000_000)).toBe(false);
    expect(at(899_999_999)).toBe(false);
    expect(at(900_000_000)).toBe(true);
    expect(at(900_000_000, [1])).toBe(false);
    // Below the top both marks pay: level 2 at the start, raised to 3 by the first.
    const level2 = (counter: number, claimedTiers: number[] = []) =>
      hasTierToClaim(
        eventView(scheduled, { ...NO_PROGRESS, counter, claimedTiers }, huntWindow.startsAt, player(6, true, claimedTiers.includes(0) ? 3 : 2)),
      );
    expect(level2(150_000_000)).toBe(true);
    expect(level2(449_999_999, [0])).toBe(false);
    expect(level2(450_000_000, [0])).toBe(true);
  });
});

describe("GET /bm/events after a hunt ends", () => {
  const forced = process.env.EVENTS_FORCE_ON;
  beforeEach(() => delete process.env.EVENTS_FORCE_ON);
  afterEach(() => {
    if (forced === undefined) delete process.env.EVENTS_FORCE_ON;
    else process.env.EVENTS_FORCE_ON = forced;
  });
  const em = { execute: async () => [] } as never;
  const user = { userid: 4, save: { buildingdata: { "0": { id: 0, t: 14, l: 6 } }, tutorialstage: 205, champion: [] } } as unknown as User;
  const DEC_3 = Date.UTC(2026, 11, 3) / 1000;
  const DEC_9 = Date.UTC(2026, 11, 9) / 1000;
  /** The goal for a player with no Krallen yet. */
  const WIN = KRALLEN_HUNT_GOALS[0]!;
  const ids = async (store: ReturnType<typeof memoryProgressStore>, now: number) =>
    (await eventsAnswer(em, store, user, now)).events.map((view) => `${view.id}:${view.status}`);

  test("shown as ended only with the goal reached and not claimed, and only within the 7 days", async () => {
    const store = memoryProgressStore();
    expect(await ids(store, DEC_3)).not.toContain("krallen-2026-11:ended");
    await store.addToCounter(em, 4, "krallen-2026-11", WIN);
    expect(await ids(store, DEC_3)).toContain("krallen-2026-11:ended");
    expect(await ids(store, DEC_9)).not.toContain("krallen-2026-11:ended");
    await store.claimTier(em, 4, "krallen-2026-11", 0, WIN);
    expect(await ids(store, DEC_3)).not.toContain("krallen-2026-11:ended");
  });

  test("not shown to a player whose Krallen is at the top already: the goal pays nothing more", async () => {
    const store = memoryProgressStore();
    await store.addToCounter(em, 4, "krallen-2026-11", WIN);
    const topped = { ...user, save: { ...user.save, champion: [{ t: 5, l: 5 }] } } as unknown as User;
    const views = (await eventsAnswer(em, store, topped, DEC_3)).events.map((view) => view.id);
    expect(views).not.toContain("krallen-2026-11");
  });

  test("next month's hunt is not coming up while this month's runs; it is once this one is over (owner, 15 Nov 2026)", async () => {
    const store = memoryProgressStore();
    const NOV_15 = Date.UTC(2026, 10, 15, 13, 30) / 1000;
    const during = await ids(store, NOV_15);
    expect(during).toContain("krallen-2026-11:active");
    expect(during.filter((id) => id.startsWith("krallen-2026-12"))).toEqual([]);
    expect(await ids(store, DEC_3)).toContain("krallen-2026-12:upcoming");
  });
});

describe("GET /bm/events: Frostmaw's lore on the Christmas card (owner, 30 Nov 2026)", () => {
  const forced = process.env.EVENTS_FORCE_ON;
  beforeEach(() => delete process.env.EVENTS_FORCE_ON);
  afterEach(() => {
    if (forced === undefined) delete process.env.EVENTS_FORCE_ON;
    else process.env.EVENTS_FORCE_ON = forced;
  });
  const em = { execute: async () => [] } as never;
  const save = { buildingdata: { "0": { id: 0, t: 14, l: 6 } }, tutorialstage: 205, champion: [] };
  const player = (aiattacks: unknown) => ({ userid: 4, save: { ...save, aiattacks } }) as unknown as User;
  const MET = { recent: [], frostmaw: { at: Date.UTC(2026, 11, 20) / 1000, raidId: "frost-1" } };
  const christmas = EVENTS.find((event) => event.id === "christmas-2026")!;
  const ON = Date.parse(christmas.startsAt) / 1000 + 60;
  const BEFORE = Date.parse(christmas.startsAt) / 1000 - 3 * DAY;
  const views = async (aiattacks: unknown, now: number) => (await eventsAnswer(em, memoryProgressStore(), player(aiattacks), now)).events;

  test("a player Frostmaw has raided gets the box on the Christmas card, and on no other", async () => {
    const shown = await views(MET, ON);
    expect(shown.find((view) => view.id === "christmas-2026")?.frostmaw).toBe(true);
    expect(shown.filter((view) => view.frostmaw).map((view) => view.id)).toEqual(["christmas-2026"]);
  });

  test("anyone else gets no key at all: no hint the frost raids exist", async () => {
    for (const aiattacks of [null, {}, { recent: [] }, { frostmaw: { raidId: "frost-1" } }, { frostmaw: true }]) {
      const shown = await views(aiattacks, ON);
      expect(shown.length).toBeGreaterThan(0);
      for (const view of shown) expect("frostmaw" in view).toBe(false);
    }
  });

  test("not on Christmas while it is still coming up", async () => {
    const upcoming = (await views(MET, BEFORE)).find((view) => view.id === "christmas-2026");
    expect(upcoming?.status).toBe("upcoming");
    expect(upcoming && "frostmaw" in upcoming).toBe(false);
  });

  test("Christmas's own words never name Frostmaw or Krampus, before or after its start", () => {
    for (const words of [christmas.text, christmas.upcomingText ?? ""]) {
      expect(words).not.toMatch(/frostmaw|krampus/i);
    }
  });
});

describe("POST /bm/whatsnew/seen body", () => {
  test("takes a release name, nothing else", () => {
    expect(WhatsNewSeenSchema.parse({ version: "2.0.0-beta.4" })).toEqual({ version: "2.0.0-beta.4" });
    expect(WhatsNewSeenSchema.safeParse({ version: "<script>" }).success).toBe(false);
    expect(WhatsNewSeenSchema.safeParse({ version: "x".repeat(33) }).success).toBe(false);
    expect(WhatsNewSeenSchema.safeParse({}).success).toBe(false);
  });
});

describe("GET /bm/events: the New to Map Room 2 card", () => {
  const em = { execute: async () => [] } as never;
  const NOW = Date.UTC(2030, 5, 1) / 1000;
  const onMr2 = { userid: 5, save: { buildingdata: {}, tutorialstage: 205, champion: [], mr2upgraded: true } } as unknown as User;
  const onMr1 = { userid: 6, save: { buildingdata: {}, tutorialstage: 205, champion: [], mapversion: 1 } } as unknown as User;

  test("a player on Map Room 2 sees days left and both rewards; one on Map Room 1 sees none", async () => {
    const previous = useWelcomeStore(memoryWelcomeStore(NOW - 2 * DAY));
    try {
      const body = await eventsAnswer(em, memoryProgressStore(), onMr2, NOW);
      expect(body.mr2Welcome).toEqual({
        startsAt: NOW - 2 * DAY,
        endsAt: NOW + 8 * DAY,
        daysLeft: 8,
        sets: 7,
        takeover: true,
        kit: true,
        takeoverLeft: 7,
        kitLeft: 7,
        takeoverToday: false,
        kitToday: false,
        nextDayAt: NOW + DAY,
        takeoverUses: [],
        kitUses: [],
      });
      expect((await eventsAnswer(em, memoryProgressStore(), onMr1, NOW)).mr2Welcome).toBeNull();
    } finally {
      useWelcomeStore(previous);
    }
  });

  test("gone after the 10 days; kept all 10 days once all 7 sets are used", async () => {
    const store = memoryWelcomeStore(NOW - 11 * DAY);
    const previous = useWelcomeStore(store);
    try {
      expect((await eventsAnswer(em, memoryProgressStore(), onMr2, NOW)).mr2Welcome).toBeNull();
      const all = [1, 2, 3, 4, 5, 6, NOW - DAY + 60];
      store.rows.set(5, { start: NOW - 8 * DAY, takeoverUses: all, kitUses: all, takeoverDay: "2030-05-31", kitDay: "2030-05-31" });
      expect((await eventsAnswer(em, memoryProgressStore(), onMr2, NOW)).mr2Welcome).toMatchObject({
        daysLeft: 2,
        takeover: false,
        kit: false,
        takeoverLeft: 0,
        kitLeft: 0,
        takeoverUses: all,
      });
      // Today's takeover used (it is just past midnight), the kit not: kit ready, takeover back tomorrow.
      store.rows.set(5, { start: NOW - DAY, takeoverUses: [NOW + 5], kitUses: [NOW - DAY + 60], takeoverDay: "2030-06-01", kitDay: "2030-05-31" });
      expect((await eventsAnswer(em, memoryProgressStore(), onMr2, NOW + 10)).mr2Welcome).toMatchObject({
        takeover: false,
        kit: true,
        takeoverToday: true,
        kitToday: false,
        takeoverLeft: 6,
        kitLeft: 6,
      });
    } finally {
      useWelcomeStore(previous);
    }
  });
});
