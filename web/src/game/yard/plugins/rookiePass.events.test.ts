// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventsActions, EventsApi, RookiePassStatus, StarterChecklistStatus } from "@/api/events";
import { Notices } from "@/ui/maproom/Notices";
import type { YardMounts } from "../yardPlugins";
import { setNoticeBoardOn } from "@/ui/noticeBoard/contract";
import { starterChecklistFeed } from "@/game/noticeBoard/boardLinks";
import { EventsDoor } from "./events";

// The "What's new" pop-up is another test's business; keep it quiet here.
vi.mock("@/game/events/whatsNew", () => ({
  latestRelease: () => null,
  localSeen: () => null,
  markSeen: () => Promise.resolve(),
  whatsNewDecision: () => "none",
}));

/**
 * The Rookie Pass and the starter checklist on the Events door (owner, 14
 * Dec 2026): the badge while a coupon is ready (no pop-up), the claim, and
 * the checklist's card on the yard, hidden while Bob's guide runs.
 */

const DAY = 86_400;
const NOW = 3_600;

const pass = (over: Partial<RookiePassStatus> = {}): RookiePassStatus => ({
  startsAt: 0,
  endsAt: 10 * DAY,
  daysLeft: 10,
  days: 10,
  sets: 7,
  ready: true,
  left: 7,
  claimedToday: false,
  nextDayAt: DAY,
  claims: [],
  ...over,
});

const checklist = (): StarterChecklistStatus => ({
  endsAt: 10 * DAY,
  steps: [
    { id: "townHall", done: false },
    { id: "hatchery", done: false },
    { id: "tribe", done: true },
    { id: "discord", done: false },
  ],
});

let doors: EventsDoor[];

const setup = async (
  rookiePass: RookiePassStatus | null,
  starterChecklist: StarterChecklistStatus | null = null,
  guide = "done",
  actions: Partial<EventsActions> = {},
) => {
  const notices = new Notices();
  const dock = document.body.appendChild(document.createElement("div"));
  const content = document.body.appendChild(document.createElement("div"));
  const modal = document.body.appendChild(document.createElement("div"));
  const listeners: (() => void)[] = [];
  const store = {
    save: { onboarding: { guide: { state: guide } } },
    yard: { buildings: [] as { type: number; level: number }[] },
    subscribe: (listener: () => void) => {
      listeners.push(listener);
      return () => {};
    },
  };
  const mounts = {
    store,
    dock: { element: dock },
    overlay: { content, modal },
    notices,
    scene: { openMap: vi.fn() },
  } as unknown as YardMounts;
  const api = {
    list: vi.fn(() =>
      Promise.resolve({ now: NOW, events: [], whatsNewSeen: null, mr2Welcome: null, rookiePass, starterChecklist }),
    ),
  } as unknown as EventsApi;
  const door = new EventsDoor(mounts, api, { claimCalendar: vi.fn(), claimTier: vi.fn(), ...actions } as EventsActions);
  doors.push(door);
  await door.load();
  const changed = () => listeners.forEach((listener) => listener());
  return { door, dock, content, store, changed, api };
};

beforeEach(() => {
  setNoticeBoardOn(false);
  doors = [];
  document.body.replaceChildren();
  window.localStorage.removeItem("bymr.checklistFolded");
});

afterEach(() => {
  for (const door of doors) door.destroy();
});

