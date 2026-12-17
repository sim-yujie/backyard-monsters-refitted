// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClientErrorBatch, ClientErrorSendResult } from "@/api/clientErrors";
import { ApiError, SERVER_TROUBLE_TEXT } from "@/api/http";
import { GAME_VERSION } from "@/data/gameVersion";
import {
  BATCH_MAX,
  BATCHES_MAX,
  FIRST_SEND_DELAY_MS,
  KEEPALIVE_STACK_MAX,
  SEND_GAP_MS,
  installErrorReporter,
  isNoise,
  reportCaughtError,
  reportCaughtErrorNow,
  reportCaughtErrorWithDetail,
  reportCaughtInfo,
} from "./errorReporter";

/** The game's own error sender, for the owner's dashboard. */

let stop: (() => void) | null = null;

afterEach(() => {
  stop?.();
  stop = null;
  vi.useRealTimers();
});

const setUp = (answer: ClientErrorSendResult = "sent", signedIn = true) => {
  vi.useFakeTimers();
  const target = new EventTarget() as unknown as Window;
  const sent: { batch: ClientErrorBatch; signedIn: boolean; keepalive: boolean }[] = [];
  stop = installErrorReporter(target, {
    send: async (batch, isSignedIn, options) => {
      sent.push({ batch, signedIn: isSignedIn, keepalive: options?.keepalive === true });
      return answer;
    },
    signedIn: () => signedIn,
    context: () => ({ gameVersion: "2.0.0-beta.4", screen: "yard" }),
    now: () => Date.now(),
    setTimer: (run, ms) => setTimeout(run, ms),
    clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
  });
  const error = (message: string, filename = "https://play.test/static/index-abc.js", error?: unknown) =>
    target.dispatchEvent(new ErrorEvent("error", { message, filename, lineno: 1, colno: 20, error }));
  const rejection = (reason: unknown) => {
    const event = new Event("unhandledrejection") as Event & { reason: unknown };
    event.reason = reason;
    target.dispatchEvent(event);
  };
  return { sent, error, rejection, target };
};

