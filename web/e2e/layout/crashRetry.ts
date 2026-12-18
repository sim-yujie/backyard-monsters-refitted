import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestInfo } from "@playwright/test";

/**
 * One more try only when the browser itself crashed (18 Dec 2026). WebKit on
 * a CI runner now and then dies mid-screen ("page.evaluate: Target page,
 * context or browser has been closed", "Target crashed"), failing a screen
 * whose windows were fine. playwright.config.ts allows one retry; these hooks
 * let it go ahead only when the first try's FIRST error was such a crash
 * (every later error of that try follows from it). A first try that failed on
 * the layout itself (a window cut off, a list empty, no way in) fails its
 * retry at once with that reason, so a real layout fault still fails the run
 * and costs no second boot. A crash cured by the retry shows as "flaky" in the
 * report.
 */

/** Messages of a browser or page that died, not of a layout check that failed. */
export const BROWSER_CRASH =
  /Target page, context or browser has been closed|Target crashed|Page crashed|Browser closed|browser has been closed|browser has disconnected/i;

const errorText = (error: TestInfo["errors"][number]): string =>
  [error.message, error.value, error.stack].filter(Boolean).join("\n");

/** The first try failed with a browser crash as its first error. */
export const failedOnCrash = (errors: TestInfo["errors"]): boolean =>
  errors.length > 0 && BROWSER_CRASH.test(errorText(errors[0]!));

interface FirstTry {
  readonly crash: boolean;
  readonly firstError: string;
}

const recordPath = (info: TestInfo): string =>
  join(info.project.outputDir, ".crash-retry", `${info.testId}.json`);

/** Registers the hooks for every test in the calling spec file. */
export const retryOnlyBrowserCrashes = (): void => {
  test.beforeEach(() => {
    const info = test.info();
    if (info.retry === 0) return;
    let first: FirstTry | null = null;
    try {
      first = JSON.parse(readFileSync(recordPath(info), "utf8")) as FirstTry;
    } catch {
      // No record: the first try's worker died before its hooks ran, which is a crash too.
    }
    if (first !== null && !first.crash) {
      throw new Error(
        "Not retried: the first try failed on the layout, not on a browser crash. " +
          `Its first error: ${first.firstError.slice(0, 400)}`,
      );
    }
  });
  test.afterEach(() => {
    const info = test.info();
    if (info.status === info.expectedStatus) return;
    const record: FirstTry = {
      crash: failedOnCrash(info.errors),
      firstError: info.errors[0] ? errorText(info.errors[0]) : String(info.status),
    };
    mkdirSync(join(info.project.outputDir, ".crash-retry"), { recursive: true });
    writeFileSync(recordPath(info), JSON.stringify(record));
  });
};
