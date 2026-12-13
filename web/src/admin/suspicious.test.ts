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
    expect(document.querySelector(".sus-when")!.textContent).toContain("Full day 30 Nov");
    expect(document.body.textContent).toContain("No earlier snapshot yet");
    expect(document.body.textContent).not.toMatch(/\d+\.\d+\.\d+\.\d+/);
  });

  it("shows the mouse list (record only, never amber) when the scan has one", async () => {
    answers["GET /admin/suspicious"] = [
      200,
      {
        error: 0,
        ...answer({
          scan: {
            ...answer().scan!,
            result: result({ mouse: [{ userid: 945, check: "mouse", why: "412 PC clicks, 97% with no mouse movement just before" }] }),
          },
        }),
      },
    ];
    await mount();
    expect(document.body.textContent).toContain("Mouse not moved before clicks");
    const row = document.querySelector('.sus-row[data-player="945"]')!;
    expect(row.textContent).toContain("97% with no mouse movement");
  });

  it("shows the drops on buildings the server refused (patch 11.4) when the scan has any", async () => {
    answers["GET /admin/suspicious"] = [
      200,
      {
        error: 0,
        ...answer({
          scan: {
            ...answer().scan!,
            result: result({ drops: [{ userid: 945, check: "refusedDrops", why: "3 drops on buildings refused in 1 attack" }] }),
          },
        }),
      },
    ];
    await mount();
    expect(document.body.textContent).toContain("Drops on buildings refused");
    const row = document.querySelector('.sus-row[data-player="945"]')!;
    expect(row.textContent).toContain("3 drops on buildings refused in 1 attack");
  });

  it("sends a bot check only on the second press, with the row's why, then shows it waiting", async () => {
    const { said } = await mount();
    const button = document.querySelector<HTMLButtonElement>('.sus-row[data-player="3159"] [data-action="bot-check"]')!;
    button.click();
    await flush();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
    expect(button.textContent).toBe("Press again to send");
    expect(button.classList.contains("primary") && button.classList.contains("is-armed")).toBe(true);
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
    expect(document.querySelector(".sus-when")!.textContent).toContain("Today so far (9 of 24 h)");
    expect(said).toContain("Scanned today so far.");
  });

  it("opens a player from their name; the button only on warning rows of players not banned", async () => {
    answers["GET /admin/suspicious"] = [
      200,
      {
        error: 0,
        ...answer({
          scan: {
            ...answer().scan!,
            result: result({
              players: { ...result().players, "945": player(945, "lwercaseguy", { banned: true }) },
            }),
          },
        }),
      },
    ];
    const { opened } = await mount();
    expect(document.body.textContent).not.toContain("Find a player");
    document.querySelector<HTMLButtonElement>('.sus-row[data-player="3159"] [data-action="open-player"]')!.click();
    expect(opened).toEqual([3159]);
    // In-game checks and the heaviest list are for reading: no button there.
    expect(document.querySelector('[data-list="scripts.botChecks"] [data-action="bot-check"]')).toBeNull();
    expect(document.querySelector('[data-list="load.heaviest"] [data-action="bot-check"]')).toBeNull();
    expect(document.querySelector('[data-list="hours.long"] [data-action="bot-check"]')).not.toBeNull();
    // A banned player gets none.
    expect(document.querySelector('.sus-member[data-player="945"] [data-action="bot-check"]')).toBeNull();
    expect(document.querySelector('.sus-member[data-player="1239"] [data-action="bot-check"]')).not.toBeNull();
  });

  it("lists players found by more than one check, and counts the amber rows as Flags", async () => {
    answers["GET /admin/suspicious"] = [
      200,
      {
        error: 0,
        ...answer({
          scan: {
            ...answer().scan!,
            result: result({
              scripts: { ...result().scripts, agents: [{ userid: 2404, check: "agent", why: "40 of 900 requests from a script or tool, not a browser" }] },
            }),
          },
        }),
      },
    ];
    await mount();
    const repeat = [...document.querySelectorAll(".sus-repeat-list li")];
    expect(repeat).toHaveLength(1);
    expect(repeat[0]!.textContent).toContain("Pisay2020");
    expect(repeat[0]!.textContent).toContain("2 checks");
    expect(repeat[0]!.textContent).toContain("Script or tool · Long play");
    // even 1 + agents 1 + long 1 + one device group 1 + one loop 1; the reading lists do not count.
    const flags = [...document.querySelectorAll(".sus-figures .figure")].find((f) => f.textContent?.includes("Flags"));
    expect(flags?.querySelector(".figure-value")?.textContent).toBe("5");
    expect(document.querySelector('.sus-jump [data-part="1"]')?.textContent).toContain("2");
  });

  it("keeps an opened list open after a bot check", async () => {
    const many = Array.from({ length: 10 }, (_, i) => 6000 + i);
    answers["GET /admin/suspicious"] = [
      200,
      {
        error: 0,
        ...answer({
          scan: {
            ...answer().scan!,
            result: result({
              players: { ...result().players, ...Object.fromEntries(many.map((id) => [String(id), player(id, `p${id}`)])) },
              scripts: {
                ...result().scripts,
                even: [...many, 3159].map((userid) => ({ userid, check: "even", why: "30 actions in a row 9.0 s apart" })),
              },
            }),
          },
        }),
      },
    ];
    await mount();
    const list = () => document.querySelector('[data-list="scripts.even"]')!;
    expect(list().querySelectorAll(".sus-row")).toHaveLength(8);
    list().querySelector<HTMLButtonElement>(".sus-more")!.click();
    expect(list().querySelectorAll(".sus-row")).toHaveLength(11);
    const button = list().querySelector<HTMLButtonElement>('.sus-row[data-player="3159"] [data-action="bot-check"]')!;
    button.click();
    button.click();
    await flush();
    await flush();
    expect(list().querySelectorAll(".sus-row")).toHaveLength(11);
    expect(list().querySelector('.sus-row[data-player="3159"] .sus-pending')).not.toBeNull();
  });

  it("arms one Send bot check at a time, and Escape disarms it", async () => {
    answers["GET /admin/suspicious"] = [
      200,
      { error: 0, ...answer({ scan: { ...answer().scan!, result: result({ hours: { long: [{ userid: 77, check: "long", why: "x" }], tabOpen: [] } }) } }) },
    ];
    await mount();
    const first = document.querySelector<HTMLButtonElement>('.sus-row[data-player="3159"] [data-action="bot-check"]')!;
    const second = document.querySelector<HTMLButtonElement>('.sus-row[data-player="77"] [data-action="bot-check"]')!;
    first.click();
    second.click();
    expect(first.textContent).toBe("Send bot check");
    expect(second.textContent).toBe("Press again to send");
    second.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(second.textContent).toBe("Send bot check");
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });

  it("says when there is no scan yet", async () => {
    answers["GET /admin/suspicious"] = [200, { error: 0, ...answer({ scan: null, scans: [] }) }];
    await mount();
    expect(document.body.textContent).toContain("No scan has run yet");
  });
});