describe("the error sender", () => {
  it("waits a few seconds, then sends one batch with repeats counted", async () => {
    const { sent, error, rejection } = setUp();
    error("boom", undefined, new TypeError("x is undefined"));
    error("boom", undefined, new TypeError("x is undefined"));
    rejection(new Error("load failed"));
    await vi.advanceTimersByTimeAsync(FIRST_SEND_DELAY_MS - 1);
    expect(sent).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.signedIn).toBe(true);
    expect(sent[0]!.batch).toMatchObject({ gameVersion: "2.0.0-beta.4", screen: "yard" });
    expect(sent[0]!.batch.errors).toEqual([
      expect.objectContaining({ kind: "error", message: "TypeError: x is undefined", place: "https://play.test/static/index-abc.js:1:20", count: 2 }),
      expect.objectContaining({ kind: "rejection", message: "Error: load failed", place: "", count: 1 }),
    ]);
    expect(sent[0]!.batch.errors[0]!.stack).toContain("TypeError");
  });

  it("names the full game version, patch number included, not the changelog's release", async () => {
    vi.useFakeTimers();
    const target = new EventTarget() as unknown as Window;
    const sent: ClientErrorBatch[] = [];
    stop = installErrorReporter(target, {
      send: async (batch) => {
        sent.push(batch);
        return "sent";
      },
      signedIn: () => true,
    });
    target.dispatchEvent(new ErrorEvent("error", { message: "boom", filename: "https://play.test/a.js", lineno: 1, colno: 1 }));
    await vi.advanceTimersByTimeAsync(FIRST_SEND_DELAY_MS);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.gameVersion).toBe(GAME_VERSION);
  });

  it("skips extensions, other sites' scripts and ResizeObserver warnings", async () => {
    const { sent, error } = setUp();
    error("Script error.", "");
    error("ResizeObserver loop completed with undelivered notifications.");
    error("bad", "chrome-extension://abcdef/content.js");
    await vi.advanceTimersByTimeAsync(SEND_GAP_MS * 2);
    expect(sent).toHaveLength(0);
    expect(isNoise("x", "", "at f (moz-extension://1/a.js:1:1)")).toBe(true);
    expect(isNoise("TypeError: x", "/static/a.js", "")).toBe(false);
  });

  it(`sends at most ${BATCH_MAX} kinds a batch, and batches at least ${SEND_GAP_MS / 1000} s apart`, async () => {
    const { sent, error } = setUp();
    for (let i = 0; i < BATCH_MAX + 3; i++) error(`kind ${"x".repeat(i)}`);
    await vi.advanceTimersByTimeAsync(FIRST_SEND_DELAY_MS);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.batch.errors).toHaveLength(BATCH_MAX);
    await vi.advanceTimersByTimeAsync(SEND_GAP_MS - FIRST_SEND_DELAY_MS - 1);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(FIRST_SEND_DELAY_MS + 1);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.batch.errors).toHaveLength(3);
  });

  it(`stops after ${BATCHES_MAX} batches in one page load`, async () => {
    const { sent, error } = setUp();
    for (let round = 0; round < BATCHES_MAX + 2; round++) {
      error(`round ${"x".repeat(round)}`);
      await vi.advanceTimersByTimeAsync(SEND_GAP_MS);
    }
    expect(sent).toHaveLength(BATCHES_MAX);
  });

  it("stops at once when the server says so", async () => {
    const { sent, error } = setUp("stop", false);
    error("one");
    await vi.advanceTimersByTimeAsync(FIRST_SEND_DELAY_MS);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.signedIn).toBe(false);
    error("two");
    await vi.advanceTimersByTimeAsync(SEND_GAP_MS * 3);
    expect(sent).toHaveLength(1);
  });

  it("stops listening when uninstalled", async () => {
    const { sent, error } = setUp();
    stop!();
    stop = null;
    error("after");
    await vi.advanceTimersByTimeAsync(SEND_GAP_MS);
    expect(sent).toHaveLength(0);
  });
});

describe("errors the game caught itself", () => {
  it("names a failed request's address in the report, not in what the player read (beta 9)", async () => {
    const { sent } = setUp("sent", false);
    reportCaughtError(new ApiError(SERVER_TROUBLE_TEXT, { status: 500, url: "http://play.test/worldmapv2/autoattack" }));
    await vi.advanceTimersByTimeAsync(FIRST_SEND_DELAY_MS);
    expect(sent[0]!.batch.errors[0]!.message).toBe(`ApiError: ${SERVER_TROUBLE_TEXT} (http://play.test/worldmapv2/autoattack)`);
  });

  it("sends one the game hands over (graphics off), counted like any other", async () => {
    const { sent } = setUp("sent", false);
    const error = new Error("Graphics off: WebGL is disabled due to your security policy (No available renderer)");
    error.name = "GraphicsOffError";
    reportCaughtError(error);
    reportCaughtError(error);
    await vi.advanceTimersByTimeAsync(FIRST_SEND_DELAY_MS);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.signedIn).toBe(false);
    expect(sent[0]!.batch.errors).toEqual([
      expect.objectContaining({
        kind: "error",
        message: "GraphicsOffError: Graphics off: WebGL is disabled due to your security policy (No available renderer)",
        count: 2,
      }),
    ]);
  });

  it("keeps a detail apart from the message, so the same message is one kind whatever the detail (patch 11.7)", async () => {
    const { sent } = setUp();
    reportCaughtErrorWithDetail("Graphics: graphics lowered to keep the game smooth: yard weather", "yard weather: 8.1 fps | gpu A");
    reportCaughtErrorWithDetail("Graphics: graphics lowered to keep the game smooth: yard weather", "yard weather: 12.4 fps | gpu B");
    await vi.advanceTimersByTimeAsync(FIRST_SEND_DELAY_MS);
    expect(sent[0]!.batch.errors).toEqual([
      expect.objectContaining({
        kind: "error",
        message: "Graphics: graphics lowered to keep the game smooth: yard weather",
        place: "",
        stack: "yard weather: 8.1 fps | gpu A",
        count: 2,
      }),
    ]);
  });

  it("sends a graphics fallback as info, not an error, its detail apart (owner, 17 Dec 2026)", async () => {
    const { sent } = setUp();
    reportCaughtInfo("Graphics: graphics lowered to keep the game smooth: yard weather", "yard weather: 8.1 fps | gpu A");
    reportCaughtInfo("Graphics: graphics lowered to keep the game smooth: yard weather", "yard weather: 12.4 fps | gpu B");
    reportCaughtError(new Error("boom"));
    await vi.advanceTimersByTimeAsync(FIRST_SEND_DELAY_MS);
    expect(sent[0]!.batch.errors).toEqual([
      expect.objectContaining({
        kind: "info",
        message: "Graphics: graphics lowered to keep the game smooth: yard weather",
        stack: "yard weather: 8.1 fps | gpu A",
        count: 2,
      }),
      expect.objectContaining({ kind: "error", message: "Error: boom" }),
    ]);
  });

  it("does nothing once the sender has stopped", async () => {
    const { sent } = setUp();
    stop?.();
    stop = null;
    reportCaughtError(new Error("late"));
    await vi.advanceTimersByTimeAsync(FIRST_SEND_DELAY_MS);
    expect(sent).toHaveLength(0);
  });
});

