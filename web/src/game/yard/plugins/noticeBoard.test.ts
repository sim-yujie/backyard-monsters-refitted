// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NoticeBoardActions, NoticeBoardMarks, NoticeBoardReport, NoticeBoardView } from "@/api/noticeBoard";
import type { QuestsActions, QuestsView } from "@/api/quests";
import { boardHoldsScreen, resetStartupGate, whenScreenFree } from "@/game/noticeBoard/startupGate";
import { setQuietLogin } from "@/game/quietLogin";
import type { YardMounts } from "@/game/yard/yardPlugins";
import {
  boardTakesOver,
  boardTabs,
  newCount,
  registerBoardTab,
  setNoticeBoardOn,
  type BoardTab,
} from "@/ui/noticeBoard/contract";
import { NoticeBoardDoor } from "./noticeBoard";

/**
 * The Notice Board's button and when it opens (beta 12): by itself only when
 * the server says so and the screen is free, never during the guided start;
 * the screen held for it until it has decided; NEW keys counted on the button
 * and sent as seen; and the login pop-ups it takes over.
 */

const NOW = Date.UTC(2030, 0, 7, 9) / 1000;
const DAY = "2030-01-07";

const quests = (claimedToday = false): QuestsView => ({
  now: NOW,
  nextDayAt: NOW + 3600,
  nextWeekAt: NOW + 86400,
  claimable: 1,
  login: { day: 3, claimedToday, onCard: claimedToday ? 3 : 2, shiny: [2, 2, 3, 3, 5, 5, 10] },
  daily: {
    quests: [{ slot: 0, kind: "mushroom", need: 3, have: 1, claimed: false, ready: false, rewards: [{ kind: "shiny", amount: 1 }] }],
    bonus: { shiny: 5, ready: false, claimed: false },
    swapsLeft: 1,
  },
  weekly: { quests: [], bonus: { shiny: 10, ready: false, claimed: false } },
});

const view = (over: Partial<NoticeBoardView> = {}): NoticeBoardView => ({
  now: NOW,
  day: DAY,
  autoOpen: true,
  openedAt: null,
  seen: [],
  away: { since: null, attacks: [], builds: [] },
  unlocks: [],
  ...over,
});

const marks = (over: Partial<NoticeBoardMarks> = {}): NoticeBoardMarks => ({ day: DAY, autoOpen: false, openedAt: NOW, seen: [], ...over });

const fakeActions = (board: NoticeBoardView, questsView = quests()) => {
  const calls = { state: 0, opened: [] as boolean[], seen: [] as string[][] };
  const actions: NoticeBoardActions = {
    state: async () => {
      calls.state += 1;
      return { ok: true, report: { board, quests: questsView } as NoticeBoardReport, completed: [] };
    },
    opened: async (auto) => {
      calls.opened.push(auto);
      return { ok: true, report: { board: marks() }, completed: [] };
    },
    seen: async (keys) => {
      calls.seen.push([...keys]);
      return { ok: true, report: { board: marks({ seen: [...keys] }) }, completed: [] };
    },
  };
  return { actions, calls };
};

const mountsOf = (guide = "done") => {
  const modal = document.createElement("div");
  const dock = document.createElement("div");
  document.body.append(modal, dock);
  const listeners = new Set<() => void>();
  const save = { onboarding: { guide: { state: guide } }, buildingdata: {} } as Record<string, unknown>;
  const store = {
    kind: "main",
    save,
    now: () => NOW,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    run: vi.fn(),
  };
  const mounts = {
    store,
    overlay: { modal, content: modal },
    dock: { element: dock },
    scene: { plannerOpen: () => false, focusBuilding: vi.fn(), openBuildMenu: vi.fn() },
  } as unknown as YardMounts;
  return { mounts, modal, dock, save, notify: () => listeners.forEach((one) => one()) };
};

const quietQuests = {} as QuestsActions;
const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

let doors: NoticeBoardDoor[] = [];
const doorOf = (mounts: YardMounts, actions: NoticeBoardActions, busy = () => false): NoticeBoardDoor => {
  const door = new NoticeBoardDoor(mounts, { actions, quests: quietQuests, busy });
  doors.push(door);
  return door;
};

beforeEach(() => {
  vi.useFakeTimers();
  document.body.replaceChildren();
  resetStartupGate();
  setQuietLogin(false);
  setNoticeBoardOn(true);
});

afterEach(() => {
  for (const door of doors) door.destroy();
  doors = [];
  vi.useRealTimers();
});

