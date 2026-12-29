// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_STORAGE_KEY } from "@/config";
import type { SuspiciousResult } from "../../admin/api";
import { boot, type DeskApp } from "../app";
import { PAGE_IDS, readRoute } from "../route";
import { findPages, GROUPS, PAGES } from "./pages";
import { suspects } from "./suspicious";

/** More: every page is found, and nothing that touches players happens on one press. */

interface Sent {
  method: string;
  at: string;
  body: Record<string, unknown>;
}
let sent: Sent[] = [];
let app: DeskApp | null = null;
let answers: Record<string, unknown> = {};

const maintenance = { on: false, message: "", backAt: null, startedAt: null, cutoffAt: null, remainingMs: 0, cutOff: false, updatedAt: null, updatedBy: null, limits: { minutes: [1, 5], defaultMinutes: 5, defaultMessage: "Back soon!", messageMax: 140 } };
const player = (userid: number, username: string) => ({ userid, username, level: 30, madeAt: null, noNoteDays: 4, noNoteActions: 900, signals: [] });

beforeEach(() => {
  sent = [];
  answers = {
    "/me": { username: "Owner" },
    "/maintenance": maintenance,
    "/banwave": { candidates: [player(7, "Maze"), player(8, "Robin")], rule: { minDays: 3, minActions: 20, windowDays: 30, maxPerWave: 200 }, noteSince: "2026-12-01", windowFrom: "2026-11-30" },
    "/banwave/log": { bans: [] },
    "/announcements": { announcements: [], limits: undefined },
    "/alliancereports": { reports: [{ alliance_id: 3, name: "Bees", description: "Hi", member_count: 12, reported_name: "Bees", reported_desc: "Hi", reports: 1, reasons: ["rude"], first_at: "2026-12-28T08:00:00Z", last_at: "2026-12-28T08:00:00Z" }] },
    "/alliances/3/log": { log: [] },
  };
  document.body.replaceChildren();
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token: "owner-token", userId: 9 }));
  vi.stubGlobal("scrollTo", () => undefined);
  vi.stubGlobal("scrollBy", () => undefined);
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const at = new URL(url, "http://localhost").pathname.replace(/^.*\/admin/, "");
      const method = init.method ?? "GET";
      if (method !== "GET" && at !== "/live/ticket") sent.push({ method, at, body: typeof init.body === "string" ? JSON.parse(init.body) : {} });
      return Object.hasOwn(answers, at) ? Response.json({ error: 0, ...(answers[at] as object) }) : Response.json({ error: "not in this test" }, { status: 500 });
    }),
  );
});
afterEach(() => {
  app?.live.stop();
  app?.open.stop();
  app = null;
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/desk");
});

const settle = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const open = async (hash: string): Promise<HTMLElement> => {
  history.replaceState(null, "", `/desk${hash}`);
  app = await boot();
  await settle();
  return document.querySelector("main")!;
};
const button = (words: RegExp): HTMLButtonElement => {
  const found = [...document.querySelectorAll<HTMLButtonElement>("main button")].find((one) => words.test(one.textContent!));
  if (!found) throw new Error(`No button ${words}: ${[...document.querySelectorAll("main button")].map((one) => one.textContent).join(", ")}`);
  return found;
};
const press = async (words: RegExp): Promise<void> => {
  button(words).click();
  await settle();
};
const question = (): string => document.querySelector("main .confirm")!.textContent!;

describe("finding things", () => {
  it("every page is in the menu once, and has an address that opens it", () => {
    expect(PAGES.map((page) => page.id).sort()).toEqual([...PAGE_IDS].sort());
    for (const { id } of PAGES) expect(readRoute(`#/more/${id}`)).toMatchObject({ place: "more", page: id });
    expect(GROUPS).toHaveLength(3);
    expect(readRoute("#/more/nothing")).toMatchObject({ place: "more", page: null });
  });

  it("plain words find the page or the setting", () => {
    const first = (words: string): string | undefined => findPages(words)[0]?.href;
    expect(first("snow")).toBe("#/more/events");
    expect(first("maintenance")).toBe("#/more/server?at=maintenance");
    expect(first("spam words")).toBe("#/more/words");
    expect(first("backup")).toBe("#/more/server");
    expect(first("pepe")).toBe("#/more/chat?at=pepe");
    expect(findPages("zzz")).toEqual([]);
    expect(findPages("s")).toEqual([]);
  });

  it("one player is on the list once, with every sign, the most signs first", () => {
    const flag = (userid: number, why: string) => ({ userid, check: "x", why });
    const result = { scripts: { even: [flag(1, "a")], noHousekeeping: [flag(2, "b")], agents: [], botChecks: [flag(3, "only counted")] }, hours: { long: [flag(2, "c")], tabOpen: [] }, empire: { climbs: [], newInTop: [] } } as unknown as SuspiciousResult;
    expect(suspects(result).map(({ userid, reasons }) => [userid, reasons.map((one) => one.why)])).toEqual([[2, ["b", "c"]], [1, ["a"]]]);
  });
});

