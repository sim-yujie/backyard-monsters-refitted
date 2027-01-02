// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_STORAGE_KEY } from "@/config";
import type { PlayerModeration, SuspiciousResult } from "../../admin/api";
import { boot, type DeskApp } from "../app";
import { playerChoices } from "../player";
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
    expect(first("wasteland")).toBe("#/more/wasteland");
    expect(first("dominion")).toBe("#/more/dominion");
    expect(first("season")).toBe("#/more/dominion");
    expect(first("connect discord")).toBe("#/more/helpers?at=discordLink");
    expect(findPages("zzz")).toEqual([]);
    expect(findPages("s")).toEqual([]);
  });

  it("one player is on the list once, with every sign, the most signs first", () => {
    const flag = (userid: number, why: string) => ({ userid, check: "x", why });
    const result = { scripts: { even: [flag(1, "a")], noHousekeeping: [flag(2, "b")], agents: [], botChecks: [flag(3, "only counted")] }, hours: { long: [flag(2, "c")], tabOpen: [] }, empire: { climbs: [], newInTop: [] } } as unknown as SuspiciousResult;
    expect(suspects(result).map(({ userid, reasons }) => [userid, reasons.map((one) => one.why)])).toEqual([[2, ["b", "c"]], [1, ["a"]]]);
  });
});

describe("old chat lines and errors by day", () => {
  it("a line leads to its whole room at that time, a country's room too, but a private message does not", async () => {
    const line = (id: number, channel: string) => ({ id, userid: 7, username: "Maze", channel, message: `line ${id}`, shown: `line ${id}`, flagged: null, at: "2026-12-10T09:00:00.000Z" });
    answers["/chatlog"] = { lines: [line(3, "chat:country:SG"), line(2, "mail:12")], nextBefore: null };
    await open("#/more/lines?q=line");
    const links = [...document.querySelectorAll<HTMLAnchorElement>("main .said a")].filter((one) => one.textContent === "The room at that time");
    expect(links).toHaveLength(1);
    const to = new URLSearchParams(links[0]!.getAttribute("href")!.split("?")[1]);
    expect(to.get("room")).toBe("chat:country:SG");
    expect(Number(to.get("until"))).toBe(Date.parse("2026-12-10T09:03:00Z"));
    app?.live.stop();
    app?.open.stop();
    document.body.replaceChildren();
    await open(links[0]!.getAttribute("href")!);
    expect(document.querySelector<HTMLSelectElement>("main select")!.value).toBe("chat:country:SG");
    expect(document.querySelector("main .said")!.textContent).not.toContain("The room at that time");
    const asked = new URL(vi.mocked(fetch).mock.calls.map(([url]) => String(url)).filter((url) => url.includes("/chatlog")).pop()!, "http://localhost").searchParams;
    expect(asked.get("channel")).toBe("chat:country:SG");
    expect(asked.get("q")).toBeNull();
  });

  it("the errors of each day are read only when they are opened", async () => {
    const read = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes("/stats/overview")).length;
    answers["/errors"] = { groups: [], buckets: null };
    answers["/stats/overview"] = { days: [{ day: "2026-12-27", browserErrors: 40, serverErrors: 2 }, { day: "2026-12-28", browserErrors: 1200, serverErrors: null }] };
    await open("#/more/errors");
    expect(read()).toBe(0);
    const fold = [...document.querySelectorAll<HTMLDetailsElement>("main details.fold")].find((one) => one.textContent!.includes("Errors each day"))!;
    fold.open = true;
    await settle();
    expect(read()).toBe(1);
    expect([...fold.querySelectorAll(".chart-summary")].map((one) => one.textContent)).toEqual(["1,240 in 30 days", "2 in 30 days"]);
  });
});

describe("changing a ban", () => {
  const record = { username: "Maze", banned: true, banUntil: "2027-01-05T07:55:00Z", banReason: "Automated play", muteUntil: null } as PlayerModeration;
  const ban = (one: PlayerModeration) => playerChoices(one).find((choice) => choice.id === "ban")!;

  it("says how long the ban is now, and offers the same reason again", () => {
    expect(ban(record).label).toBe("Change the ban");
    expect(ban(record).start).toBe("Automated play");
    expect(ban(record).question("30 days")).toMatch(/^Ban Maze for 30 days from now\? The ban they have ends .*5 Jan/);
    expect(ban({ ...record, banUntil: null }).question("1 day")).toBe("Ban Maze for 1 day from now? They are banned for good now.");
    expect(ban(record).question("For good")).toMatch(/^Ban Maze for good\? The ban they have ends/);
  });

  it("a ban without an end reads as for good in Everything done", async () => {
    const row = (id: string, action: string) => ({ key: id, kind: "players", id, action, text: "Automated play", more: null, amount: null, until: null, reportId: null, userid: 7, username: "Maze", by: 9, byName: "Owner", at: "2026-12-28T08:00:00Z" });
    answers["/done"] = { rows: [row("2", "ban"), row("1", "warn")], next: null };
    const main = await open("#/more/done");
    expect(main.textContent).toContain("Banned: Maze, for good");
    expect(main.textContent!.match(/for good/g)).toHaveLength(1);
  });

  it("a player who is not banned gets a plain ban with an empty reason", () => {
    const plain = ban({ ...record, banned: false, banUntil: null, banReason: null });
    expect([plain.label, plain.start, plain.question("7 days")]).toEqual(["Ban", undefined, "Ban Maze for 7 days?"]);
  });
});

