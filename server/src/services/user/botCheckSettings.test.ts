import { describe, expect, test } from "bun:test";

import {
  DEFAULT_SWITCHES,
  parseSwitchChange,
  readSwitches,
  scriptFlagBlockActive,
  scriptFlagServerAllows,
  setBotCheckSwitches,
} from "./botCheckSettings.js";
import { reportsScriptFlag } from "./scriptFlag.js";

/**
 * The bot checks' dashboard switches (owner, 12 Dec 2026, decision 11) and
 * where the script-flag block may act (decision 6: the live game only).
 */

describe("the stored switches", () => {
  test("all start on (decision 8: live at once; the Turnstile check only records)", () => {
    expect(DEFAULT_SWITCHES).toEqual({ scriptFlagBlock: true, longDayChecks: true, turnstile: true });
    expect(readSwitches(null)).toEqual(DEFAULT_SWITCHES);
  });

  test("a broken or missing field keeps its default; another check's key is ignored", () => {
    expect(readSwitches({ scriptFlagBlock: false, longDayChecks: "no", mouseCheck: true, turnstile: false })).toEqual({
      scriptFlagBlock: false,
      longDayChecks: true,
      turnstile: false,
    });
  });

  test("a change: either switch, true or false, as JSON or form text", () => {
    expect(parseSwitchChange({ longDayChecks: false })).toEqual({ longDayChecks: false });
    expect(parseSwitchChange({ scriptFlagBlock: "true", longDayChecks: "false" })).toEqual({
      scriptFlagBlock: true,
      longDayChecks: false,
    });
    expect(parseSwitchChange({ turnstile: "false" })).toEqual({ turnstile: false });
    expect(parseSwitchChange({})).toBeNull();
    expect(parseSwitchChange({ scriptFlagBlock: 1 })).toBeNull();
    expect(parseSwitchChange({ mouseCheck: true })).toBeNull();
    expect(parseSwitchChange(null)).toBeNull();
  });
});

describe("where the script-flag block acts", () => {
  test("the live game only: ENV=production or PM2's NODE_ENV=production", () => {
    expect(scriptFlagServerAllows({ ENV: "production" })).toBe(true);
    expect(scriptFlagServerAllows({ ENV: "local", NODE_ENV: "production" })).toBe(true);
    expect(scriptFlagServerAllows({ ENV: "local" })).toBe(false);
    expect(scriptFlagServerAllows({})).toBe(false);
  });

  test("SCRIPT_FLAG_BLOCK=force for a local test of the block, =off anywhere", () => {
    expect(scriptFlagServerAllows({ ENV: "local", SCRIPT_FLAG_BLOCK: "force" })).toBe(true);
    expect(scriptFlagServerAllows({ ENV: "production", SCRIPT_FLAG_BLOCK: "off" })).toBe(false);
    expect(scriptFlagServerAllows({ ENV: "production", SCRIPT_FLAG_BLOCK: "false" })).toBe(false);
  });

  test("and only with the dashboard switch on", () => {
    setBotCheckSwitches({ ...DEFAULT_SWITCHES, scriptFlagBlock: false });
    expect(scriptFlagBlockActive({ ENV: "production" })).toBe(false);
    setBotCheckSwitches(DEFAULT_SWITCHES);
    expect(scriptFlagBlockActive({ ENV: "production" })).toBe(true);
  });
});

describe("the client's report", () => {
  const ctx = (value: string) => ({ get: (name: string) => (name === "x-bym-client" ? value : "") });
  test("wd=1 says a script drives the browser; anything else does not", () => {
    expect(reportsScriptFlag(ctx("wd=1"))).toBe(true);
    expect(reportsScriptFlag(ctx("v=2; wd=1"))).toBe(true);
    expect(reportsScriptFlag(ctx("wd=0"))).toBe(false);
    expect(reportsScriptFlag(ctx("wd=10"))).toBe(false);
    expect(reportsScriptFlag(ctx(""))).toBe(false);
  });
});
