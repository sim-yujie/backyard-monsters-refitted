// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_STORAGE_KEY } from "@/config";
import type { SuspiciousResult } from "./api";
import type { ResultWithChecks } from "./botCheckApi";
import { SuspiciousSection } from "./suspicious";
import { checkTimesWhy, seconds } from "./suspiciousChecks";

/**
 * The stronger bot checks on the Suspicious play tab (owner, 12 Dec 2026):
 * the two on/off switches (decision 11), each player's picture checks with
 * solve times and wrong answers (decision 10), script-flag blocks
 * (decision 7), and devices and networks per account (decision 3).
 */

interface Call {
  method: string;
  path: string;
  body: unknown;
}
let calls: Call[] = [];
let answers: Record<string, [number, unknown]> = {};

const player = (userid: number, username: string) => ({ userid, username, banned: false, level: 30, madeAt: "2026-01-01T00:00:00.000Z" });

const result: ResultWithChecks = {
  version: 1,
  day: "2026-12-11",
  partial: false,
  coveredHours: 24,
  totals: { accounts: 400, requests: 900_000, actions: 80_000, signedOutRequests: 0, signedOutUnauth: 0 },
  players: { "101": player(101, "tester_a"), "102": player(102, "tester_b"), "103": player(103, "tester_c") },
  scripts: { even: [], noHousekeeping: [], agents: [], botChecks: [] },
  hours: { long: [], tabOpen: [] },
  shared: { groups: [], lockstep: [], help: [] },
  empire: { dayBase: null, weekBase: null, now: "snapshot", dayGains: [], weekGains: [], climbs: [], newInTop: [] },
  load: { loops: [], heaviest: [] },
  notes: [],
  checks: {
    times: [
      { userid: 101, raised: 3, solved: 2, wrong: 1, solveSecs: [4, 95], medianSecs: 4, fastestSecs: 4, rules: { longday: 2, regular: 1 } },
    ],
    blocks: [{ userid: 102, check: "scriptFlag", why: "2 sign-ins refused (03:10-03:12 UTC); browser: HeadlessChrome/131" }],
    failed: [
      {
        userid: 102,
        check: "failedCheck",
        why: "Failed check once (3 wrong answers in a row, then a 10-minute wait): 14:05 UTC",
      },
    ],
    robotCursor: [
      {
        userid: 103,
        check: "robotCursor",
        why: "robot-like cursor in bot check: the pointer jumped onto 4 of 5 presses with no movement on the way. Score 85 (2 answers like this that day).",
        score: 85,
        replays: [77, 76],
      },
    ],
  },
  turnstile: {
    totals: { players: 3, pass: 9, fail: 2, error: 0, missing: 1, notConfigured: 0 },
    perAccount: {
      "101": { pass: 5, fail: 0, error: 0, missing: 0, notConfigured: 0, lastFailAt: null, lastCodes: "" },
      "102": { pass: 1, fail: 2, error: 0, missing: 1, notConfigured: 0, lastFailAt: 1_797_000_000, lastCodes: "invalid-input-response" },
    },
    trouble: [{ userid: 102, check: "turnstile", why: "1 passed, 2 failed (last 14:40 UTC), 1 missing token; codes: invalid-input-response" }],
  },
  devices: {
    perAccount: {
      "101": { networks: 1, devices: 1, signIns: 3, kinds: ["pc"] },
      "103": { networks: 3, devices: 4, signIns: 9, kinds: ["pc", "phone"] },
    },
    most: [{ userid: 103, check: "devices", why: "3 networks, 4 devices (PC, phone), 9 sign-ins" }],
  },
};

const panel = (over = {}) => ({
  error: 0,
  switches: { scriptFlagBlock: true, longDayChecks: true, turnstile: true },
  updatedAt: null,
  updatedBy: null,
  liveServer: true,
  ...over,
});

beforeEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token: "owner-token", userId: 9 }));
  calls = [];
  answers = {
    "GET /admin/suspicious": [
      200,
      {
        error: 0,
        scan: { id: 7, day: result.day, partial: false, kind: "daily", ranAt: "2026-12-12T00:02:00.000Z", byUser: null, tookMs: 500, result },
        scans: [],
        pending: [],
        running: false,
        nextDailyAt: "2026-12-13T00:02:00.000Z",
      },
    ],
    "GET /admin/botchecks": [200, panel()],
    "POST /admin/botchecks": [200, panel({ switches: { scriptFlagBlock: true, longDayChecks: false }, updatedAt: "2026-12-12T05:00:00.000Z" })],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const parsed = new URL(url, "http://localhost");
      const method = init.method ?? "GET";
      calls.push({ method, path: parsed.pathname, body: init.body ? JSON.parse(String(init.body)) : null });
      const key = Object.keys(answers).find((k) => {
        const [m, end] = k.split(" ");
        return m === method && parsed.pathname.endsWith(end!);
      });
      if (key === undefined) return new Response("Not Found", { status: 404 });
      const [status, body] = answers[key]!;
      return Response.json(body, { status });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const mount = async () => {
  const said: string[] = [];
  const section = new SuspiciousSection({ say: (m) => said.push(m), openPlayer: () => {} });
  document.body.append(section.element);
  await section.refresh();
  await flush();
  return { section, said };
};

describe("the words", () => {
  it("times in seconds, minutes or hours", () => {
    expect(seconds(4)).toBe("4 s");
    expect(seconds(95)).toBe("1 min 35 s");
    expect(seconds(120)).toBe("2 min");
    expect(seconds(3_900)).toBe("1 h 5 min");
  });

  it("one player's checks in a line", () => {
    expect(checkTimesWhy(result.checks!.times[0]!)).toBe(
      "3 checks (long day x2, even timing); solved in 4 s, 1 min 35 s; middle 4 s, fastest 4 s; 1 wrong answer; 1 not solved yet",
    );
    expect(checkTimesWhy({ userid: 1, raised: 1, solved: 0, wrong: 0, solveSecs: [], medianSecs: null, fastestSecs: null, rules: { admin: 1 } })).toBe(
      "1 check (sent from the dashboard); none solved yet; 0 wrong answers",
    );
  });
});

describe("the Suspicious play tab's bot check parts", () => {
  it("shows the three switches, and says when this server is not the live game or has no Turnstile key", async () => {
    answers["GET /admin/botchecks"] = [200, panel({ liveServer: false, turnstileConfigured: false })];
    await mount();
    const switches = [...document.querySelectorAll(".botcheck-switch")];
    expect(switches.map((el) => el.querySelector("strong")!.textContent)).toEqual([
      "Script-flag block",
      "Long-day checks",
      "Turnstile check (record only)",
    ]);
    expect(switches[2]!.textContent).toContain("never blocks anyone");
    expect(switches[2]!.textContent).toContain("Not configured");
    for (const row of switches) {
      expect(row.querySelector('[data-value="on"]')!.getAttribute("aria-pressed")).toBe("true");
      expect(row.querySelector('[data-value="off"]')!.getAttribute("aria-pressed")).toBe("false");
    }
    expect(switches[0]!.textContent).toContain("not the live game");
  });

  it("a press turns one switch off, and says so", async () => {
    const { said } = await mount();
    document.querySelector<HTMLButtonElement>('[data-switch="longDayChecks"] [data-value="off"]')!.click();
    await flush();
    await flush();
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.path).toMatch(/\/admin\/botchecks$/);
    expect(post.body).toEqual({ longDayChecks: false });
    expect(said).toContain("Long-day checks turned off.");
    expect(document.querySelector('[data-switch="longDayChecks"] [data-value="off"]')!.getAttribute("aria-pressed")).toBe("true");
    // Pressing what is already on sends nothing.
    document.querySelector<HTMLButtonElement>('[data-switch="scriptFlagBlock"] [data-value="on"]')!.click();
    await flush();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("lists each player's solve times, the blocks, and the most devices and networks", async () => {
    await mount();
    const times = document.querySelector('[data-list="checks.times"]')!;
    expect(times.textContent).toContain("Picture checks: solve times");
    expect(times.textContent).toContain("tester_a");
    expect(times.textContent).toContain("solved in 4 s, 1 min 35 s");
    const blocks = document.querySelector('[data-list="checks.blocks"]')!;
    expect(blocks.textContent).toContain("tester_b");
    expect(blocks.textContent).toContain("HeadlessChrome/131");
    expect(blocks.querySelector(".chip-warn")).not.toBeNull();
    const most = document.querySelector('[data-list="devices.most"]')!;
    expect(most.textContent).toContain("tester_c");
    expect(most.textContent).toContain("3 networks, 4 devices (PC, phone), 9 sign-ins");
    // Report only: the solve times and devices lists are not amber.
    expect(times.querySelector(".sus-list-title .chip-warn")).toBeNull();
    expect(most.querySelector(".sus-list-title .chip-warn")).toBeNull();
  });

  it("lists failed checks with their time, and the Turnstile fails with the day's totals", async () => {
    await mount();
    const failed = document.querySelector('[data-list="checks.failed"]')!;
    expect(failed.textContent).toContain("Failed picture checks");
    expect(failed.textContent).toContain("tester_b");
    expect(failed.textContent).toContain("Failed check once (3 wrong answers in a row, then a 10-minute wait): 14:05 UTC");
    const ts = document.querySelector('[data-list="turnstile.trouble"]')!;
    expect(ts.textContent).toContain("Record only: nobody is blocked. This day 3 players: 9 passed, 2 failed, 1 missing token, 0 error.");
    expect(ts.textContent).toContain("2 failed (last 14:40 UTC)");
    const chip = (userid: number) => document.querySelector(`[data-player="${userid}"] .sus-turnstile`);
    expect(chip(102)!.textContent).toBe("Turnstile 1 ok · 2 fail · 1 missing");
    expect(chip(102)!.classList.contains("chip-warn")).toBe(true);
    expect(chip(102)!.getAttribute("title")).toContain("Codes: invalid-input-response.");
    expect(chip(101)!.textContent).toBe("Turnstile 5 ok");
    expect(chip(103)).toBeNull();
  });

  it("lists robot-like cursors in picture checks with their replays (beta 12)", async () => {
    await mount();
    const list = document.querySelector('[data-list="checks.robotCursor"]')!;
    expect(list.textContent).toContain("Robot-like cursor in picture checks");
    expect(list.textContent).toContain("robot-like cursor in bot check: the pointer jumped onto 4 of 5 presses");
    const buttons = [...list.querySelectorAll<HTMLButtonElement>('[data-action="replay"]')];
    expect(buttons.map((b) => [b.textContent, b.dataset["replay"]])).toEqual([
      ["Replay worst", "77"],
      ["Replay 2", "76"],
    ]);
  });

  it("shows each named account's networks and devices beside its name", async () => {
    await mount();
    const chip = (userid: number) => document.querySelector(`[data-player="${userid}"] .sus-devices`);
    expect(chip(103)!.textContent).toBe("3 networks · 4 devices");
    expect(chip(103)!.getAttribute("title")).toContain("A browser counts once per network");
    expect(chip(101)!.textContent).toBe("1 network · 1 device");
    expect(chip(102)).toBeNull();
  });

  it("an older scan without these parts still shows, with empty lists", async () => {
    const old: SuspiciousResult = { ...result };
    delete (old as ResultWithChecks).checks;
    delete (old as ResultWithChecks).devices;
    delete (old as ResultWithChecks).turnstile;
    (answers["GET /admin/suspicious"]![1] as { scan: { result: SuspiciousResult } }).scan.result = old;
    await mount();
    expect(document.querySelector('[data-list="checks.times"]')!.textContent).toContain("Nobody.");
    expect(document.querySelector(".sus-devices")).toBeNull();
    expect(document.querySelector('[data-list="checks.failed"]')!.textContent).toContain("Nobody.");
    expect(document.querySelector('[data-list="checks.robotCursor"]')!.textContent).toContain("Nobody.");
    expect(document.querySelector(".sus-turnstile")).toBeNull();
  });
});