describe("switches of their own", () => {
  const link = { on: false, updatedAt: null, notSetUp: null, redirectUrl: "https://play.example/discord", linked: 12, paid: 1, shiny: 100, each: 100, problem: null, code: { channel: null, link: null, address: "https://api.example/api/discord/interactions" } };
  const helper = (key: string): HTMLElement => document.querySelector<HTMLElement>(`main [data-at="${key}"]`)!;

  it("the everyday Frozen Wasteland is a line on Events, and is turned on only after the question", async () => {
    answers["/everydaywasteland"] = { on: false, updatedAt: null, updatedBy: null };
    answers["/events/schedule"] = { running: [], upcoming: [], ended: [], notScheduled: [], catalogue: [], now: 1798000000, source: "database", weekend: { on: false, rules: {}, boosts: [] } };
    await open("#/more/events");
    expect(document.querySelector('main a[href="#/more/wasteland"]')!.textContent).toMatch(/Everyday Frozen Wasteland.*Off/);
    app?.live.stop();
    app?.open.stop();
    document.body.replaceChildren();
    await open("#/more/wasteland");
    await press(/^Turn on/);
    expect(question()).toMatch(/on for everybody/);
    expect(sent).toEqual([]);
    await press(/^Yes, turn on/);
    expect(sent).toMatchObject([{ method: "POST", at: "/everydaywasteland", body: { on: true } }]);
  });

  it("Connect Discord stands under the Discord bot, with its figures, and asks before it is turned on", async () => {
    answers["/discordlink"] = { link };
    await open("#/more/helpers?at=discordLink");
    const order = [...document.querySelectorAll<HTMLElement>("main .helper")].map((one) => one.dataset["at"]);
    expect(order.indexOf("discordLink")).toBe(order.indexOf("discordBot") + 1);
    expect(helper("discordLink").textContent).toMatch(/12 players/);
    expect(helper("discordLink").textContent).toMatch(/100, to 1 player/);
    expect(helper("discordLink").textContent).toContain("https://play.example/discord");
    helper("discordLink").querySelector<HTMLButtonElement>("button")!.click();
    await settle();
    expect(question()).toMatch(/100 Shiny, once/);
    expect(sent).toEqual([]);
    await press(/^Yes, turn on/);
    expect(sent).toMatchObject([{ at: "/discordlink", body: { on: true } }]);
  });

  it("puts up the post for codes in the channel the owner pasted, and asks first", async () => {
    answers["/discordlink"] = { link };
    answers["/discordlink/post"] = { link };
    await open("#/more/helpers?at=discordLink");
    expect(helper("discordLink").textContent).toContain("Not set up, so players see no code");
    const ask = (): void => [...helper("discordLink").querySelectorAll("button")].find((one) => one.textContent!.startsWith("Put up the post"))!.click();
    ask();
    await settle();
    expect(helper("discordLink").textContent).toContain("Paste the channel ID first.");
    // The page reads again when the owner comes back from Discord with the ID.
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    await settle();
    const field = helper("discordLink").querySelector<HTMLInputElement>("input")!;
    field.value = " 900000000000000777 ";
    field.dispatchEvent(new Event("input"));
    ask();
    await settle();
    expect(sent).toEqual([]);
    await press(/^Yes, put it up/);
    expect(sent).toMatchObject([{ at: "/discordlink/post", body: { channel: "900000000000000777" } }]);
  });

  it("Connect Discord says what is not set up, and the last problem", async () => {
    answers["/discordlink"] = { link: { ...link, on: true, notSetUp: "DISCORD_LINK_GUILD_ID is empty", problem: { at: "2026-12-28T08:00:00Z", words: "The bot is not in the server" } } };
    await open("#/more/helpers");
    expect(helper("discordLink").textContent).toMatch(/Not set up/);
    expect(helper("discordLink").textContent).toContain("DISCORD_LINK_GUILD_ID is empty");
    expect(helper("discordLink").textContent).toContain("The bot is not in the server");
  });
});