describe("opening by itself", () => {
  it("opens on the server's say-so once the screen is free, and tells the server it did", async () => {
    const { mounts, modal } = mountsOf();
    const { actions, calls } = fakeActions(view());
    let busy = true;
    const door = doorOf(mounts, actions, () => busy);
    door.start();
    // Until it has decided, the other pop-ups wait.
    expect(boardHoldsScreen()).toBe(true);
    await flush();
    expect(modal.querySelector(".nb")).toBeNull();
    busy = false;
    await vi.advanceTimersByTimeAsync(600);
    expect(modal.querySelector(".nb__board")).not.toBeNull();
    expect(calls.opened).toEqual([true]);
    expect(boardHoldsScreen()).toBe(true);
    door.close();
    expect(boardHoldsScreen()).toBe(false);
  });

  it("not when the server says it already did today: the screen is let go at once", async () => {
    const { mounts, modal } = mountsOf();
    const door = doorOf(mounts, fakeActions(view({ autoOpen: false })).actions);
    door.start();
    await flush();
    expect(modal.querySelector(".nb")).toBeNull();
    expect(boardHoldsScreen()).toBe(false);
  });

  it("never during the guided start, and not in the visit it ended in: the button comes out after it", async () => {
    const { mounts, modal, save, notify } = mountsOf("active");
    const { actions } = fakeActions(view());
    const door = doorOf(mounts, actions);
    door.start();
    expect(boardHoldsScreen()).toBe(false);
    expect(door.button.hidden).toBe(true);
    await flush();
    expect(modal.querySelector(".nb")).toBeNull();
    (save.onboarding as { guide: { state: string } }).guide.state = "done";
    notify();
    await flush();
    expect(door.button.hidden).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(modal.querySelector(".nb")).toBeNull();
    // It glows: today's posters are NEW.
    expect(door.button.classList.contains("nb-door--glow")).toBe(true);
  });

  it("a test server's quiet login: never by itself, and nothing held", async () => {
    setQuietLogin(true);
    const { mounts, modal } = mountsOf();
    const door = doorOf(mounts, fakeActions(view()).actions);
    door.start();
    expect(boardHoldsScreen()).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(modal.querySelector(".nb")).toBeNull();
  });
});

describe("NEW posters and the button", () => {
  it("counts unseen keys on the button; showing Today sends them seen, the rosettes stay until it closes", async () => {
    const { mounts, modal } = mountsOf();
    const { actions, calls } = fakeActions(view({ autoOpen: false }));
    const door = doorOf(mounts, actions);
    door.start();
    await flush();
    // Daily Shiny unclaimed + today's quests.
    expect(door.newTotal()).toBe(2);
    expect(door.button.querySelector(".yard-dock__badge")?.textContent).toBe("2");
    expect(door.button.classList.contains("nb-door--glow")).toBe(true);
    door.open();
    expect(modal.querySelectorAll(".nb-new")).toHaveLength(2);
    expect(modal.querySelector('.nb__tab[data-tab="today"] .nb__tab-new')?.textContent).toBe("2");
    await vi.advanceTimersByTimeAsync(500);
    expect(calls.seen).toEqual([[`login:${DAY}`, `quests:${DAY}`]]);
    expect(modal.querySelectorAll(".nb-new")).toHaveLength(2);
    expect(door.button.classList.contains("nb-door--glow")).toBe(false);
    door.close();
    door.open();
    expect(modal.querySelectorAll(".nb-new")).toHaveLength(0);
    expect(calls.opened).toEqual([false, false]);
  });

  it("a claimed login card is not NEW", async () => {
    const { mounts } = mountsOf();
    const door = doorOf(mounts, fakeActions(view({ autoOpen: false }), quests(true)).actions);
    door.start();
    await flush();
    expect(door.newTotal()).toBe(1);
  });

  it("Escape closes it and focus goes back", async () => {
    const { mounts, modal } = mountsOf();
    const door = doorOf(mounts, fakeActions(view({ autoOpen: false })).actions);
    door.start();
    await flush();
    door.button.focus();
    door.open();
    expect(document.activeElement?.classList.contains("nb__tab")).toBe(true);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(modal.querySelector(".nb")).toBeNull();
    expect(document.activeElement).toBe(door.button);
  });
});

describe("the tabs and the login pop-ups they take over", () => {
  it("Today, Events and News, in that order; Today takes the login card and Korath", () => {
    expect(boardTabs().map((tab) => tab.id)).toEqual(["today", "events", "news"]);
    expect(boardTakesOver("loginCard")).toBe(true);
    expect(boardTakesOver("korath")).toBe(true);
    // The placeholders take nothing: those pop-ups still open, after the board.
    expect(boardTakesOver("weekend")).toBe(false);
    expect(boardTakesOver("whatsNew")).toBe(false);
    setNoticeBoardOn(false);
    expect(boardTakesOver("loginCard")).toBe(false);
  });

  it("a real tab replaces its placeholder by registering the same id", () => {
    const before = boardTabs().find((tab) => tab.id === "news") as BoardTab;
    const news: BoardTab = { id: "news", label: "News", icon: "mail", posters: () => [], takesOver: ["whatsNew"] };
    registerBoardTab(news);
    expect(boardTakesOver("whatsNew")).toBe(true);
    expect(newCount(news, {} as never)).toBe(0);
    registerBoardTab(before);
    expect(boardTakesOver("whatsNew")).toBe(false);
  });
});

describe("whenScreenFree", () => {
  it("waits while busy, then runs once", async () => {
    let busy = true;
    const run = vi.fn();
    whenScreenFree(() => busy, run, 100);
    await vi.advanceTimersByTimeAsync(300);
    expect(run).not.toHaveBeenCalled();
    busy = false;
    await vi.advanceTimersByTimeAsync(100);
    await vi.advanceTimersByTimeAsync(500);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