describe("what touches players asks first", () => {
  it("a player in two lists has the picture check in both, and it is sent only after the question", async () => {
    const flag = (userid: number, why: string) => ({ userid, check: "x", why });
    const result = {
      day: "2026-12-28", coveredHours: 24, totals: { accounts: 2 }, notes: [], players: { 7: { userid: 7, username: "Maze", banned: false, level: 3, madeAt: null }, 8: { userid: 8, username: "Robin", banned: false, level: 3, madeAt: null } },
      scripts: { even: [flag(7, "every 12 seconds")], noHousekeeping: [], agents: [], botChecks: [] }, hours: { long: [], tabOpen: [] },
      shared: { groups: [{ label: "D1", kind: "device", device: null, userids: [7, 8], why: "One device" }], lockstep: [], help: [] }, empire: { climbs: [], newInTop: [], dayGains: [], weekGains: [] }, load: { loops: [], heaviest: [] },
    };
    answers["/suspicious"] = { scan: { id: 1, day: "2026-12-28", partial: false, kind: "daily", ranAt: "2026-12-29T00:10:00Z", result }, scans: [], pending: [], running: false, nextDailyAt: "" };
    await open("#/more/suspicious");
    expect([...document.querySelectorAll("main button")].filter((one) => /^Send a picture check/.test(one.textContent!))).toHaveLength(3);
    await press(/^Send a picture check/);
    expect(question()).toMatch(/Send Maze a picture check/);
    expect(sent).toEqual([]);
  });

  it("maintenance says what players will notice, and only the second press turns it on", async () => {
    await open("#/more/server");
    await press(/^Turn on/);
    expect(question()).toMatch(/nobody else can sign in/);
    expect(question()).toMatch(/signed out/);
    expect(sent).toEqual([]);
    await press(/^Go back/);
    expect(sent).toEqual([]);
    await press(/^Turn on/);
    await press(/^Yes, turn on/);
    expect(sent).toMatchObject([{ method: "POST", at: "/maintenance", body: { action: "on", minutes: 5 } }]);
  });

  it("a ban names the ticked players, and nobody is ticked to begin with", async () => {
    await open("#/more/bans");
    expect(button(/^Ban the ticked/).disabled).toBe(true);
    const box = document.querySelector<HTMLInputElement>('main input[aria-label="Ban Robin"]')!;
    box.click();
    await settle();
    await press(/^Ban 1 player/);
    expect(question()).toMatch(/Robin/);
    expect(question()).not.toMatch(/Maze/);
    expect(question()).toMatch(/cannot sign in/);
    expect(sent).toEqual([]);
    await press(/^Yes, ban/);
    expect(sent).toMatchObject([{ at: "/banwave", body: { userids: [8], count: 1 } }]);
  });

  it("ticking someone else after the question asks again", async () => {
    await open("#/more/bans");
    document.querySelector<HTMLInputElement>('main input[aria-label="Ban Robin"]')!.click();
    await settle();
    await press(/^Ban 1 player/);
    document.querySelector<HTMLInputElement>('main input[aria-label="Ban Maze"]')!.click();
    await settle();
    expect(document.querySelector("main .confirm")).toBeNull();
    expect(sent).toEqual([]);
  });

  it("an announcement is shown to players only after the question", async () => {
    const main = await open("#/more/announcements/new");
    const [title, body] = [main.querySelector<HTMLInputElement>("input")!, main.querySelector<HTMLTextAreaElement>("textarea")!];
    title.value = "Hello";
    title.dispatchEvent(new Event("input", { bubbles: true }));
    body.value = "All of you";
    body.dispatchEvent(new Event("input", { bubbles: true }));
    await press(/^Publish/);
    expect(question()).toMatch(/every player/);
    expect(sent).toEqual([]);
  });

  it("an alliance is disbanded only after the question says for how many players", async () => {
    const main = await open("#/case/alliance-3");
    const radio = [...main.querySelectorAll("label")].find((one) => /Disband/.test(one.textContent!))!.querySelector("input")!;
    radio.click();
    await settle();
    await press(/^Disband|^Next|^Go on/);
    expect(question()).toMatch(/12 members/);
    expect(sent).toEqual([]);
    await press(/^Yes, disband/);
    expect(sent).toMatchObject([{ method: "POST", at: "/alliances/3/disband" }]);
  });
});
