// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_STORAGE_KEY } from "@/config";
import type { SuspiciousAnswer, SuspiciousResult } from "./api";
import { SuspiciousSection } from "./suspicious";

/**
 * The Suspicious play tab: the newest scan's five parts, each row named by
 * player (username and number) with why in numbers, networks and devices as
 * short labels, and Send bot check needing two presses. Nothing else is ever
 * sent.
 */

interface Call {
  method: string;
  path: string;
  body: unknown;
}

let calls: Call[] = [];
let answers: Record<string, [number, unknown]> = {};

const player = (userid: number, username: string, over = {}) => ({ userid, username, banned: false, level: 22, madeAt: "2026-01-01T00:00:00.000Z", ...over });

const result = (over: Partial<SuspiciousResult> = {}): SuspiciousResult => ({
  version: 1,
  day: "2026-11-30",
  partial: false,
  coveredHours: 24,
  totals: { accounts: 512, requests: 1_068_178, actions: 90_000, signedOutRequests: 120_000, signedOutUnauth: 107_132 },
  players: {
    "3159": player(3159, "ZxCristian", { madeAt: "2026-11-29T02:09:00.000Z" }),
    "2404": player(2404, "Pisay2020"),
    "945": player(945, "lwercaseguy"),
    "1239": player(1239, "Shiro"),
    "77": player(77, "ward14"),
  },
  scripts: {
    even: [{ userid: 3159, check: "even", why: "36 actions in a row 10.0 s apart (widest gap 4.7% off that), 11:18-11:24 UTC, last on /bm/yard/bank" }],
    noHousekeeping: [],
    agents: [],
    botChecks: [{ userid: 2404, check: "botcheck", why: "13 in-game checks raised (one action 200 times an hour x13), 13 solved, 2 wrong answers" }],
  },
  hours: { long: [{ userid: 2404, check: "long", why: "real actions in 19 hours; longest break 5 h" }], tabOpen: [] },
  shared: {
    groups: [{ label: "Device D1", kind: "device", device: "pc", userids: [945, 1239], why: "2 accounts signed in on one PC (same network and browser), 40 sign-ins" }],
    lockstep: [],
    help: [],
  },
  empire: { dayBase: null, weekBase: null, now: "snapshot", dayGains: [], weekGains: [], climbs: [], newInTop: [] },
  load: {
    loops: [{ label: "Device D2", device: "pc", kind: "loop", why: "100,611 requests signed out", signedInAs: [77] }],
    heaviest: [{ userid: 2404, check: "heavy", why: "28,000 requests", flagged: false }],
  },
  notes: ["No snapshot from the day before yet: daily gains start the day after the first snapshot."],
  ...over,
});

const answer = (over: Partial<SuspiciousAnswer> = {}): SuspiciousAnswer => ({
  scan: { id: 4, day: "2026-11-30", partial: false, kind: "daily", ranAt: "2026-12-01T00:02:10.000Z", byUser: null, tookMs: 800, result: result() },
  scans: [{ id: 4, day: "2026-11-30", partial: false, kind: "daily", ranAt: "2026-12-01T00:02:10.000Z", byUser: null, tookMs: 800 }],
  pending: [],
  running: false,
  nextDailyAt: "2026-12-02T00:02:00.000Z",
  ...over,
});

beforeEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token: "owner-token", userId: 9 }));
  calls = [];
  answers = {
    "GET /admin/suspicious": [200, { error: 0, ...answer() }],
    "POST /admin/suspicious/botcheck/3159": [200, { error: 0, sent: true, username: "ZxCristian" }],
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

const mount = async () => {
  const said: string[] = [];
  const opened: number[] = [];
  const section = new SuspiciousSection({ say: (m) => said.push(m), openPlayer: (id) => opened.push(id) });
  document.body.append(section.element);
  await section.refresh();
  return { section, said, opened };
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the Suspicious play tab", () => {
  it("shows the five parts with names, numbers and why, and labels instead of addresses", async () => {
    await mount();
    const parts = [...document.querySelectorAll(".sus-part h2")].map((el) => el.textContent);
    expect(parts).toEqual(["1. Scripts and autoclickers", "2. Long hours", "3. Shared and extra accounts", "4. Empire growth", "5. Server load"]);
    const clicker = document.querySelector('.sus-row[data-player="3159"]')!;
    expect(clicker.textContent).toContain("ZxCristian");
    expect(clicker.textContent).toContain("#3159");
    expect(clicker.textContent).toContain("New");
    expect(clicker.textContent).toContain("10.0 s apart");
    const group = document.querySelector('.sus-group[data-kind="device"]')!;
    expect(group.textContent).toContain("Device D1");
    expect(group.textContent).toContain("PC");
    expect(group.textContent).toContain("lwercaseguy");
    expect(group.textContent).toContain("Shiro");
    const loop = document.querySelector('.sus-group[data-kind="loop"]')!;
    expect(loop.textContent).toContain("Looping tab");
    expect(loop.textContent).toContain("ward14");
    expect(document.querySelector(".sus-when")!.textContent).toContain("Full day 2026-11-30");
    expect(document.body.textContent).toContain("No earlier snapshot yet");
    expect(document.body.textContent).not.toMatch(/\d+\.\d+\.\d+\.\d+/);
  });

  it("sends a bot check only on the second press, with the row's why, then shows it waiting", async () => {
    const { said } = await mount();
    const button = document.querySelector<HTMLButtonElement>('.sus-row[data-player="3159"] [data-action="bot-check"]')!;
    button.click();
    await flush();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
    expect(button.textContent).toBe("Press again to send");
    expect(button.classList.contains("danger") && !button.classList.contains("quiet")).toBe(true);
    button.click();
    await flush();
    await flush();
    const posts = calls.filter((c) => c.method === "POST");
    expect(posts.map((c) => c.path.replace(/^\/api\/[^/]+/, ""))).toEqual(["/admin/suspicious/botcheck/3159"]);
    expect((posts[0]!.body as { why: string }).why).toContain("Even timing: 36 actions");
    expect(said).toContain("Bot check sent to ZxCristian.");
    expect(document.querySelector('.sus-row[data-player="3159"] .sus-pending')).not.toBeNull();
  });

  it("shows a waiting check instead of the button", async () => {
    answers["GET /admin/suspicious"] = [200, { error: 0, ...answer({ pending: [2404] }) }];
    await mount();
    for (const row of document.querySelectorAll('[data-player="2404"]')) {
      expect(row.querySelector(".sus-pending")).not.toBeNull();
      expect(row.querySelector('[data-action="bot-check"]')).toBeNull();
    }
  });

  it("Scan now posts once and shows the new scan", async () => {
    answers["POST /admin/suspicious/scan"] = [
      200,
      { error: 0, ...answer({ scan: { ...answer().scan!, id: 5, partial: true, kind: "manual", result: result({ partial: true, coveredHours: 9 }) } }) },
    ];
    const { said } = await mount();
    document.querySelector<HTMLButtonElement>('[data-action="scan-now"]')!.click();
    await flush();
    await flush();
    expect(calls.filter((c) => c.method === "POST").map((c) => c.path.replace(/^\/api\/[^/]+/, ""))).toEqual(["/admin/suspicious/scan"]);
    expect(document.querySelector(".sus-when")!.textContent).toContain("Today so far (9 of 24 hours UTC)");
    expect(said).toContain("Scanned today so far.");
  });

  it("says when there is no scan yet", async () => {
    answers["GET /admin/suspicious"] = [200, { error: 0, ...answer({ scan: null, scans: [] }) }];
    await mount();
    expect(document.body.textContent).toContain("No scan has run yet");
  });
});