describe("Monster Dominion", () => {
  const START = Date.UTC(2030, 0, 1, 12) / 1000;
  const DAY = 86_400;
  const season = {
    now: START - 20 * DAY, enabled: false, startsAt: START, endsAt: START + 14 * DAY, resultsUntil: START + 21 * DAY, opensAt: START - 7 * DAY, registration: "auto", registrationOpen: false, phase: "before",
    pinned: false, drawn: false, registered: 3, worlds: 0, bots: 0, problems: [], updatedAt: null, log: [{ at: "2026-12-28T08:00:00Z", by: 9, summary: "Event switched off" }],
  };
  const type = async (at: number, value: string): Promise<void> => {
    const input = document.querySelectorAll<HTMLInputElement>("main .form input")[at]!;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
  };

  it("shows the season, and turns it on only after the question", async () => {
    answers["/dominion"] = season;
    const main = await open("#/more/dominion");
    expect(main.textContent).toMatch(/Off. Players see nothing of it/);
    expect(main.textContent).toContain("Tue 1 Jan 2030, 12:00 UTC".replace("Tue ", "Tue, "));
    expect(main.textContent).toContain("Event switched off");
    await press(/^Turn on/);
    expect(question()).toMatch(/for everybody/);
    expect(sent).toEqual([]);
    await press(/^Yes, turn on/);
    expect(sent).toMatchObject([{ at: "/dominion", body: { action: "switch", on: true } }]);
  });

  it("a new start is read as UTC, says who moves along, and asks again when the date is changed", async () => {
    answers["/dominion"] = season;
    await open("#/more/dominion");
    await press(/^Change the start/);
    expect(document.querySelector("main .form .need")!.textContent).toBe("Pick a date and a time.");
    await type(0, "2030-02-01");
    await press(/^Change the start/);
    expect(question()).toMatch(/1 Feb 2030, 12:00 UTC/);
    expect(question()).toMatch(/3 registered players and their yard plans move along/);
    await type(1, "08:30");
    expect(document.querySelector("main .confirm")).toBeNull();
    await press(/^Change the start/);
    await press(/^Yes, save it/);
    expect(sent).toMatchObject([{ at: "/dominion", body: { action: "schedule", startsAt: Date.UTC(2030, 1, 1, 8, 30) / 1000 } }]);
    expect(sent[0]!.body).not.toHaveProperty("newSeason");
  });

  it("players of the last season are left behind only after a second question of its own", async () => {
    answers["/dominion"] = { ...season, drawn: true, phase: "results", now: START + 15 * DAY };
    await open("#/more/dominion");
    await type(0, "2030-02-01");
    const real = fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
      const answer = await real(url, init);
      const body = init.method === "POST" && url.includes("/dominion") ? (JSON.parse(init.body as string) as { newSeason?: boolean }) : null;
      return body && !body.newSeason ? Response.json({ error: "The 3 registered players must register again.", reason: "confirmNew" }, { status: 409 }) : answer;
    }));
    await press(/^Change the start/);
    await press(/^Yes, save it/);
    expect(document.querySelector("main")!.textContent).toContain("must register again");
    expect(sent).toHaveLength(1);
    await press(/^Start a new season without them/);
    expect(question()).toMatch(/without the 3 players/);
    expect(sent).toHaveLength(1);
    await press(/^Yes, start a new season/);
    expect(sent.at(-1)).toMatchObject({ body: { action: "schedule", newSeason: true } });
  });

  it("a pinned test server only shows it, and a failing world has its exact text folded away", async () => {
    answers["/dominion"] = { ...season, enabled: true, pinned: true, drawn: true, phase: "battle", now: START + DAY, worlds: 4, bots: 7, problems: [{ world: 2, since: START, message: "bad seat" }] };
    const main = await open("#/more/dominion");
    expect(main.textContent).toContain("DOMINION_START_UTC");
    expect(main.textContent).toContain("World 2 has a problem");
    expect(main.querySelector(".problems details")!.textContent).toContain("bad seat");
    expect([...main.querySelectorAll("button")].filter((one) => one.closest("[hidden]") === null)).toEqual([]);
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

describe("the month's money in Automatic helpers", () => {
  const spent = { bot: 2, all: 16.5, limit: 20, others: 15, othersLimit: 15 };
  const live = { state: "connected", reason: null, problems: [], lastEventAt: null, lastReadAt: null, listing: false, halt: null };
  const read = async (reached: "share" | "limit"): Promise<string> => {
    answers["/discordbot"] = { bot: { on: true, notSetUp: null, live, waiting: { suggestions: 3, tickets: 0 }, spent: { ...spent, usedUp: reached } } };
    answers["/serviceaccount"] = {
      state: { mode: "on", modeChangedAt: null, setup: { claudeKey: true, serviceKey: true }, spend: { month: "2026-12", usedUsd: 16.5, limitUsd: 20, othersUsd: 15, othersLimitUsd: 15, reached }, lastCheckAt: null, lastCheckResult: "", waiting: 1, keyLastUsedAt: null, replies: [] },
      waiting: [], suggested: [], log: { entries: [], nextBefore: null },
    };
    return (await open("#/more/helpers")).textContent!;
  };

  it("the $15 is used up: says that tickets are still read, on both", async () => {
    const page = await read("share");
    expect(page).toContain("Reads only tickets until next month");
    expect(page.match(/This month's \$15 for reports and suggestions is used up/g)).toHaveLength(2);
    expect(page.match(/tickets are still read/gi)).toHaveLength(2);
    expect(page).toContain("$15.00 of $15 this month, used up");
    expect(page).toContain("$1.50, and $5 a month is kept for them");
  });

  it("the $20 is used up: nothing is read", async () => {
    const page = await read("limit");
    expect(page.match(/This month's \$20 for Claude is used up/g)).toHaveLength(2);
    expect(page).not.toMatch(/still read\b/);
  });
});
