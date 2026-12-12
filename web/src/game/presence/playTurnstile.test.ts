// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TurnstileReport } from "@/api/playTurnstile";
import type { TurnstileApi, TurnstileRenderOptions } from "@/app/scenes/turnstile";
import { ACTION, EVERY_MS, FIRST_RUN_MS, PlayTurnstile, TOKEN_TIMEOUT_MS } from "./playTurnstile";

/**
 * The invisible Turnstile check (owner, 12 Dec 2026; record only): after the
 * game starts and every 30 minutes, a fresh token to the server, only while
 * the switch is on; no site key, a script that will not load, a widget error
 * or no token in time are sent as no token with a reason.
 */

let on: boolean;
let reports: TurnstileReport[];
let loads: number;
let rendered: TurnstileRenderOptions[];
let resets: number;
let removed: string[];
/** What the fake widget does when it runs: a token, an error, or nothing. */
let widget: (options: TurnstileRenderOptions) => void;
let tokenNo: number;

const api: TurnstileApi = {
  render: (_box, options) => {
    rendered.push(options);
    queueMicrotask(() => widget(options));
    return "w1";
  },
  reset: () => {
    resets += 1;
    queueMicrotask(() => widget(rendered[0]!));
  },
  remove: (id) => {
    removed.push(id ?? "");
  },
};

const make = (siteKey = "1x00000000000000000000BB", load: () => Promise<TurnstileApi> = async () => api) =>
  new PlayTurnstile({
    siteKey,
    status: async () => ({ error: 0, on }),
    report: async (report) => {
      reports.push(report);
      return { error: 0, on };
    },
    load: async () => {
      loads += 1;
      return load();
    },
  });

beforeEach(() => {
  vi.useFakeTimers();
  on = true;
  reports = [];
  loads = 0;
  rendered = [];
  resets = 0;
  removed = [];
  tokenNo = 0;
  widget = (options) => options.callback?.(`tok-${++tokenNo}`);
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("PlayTurnstile", () => {
  it(`runs ${FIRST_RUN_MS / 1000} s after the first game screen, then every 30 minutes, a fresh token each time`, async () => {
    const check = make();
    check.hold()();
    check.hold();
    await vi.advanceTimersByTimeAsync(FIRST_RUN_MS - 1);
    expect(loads).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(reports).toEqual([{ token: "tok-1" }]);
    expect(rendered[0]).toMatchObject({ sitekey: "1x00000000000000000000BB", action: ACTION, "refresh-expired": "manual" });
    // The widget sits in a box that takes no room.
    const box = document.querySelector<HTMLElement>(".play-turnstile")!;
    expect(box.style.width).toBe("0px");
    expect(box.getAttribute("aria-hidden")).toBe("true");

    await vi.advanceTimersByTimeAsync(EVERY_MS);
    expect(reports).toEqual([{ token: "tok-1" }, { token: "tok-2" }]);
    // One script load and one widget; the second run resets it for a fresh token.
    expect([loads, rendered.length, resets]).toEqual([1, 1, 1]);
    check.destroy();
    expect(removed).toEqual(["w1"]);
  });

  it("switch off: no script, no widget, no report", async () => {
    on = false;
    const check = make();
    check.hold();
    await vi.advanceTimersByTimeAsync(FIRST_RUN_MS + EVERY_MS);
    expect([loads, rendered.length, reports.length]).toEqual([0, 0, 0]);
    check.destroy();
  });

  it("no site key in the build: tells the server, loads nothing", async () => {
    const check = make("");
    await check.run();
    expect(reports).toEqual([{ reason: "no-site-key" }]);
    expect(loads).toBe(0);
  });

  it("the script will not load: no token, reason sent", async () => {
    const check = make("1x00000000000000000000BB", async () => {
      throw new Error("blocked");
    });
    await check.run();
    expect(reports).toEqual([{ reason: "script-not-loaded" }]);
  });

  it("the widget errors: no token, its code sent", async () => {
    widget = (options) => options["error-callback"]?.("110200");
    const check = make();
    await check.run();
    expect(reports).toEqual([{ reason: "error-110200" }]);
  });

  it(`no token in ${TOKEN_TIMEOUT_MS / 1000} s: sent as a timeout; a late token is dropped`, async () => {
    widget = () => {};
    const check = make();
    const run = check.run();
    await vi.advanceTimersByTimeAsync(TOKEN_TIMEOUT_MS);
    await run;
    expect(reports).toEqual([{ reason: "timeout" }]);
    rendered[0]!.callback?.("late");
    await vi.advanceTimersByTimeAsync(0);
    expect(reports).toEqual([{ reason: "timeout" }]);
  });

  it("a failed request is swallowed: the game never notices", async () => {
    const check = new PlayTurnstile({
      siteKey: "x",
      status: async () => {
        throw new Error("offline");
      },
      report: async () => ({}),
      load: async () => api,
    });
    await expect(check.run()).resolves.toBeUndefined();
  });

  it("stop: no more runs; a later hold (signed in again) starts again", async () => {
    const check = make();
    check.hold();
    check.stop();
    await vi.advanceTimersByTimeAsync(FIRST_RUN_MS + EVERY_MS);
    expect(reports).toEqual([]);
    check.hold();
    await vi.advanceTimersByTimeAsync(FIRST_RUN_MS);
    expect(reports.length).toBe(1);
    check.destroy();
  });
});
