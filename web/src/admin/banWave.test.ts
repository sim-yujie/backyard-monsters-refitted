// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_STORAGE_KEY } from "@/config";
import { BanWaveView } from "./banWave";
import type { BanCandidate, BanLogEntry, BanWaveList, EvidenceRow } from "./banWaveApi";

/**
 * The bot ban wave on the Suspicious play tab (patch 11.7): every candidate
 * with all seven bot signals, one row each; nothing is sent until names are
 * ticked, Ban wave is pressed and the confirm step (how many, and who) is
 * answered yes; the ban log with its evidence, and Lift needing two presses.
 */

interface Call {
  method: string;
  path: string;
  body: unknown;
}

let calls: Call[] = [];
let answers: Record<string, [number, unknown]> = {};

const signals = (hot: boolean): EvidenceRow[] => [
  { signal: "noNote", label: "No-note actions", summary: "4 days with 20+ real actions that reached the server without the game's note.", days: [{ day: "2026-12-12", value: "400", hot: true }] },
  { signal: "robotBrowser", label: "Robot browser", summary: hot ? "1 day" : "None in the days kept (webdriver flag, script agents).", days: hot ? [{ day: "2026-12-12", value: "webdriver flag 1 time", hot: true }] : [] },
  { signal: "evenTiming", label: "Even timing", summary: "None in the days kept (runs of actions at steady gaps).", days: [] },
  { signal: "longDays", label: "Long days", summary: "1 day with 12+ hours of real play.", days: [{ day: "2026-12-12", value: "20 h", hot: true }, { day: "2026-12-11", value: "4 h", hot: false }] },
  { signal: "stillMouse", label: "Still-mouse clicks", summary: "PC clicks with no mouse movement first.", days: [] },
  { signal: "pictureChecks", label: "Picture checks", summary: "No picture check in the days kept.", days: [] },
  { signal: "noTurnstile", label: "No Turnstile result", summary: "1 day with 2+ hours of play and no Cloudflare check sent at all.", days: [{ day: "2026-12-12", value: "20 h play, no result", hot: true }] },
];

const candidate = (userid: number, username: string, hot = true): BanCandidate => ({
  userid,
  username,
  level: 30,
  madeAt: "2026-01-01T00:00:00.000Z",
  noNoteDays: 4,
  noNoteActions: 495,
  signals: signals(hot),
});

const list = (candidates: BanCandidate[]): BanWaveList => ({
  candidates,
  rule: { minActions: 20, minDays: 3, windowDays: 30, maxPerWave: 200 },
  windowFrom: "2026-11-14",
  noteSince: "2026-12-10T08:00:00.000Z",
});

const logEntry = (over: Partial<BanLogEntry> = {}): BanLogEntry => ({
  id: 5,
  userid: 3159,
  username: "ZxCristian",
  waveAt: "2026-12-13T06:00:00.000Z",
  bannedBy: 9,
  bannedByName: "owner",
  liftedAt: null,
  liftedBy: null,
  liftedByName: null,
  bannedNow: true,
  evidence: candidate(3159, "ZxCristian"),
  ...over,
});

beforeEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ token: "owner-token", userId: 9 }));
  calls = [];
  answers = {
    "GET /admin/banwave": [200, { error: 0, ...list([candidate(3159, "ZxCristian"), candidate(2404, "Pisay2020", false), candidate(77, "ward14")]) }],
    "POST /admin/banwave": [200, { error: 0, waveAt: "2026-12-13T06:00:00.000Z", banned: [{ userid: 3159, username: "ZxCristian" }], skipped: [{ userid: 77, why: "notCandidate" }] }],
    "GET /admin/banwave/log": [200, { error: 0, bans: [logEntry(), logEntry({ id: 6, userid: 2404, username: "Pisay2020", liftedAt: "2026-12-13T07:00:00.000Z", liftedBy: 9, liftedByName: "owner", bannedNow: false })] }],
    "POST /admin/banwave/lift/5": [200, { error: 0, lifted: true }],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const parsed = new URL(url, "http://localhost");
      const method = init.method ?? "GET";
      calls.push({ method, path: parsed.pathname, body: init.body ? JSON.parse(String(init.body)) : null });
      // The longest matching end wins (`/banwave/log` before `/banwave`).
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

const mount = async () => {
  const said: string[] = [];
  const opened: number[] = [];
  const view = new BanWaveView({ say: (m) => said.push(m), openPlayer: (id) => opened.push(id) });
  document.body.append(view.element);
  await view.refresh();
  return { view, said, opened };
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const click = (selector: string) => (document.querySelector(selector) as HTMLElement).click();
const tick = (userid: number) => {
  const box = document.querySelector<HTMLInputElement>(`[data-tick="${userid}"]`)!;
  box.checked = true;
  box.dispatchEvent(new Event("change"));
};
const writes = () => calls.filter((c) => c.method !== "GET");

describe("the ban wave's candidates", () => {
  it("lists each candidate with every bot signal, one row each, amber where it looks like a bot", async () => {
    await mount();
    expect(document.querySelector("#bw-title")!.textContent).toContain("3");
    const row = document.querySelector('.bw-player[data-player="3159"]')!;
    expect(row.textContent).toContain("ZxCristian");
    expect(row.textContent).toContain("#3159");
    expect(row.textContent).toContain("4 days · 495 no-note actions");
    const names = [...row.querySelectorAll(".bw-signal-name")].map((el) => el.textContent);
    expect(names).toEqual(["No-note actions", "Robot browser", "Even timing", "Long days", "Still-mouse clicks", "Picture checks", "No Turnstile result"]);
    const long = row.querySelector('[data-signal="longDays"]')!;
    expect(long.classList.contains("is-hot")).toBe(true);
    expect([...long.querySelectorAll(".chip")].map((c) => [c.textContent, c.className])).toEqual([
      ["12 Dec · 20 h", "chip chip-warn"],
      ["11 Dec · 4 h", "chip chip-quiet"],
    ]);
    expect(row.querySelector('[data-signal="evenTiming"]')!.classList.contains("is-hot")).toBe(false);
    expect(document.body.textContent).toContain("3+ different days since 14 Nov with 20+ such actions each");
    // Nothing is sent by looking.
    expect(writes()).toEqual([]);
  });

  it("says a signal is unavailable when its source could not be read (patch 11.8)", async () => {
    const missing = candidate(3159, "ZxCristian");
    missing.signals = missing.signals.map((s) =>
      s.signal === "pictureChecks"
        ? { ...s, summary: "Unavailable: the picture-check log could not be read.", unavailable: "The bot-check log could not be read. Not counted against the player." }
        : s,
    );
    answers["GET /admin/banwave"] = [200, { error: 0, ...list([missing]) }];
    await mount();
    const pictures = document.querySelector('[data-signal="pictureChecks"]')!;
    expect(pictures.classList.contains("is-unavailable")).toBe(true);
    expect(pictures.querySelector(".bw-unavailable")!.textContent).toBe("Unavailable The bot-check log could not be read. Not counted against the player.");
    expect(document.querySelector('[data-signal="longDays"] .bw-unavailable')).toBeNull();
  });

  it("bans nobody until names are ticked, Ban wave pressed and the confirm step answered", async () => {
    const { said } = await mount();
    const wave = document.querySelector<HTMLButtonElement>('[data-action="ban-wave"]')!;
    expect(wave.disabled).toBe(true);
    tick(3159);
    tick(77);
    expect(document.querySelector(".bw-ticked")!.textContent).toBe("2 players ticked");
    expect(wave.disabled).toBe(false);
    wave.click();
    const confirm = document.querySelector<HTMLElement>(".bw-confirm")!;
    expect(confirm.hidden).toBe(false);
    expect(confirm.querySelector(".confirm-question")!.textContent).toBe("Ban 2 players in this wave?");
    expect(confirm.querySelector(".bw-names")!.textContent).toBe("ZxCristian, ward14.");
    expect(confirm.textContent).toContain("This account is suspended");
    expect(writes()).toEqual([]);
    // Go back: nothing sent, the ticks kept.
    [...confirm.querySelectorAll("button")].find((b) => b.textContent === "Go back")!.click();
    expect(confirm.hidden).toBe(true);
    expect(writes()).toEqual([]);
    wave.click();
    click('[data-action="confirm-wave"]');
    await flush();
    await flush();
    expect(writes()).toEqual([{ method: "POST", path: expect.stringMatching(/\/admin\/banwave$/), body: { userids: [3159, 77], count: 2 } }]);
    expect(said.at(-1)).toBe("Banned 1 player. Not banned: #77 (no longer on the list).");
  });

  it("Tick all and Clear", async () => {
    await mount();
    click('[data-action="tick-all"]');
    expect(document.querySelector(".bw-ticked")!.textContent).toBe("3 players ticked");
    expect([...document.querySelectorAll<HTMLInputElement>(".bw-tick")].every((b) => b.checked)).toBe(true);
    click('[data-action="ban-wave"]');
    expect(document.querySelector(".bw-names")!.textContent).toBe("ZxCristian, Pisay2020, ward14.");
    click('[data-action="tick-none"]');
    expect(document.querySelector(".bw-ticked")!.textContent).toBe("Tick the players to ban.");
    expect(document.querySelector<HTMLElement>(".bw-confirm")!.hidden).toBe(true);
  });

  it("says when nobody is on the list, and opens a player's account from their name", async () => {
    answers["GET /admin/banwave"] = [200, { error: 0, ...list([]) }];
    await mount();
    expect(document.querySelector(".bw-none")!.textContent).toBe("Nobody is on the list.");
    expect(document.querySelector('[data-action="ban-wave"]')).toBeNull();
    answers["GET /admin/banwave"] = [200, { error: 0, ...list([candidate(3159, "ZxCristian")]) }];
    const { opened } = await mount();
    (document.querySelectorAll<HTMLElement>('[data-action="open-player"]')[0]!).click();
    expect(opened).toEqual([3159]);
  });
});

describe("the ban log", () => {
  const openLog = async () => {
    const mounted = await mount();
    click('[data-tab="log"]');
    await flush();
    await flush();
    return mounted;
  };

  it("shows each wave with who banned, each player's state, and the evidence as it was", async () => {
    await openLog();
    const wave = document.querySelector(".bw-wave")!;
    expect(wave.querySelector("h3")!.textContent).toContain("2 players");
    expect(wave.querySelector("h3")!.textContent).toContain("by owner");
    const banned = wave.querySelector('[data-ban="5"]')!;
    expect(banned.textContent).toContain("Suspended");
    expect(banned.querySelectorAll(".bw-signal").length).toBe(7);
    const lifted = wave.querySelector('[data-ban="6"]')!;
    expect(lifted.textContent).toContain("Lifted");
    expect(lifted.querySelector('[data-action="lift"]')).toBeNull();
  });

  it("Lift needs two presses", async () => {
    const { said } = await openLog();
    const lift = document.querySelector<HTMLButtonElement>('[data-ban="5"] [data-action="lift"]')!;
    lift.click();
    expect(lift.textContent).toBe("Press again to lift");
    expect(writes()).toEqual([]);
    lift.click();
    await flush();
    await flush();
    expect(writes()).toEqual([{ method: "POST", path: expect.stringMatching(/\/admin\/banwave\/lift\/5$/), body: {} }]);
    expect(said.at(-1)).toBe("ZxCristian can sign in again.");
  });
});
