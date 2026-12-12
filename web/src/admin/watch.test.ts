// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_STORAGE_KEY } from "@/config";
import { WatchView, type WatchRow } from "./watch";

/**
 * Player watch's tab: the running and stopped watches, one watch's feed (the
 * newest first, with gap, words, device label and the mouse), Stop, the mouse
 * switch, and the card's Watch button starting one. Nothing else is sent.
 */

interface Call {
  method: string;
  path: string;
  body: unknown;
}

let calls: Call[] = [];
let answers: Record<string, [number, unknown]> = {};

const T0 = Date.parse("2031-03-10T10:00:00Z");
const running: WatchRow = {
  id: 5,
  userid: 2503,
  username: "yardtester",
  startedBy: 1,
  startedAt: new Date(T0 - 3_600_000).toISOString(),
  stoppedAt: null,
  stoppedBy: null,
  events: 3,
  deleteAt: null,
};
const stopped: WatchRow = {
  ...running,
  id: 4,
  stoppedAt: new Date(T0 - 7_200_000).toISOString(),
  startedAt: new Date(T0 - 9_000_000).toISOString(),
  deleteAt: new Date(T0 + 13 * 86_400_000).toISOString(),
};
const mouseCheck = { on: false, updatedAt: null, updatedBy: null, minClicks: 200, stillShare: 0.9, reportMinClicks: 20 };
const feed = [
  { at: T0, kind: "action", route: "POST /api/:apiVersion/bm/yard/build", detail: "yard build", device: "pc", dev: "aa", net: "nn", input: "m1" },
  { at: T0 + 4_000, kind: "action", route: "POST /api/:apiVersion/bm/yard/upgrade", detail: "yard upgrade", device: "pc", dev: "aa", net: "nn", input: "m0" },
  { at: T0 + 9_000, kind: "action", route: "POST /api/:apiVersion/bm/yard/bank", detail: "banking", device: "phone", dev: "bb", net: "nn", input: "t" },
  { at: T0 + 10_000, kind: "attacked", route: "", detail: "Raider", device: "", dev: "", net: "", input: "" },
];

beforeEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token: "owner-token", userId: 9 }));
  calls = [];
  answers = {
    "GET /admin/watch": [200, { error: 0, watches: [running, stopped], keepDays: 14, mouseCheck, live: true }],
    "GET /admin/watch/5": [200, { error: 0, watch: running, feed }],
    "POST /admin/watch/5/stop": [200, { error: 0, watch: { ...running, stoppedAt: new Date(T0).toISOString() } }],
    // No socket in a test: the live feed says it is off.
    "POST /admin/watch/ticket": [409, { error: "The live feed needs the chat server, which is off here.", reason: "noSocket" }],
    "POST /admin/watch/mouse-check": [200, { error: 0, mouseCheck: { ...mouseCheck, on: true, updatedAt: new Date(T0).toISOString() } }],
    "POST /admin/watch": [200, { error: 0, watch: running, started: true }],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const parsed = new URL(url, "http://localhost");
      const method = init.method ?? "GET";
      calls.push({ method, path: parsed.pathname, body: init.body ? JSON.parse(String(init.body)) : null });
      // The longest matching key wins (`/admin/watch/5` before `/admin/watch`).
      const key = Object.keys(answers)
        .filter((k) => {
          const [m, end] = k.split(" ");
          return m === method && parsed.pathname.endsWith(end!);
        })
        .sort((a, b) => b.length - a.length)[0];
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

const flush = () => new Promise((resolve) => setTimeout(resolve, 30));

const mount = async () => {
  const said: string[] = [];
  const navigated: (number | null)[] = [];
  const view = new WatchView({ say: (m) => said.push(m), navigate: (id) => navigated.push(id), openPlayer: () => undefined });
  document.body.append(view.element);
  await view.refresh();
  return { view, said, navigated };
};

describe("player watch's tab", () => {
  it("lists running and stopped watches, and the mouse switch off", async () => {
    await mount();
    const rows = [...document.querySelectorAll("[data-watch]")].map((li) => li.getAttribute("data-watch"));
    expect(rows).toEqual(["5", "4"]);
    expect(document.querySelector('[data-watch="5"]')!.textContent).toContain("Running");
    expect(document.querySelector('[data-watch="4"]')!.textContent).toContain("deleted");
    expect(document.querySelector('[data-watch="4"] [data-action="stop-watch"]')).toBeNull();
    expect(document.querySelector("[data-mouse-check]")!.getAttribute("data-mouse-check")).toBe("off");
  });

  it("opens a watch: newest first, gaps, words, device labels and the mouse", async () => {
    const { view } = await mount();
    await view.show({ id: "5" });
    await flush();
    const lines = [...document.querySelectorAll(".pw-feed tbody tr")].map((tr) => [...tr.children].map((c) => c.textContent));
    expect(lines.length).toBe(4);
    expect(lines[0]![2]).toBe("Attacked by Raider");
    expect(lines[1]!.slice(1)).toEqual(["+5 s", "banking", "Device D2 · phone · N1", "Touch"]);
    expect(lines[2]!.slice(1)).toEqual(["+4 s", "yard upgrade", "Device D1 · PC · N1", "Not moved"]);
    expect(lines[3]!.slice(1)).toEqual(["–", "yard build", "Device D1 · PC · N1", "Moved"]);
    expect(document.querySelector(".pw-figures")!.textContent).toContain("50%");
    expect(document.querySelector('[data-action="live-yard"]')!.getAttribute("href")).toBe("/?watchYard=2503");
    expect(document.querySelector("[data-watch-state]")!.getAttribute("data-watch-state")).toBe("off");
    expect(document.body.textContent).not.toContain("203.0.113");
  });

  it("stops a watch", async () => {
    const { view, said } = await mount();
    await view.show({ id: "5" });
    await flush();
    (document.querySelector('.pw-card [data-action="stop-watch"]') as HTMLButtonElement).click();
    await flush();
    expect(calls.some((c) => c.method === "POST" && c.path.endsWith("/admin/watch/5/stop"))).toBe(true);
    expect(said.at(-1)).toContain("Stopped watching yardtester");
  });

  it("switches the mouse check", async () => {
    await mount();
    (document.querySelector('[data-action="mouse-check"]') as HTMLButtonElement).click();
    await flush();
    expect(calls.find((c) => c.path.endsWith("/admin/watch/mouse-check"))?.body).toEqual({ on: true });
    expect(document.querySelector("[data-mouse-check]")!.getAttribute("data-mouse-check")).toBe("on");
  });

  it("the card's Watch button starts a watch and opens it", async () => {
    answers["GET /admin/watch"] = [200, { error: 0, watches: [], keepDays: 14, mouseCheck, live: true }];
    const { view, navigated, said } = await mount();
    const button = view.button({ userid: 2503, username: "yardtester" });
    expect(button.textContent).toContain("Watch");
    button.click();
    await flush();
    expect(calls.find((c) => c.method === "POST" && c.path.endsWith("/admin/watch"))?.body).toEqual({ userid: 2503 });
    expect(navigated).toEqual([5]);
    expect(said[0]).toContain("They are not told");
  });
});
