// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NoticeBoardActions } from "@/api/noticeBoard";
import type { NotificationsApi } from "@/api/notifications";
import type { QuestsActions } from "@/api/quests";
import type { YardMounts } from "@/game/yard/yardPlugins";

const api = vi.hoisted(() => ({ news: 0, fund: 0, ms: 100 }));
const after = <T>(ms: number, answer: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(answer), ms));
vi.mock("@/api/announcements", async (original) => ({
  ...(await original<object>()),
  fetchAnnouncements: () => {
    api.news += 1;
    return after(api.ms, { error: 0, announcements: [] });
  },
}));
vi.mock("@/api/serverFund", () => ({
  fetchServerFund: () => {
    api.fund += 1;
    return after(api.ms, { error: 0, fund: null });
  },
}));

const { NoticeBoardDoor } = await import("./noticeBoard");
const { noticeBoardPostersPlugin } = await import("./noticeBoardPosters");

/**
 * The News tab over several yards (patch 13.7): a yard left while its news was
 * still loading, and the yard after it, read the news in turn without end,
 * about six times a second.
 */

const mountsOf = (): YardMounts => {
  const modal = document.createElement("div");
  const dock = document.createElement("div");
  document.body.append(modal, dock);
  return {
    store: {
      kind: "inferno",
      save: { buildingdata: {} },
      now: () => 0,
      subscribe: () => () => undefined,
      run: vi.fn(),
      refresh: vi.fn(),
    },
    overlay: { modal, content: modal },
    dock: { element: dock },
    scene: { plannerOpen: () => false },
    notices: { show: vi.fn() },
  } as unknown as YardMounts;
};

/** A yard's board and its tabs, as the yard mounts them; returns how the yard takes them down. */
const mountYard = (): (() => void) => {
  const mounts = mountsOf();
  const door = new NoticeBoardDoor(mounts, {
    actions: {} as NoticeBoardActions,
    quests: {} as QuestsActions,
    notifications: {} as NotificationsApi,
  });
  const leaveTabs = noticeBoardPostersPlugin(mounts);
  return () => {
    leaveTabs?.();
    door.destroy();
  };
};

let open: (() => void)[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  api.news = 0;
  api.fund = 0;
});

afterEach(() => {
  for (const leave of open) leave();
  open = [];
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("the News tab over several yards", () => {
  it("a yard left while its news loads does not read it again", async () => {
    mountYard()();
    open = [mountYard()];
    await vi.advanceTimersByTimeAsync(60_000);
    expect([api.news, api.fund]).toEqual([2, 2]);
  });

  it("eight yards mounted one after the other read the news once each", async () => {
    for (let yard = 0; yard < 7; yard += 1) mountYard()();
    open = [mountYard()];
    await vi.advanceTimersByTimeAsync(60_000);
    expect([api.news, api.fund]).toEqual([8, 8]);
  });

  it("two boards open at once do not make each other read", async () => {
    open = [mountYard(), mountYard()];
    await vi.advanceTimersByTimeAsync(60_000);
    expect([api.news, api.fund]).toEqual([2, 2]);
  });
});
