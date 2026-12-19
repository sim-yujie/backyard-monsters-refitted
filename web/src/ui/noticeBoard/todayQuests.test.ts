// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameNotification } from "@/api/notifications";
import type { QuestsView, QuestView } from "@/api/quests";
import { setFriendsOpener } from "@/game/friends/friendsView";
import type { YardMounts } from "@/game/yard/yardPlugins";
import { tabCount, type AlertsFeed, type BoardContext, type PosterSpec } from "./contract";
import {
  questsNewKey,
  resetTodayFlip,
  resetTodayTab,
  tickCountdowns,
  todayPosters,
  todayTab,
  USED_BACK_MS,
  weekOf,
} from "./todayTab";
import { resourceChip } from "./poster";
import { typeName } from "@/game/yard/planner/summary";
import { resourceRealm, setResourceRealm } from "@/ui/resourceIcon";

/**
 * Today's quests and alerts (owner, 15 Dec 2026): the daily card gains the
 * one free Swap, a Weekly card sits beside it, the Quests window's "All
 * quests" way out is gone, and one Alerts card replaces "While you were away"
 * with the bell's list, its unread count on the Today sign.
 */

const NOW = Date.UTC(2030, 0, 9, 10) / 1000; // a Wednesday
const NEXT_DAY = Date.UTC(2030, 0, 10) / 1000;
const NEXT_WEEK = Date.UTC(2030, 0, 14) / 1000; // the Monday after

const quest = (slot: number, over: Partial<QuestView> = {}): QuestView => ({
  slot,
  kind: "mushroom",
  need: 3,
  have: 1,
  claimed: false,
  ready: false,
  rewards: [{ kind: "shiny", amount: 2 }],
  ...over,
});

const questsView = (over: { swapsLeft?: number; daily?: QuestView[]; weekly?: QuestView[] } = {}): QuestsView => ({
  now: NOW,
  nextDayAt: NEXT_DAY,
  nextWeekAt: NEXT_WEEK,
  claimable: 0,
  login: { day: 2, claimedToday: true, onCard: 2, shiny: [2, 2, 3, 3, 5, 5, 10] },
  daily: {
    quests: over.daily ?? [quest(0), quest(1, { have: 3, ready: true }), quest(2, { claimed: true, have: 3 })],
    bonus: { shiny: 5, ready: false, claimed: false },
    swapsLeft: over.swapsLeft ?? 1,
  },
  weekly: {
    quests: over.weekly ?? [
      quest(0, { kind: "weeklyFights", need: 7, have: 7, ready: true }),
      quest(1, { kind: "weeklyFights", need: 7, have: 2 }),
      quest(2, { kind: "weeklyFights", need: 7, have: 0 }),
    ],
    bonus: { shiny: 10, ready: false, claimed: false },
  },
});

const alert = (id: number, over: Partial<GameNotification> = {}): GameNotification => ({
  id,
  kind: "achievement",
  baseid: null,
  at: NOW - 600,
  read: false,
  jobs: [{ kind: "achievement", id: 20, at: NOW - 600, t: null, detail: { name: "Hall of the Deep", shiny: 15 } }] as never,
  ...over,
});

const feed = (over: Partial<AlertsFeed> = {}): AlertsFeed & { markRead: ReturnType<typeof vi.fn>; load: ReturnType<typeof vi.fn> } =>
  ({
    list: [alert(3), alert(2, { read: true }), alert(1, { kind: "friend", read: true, jobs: [{ event: "gift", userid: 9, username: "Bob" }] as never })],
    failed: false,
    unread: 1,
    load: vi.fn(async () => undefined),
    markRead: vi.fn(async () => undefined),
    ...over,
  }) as never;

/** An outpost's baseid, for the board opened on an outpost. */
const OUTPOST = "22913802238208";
/** The Inferno yard's baseid, for the board opened in the Inferno. */
const INFERNO = "4400";

