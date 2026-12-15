// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NoticeBoardActions, NoticeBoardMarks, NoticeBoardReport, NoticeBoardView } from "@/api/noticeBoard";
import type { GameNotification, NotificationsApi } from "@/api/notifications";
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
import { noticeBoardApi } from "@/api/noticeBoard";
import { notificationsApi } from "@/api/notifications";
import { NoticeBoardDoor, noticeBoardPlugin } from "./noticeBoard";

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

const mountsOf = (guide = "done", kind: "main" | "outpost" | "inferno" = "main") => {
  const modal = document.createElement("div");
  const dock = document.createElement("div");
  document.body.append(modal, dock);
  const listeners = new Set<(change: unknown) => void>();
  const save = { onboarding: { guide: { state: guide } }, buildingdata: {} } as Record<string, unknown>;
  const store = {
    kind,
    baseid: kind === "outpost" ? "22913802238208" : undefined,
    save,
    now: () => NOW,
    subscribe: (listener: (change: unknown) => void) => {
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
    notices: { show: vi.fn() },
  } as unknown as YardMounts;
  const notify = (completed: unknown[] = []) => listeners.forEach((one) => one({ reason: "action", completed, predicted: [] }));
  return { mounts, modal, dock, save, notify };
};

const quietQuests = {} as QuestsActions;

const ALERT: GameNotification = {
  id: 7,
  kind: "achievement",
  baseid: null,
  at: NOW - 60,
  read: false,
  jobs: [{ kind: "achievement", id: 20, at: NOW - 60, t: null, detail: { name: "Hall of the Deep", shiny: 15 } }] as never,
};

const fakeNotifications = (list: GameNotification[] = [ALERT]) => {
  const calls = { list: 0, read: [] as (number | "all")[] };
  const api: NotificationsApi = {
    list: async () => {
      calls.list += 1;
      return { notifications: list, unread: list.filter((one) => !one.read).length };
    },
    unread: async () => list.filter((one) => !one.read).length,
    read: async (id) => {
      calls.read.push(id);
      return 0;
    },
    readAll: async () => {
      calls.read.push("all");
      return 0;
    },
  };
  return { api, calls };
};
const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

let doors: NoticeBoardDoor[] = [];
const doorOf = (
  mounts: YardMounts,
  actions: NoticeBoardActions,
  busy = () => false,
  extra: { quests?: QuestsActions; notifications?: NotificationsApi } = {},
): NoticeBoardDoor => {
  const door = new NoticeBoardDoor(mounts, {
    actions,
    quests: extra.quests ?? quietQuests,
    notifications: extra.notifications ?? fakeNotifications([]).api,
    busy,
  });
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

describe("alerts on the board (owner, 15 Dec 2026: the bell left More's fan)", () => {
  it("the unread count from the yard answers goes on the button and the Today sign, and makes it glow", async () => {
    const { mounts, modal, save, notify } = mountsOf();
    save["notifications"] = 0;
    const door = doorOf(mounts, fakeActions(view({ autoOpen: false }), quests(true)).actions);
    door.start();
    await flush();
    // Today's quests poster only.
    expect(door.newTotal()).toBe(1);
    save["notifications"] = 3;
    notify();
    expect(door.newTotal()).toBe(4);
    expect(door.button.querySelector(".yard-dock__badge")?.textContent).toBe("4");
    expect(door.button.classList.contains("nb-door--glow")).toBe(true);
    // A new alert never opens the board by itself.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(modal.querySelector(".nb")).toBeNull();
  });

  it("opening the board reads the alerts; Mark all read clears the count", async () => {
    const { mounts, modal, save } = mountsOf();
    save["notifications"] = 1;
    const notifications = fakeNotifications();
    const door = doorOf(mounts, fakeActions(view({ autoOpen: false }), quests(true)).actions, () => false, {
      notifications: notifications.api,
    });
    door.start();
    await flush();
    door.open("today");
    await flush();
    expect(notifications.calls.list).toBe(1);
    expect(modal.querySelectorAll(".nb-alert")).toHaveLength(1);
    // Today's quests poster (NEW until the board closes) and the unread alert.
    expect(modal.querySelector('.nb__tab[data-tab="today"] .nb__tab-new')?.textContent).toBe("2");
    modal.querySelector<HTMLButtonElement>(".nb-alerts__all")!.click();
    await flush();
    expect(notifications.calls.read).toEqual(["all"]);
    expect(door.alerts.unread).toBe(0);
    expect(modal.querySelector(".nb-alert__dot")).toBeNull();
  });

  it("a job finished while the alerts are read: they are read again", async () => {
    const { mounts, notify } = mountsOf();
    const notifications = fakeNotifications();
    const door = doorOf(mounts, fakeActions(view({ autoOpen: false })).actions, () => false, { notifications: notifications.api });
    door.start();
    await flush();
    door.open();
    await flush();
    notify([{ kind: "upgrade", id: 3, at: NOW, t: 2, detail: {} }]);
    await flush();
    expect(notifications.calls.list).toBe(2);
  });
});

describe("quests on the board (owner, 15 Dec 2026: the Quests window is gone)", () => {
  it("Swap goes to the server under its own key, and the answer's quests replace the board's", async () => {
    const { mounts } = mountsOf();
    const swapped = quests();
    swapped.daily.swapsLeft = 0;
    const swap = vi.fn(async () => ({ ok: true as const, report: { quests: swapped }, completed: [] }));
    const door = doorOf(mounts, fakeActions(view({ autoOpen: false })).actions, () => false, {
      quests: { swap } as unknown as QuestsActions,
    });
    door.start();
    await flush();
    const sent = door.swapQuest(0);
    expect(door.claiming()).toBe("swap:0");
    expect(await sent).toBeNull();
    expect(swap).toHaveBeenCalledWith(0);
    expect(door.quests?.daily.swapsLeft).toBe(0);
  });

  it("a quest finished elsewhere in the game (the answer's questsClaimable above the board's): the board reads again", async () => {
    const { mounts, save, notify } = mountsOf();
    const { actions, calls } = fakeActions(view({ autoOpen: false }), { ...quests(), claimable: 0 });
    const door = doorOf(mounts, actions);
    door.start();
    await flush();
    expect(calls.state).toBe(1);
    save["questsClaimable"] = 0;
    notify();
    await flush();
    expect(calls.state).toBe(1);
    save["questsClaimable"] = 1;
    notify();
    await flush();
    expect(calls.state).toBe(2);
    expect(door.isOpen).toBe(false);
  });
});

describe("on an outpost (owner, 15 Dec 2026: the bell's alerts stay in reach there)", () => {
  it("the button is there with the unread count and the glow, and opens on Today", async () => {
    const { mounts, modal, dock, save, notify } = mountsOf("done", "outpost");
    save["notifications"] = 0;
    const door = doorOf(mounts, fakeActions(view({ autoOpen: false }), quests(true)).actions);
    door.start();
    await flush();
    expect(dock.querySelector(".nb-door")).toBe(door.button);
    expect(door.button.hidden).toBe(false);
    save["notifications"] = 2;
    notify();
    expect(door.button.querySelector(".yard-dock__badge")?.textContent).toBe(String(door.newTotal()));
    expect(door.newTotal()).toBe(3);
    expect(door.button.classList.contains("nb-door--glow")).toBe(true);
    door.button.click();
    expect(modal.querySelector('.nb[data-tab="today"]')).not.toBeNull();
  });

  it("never opens by itself there, even on the day's first read, and holds nothing", async () => {
    const { mounts, modal } = mountsOf("done", "outpost");
    const { actions, calls } = fakeActions(view({ autoOpen: true }));
    const door = doorOf(mounts, actions);
    door.start();
    expect(boardHoldsScreen()).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(modal.querySelector(".nb")).toBeNull();
    expect(calls.state).toBe(1);
    expect(calls.opened).toEqual([]);
  });

  it("the plugin mounts on the main yard and an outpost, not in the Inferno; an outpost's reads go to the main yard", async () => {
    const state = vi.spyOn(noticeBoardApi, "state").mockResolvedValue({
      error: 0,
      report: { board: view({ autoOpen: false }), quests: quests(true) },
    } as never);
    vi.spyOn(notificationsApi, "unread").mockResolvedValue(0);
    vi.spyOn(notificationsApi, "list").mockResolvedValue({ notifications: [], unread: 0 });
    const inferno = mountsOf("done", "inferno");
    expect(noticeBoardPlugin(inferno.mounts)).toBeUndefined();
    expect(inferno.dock.querySelector(".nb-door")).toBeNull();
    const outpost = mountsOf("done", "outpost");
    const stop = noticeBoardPlugin(outpost.mounts);
    expect(outpost.dock.querySelector(".nb-door")).not.toBeNull();
    await flush();
    expect(state).toHaveBeenCalledTimes(1);
    // Not through the outpost's store, which would merge the main yard's answer into the outpost.
    expect((outpost.mounts.store.run as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0);
    if (stop) stop();
    vi.restoreAllMocks();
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
