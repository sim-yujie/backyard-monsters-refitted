// @vitest-environment jsdom
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The page's start (`main.ts`) when the browser has graphics switched off:
 * the plain-HTML message, not a broken screen, and the error still sent once, as info (owner, 17 Dec 2026).
 */

const { start, reportCaughtInfo, reportCaughtErrorNowWithDetail } = vi.hoisted(() => ({
  start: vi.fn<() => Promise<void>>(),
  reportCaughtInfo: vi.fn(),
  reportCaughtErrorNowWithDetail: vi.fn(),
}));

vi.mock("@/app/App", () => ({
  App: class {
    start = start;
    destroy = vi.fn();
  },
}));
vi.mock("@/game/bugReport/errorReporter", () => ({
  installErrorReporter: vi.fn(),
  reportCaughtInfo,
  reportCaughtErrorNowWithDetail,
}));
vi.mock("@/game/bugReport/errorLog", () => ({ installErrorLog: vi.fn() }));
vi.mock("@/app/updateCheck", () => ({
  UpdateCheck: class {
    start = vi.fn();
  },
  fetchLivePage: vi.fn(),
  runningBundleName: () => null,
}));

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.resetModules();
  start.mockReset();
  reportCaughtInfo.mockReset();
  reportCaughtErrorNowWithDetail.mockReset();
  document.body.innerHTML = '<div id="game-root"></div>';
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

// `main.ts` also starts loading parts nobody here waits for: let them finish before the file ends.
afterAll(() => vi.dynamicImportSettled());

describe("starting the page", () => {
  it("shows the graphics-off message and reports it once, as info, when WebGL is off", async () => {
    // The same module copy `main.ts` will load (the registry is reset per test).
    const { GraphicsOffError } = await import("@/app/graphicsOff");
    const error = new GraphicsOffError("Graphics off: WebGL is disabled due to your security policy (No available renderer)");
    start.mockRejectedValue(error);
    await import("./main");
    await settle();
    const notice = document.querySelector("#game-root .graphics-off");
    expect(notice).not.toBeNull();
    expect(notice!.textContent).toContain("Your browser has graphics turned off");
    expect(notice!.querySelector("button")!.textContent).toBe("Retry");
    expect(reportCaughtInfo).toHaveBeenCalledTimes(1);
    expect(reportCaughtInfo).toHaveBeenCalledWith(error);
    expect(reportCaughtErrorNowWithDetail).not.toHaveBeenCalled();
  });

  it("shows the game window with Reload for any other failure", async () => {
    start.mockRejectedValue(new TypeError("x is undefined"));
    await import("./main");
    await settle();
    expect(document.querySelector(".graphics-off")).toBeNull();
    const notice = document.querySelector("#game-root .start-failed");
    expect(notice).not.toBeNull();
    expect(notice!.textContent).toContain("The game could not start.");
    expect(notice!.querySelector("button")!.textContent).toBe("Reload");
    // The error's words on the window, and an error row sent at once (bug report 112: none was).
    expect(notice!.querySelector(".start-failed__reason")!.textContent).toBe("TypeError: x is undefined");
    expect(reportCaughtInfo).not.toHaveBeenCalled();
    expect(reportCaughtErrorNowWithDetail).toHaveBeenCalledTimes(1);
    const [message, detail] = reportCaughtErrorNowWithDetail.mock.calls[0]!;
    expect(message).toBe("Start failed: TypeError: x is undefined");
    expect(detail).toMatch(/^brave=no; webgl=[^;]+; webgpu=(yes|no)/);
  });

  it("tells a Brave player to try with Shields off", async () => {
    Object.defineProperty(navigator, "brave", { value: { isBrave: () => Promise.resolve(true) }, configurable: true });
    try {
      start.mockRejectedValue(new Error("No available renderer for the current environment"));
      await import("./main");
      await settle();
      const hint = document.querySelector("#game-root .start-failed__hint");
      expect(hint!.textContent).toContain("Turn Shields off for this site");
      expect(reportCaughtErrorNowWithDetail.mock.calls[0]![1]).toMatch(/^brave=yes;/);
    } finally {
      delete (navigator as { brave?: unknown }).brave;
    }
  });
});