const contextOf = (quests: QuestsView | null = questsView(), alerts: AlertsFeed = feed(), yard: string | null = null) => {
  const focusBuilding = vi.fn();
  const ctx = {
    mounts: {
      scene: { focusBuilding, openYard: vi.fn() },
      store: { kind: yard === null ? "main" : yard === INFERNO ? "inferno" : "outpost", baseid: yard ?? undefined, save: {} },
    } as unknown as YardMounts,
    view: {},
    quests,
    now: () => NOW,
    phone: () => false,
    isNew: () => false,
    markSeen: vi.fn(),
    claiming: () => null,
    claimLogin: vi.fn(async () => null),
    claimQuest: vi.fn(async () => null),
    claimBonus: vi.fn(async () => null),
    swapQuest: vi.fn(async (): Promise<string | null> => null),
    alerts,
    open: vi.fn(),
    close: vi.fn(),
    changed: vi.fn(),
  };
  return ctx as typeof ctx & BoardContext;
};

const byId = (ctx: BoardContext, id: string): PosterSpec => {
  const poster = todayPosters(ctx).find((one) => one.id === id);
  if (!poster) throw new Error(`no poster ${id}`);
  return poster;
};

const build = (ctx: BoardContext, id: string): HTMLElement => {
  const body = byId(ctx, id).build(ctx);
  document.body.append(body);
  return body;
};

afterEach(() => {
  document.body.replaceChildren();
  resetTodayTab();
  resetTodayFlip();
  setFriendsOpener(null);
});

describe("Today's posters", () => {
  it("in order: Daily Shiny, daily quests, weekly quests, Alerts; no 'While you were away' any more", () => {
    expect(todayPosters(contextOf()).map((one) => one.id)).toEqual(["claim", "quests", "weekly", "alerts"]);
  });

  it("before the quests are read: only the Alerts", () => {
    expect(todayPosters(contextOf(null)).map((one) => one.id)).toEqual(["alerts"]);
  });

  it("no weekly poster while the yard has no weekly quests yet", () => {
    expect(todayPosters(contextOf(questsView({ weekly: [] }))).map((one) => one.id)).not.toContain("weekly");
  });

  it("the daily quests have no 'All quests' button: the Quests window is gone", () => {
    const body = build(contextOf(), "quests");
    expect([...body.querySelectorAll("button")].map((one) => one.textContent?.trim())).not.toContain("All quests");
  });
});

describe.each([
  ["an outpost", OUTPOST],
  ["the Inferno", INFERNO],
])("Today on %s (owner, 15 Dec 2026: the board's button is there too)", (_where, yard) => {
  it("the same posters, and the claims and Swap go through the board as on the main yard", async () => {
    const ctx = contextOf(questsView({ swapsLeft: 1 }), feed(), yard);
    expect(todayPosters(ctx).map((one) => one.id)).toEqual(["claim", "quests", "weekly", "alerts"]);
    const body = build(ctx, "quests");
    body.querySelector<HTMLButtonElement>('[data-swap="0"]')!.click();
    body.querySelector<HTMLButtonElement>('[data-swap-yes="0"]')!.click();
    body.querySelector<HTMLButtonElement>('[data-claim="daily:1"]')!.click();
    await Promise.resolve();
    expect(ctx.swapQuest).toHaveBeenCalledWith(0);
    expect(ctx.claimQuest).toHaveBeenCalledWith("daily", 1);
  });

  it("has no Korath poster, even from an older server's answer (owner, 17 Dec 2026: his own pop-up)", () => {
    const ctx = contextOf(questsView(), feed(), yard);
    (ctx as { view: unknown }).view = { unlocks: [{ id: "korath", at: null }] };
    expect(todayPosters(ctx).map((one) => one.id)).toEqual(["claim", "quests", "weekly", "alerts"]);
  });
});

