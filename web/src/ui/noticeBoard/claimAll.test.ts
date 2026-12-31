// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EventReward, EventView, GrantedReward } from "@/api/events";
import type { QuestsView, QuestView } from "@/api/quests";
import type { EventsPanelView } from "@/ui/events/EventsPanel";
import { claimAllButton, claimedAllLine, mergeRewards, sendClaimAll } from "./claimAll";
import { eventsReady } from "./events/eventsTab";
import { todayReady } from "./todayTab";

/** Claim All (owner, 31 Dec 2026): when the button shows, the "won't fit" question, and the one notice. */

const box = (): HTMLElement => document.body.appendChild(document.createElement("div"));
const press = (label: string): void => {
  const button = [...document.querySelectorAll("button")].find((one) => one.textContent === label);
  if (!button) throw new Error(`no ${label}`);
  button.click();
};
const labels = () => [...document.querySelectorAll(".claim-all-ask__actions button")].map((one) => one.textContent);
const ok = { ok: true as const, report: "paid", completed: [] };
const wontFit = (fitting = 2) => ({
  ok: false as const,
  refusal: { reason: "wontFit", message: "", detail: { lost: { r1: 1_200_000, r2: 0 }, ready: 3, fitting } } as never,
});

afterEach(() => document.body.replaceChildren());

describe("the button", () => {
  const offer = { ready: 2, sending: false, disabled: false, press: vi.fn() };

  it("shows from two rewards up", () => {
    expect(claimAllButton(null)).toBeNull();
    expect(claimAllButton({ ...offer, ready: 1 })).toBeNull();
    const button = claimAllButton(offer)!;
    button.click();
    expect(button.textContent).toBe("Claim All");
    expect(offer.press).toHaveBeenCalledTimes(1);
  });

  it("rests while a claim is being sent", () => {
    const button = claimAllButton({ ...offer, sending: true, disabled: true })!;
    expect(button.disabled).toBe(true);
    expect(button.textContent).toBe("Claiming…");
  });
});

describe("one press", () => {
  it("asks nothing when everything fits", async () => {
    const send = vi.fn(async () => ok);
    expect(await sendClaimAll(box(), send)).toBe(ok);
    expect(send.mock.calls).toEqual([["ask"]]);
    expect(document.querySelector(".claim-all-ask")).toBeNull();
  });

  it.each([
    ["Claim all", "all"],
    ["Only what fits", "fits"],
  ])("says what would be lost, and %s sends it", async (label, fit) => {
    const send = vi.fn().mockResolvedValueOnce(wontFit()).mockResolvedValueOnce(ok);
    const done = sendClaimAll(box(), send);
    await vi.waitFor(() => expect(document.querySelector(".claim-all-ask")).not.toBeNull());
    expect(document.querySelector(".claim-all-ask__lost")!.textContent).toBe("−1.2M");
    press(label);
    expect(await done).toBe(ok);
    expect(send.mock.calls).toEqual([["ask"], [fit]]);
    expect(document.querySelector(".claim-all-ask")).toBeNull();
  });

  it("Cancel claims nothing", async () => {
    const send = vi.fn().mockResolvedValueOnce(wontFit());
    const done = sendClaimAll(box(), send);
    await vi.waitFor(() => expect(labels()).toEqual(["Only what fits", "Claim all", "Cancel"]));
    press("Cancel");
    expect(await done).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("offers no Only what fits when nothing does", async () => {
    const done = sendClaimAll(box(), vi.fn().mockResolvedValueOnce(wontFit(0)));
    await vi.waitFor(() => expect(labels()).toEqual(["Claim all", "Cancel"]));
    press("Cancel");
    await done;
  });
});

describe("the one notice", () => {
  it("adds the same kinds up", () => {
    const rewards: EventReward[] = [
      { kind: "shiny", amount: 2 },
      { kind: "resources", amounts: { r1: 5, r2: 1 } },
      { kind: "shiny", amount: 3 },
      { kind: "speedup", item: "SP2", count: 1 },
      { kind: "resources", amounts: { r1: 4 } },
      { kind: "speedup", item: "SP2", count: 2 },
      { kind: "speedup", item: "SP3", count: 1 },
    ];
    expect(mergeRewards(rewards)).toEqual([
      { kind: "shiny", amount: 5 },
      { kind: "resources", amounts: { r1: 9, r2: 1, r3: 0, r4: 0 } },
      { kind: "speedup", item: "SP2", count: 3 },
      { kind: "speedup", item: "SP3", count: 1 },
    ]);
  });

  it("says how many, and only what landed", () => {
    const granted = [
      { kind: "resources", amounts: { r1: 600 }, credited: { r1: 400 }, overflow: { r1: 200 } },
      { kind: "krallen", level: 1, raised: true },
    ] as GrantedReward[];
    const line = claimedAllLine(2, granted);
    expect(line.getAttribute("aria-label")).toContain("2 rewards claimed, gained 400 Twigs");
    expect(line.textContent).toContain("Krallen joined your yard!");
  });
});

describe("what counts as ready", () => {
  const quest = (over: Partial<QuestView>): QuestView => ({ slot: 0, kind: "mushroom", need: 1, have: 1, claimed: false, ready: true, rewards: [], ...over });

  it("Today: the login day, finished quests and bonuses, not a timed store item", () => {
    const view = {
      login: { claimedToday: false },
      daily: { quests: [quest({}), quest({ slot: 1, rewards: [{ kind: "shopItem", item: "BST" }] }), quest({ slot: 2, ready: false })], bonus: { ready: false } },
      weekly: { quests: [quest({})], bonus: { ready: true } },
    } as unknown as QuestsView;
    expect(todayReady(view)).toBe(4);
  });

  it("Events: today's day, tiers reached, the check-in and the coupon, not a pick or a store item", () => {
    const event = (day: EventReward, tier: EventReward): EventView =>
      ({
        status: "active",
        krallen: null,
        calendar: { days: [[day]], claimed: 0, canClaim: true, nextAt: null },
        ladder: { label: "", counter: 5, tiers: [{ need: 1, rewards: [tier], claimed: false }, { need: 9, rewards: [], claimed: false }] },
      }) as unknown as EventView;
    const view = {
      kind: "list",
      now: 10,
      claiming: null,
      refusal: null,
      events: [
        event({ kind: "shiny", amount: 1 }, { kind: "shiny", amount: 1 }),
        event({ kind: "shopItem", item: "BST" }, { kind: "eventClear" }),
      ],
      rookiePass: { ready: true, nextDayAt: 20 },
      weekend: { on: null, next: null, checkin: { claimedToday: false } },
    } as unknown as Extract<EventsPanelView, { kind: "list" }>;
    expect(eventsReady(view)).toBe(4);
  });
});
