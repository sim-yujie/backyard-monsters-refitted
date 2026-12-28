// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { changeText } from "./bugs";
import { inTime, ServiceAccountView, troubles, type ServiceMode, type ServicePage, type ServiceState } from "./serviceAccount";

const NOW = Date.parse("2026-12-24T10:00:00Z");

const state = (extra: Partial<ServiceState> = {}): ServiceState => ({
  mode: "suggest",
  modeChangedAt: null,
  setup: { claudeKey: true, serviceKey: true },
  spend: { month: "2026-12", usedUsd: 1.5, limitUsd: 20, reached: false },
  lastCheckAt: "2026-12-24T09:00:00Z",
  lastCheckResult: "2 suggested.",
  nextCheckAt: "2026-12-24T12:00:00Z",
  keyLastUsedAt: null,
  replies: [{ id: "looking", name: "We are looking into it", text: "Thanks", approved: true }],
  ...extra,
});

const page = (extra: Partial<ServicePage> = {}): ServicePage => ({
  state: state(),
  waiting: [],
  suggested: [],
  log: { entries: [], nextBefore: null },
  ...extra,
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const open = async (first: ServicePage, sure = true) => {
  let current = first;
  const changed: ServiceMode[] = [];
  const said: string[] = [];
  const counts: number[] = [];
  const asked: string[] = [];
  const view = new ServiceAccountView({
    say: (message) => said.push(message),
    onWaiting: (count) => counts.push(count),
    confirm: (question) => {
      asked.push(question);
      return sure;
    },
    now: () => NOW,
    calls: {
      fetch: async () => ({ error: 0, ...current }),
      older: async (before) => ({
        error: 0,
        log: { entries: [{ id: before - 1, at: "2026-12-23T00:00:00Z", actor: "owner", action: "mode", reportId: null, summary: "Older line" }], nextBefore: null },
      }),
      change: async (mode) => {
        changed.push(mode);
        current = { ...current, state: { ...current.state, mode } };
        return { error: 0, ...current };
      },
    },
  });
  await view.refresh();
  const press = async (mode: ServiceMode) => {
    view.element.querySelector<HTMLButtonElement>(`[data-mode="${mode}"]`)!.click();
    await settle();
  };
  return { view, press, changed, said, counts, asked };
};

describe("ServiceAccountView", () => {
  it("off is one press; on asks first, and a no changes nothing", async () => {
    const yes = await open(page());
    await yes.press("off");
    expect([yes.changed, yes.asked]).toEqual([["off"], []]);
    await yes.press("on");
    expect(yes.changed).toEqual(["off", "on"]);
    expect(yes.asked).toHaveLength(1);
    expect(yes.view.element.querySelector('[data-mode="on"]')!.getAttribute("aria-pressed")).toBe("true");

    const no = await open(page(), false);
    await no.press("on");
    expect(no.changed).toEqual([]);
  });

  it("lists what waits, what it would do and what it did, each linked to its report, as plain text", async () => {
    const item = { reportId: 12, preview: "<b>map</b>", category: "a bug", reason: "Claude was not sure.", note: "Blank map.", at: "2026-12-24T09:00:00Z" };
    const { view, counts } = await open(
      page({
        waiting: [item],
        suggested: [{ ...item, reportId: 13, reason: 'Would set it to "Working".' }],
        log: { entries: [{ id: 5, at: "2026-12-24T09:00:00Z", actor: "check", action: "flagged", reportId: 12, summary: "Left for you." }], nextBefore: 5 },
      }),
    );
    expect(counts).toEqual([1]);
    expect(view.element.querySelector("b")).toBeNull();
    expect([...view.element.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["#bugs?bug=12", "#bugs?bug=13", "#bugs?bug=12"]);
    view.element.querySelector<HTMLButtonElement>("[data-more]")!.click();
    await settle();
    expect(view.element.textContent).toContain("Older line");
    expect(view.element.querySelector("[data-more]")).toBeNull();
  });

  it("shows five waiting reports, and the rest on request", async () => {
    const waiting = Array.from({ length: 7 }, (_, i) => ({ reportId: i + 1, preview: "x", category: null, reason: "x", note: "", at: "2026-12-24T09:00:00Z" }));
    const { view } = await open(page({ waiting }));
    expect(view.element.querySelectorAll(".service-item")).toHaveLength(5);
    view.element.querySelector<HTMLButtonElement>("[data-all]")!.click();
    expect(view.element.querySelectorAll(".service-item")).toHaveLength(7);
  });

  it("a reached limit reads as paused, not as on", async () => {
    const { view } = await open(page({ state: state({ mode: "on", spend: { month: "2026-12", usedUsd: 19.9, limitUsd: 20, reached: true } }) }));
    const panel = view.element.querySelector(".service-switch")!;
    expect(panel.querySelector("h2")!.textContent).toBe("Bug report checks are paused");
    expect(panel.textContent).not.toContain("It sorts new bug reports");
    expect(view.element.textContent).toContain("Next month");
  });

  it("says a failed load", async () => {
    const view = new ServiceAccountView({
      say: () => {},
      calls: { fetch: () => Promise.reject(new Error("no answer")), older: () => Promise.reject(), change: () => Promise.reject() },
    });
    await view.refresh();
    expect(view.element.textContent).toBe("Could not load the service account: no answer");
  });
});

describe("troubles", () => {
  it("names a missing key, and unapproved replies once it is on", () => {
    expect(troubles(state())).toEqual([]);
    expect(troubles(state({ setup: { claudeKey: false, serviceKey: true } }))[0]).toContain("Claude API key is not on the game server");
    const replies = [{ id: "info", name: "x", text: "x", approved: false }];
    expect(troubles(state({ replies }))).toEqual([]);
    expect(troubles(state({ replies, mode: "on" }))[0]).toContain("1 reply is not approved");
  });
});

it("inTime", () => {
  expect(inTime("2026-12-24T10:00:30Z", NOW)).toBe("Within a minute");
  expect(inTime("2026-12-24T10:05:00Z", NOW)).toBe("In 5 min");
  expect(inTime("2026-12-24T12:10:00Z", NOW)).toBe("In 2 h 10 min");
  expect(inTime("2026-12-24T12:00:00Z", NOW)).toBe("In 2 h");
});

it("a ticket's history names the service account", () => {
  const change = { at: "2026-12-24T09:00:00Z", status: { from: "new", to: "working" }, notes: null } as const;
  expect(changeText({ ...change, by: -2 })).toMatch(/^Service account · Status: /);
  expect(changeText({ ...change, by: 5 })).toMatch(/^Status: /);
});