describe("Events: the Rookie Pass", () => {
  it("shows the Events button with a badge while today's coupon is ready", async () => {
    const { door } = await setup(pass());
    expect(door.button.hidden).toBe(false);
    const badge = door.button.querySelector<HTMLElement>(".events-badge")!;
    expect(badge.hidden).toBe(false);
    expect(badge.textContent).toBe("1");
    expect(door.button.getAttribute("aria-label")).toBe("Events. 1 reward to claim");
  });

  it("no badge once today's is claimed; the button stays for the card", async () => {
    const { door } = await setup(pass({ ready: false, claimedToday: true, left: 6 }));
    expect(door.button.hidden).toBe(false);
    expect(door.button.querySelector<HTMLElement>(".events-badge")!.hidden).toBe(true);
  });

  it("opens no pop-up of its own", async () => {
    await setup(pass());
    expect(document.querySelector(".panel")).toBeNull();
  });

  it("the card's Claim sends the claim and the card follows the answer", async () => {
    const claimRookie = vi.fn(() =>
      Promise.resolve({
        ok: true as const,
        report: { granted: [], rookiePass: pass({ ready: false, claimedToday: true, left: 6, claims: [NOW] }) },
      }),
    );
    const { door, content } = await setup(pass(), null, "done", { claimRookie } as unknown as Partial<EventsActions>);
    door.toggle();
    const button = content.querySelector<HTMLButtonElement>(".events-rookie__claim");
    expect(button).not.toBeNull();
    button!.click();
    await vi.waitFor(() => expect(claimRookie).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(door.button.querySelector<HTMLElement>(".events-badge")!.hidden).toBe(true));
  });
});

describe("Events: the starter checklist on the yard", () => {
  it("shows its card on the yard after the tutorial", async () => {
    const { content } = await setup(null, checklist());
    const card = content.querySelector<HTMLElement>(".checklist--yard");
    expect(card).not.toBeNull();
    expect(card!.querySelector(".checklist__count")?.textContent).toBe("1/4");
  });

  it("not while Bob's guide runs", async () => {
    const { content } = await setup(null, checklist(), "active");
    expect(content.querySelector(".checklist--yard")).toBeNull();
  });

  it("ticks Town Hall 2 as soon as the yard has it", async () => {
    const { content, store, changed } = await setup(null, checklist());
    store.yard.buildings.push({ type: 14, level: 2 });
    changed();
    expect(content.querySelector(".checklist__count")?.textContent).toBe("2/4");
  });

  it("folds to one line and stays folded", async () => {
    const { content } = await setup(null, checklist());
    content.querySelector<HTMLButtonElement>(".checklist__head")!.click();
    expect(content.querySelector(".checklist--folded")).not.toBeNull();
    expect(window.localStorage.getItem("bymr.checklistFolded")).toBe("1");
  });

  it("the Notice Board's 'First steps' line unfolds the card and makes it glow (owner, 15 Dec 2026)", async () => {
    const { content } = await setup(null, checklist());
    content.querySelector<HTMLButtonElement>(".checklist__head")!.click();
    expect(content.querySelector(".checklist--folded")).not.toBeNull();
    const feed = starterChecklistFeed();
    expect(feed?.steps()).toHaveLength(4);
    feed!.open();
    const card = content.querySelector<HTMLElement>(".checklist--yard");
    expect(card!.classList.contains("checklist--folded")).toBe(false);
    expect(card!.classList.contains("checklist--spot")).toBe(true);
    expect(window.localStorage.getItem("bymr.checklistFolded")).not.toBe("1");
  });

  it("gives the board no line while Bob's guide runs (the card is hidden then)", async () => {
    await setup(null, checklist(), "active");
    expect(starterChecklistFeed()?.steps()).toBeNull();
  });
});

describe("Events: the tutorial's end", () => {
  it("reads the list again when Bob's guide ends, so the pass shows at once", async () => {
    const { store, changed, api, door } = await setup(null, null, "active");
    const reads = vi.mocked(api.list).mock.calls.length;
    vi.mocked(api.list).mockImplementation(() =>
      Promise.resolve({ now: NOW, events: [], whatsNewSeen: null, mr2Welcome: null, rookiePass: pass(), starterChecklist: null } as never),
    );
    store.save.onboarding.guide.state = "done";
    changed();
    await vi.waitFor(() => expect(vi.mocked(api.list).mock.calls.length).toBe(reads + 1));
    await vi.waitFor(() => expect(door.button.querySelector<HTMLElement>(".events-badge")!.hidden).toBe(false));
  });
});