/** Patch 9.3: the map's "Preparing map" stall reports were lost when the player reloaded before the batch went. */
describe("reports that must not wait (patch 9.3)", () => {
  it("an urgent one goes at once, as a request that outlives the page, with what else was waiting", async () => {
    const { sent, error } = setUp();
    error("earlier", undefined, new TypeError("x is undefined"));
    reportCaughtErrorNow("Graphics: map loading stood still");
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.keepalive).toBe(true);
    expect(sent[0]!.batch.errors.map(({ message }) => message)).toEqual(["TypeError: x is undefined", "Graphics: map loading stood still"]);
    expect(sent[0]!.batch.errors[0]!.stack.length).toBeLessThanOrEqual(KEEPALIVE_STACK_MAX);
    // Nothing more waits: the ordinary timer was cleared.
    await vi.advanceTimersByTimeAsync(SEND_GAP_MS * 2);
    expect(sent).toHaveLength(1);
  });

  it("does not wait for the gap after a batch, nor for a batch still on its way", async () => {
    vi.useFakeTimers();
    const target = new EventTarget() as unknown as Window;
    const sent: { messages: string[]; keepalive: boolean }[] = [];
    const answers: (() => void)[] = [];
    stop = installErrorReporter(target, {
      send: (batch, _signedIn, options) => {
        sent.push({ messages: batch.errors.map(({ message }) => message), keepalive: options?.keepalive === true });
        return new Promise((resolve) => answers.push(() => resolve("sent")));
      },
      signedIn: () => true,
      now: () => Date.now(),
    });
    reportCaughtError("first");
    await vi.advanceTimersByTimeAsync(FIRST_SEND_DELAY_MS);
    expect(sent).toHaveLength(1);
    // The first batch has not answered yet, and the 30 s gap has not passed.
    reportCaughtErrorNow("urgent");
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual({ messages: ["urgent"], keepalive: true });
    for (const answer of answers) answer();
  });

  it("what is waiting goes as the page closes, instead of being dropped", async () => {
    const { sent, error, target } = setUp();
    error("one");
    expect(sent).toHaveLength(0);
    target.dispatchEvent(new Event("pagehide"));
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.keepalive).toBe(true);
    // Nothing waiting: a second leave sends nothing.
    target.dispatchEvent(new Event("pagehide"));
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(1);
  });

  it("an urgent one still counts against the page's batches", async () => {
    const { sent } = setUp();
    for (let round = 0; round < BATCHES_MAX + 2; round++) {
      reportCaughtErrorNow(`round ${round}`);
      await vi.advanceTimersByTimeAsync(0);
    }
    expect(sent).toHaveLength(BATCHES_MAX);
  });
});