describe("a daily quest's card turns over to its Swap (owner, 15 Dec 2026)", () => {
  const face = (body: HTMLElement, slot: number) => {
    const row = body.querySelector<HTMLElement>(`.nb-quest[data-slot="${slot}"]`)!;
    return {
      row,
      front: row.querySelector<HTMLElement>(".nb-quest__front")!,
      back: row.querySelector<HTMLElement>(".nb-quest__back"),
      over: () => row.querySelector(".nb-quest__flip")?.classList.contains("nb-quest__flip--over") ?? false,
    };
  };

  it("a daily quest in progress is a button; finished and claimed ones do not turn; no Swap button any more", () => {
    const body = build(contextOf(), "quests");
    expect(body.querySelector(".nb-quest__swap")).toBeNull();
    expect([...body.querySelectorAll("button")].map((one) => one.textContent?.trim())).not.toContain("Swap");
    const open = face(body, 0);
    expect(open.front.tagName).toBe("BUTTON");
    expect(open.front.getAttribute("aria-label")).toContain("Press to swap it");
    expect(open.back).not.toBeNull();
    // The back cannot be reached while it faces away.
    expect(open.back!.inert).toBe(true);
    expect(face(body, 1).back).toBeNull();
    expect(face(body, 2).back).toBeNull();
    expect(face(body, 2).front.tagName).toBe("DIV");
  });

  it("a tap turns it over to 'Swap this quest?'; Yes swaps that slot", async () => {
    const ctx = contextOf();
    const body = build(ctx, "quests");
    const card = face(body, 0);
    card.front.click();
    expect(card.over()).toBe(true);
    expect(card.back!.inert).toBe(false);
    expect(card.front.inert).toBe(true);
    expect(card.back!.textContent).toContain("Swap this quest?");
    // The focus goes to Yes, for a keyboard.
    expect(document.activeElement).toBe(card.back!.querySelector("[data-swap-yes]"));
    card.back!.querySelector<HTMLButtonElement>("[data-swap-yes]")!.click();
    await vi.waitFor(() => expect(ctx.changed).toHaveBeenCalled());
    expect(ctx.swapQuest).toHaveBeenCalledWith(0);
  });

  it("after a swap the new quest is drawn over, then turns to its front", async () => {
    vi.useFakeTimers();
    try {
      const ctx = contextOf();
      const body = build(ctx, "quests");
      face(body, 0).front.click();
      body.querySelector<HTMLButtonElement>("[data-swap-yes]")!.click();
      await vi.waitFor(() => expect(ctx.changed).toHaveBeenCalled());
      document.body.replaceChildren();
      const again = build(ctx, "quests");
      expect(face(again, 0).over()).toBe(true);
      await vi.advanceTimersByTimeAsync(100);
      expect(face(again, 0).over()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("No, Escape or a tap anywhere else turns it back without swapping", () => {
    const ctx = contextOf();
    const body = build(ctx, "quests");
    const card = face(body, 0);
    card.front.click();
    card.back!.querySelector<HTMLButtonElement>("[data-swap-no]")!.click();
    expect(card.over()).toBe(false);
    expect(document.activeElement).toBe(card.front);
    card.front.click();
    card.back!.querySelector<HTMLButtonElement>("[data-swap-yes]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(card.over()).toBe(false);
    card.front.click();
    // A tap on the card itself keeps it over; one elsewhere turns it back.
    card.back!.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(card.over()).toBe(true);
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(card.over()).toBe(false);
    expect(ctx.swapQuest).not.toHaveBeenCalled();
  });

  it("stays over when the board draws its posters again, and is on its front after resetTodayFlip (the board closed)", () => {
    const ctx = contextOf();
    face(build(ctx, "quests"), 0).front.click();
    document.body.replaceChildren();
    const again = build(ctx, "quests");
    expect(face(again, 0).over()).toBe(true);
    // A tap elsewhere still turns the card drawn again back.
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(face(again, 0).over()).toBe(false);
    face(again, 0).front.click();
    resetTodayFlip();
    document.body.replaceChildren();
    expect(face(build(ctx, "quests"), 0).over()).toBe(false);
  });

  it("with the day's swap used: the back says so and turns back by itself", async () => {
    vi.useFakeTimers();
    try {
      const ctx = contextOf(questsView({ swapsLeft: 0 }));
      const body = build(ctx, "quests");
      const card = face(body, 0);
      expect(card.front.getAttribute("aria-label")).toContain("Swap used today");
      card.front.click();
      expect(card.over()).toBe(true);
      expect(card.back!.textContent).toContain("Swap used today");
      expect(card.back!.textContent).toContain("A new one tomorrow");
      expect(card.back!.querySelector("button")).toBeNull();
      await vi.advanceTimersByTimeAsync(USED_BACK_MS + 10);
      expect(card.over()).toBe(false);
      expect(ctx.swapQuest).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows a refusal under the poster when the server says no, and turns back", async () => {
    const ctx = contextOf();
    ctx.swapQuest.mockResolvedValueOnce("No swaps left today.");
    const body = build(ctx, "quests");
    face(body, 0).front.click();
    body.querySelector<HTMLButtonElement>("[data-swap-yes]")!.click();
    await vi.waitFor(() => expect(ctx.changed).toHaveBeenCalled());
    expect(face(body, 0).over()).toBe(false);
    document.body.replaceChildren();
    const again = build(ctx, "quests");
    expect(again.querySelector(".nb-poster__refusal")?.textContent).toBe("No swaps left today.");
    expect(face(again, 0).over()).toBe(false);
  });

  it("a weekly quest in progress does not turn", () => {
    const body = build(contextOf(), "weekly");
    const open = face(body, 1);
    expect(open.front.tagName).toBe("DIV");
    expect(open.back).toBeNull();
    expect(body.querySelector(".nb-quest__flip")).toBeNull();
  });
});

describe("a finished quest glows and is its own Claim (owner, 15 Dec 2026)", () => {
  it("daily: 'Tap to claim' for its bar, no Claim button, and a tap (or Enter, as a button) claims it", async () => {
    const ctx = contextOf();
    const body = build(ctx, "quests");
    const row = body.querySelector<HTMLElement>('.nb-quest[data-slot="1"]')!;
    expect(row.classList.contains("nb-quest--ready")).toBe(true);
    const front = row.querySelector<HTMLButtonElement>(".nb-quest__front")!;
    expect(front.tagName).toBe("BUTTON");
    expect(front.getAttribute("aria-label")).toBe(`Claim: ${row.querySelector(".nb-quest__name")?.textContent}`);
    expect(row.textContent).toContain("Tap to claim");
    expect(row.querySelector(".nb-bar")).toBeNull();
    expect([...row.querySelectorAll(".btn")].map((one) => one.textContent?.trim())).not.toContain("Claim");
    front.click();
    await Promise.resolve();
    expect(ctx.claimQuest).toHaveBeenCalledWith("daily", 1);
  });

  it("weekly: the same", async () => {
    const ctx = contextOf();
    const body = build(ctx, "weekly");
    const front = body.querySelector<HTMLButtonElement>('.nb-quest[data-slot="0"] .nb-quest__front')!;
    expect(front.dataset["claim"]).toBe("weekly:0");
    expect(front.textContent).toContain("Tap to claim");
    front.click();
    await Promise.resolve();
    expect(ctx.claimQuest).toHaveBeenCalledWith("weekly", 0);
  });

  it("while a claim is on its way the cards cannot be pressed", () => {
    const ctx = contextOf();
    (ctx as { claiming: () => string | null }).claiming = () => "daily:1";
    const body = build(ctx, "quests");
    const front = body.querySelector<HTMLButtonElement>('.nb-quest[data-slot="1"] .nb-quest__front')!;
    expect(front.disabled).toBe(true);
    expect(front.textContent).toContain("Claiming…");
  });
});

describe("the Weekly poster", () => {
  it("lists the 3 weekly quests with progress, no Swap, the all-3 chest and the countdown to Monday", () => {
    const body = build(contextOf(), "weekly");
    expect(body.querySelector(".nb-poster__title")?.textContent).toBe("Weekly quests");
    expect(body.querySelectorAll(".nb-quest")).toHaveLength(3);
    expect(body.querySelector(".nb-quest__back")).toBeNull();
    expect(body.querySelector('.nb-quests__bonus[data-bonus="weekly"] .nb-quests__bonus-words')?.textContent).toBe("1/3");
    // Done is counted once, at the chest: no "1 of 3 done" under the title (window layout rule 9).
    expect(body.querySelector(".nb-poster__sub")).toBeNull();
    expect(body.querySelector(".nb-quests__bonus")?.textContent).toContain("+10");
    // Wednesday 10:00 to Monday 00:00.
    expect(body.querySelector(".nb-quests__reset")?.textContent).toBe("4d 14h");
  });

  it("claims a finished weekly quest and the weekly bonus", async () => {
    const view = questsView();
    view.weekly.bonus = { shiny: 10, ready: true, claimed: false };
    const ctx = contextOf(view);
    const body = build(ctx, "weekly");
    body.querySelector<HTMLButtonElement>('[data-claim="weekly:0"]')!.click();
    body.querySelector<HTMLButtonElement>('[data-claim="bonus:weekly"]')!.click();
    await Promise.resolve();
    expect(ctx.claimQuest).toHaveBeenCalledWith("weekly", 0);
    expect(ctx.claimBonus).toHaveBeenCalledWith("weekly");
  });

  it("big figures read in B, never 1100M (owner, 15 Dec 2026)", () => {
    const loot = quest(0, {
      kind: "weeklyLootGoo",
      need: 1_100_000_000,
      have: 999_900_000,
      rewards: [{ kind: "resources", amounts: { r4: 1_100_000_000 } }],
    });
    const body = build(contextOf(questsView({ weekly: [loot] })), "weekly");
    expect(body.querySelector(".nb-quest__count")?.textContent).toBe("999.9M/1.1B");
    expect(body.querySelector(".nb-quest__reward")?.textContent).toBe("+1.1B");
    expect(body.textContent).not.toContain("1100M");
  });

  it("its countdown moves on with the door's tick", () => {
    const body = build(contextOf(), "weekly");
    tickCountdowns(body, NEXT_WEEK - 90);
    expect(body.querySelector(".nb-quests__reset")?.textContent).toBe("1m 30s");
  });

  it("is NEW once a week, and again when a quest is waiting for a Claim", () => {
    const view = questsView();
    expect(weekOf(view)).toBe("2030-01-07");
    expect(questsNewKey("weekly", weekOf(view), view.weekly)).toBe("weekly:2030-01-07:ready:0");
    view.weekly.quests[0] = quest(0, { claimed: true, have: 7, need: 7 });
    expect(questsNewKey("weekly", weekOf(view), view.weekly)).toBe("weekly:2030-01-07");
  });
});

describe("the Alerts poster", () => {
  it("lists the alerts newest first, a dot on each unread one, and no '1 new' line (the dots and the sign say it)", () => {
    const body = build(contextOf(), "alerts");
    expect(body.querySelector(".nb-poster__title")?.textContent).toBe("Alerts");
    expect(body.querySelector(".nb-poster__sub")).toBeNull();
    const rows = [...body.querySelectorAll<HTMLElement>(".nb-alert")];
    expect(rows.map((row) => row.dataset["id"])).toEqual(["3", "2", "1"]);
    expect(rows.map((row) => row.querySelector(".nb-alert__dot") !== null)).toEqual([true, false, false]);
    expect(rows[0]?.textContent).toContain("Hall of the Deep");
    expect(rows[0]?.querySelector(".nb-alert__meta")?.textContent).toBe("10 min ago");
  });

  it("a tap marks a row read; Mark all read marks them all", () => {
    const alerts = feed();
    const body = build(contextOf(questsView(), alerts), "alerts");
    body.querySelector<HTMLElement>('.nb-alert[data-id="3"]')!.click();
    expect(alerts.markRead).toHaveBeenCalledWith(3);
    const all = [...body.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent?.trim() === "Mark all read")!;
    expect(all.disabled).toBe(false);
    all.click();
    expect(alerts.markRead).toHaveBeenCalledWith("all");
  });

  it("Mark all read is greyed out when nothing is unread", () => {
    const body = build(contextOf(questsView(), feed({ list: [alert(2, { read: true })], unread: 0 })), "alerts");
    expect(body.querySelector<HTMLButtonElement>(".nb-alerts__all")?.disabled).toBe(true);
    expect(body.querySelector(".nb-poster__sub")).toBeNull();
  });

  it("a friend's gift row closes the board and opens Friends on Gifts", () => {
    const open = vi.fn();
    setFriendsOpener(open);
    const ctx = contextOf();
    build(ctx, "alerts").querySelector<HTMLElement>('.nb-alert[data-id="1"]')!.click();
    expect(ctx.close).toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith("gifts");
  });

  it("empty: 'All quiet'; not read yet: a loading line; failed: Try again", () => {
    expect(build(contextOf(questsView(), feed({ list: [], unread: 0 })), "alerts").textContent).toContain("All quiet in your yard");
    expect(build(contextOf(questsView(), feed({ list: null, unread: 0 })), "alerts").textContent).toContain("Loading");
    const failed = feed({ list: null, failed: true, unread: 0 });
    const body = build(contextOf(questsView(), failed), "alerts");
    [...body.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent?.trim() === "Try again")!.click();
    expect(failed.load).toHaveBeenCalled();
  });

  it("says what finished with no 'While you were away:' before it (window layout rule 9)", () => {
    const away = alert(4, {
      kind: "away",
      jobs: [{ kind: "unlock", id: "C17", t: null, at: NOW - 600, detail: {} }] as never,
    });
    const body = build(contextOf(questsView(), feed({ list: [away], unread: 1 })), "alerts");
    const row = body.querySelector<HTMLElement>('.nb-alert[data-id="4"]')!;
    expect(row.querySelector(".nb-alert__text")?.textContent).toMatch(/^Unlock finished: Slimeattikus/);
    expect(row.textContent).not.toContain("While you were away");
    expect(row.title).toMatch(/^Unlock finished: Slimeattikus/);
  });

  it("a building in an alert about the yard on screen is a button; one about another yard says which yard", () => {
    const built = (id: number, baseid: string | null): GameNotification =>
      alert(id, {
        kind: "jobs",
        baseid,
        jobs: [{ kind: "build", id: 7, t: 6, at: NOW - 600, detail: { from: 0, level: 1, points: 5 } }] as never,
      });
    const list = [built(2, null), built(1, OUTPOST)];
    // On the main yard: the main yard's alert selects its building; the outpost's says "Outpost".
    const onMain = contextOf(questsView(), feed({ list, unread: 0 }));
    const main = build(onMain, "alerts");
    expect(main.querySelector('.nb-alert[data-id="2"] button')).not.toBeNull();
    expect(main.querySelector('.nb-alert[data-id="1"] button')).toBeNull();
    expect(main.querySelector('.nb-alert[data-id="1"] .nb-alert__meta')?.textContent).toContain("Outpost");
    main.querySelector<HTMLButtonElement>('.nb-alert[data-id="2"] button')!.click();
    expect(onMain.mounts.scene.focusBuilding).toHaveBeenCalledWith(7);
    document.body.replaceChildren();
    // On that outpost: the other way round, and the main yard's alert says "Main yard".
    const onOutpost = contextOf(questsView(), feed({ list, unread: 0 }), OUTPOST);
    const outpost = build(onOutpost, "alerts");
    expect(outpost.querySelector('.nb-alert[data-id="2"] button')).toBeNull();
    expect(outpost.querySelector('.nb-alert[data-id="2"] .nb-alert__meta')?.textContent).toContain("Main yard");
    expect(outpost.querySelector('.nb-alert[data-id="1"] .nb-alert__meta')?.textContent).not.toContain("Outpost");
    outpost.querySelector<HTMLButtonElement>('.nb-alert[data-id="1"] button')!.click();
    expect(onOutpost.mounts.scene.focusBuilding).toHaveBeenCalledWith(7);
  });

  it("an alert about the Inferno yard says \"Inferno\" elsewhere, and selects its building in the Inferno only", () => {
    const built = (id: number, baseid: string | null, inferno = false): GameNotification =>
      alert(id, {
        kind: "jobs",
        baseid,
        ...(inferno && { inferno: true }),
        jobs: [{ kind: "build", id: 7, t: 6, at: NOW - 600, detail: { from: 0, level: 1, points: 5 } }] as never,
      });
    const list = [built(3, INFERNO, true), built(2, null), built(1, OUTPOST)];
    const meta = (body: HTMLElement, id: number): string => body.querySelector(`.nb-alert[data-id="${id}"] .nb-alert__meta`)?.textContent ?? "";
    // On the main yard and on an outpost: the Inferno's alert names it and selects nothing.
    for (const yard of [null, OUTPOST]) {
      const body = build(contextOf(questsView(), feed({ list, unread: 0 }), yard), "alerts");
      expect(meta(body, 3)).toContain("Inferno");
      expect(meta(body, 3)).not.toContain("Outpost");
      expect(body.querySelector('.nb-alert[data-id="3"] button')).toBeNull();
      document.body.replaceChildren();
    }
    // In the Inferno: its own alert selects its building; the others say which yard.
    const inInferno = contextOf(questsView(), feed({ list, unread: 0 }), INFERNO);
    const body = build(inInferno, "alerts");
    expect(meta(body, 3)).not.toContain("Inferno");
    expect(meta(body, 2)).toContain("Main yard");
    expect(meta(body, 1)).toContain("Outpost");
    expect(body.querySelector('.nb-alert[data-id="2"] button')).toBeNull();
    expect(body.querySelector('.nb-alert[data-id="1"] button')).toBeNull();
    body.querySelector<HTMLButtonElement>('.nb-alert[data-id="3"] button')!.click();
    expect(inInferno.mounts.scene.focusBuilding).toHaveBeenCalledWith(7);
  });

  it("an Inferno alert names its building as the Inferno does; an achievement names no yard", () => {
    const upgrade = (id: number, baseid: string | null, inferno = false): GameNotification =>
      alert(id, {
        kind: "jobs",
        baseid,
        ...(inferno && { inferno: true }),
        jobs: [{ kind: "upgrade", id: 2, t: 1, at: NOW - 600, detail: { from: 1, level: 2, points: 5 } }] as never,
      });
    expect(typeName(1, "inferno")).not.toBe(typeName(1));
    const list = [upgrade(3, INFERNO, true), upgrade(2, null), alert(1)];
    for (const yard of [null, OUTPOST, INFERNO]) {
      const body = build(contextOf(questsView(), feed({ list, unread: 0 }), yard), "alerts");
      const text = (id: number): string => body.querySelector(`.nb-alert[data-id="${id}"] .nb-alert__text`)?.textContent ?? "";
      expect(text(3)).toContain(typeName(1, "inferno"));
      expect(text(2)).toContain(typeName(1));
      expect(body.querySelector('.nb-alert[data-id="1"] .nb-alert__meta')?.textContent).not.toMatch(/Main yard|Outpost|Inferno/);
      document.body.replaceChildren();
    }
  });

  it("its rewards are drawn as the surface's in the Inferno too (they are the main yard's)", () => {
    const before = resourceRealm();
    setResourceRealm("inferno");
    try {
      const chip = resourceChip("r1", "+500");
      expect(chip.querySelector<HTMLElement>(".res-icon")?.dataset["realm"]).toBe("surface");
    } finally {
      setResourceRealm(before);
    }
  });

  describe("as a digest (owner, desk 18 Dec 2026: pick C)", () => {
    const repair = (id: number, t: number) => ({ kind: "repair", id, t, at: NOW - 600, detail: { max: 10_000, from: 1_200 } });
    const repairs = (id: number, at: number, jobs: ReturnType<typeof repair>[], over: Partial<GameNotification> = {}): GameNotification =>
      alert(id, { kind: "jobs", at, jobs: jobs as never, ...over });

    it("one headline per kind, the same building once with its count, at most six pictures then '+N'", () => {
      // Nine kinds of building, 13 repairs: five pictures, then "+N" for the other four kinds' buildings.
      const types = [15, 15, 20, 20, 20, 21, 22, 23, 25, 13, 13, 117, 118];
      const list = [repairs(5, NOW - 600, types.map((t, i) => repair(100 + i, t)))];
      const alerts = feed({ list, unread: 1 });
      const body = build(contextOf(questsView(), alerts), "alerts");
      const row = body.querySelector<HTMLElement>('.nb-alert[data-id="5"]')!;
      expect(row.querySelector(".nb-digest__head")?.textContent).toBe("13 repairs finished");
      const pics = [...row.querySelectorAll<HTMLElement>(".nb-pic")];
      expect(pics).toHaveLength(5);
      expect(pics.map((pic) => pic.querySelector(".nb-pic__n")?.textContent ?? "")).toEqual(["×2", "×3", "", "", ""]);
      const more = row.querySelector<HTMLButtonElement>(".nb-strip__more")!;
      // The rest: 25, 13 ×2, 117 and 118, five buildings.
      expect(more.textContent).toBe("+5");
      more.click();
      // Opening the rest is not reading it.
      expect(alerts.markRead).not.toHaveBeenCalled();
      const opened = body.querySelector<HTMLElement>('.nb-alert[data-id="5"]')!;
      expect(opened.querySelectorAll(".nb-pic")).toHaveLength(9);
      expect(opened.querySelector(".nb-strip__more")).toBeNull();
    });

    it("a picture shows its building (the first of its kind) and reads the row", () => {
      const list = [repairs(5, NOW - 600, [repair(41, 20), repair(42, 20)])];
      const alerts = feed({ list, unread: 1 });
      const ctx = contextOf(questsView(), alerts);
      const body = build(ctx, "alerts");
      const pic = body.querySelector<HTMLButtonElement>('.nb-alert[data-id="5"] button.nb-pic')!;
      expect(pic.getAttribute("aria-label")).toBe(`Show ${typeName(20)} ×2`);
      pic.click();
      expect(ctx.mounts.scene.focusBuilding).toHaveBeenCalledWith(41);
      expect(ctx.close).toHaveBeenCalled();
      expect(alerts.markRead).toHaveBeenCalledWith(5);
    });

    it("70 Blocks are one picture ×70", () => {
      const list = [repairs(5, NOW - 600, Array.from({ length: 70 }, (_, i) => repair(500 + i, 17)))];
      const body = build(contextOf(questsView(), feed({ list, unread: 1 })), "alerts");
      const pics = body.querySelectorAll(".nb-pic");
      expect(pics).toHaveLength(1);
      expect(pics[0]?.querySelector(".nb-pic__n")?.textContent).toBe("×70");
      expect(body.querySelector(".nb-digest__head")?.textContent).toBe("70 repairs finished");
    });

    it("the same kind on the same yard within an hour is one row; a tap reads every alert in it", () => {
      const list = [
        repairs(9, NOW - 600, [repair(1, 20)]),
        repairs(8, NOW - 1_800, [repair(2, 21), repair(3, 21)], { read: true }),
        repairs(7, NOW - 3_000, [repair(4, 22)]),
        // Over an hour before the newest: a row of its own.
        repairs(6, NOW - 600 - 3_700, [repair(5, 22)]),
      ];
      const alerts = feed({ list, unread: 3 });
      const body = build(contextOf(questsView(), alerts), "alerts");
      const rows = [...body.querySelectorAll<HTMLElement>(".nb-alert")];
      expect(rows.map((row) => row.dataset["id"])).toEqual(["9", "6"]);
      expect(rows[0]?.querySelector(".nb-digest__head")?.textContent).toBe("4 repairs finished");
      expect(rows[0]?.querySelector(".nb-alert__meta")?.textContent).toBe("10 min ago");
      expect(rows[0]?.querySelector(".nb-alert__dot")).not.toBeNull();
      rows[0]!.click();
      expect(alerts.markRead).toHaveBeenCalledWith([9, 8, 7]);
    });

    it("an attack keeps its own line and swords; an outpost's row names its yard on the meta line", () => {
      const attack = alert(4, {
        kind: "away",
        jobs: [
          {
            kind: "yardAttacked",
            id: "4999",
            t: null,
            at: NOW - 600,
            detail: { text: "turnip952 attacked your yard.", subject: "turnip952 attacked your yard", stats: { damage: 34, loot: { r1: 12_330 } } },
          },
        ] as never,
      });
      const outpost = repairs(3, NOW - 900, [repair(1, 20)], { baseid: OUTPOST });
      const body = build(contextOf(questsView(), feed({ list: [attack, outpost], unread: 2 })), "alerts");
      const row = body.querySelector<HTMLElement>('.nb-alert[data-id="4"]')!;
      expect(row.textContent).toContain("turnip952 attacked your yard");
      expect(row.querySelector(".nb-alert__icon img")?.getAttribute("src") ?? "").toContain("swords");
      expect(body.querySelector('.nb-alert[data-id="3"] .nb-alert__meta')?.textContent).toBe("15 min ago · Outpost");
      expect(body.querySelector('.nb-alert[data-id="3"] button.nb-pic')).toBeNull();
    });
  });

  it("is never NEW itself: its unread count goes on the Today sign (and so the button)", () => {
    const ctx = contextOf(questsView(), feed({ unread: 4 }));
    expect(byId(ctx, "alerts").newKey).toBeNull();
    expect(tabCount(todayTab, ctx)).toBe(4);
  });
});
