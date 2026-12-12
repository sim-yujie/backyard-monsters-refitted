// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/api/http";
import { EventsView, liveLine, type EventsCalls } from "./events";
import type { Change, CheckResult, Refusal } from "./eventsApi";
import { mockCalls, resetMock } from "./eventsDevMock";
import { NOW, busySchedule } from "./eventsFixture";

/**
 * The Events page (owner, 30 Nov 2026): a running event is fully locked, every
 * refusal is shown in the server's own words, and every change goes through
 * a confirm sheet. The server is the dev mock (the contract's busy state,
 * agent-handoffs/events-api.md §6) with answers swapped in where a test needs one.
 */

const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

let said: string[] = [];
let checks: Change[] = [];
let saves: { change: Change; version: number }[] = [];

const view = (over: Partial<EventsCalls> = {}): EventsView => {
  const calls: EventsCalls = {
    fetchSchedule: () => mockCalls.fetchSchedule(),
    fetchRun: (ref) => mockCalls.fetchRun(ref),
    checkChange: (change) => {
      checks.push(change);
      return mockCalls.checkChange(change);
    },
    saveChange: (change, version) => {
      saves.push({ change, version });
      return mockCalls.saveChange(change, version);
    },
    ...over,
  };
  const v = new EventsView({ say: (m) => said.push(m), calls, checkDelay: 0 });
  document.body.append(v.element);
  return v;
};

const sheet = (): HTMLElement => document.querySelector<HTMLElement>(".ev-sheet")!;
const sheetText = (): string => sheet().textContent ?? "";
const buttons = (root: ParentNode = sheet()): string[] =>
  [...root.querySelectorAll("button")].map((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim());
const button = (name: string | RegExp, root: ParentNode = sheet()): HTMLButtonElement => {
  const found = [...root.querySelectorAll("button")].find((b) => {
    const text = (b.getAttribute("aria-label") ?? b.textContent ?? "").trim();
    return typeof name === "string" ? text === name : name.test(text);
  });
  if (!found) throw new Error(`No button ${String(name)} in: ${buttons(root).join(" | ")}`);
  return found;
};
const refusing = (refusal: Refusal): ((change: Change) => Promise<CheckResult>) => async (change) => {
  checks.push(change);
  return { ok: false, refusal, overlaps: [], preview: null };
};

beforeEach(() => {
  resetMock(0);
  said = [];
  checks = [];
  saves = [];
  document.body.replaceChildren();
  document.body.className = "";
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the page", () => {
  it("shows the 4 running events, Coming up by week, and the 2 not scheduled", async () => {
    const v = view();
    await v.refresh();
    expect(v.element.querySelectorAll(".ev-live-card")).toHaveLength(4);
    const groups = () => [...v.element.querySelectorAll(".ev-group-h")].map((g) => g.textContent);
    // The next 12 weeks first; later runs fold away behind one button.
    expect(groups()).toEqual(["This week", "Next week", "Later in December", "January 2027"]);
    expect(v.element.querySelectorAll(".ev-row")).toHaveLength(13);
    const more = v.element.querySelector<HTMLButtonElement>(".ev-more")!;
    expect(more.textContent).toBe("Show 2 later runs, to Nov 2027");
    more.click();
    expect(groups()).toEqual(["This week", "Next week", "Later in December", "January 2027", "October 2027", "November 2027"]);
    expect(v.element.querySelectorAll(".ev-row")).toHaveLength(15);
    const text = v.element.textContent ?? "";
    expect(text).toContain("Running, ends Tue 1 Dec, 08:00.");
    expect(text).toContain("Not scheduled2");
    expect(text).toContain("No weekend boost");
    expect(text).toContain("Swapped (was Builder's Weekend)");
    expect(text).toContain("Busy: up to 4 events at once");
  });

  it("words Monster Madness as each player's own goal, never a shared one", async () => {
    const v = view();
    await v.refresh();
    const card = v.element.querySelector("[data-run='madness-s1.0']")!;
    expect(card.textContent).toContain("12 players reached 100M");
    expect(card.textContent).toContain("Best 140.6M");
    card.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(sheetText()).toContain("12 players reached 100M");
    expect(sheetText()).toContain("Best player: 140.6M points");
    expect(sheetText()).toContain("240 players have points · 2.95B points in all");
    expect(`${v.element.textContent} ${sheetText()}`).not.toMatch(/shared/i);
  });

  it("puts big player numbers in short form, for 40,000 daily players", async () => {
    const big = busySchedule();
    big.running[0]!.live!.playersToday = 18_420;
    big.running[2]!.live!.madness = { goal: 100_000_000, players: 31_000, reached: 1_204, best: 412_000_000, total: 950_000_000_000 };
    const v = view({ fetchSchedule: async () => big });
    await v.refresh();
    const text = v.element.textContent ?? "";
    expect(text).toContain("18.4k players taking part today");
    expect(text).toContain("1,204 players reached 100M");
    expect(text).toContain("Best 412M");
  });

  it("says why when the schedule can't be read, and changes nothing", async () => {
    const fallback = { ...busySchedule(), source: "fallback" as const };
    const v = view({ fetchSchedule: async () => fallback });
    await v.refresh();
    expect(v.element.querySelector(".ev-banner")?.textContent).toContain("Nothing can be changed until it is back");
    expect(v.headButton.disabled).toBe(true);
  });
});

describe("a running event", () => {
  it("is fully locked: no edit, stop, extend or cancel anywhere, only Close", async () => {
    const v = view();
    await v.refresh();
    for (const ref of ["madness-s1.0", "wmi1-s1.0"]) {
      v.element.querySelector<HTMLElement>(`[data-run='${ref}']`)!.click();
      expect(sheetText()).toMatch(/Running, ends .+\. Locked while running\./);
      expect(sheetText()).toContain("A change now has to be made in code.");
      expect(buttons()).toEqual(["Close", "Close"]);
      expect(sheet().querySelectorAll("input, select")).toHaveLength(0);
      v.closeSheet();
    }
    expect(checks).toEqual([]);
  });

  it("offers only the NEXT run of a repeating event for editing", async () => {
    const v = view();
    await v.refresh();
    v.element.querySelector<HTMLElement>("[data-run='krallen.0']")!.click();
    expect(buttons()).toEqual(["Close", "Edit next run", "Close"]);
    expect(sheetText()).toContain("Next run: Tue 15 Dec to Fri 1 Jan 2027");
    button("Edit next run").click();
    expect(sheet().querySelector("h2")?.textContent).toBe("Edit Krallen Hunt");
    expect(sheetText()).toContain("starts Tue 15 Dec 2026, 08:00");
  });

  it("still offers the next run after a 'this and all later runs' change split the series", async () => {
    const split = busySchedule();
    for (const r of split.upcoming) if (r.event === "krallen") r.seriesId = "krallen-s2";
    const v = view({ fetchSchedule: async () => split });
    await v.refresh();
    v.element.querySelector<HTMLElement>("[data-run='krallen.0']")!.click();
    expect(buttons()).toContain("Edit next run");
  });

  it("closes an open sheet when the owner leaves the page", async () => {
    const v = view();
    await v.refresh();
    v.element.querySelector<HTMLElement>("[data-run='krallen.0']")!.click();
    expect(v.hasSheet).toBe(true);
    v.closeSheet();
    expect(document.querySelector(".ev-sheet")).toBeNull();
    expect(document.body.classList.contains("ev-has-sheet")).toBe(false);
  });

  it("shows the server's words when a save meets a run that has just started", async () => {
    const v = view({
      saveChange: async () => {
        throw new ApiError("locked", {
          status: 409,
          body: { reason: "locked", error: "Brukkarg War is running, so it is locked until it ends Tue 22 Dec, 20:00. Nothing can be changed or stopped while it runs." },
        });
      },
    });
    await v.refresh();
    v.element.querySelector<HTMLElement>("[data-run='brukwar-s1.0']")!.click();
    button("Day after").click();
    await flush();
    button("Check and save").click();
    await flush();
    button("Yes, save changes").click();
    await flush();
    expect(sheet().querySelector(".ev-box-bad")?.textContent).toContain("Nothing can be changed or stopped while it runs.");
    expect(said.at(-1)).toContain("is running, so it is locked");
  });
});

describe("the server's refusals, in words", () => {
  it("1 hour's notice: a start inside the hour is refused, with a one-tap fix", async () => {
    const v = view({
      checkChange: refusing({
        reason: "tooSoon",
        error: "Pick a start at least 1 hour from now: Mon 30 Nov, 21:00 or later.",
        field: "startsAt",
        earliestStart: NOW + 3600,
      }),
    });
    await v.refresh();
    v.element.querySelector<HTMLElement>("[data-new='carnage']")!.click();
    await flush();
    expect(sheet().querySelector(".ev-box-bad")?.textContent).toContain("Pick a start at least 1 hour from now: Mon 30 Nov, 21:00 or later.");
    expect(button("Check and schedule").disabled).toBe(true);
    expect(sheetText()).toContain("Can't continue yet: fix what the red box says.");
    button("Start Mon 30 Nov, 21:00 instead").click();
    await flush();
    expect(checks.at(-1)).toMatchObject({ action: "create", event: "carnage", startsAt: NOW + 3600 });
  });

  it("inside the last hour only Cancel works, and the sheet says so", async () => {
    const soon = busySchedule();
    const run = soon.upcoming.find((r) => r.ref === "brukwar-s1.0")!;
    run.edit = "cancelOnly";
    run.editNote = "Brukkarg War starts in less than 1 hour (Thu 17 Dec, 20:00). Inside the last hour only Cancel works.";
    const v = view({ fetchSchedule: async () => soon });
    await v.refresh();
    expect(v.element.querySelector("[data-run='brukwar-s1.0']")?.textContent).toContain("Starts within the hour");
    v.element.querySelector<HTMLElement>("[data-run='brukwar-s1.0']")!.click();
    expect(sheetText()).toContain("Inside the last hour only Cancel works.");
    expect(buttons()).toEqual(["Close", "Cancel this run", "Close"]);
    expect(sheet().querySelectorAll("input, select")).toHaveLength(0);
  });

  it("holiday calendars: 14 days at least, shown on the length and from the server", async () => {
    const v = view();
    await v.refresh();
    v.element.querySelector<HTMLElement>("[data-run='christmas.0']")!.click();
    expect(button("Shorter").disabled).toBe(true);
    expect(sheetText()).toContain("Can't be shorter: 14 days is the least.");
    expect(sheetText()).toContain("At least 14 days: the login calendar has 14 daily gifts.");
    v.closeSheet();

    const refused = view({
      checkChange: refusing({
        reason: "tooShort",
        error: "Christmas lasts at least 14 days. Longer is fine: after day 14 there are no new gifts, the extra days are catch-up days.",
        minHours: 336,
      }),
    });
    await refused.refresh();
    refused.element.querySelector<HTMLElement>("[data-run='christmas.0']")!.click();
    button("Day after").click();
    await flush();
    expect(sheet().querySelector(".ev-box-bad")?.textContent).toContain("Christmas lasts at least 14 days.");
  });

  it("one wave event at a time: a clash is refused in words", async () => {
    const v = view();
    await v.refresh();
    v.element.querySelector<HTMLElement>("[data-new='wmi2']")!.click();
    await flush();
    const box = sheet().querySelector(".ev-box-bad")!.textContent ?? "";
    expect(box).toContain("Wild Monster Invasion runs until Sat 5 Dec, 19:30, and only one wave event can run at a time.");
    expect(sheetText()).toContain("Only one wave event can run at a time.");
    expect(button("Check and schedule").disabled).toBe(true);
    // The amber "same time" box gives way to the red one.
    expect(sheet().querySelector(".ev-box-warn")).toBeNull();
    button("Start Sat 5 Dec, 19:30 instead").click();
    await flush();
    expect(sheet().querySelector(".ev-box-bad")).toBeNull();
    expect(button("Check and schedule").disabled).toBe(false);
  });

  it("every greyed-out button says why", async () => {
    const v = view();
    await v.refresh();
    v.element.querySelector<HTMLElement>("[data-run='brukwar-s1.0']")!.click();
    expect(button("Check and save").disabled).toBe(true);
    expect(sheet().querySelector(".ev-why-foot")?.textContent).toBe("No change yet. Change a date or a number first.");
    v.closeSheet();
    v.element.querySelector<HTMLElement>("[data-run='weekend.5']")!.click();
    expect(button("Check and save").disabled).toBe(true);
    expect(sheet().querySelector(".ev-why-foot")?.textContent).toBe("No change yet. Pick Swap or Skip to change this weekend.");
  });
});

describe("the confirm sheet", () => {
  it("shows the event, start, end, length, numbers with what they were, overlaps and the lock", async () => {
    const v = view();
    await v.refresh();
    v.element.querySelector<HTMLElement>("[data-run='brukwar-s1.0']")!.click();
    button("Day after").click();
    const yard4 = sheet().querySelector<HTMLInputElement>("input[aria-label$='Yard 4']")!;
    yard4.value = "40";
    yard4.dispatchEvent(new Event("change"));
    await flush();
    button("Check and save").click();
    await flush();
    expect(sheet().classList.contains("ev-confirm")).toBe(true);
    expect(sheet().querySelector("h2")?.textContent).toBe("Save changes to Brukkarg War?");
    const text = sheetText();
    expect(text).toContain("Check it now. From Fri 18 Dec, 20:00 it is locked: no changes, no stop.");
    expect(text).toContain("EventBrukkarg War (wave event)");
    expect(text).toContain("Fri 18 Dec 2026, 20:00 (was Thu 17 Dec, 20:00)");
    expect(text).toContain("Wed 23 Dec 2026, 20:00 (was Tue 22 Dec, 20:00)");
    expect(text).toContain("5 days · Once");
    expect(text).toContain("Yard 4: 40(was 30)");
    expect(text).toContain("Krallen Hunt (15 Dec to 1 Jan)");
    expect(text).toContain("Tribe Plunder (weekend boost)");
    expect(text).toContain("Singapore time.");
    button("Yes, save changes").click();
    await flush();
    expect(saves).toEqual([
      {
        change: { action: "edit", ref: "brukwar-s1.0", scope: "this", startsAt: 1797508800 + 86400, numbers: { yardGlimmers: [15, 20, 25, 40] } },
        version: 17,
      },
    ]);
    expect(document.querySelector(".ev-sheet")).toBeNull();
    expect(said.at(-1)).toContain("Saved. Brukkarg War starts Fri 18 Dec, 20:00.");
  });

  it("asks which runs for a repeating event, and Go back keeps the edit", async () => {
    const v = view();
    await v.refresh();
    v.element.querySelector<HTMLElement>("[data-run='krallen.1']")!.click();
    button("Longer").click();
    const later = sheet().querySelector<HTMLInputElement>("input[name='ev-scope'][value='later']")!;
    later.checked = true;
    later.dispatchEvent(new Event("change"));
    await flush();
    button("Check and save").click();
    await flush();
    expect(sheetText()).toContain("This run and all later runs");
    button("Go back").click();
    expect(sheet().querySelector("h2")?.textContent).toBe("Edit Krallen Hunt");
    expect(sheetText()).toContain("18 days");
    expect(saves).toEqual([]);
  });

  it("cancels only after the confirm, in red, with Keep it", async () => {
    const v = view();
    await v.refresh();
    v.element.querySelector<HTMLElement>("[data-run='frostmaw.0']")!.click();
    button("Cancel this run").click();
    await flush();
    expect(sheet().querySelector("h2")?.textContent).toBe("Cancel Frostmaw (Christmas)?");
    expect(buttons()).toEqual(["Keep it", "Yes, cancel this run"]);
    expect(sheetText()).toContain("Later runsStay scheduled.");
    button("Yes, cancel this run").click();
    await flush();
    expect(saves[0]?.change).toEqual({ action: "cancel", ref: "frostmaw.0", scope: "this" });
  });

  it("skips one weekend and says the others keep their turn", async () => {
    const v = view();
    await v.refresh();
    v.element.querySelector<HTMLElement>("[data-run='weekend.5']")!.click();
    const skip = sheet().querySelector<HTMLInputElement>("input[value='skip']")!;
    skip.checked = true;
    skip.dispatchEvent(new Event("change"));
    await flush();
    button("Check and save").click();
    await flush();
    expect(sheetText()).toContain("No boost (skipped)(was Tribe Plunder)");
    expect(sheetText()).toContain("Other weekendsKeep their normal turn");
    button("Yes, save changes").click();
    await flush();
    expect(saves[0]?.change).toEqual({ action: "weekend", ref: "weekend.5", boost: "skip" });
  });

  it("someone else's save: the page takes the latest and says so", async () => {
    const v = view({
      saveChange: async () => {
        throw new ApiError("changed", {
          status: 409,
          body: { reason: "changedElsewhere", error: "Someone else changed the schedule a moment ago. The page now shows the latest; check and save again.", schedule: { ...busySchedule(), version: 18 } },
        });
      },
    });
    await v.refresh();
    v.element.querySelector<HTMLElement>("[data-run='frostmaw.0']")!.click();
    button("Cancel this run").click();
    await flush();
    button("Yes, cancel this run").click();
    await flush();
    expect(document.querySelector(".ev-sheet")).toBeNull();
    expect(said.at(-1)).toContain("Someone else changed the schedule");
  });
});

describe("Home's live events line", () => {
  it("names the first to end with its end, then the rest", () => {
    const running = busySchedule().running;
    expect(liveLine(running, NOW)).toBe("Krallen Hunt (ends tomorrow, 08:00), Thanksgiving, Monster Madness, Wild Monster Invasion.");
    expect(liveLine([], NOW)).toBe("Nothing is running now. Open Events to see what is coming up.");
  });
});
