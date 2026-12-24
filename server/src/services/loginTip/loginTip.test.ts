import { describe, expect, test } from "bun:test";

import type { JsonObject } from "../../types/JsonObject.js";
import { memoryRedis } from "../../testing/memoryRedis.js";
import { calculateBaseLevel } from "../base/calculateBaseLevel.js";
import {
  claimLoginTip,
  loginTipKinds,
  loginTipLeaseKey,
  QUIET_S,
  readLoginTip,
  restedKinds,
  TIP_EVERY_S,
  TIP_KINDS,
  type LeaseStore,
  type LoginTipSave,
} from "./loginTip.js";

/** The login tip's memory: who gets one, whose turn it is, none after "not again today", one device at a time. */

const NOW = 1_800_000_000;

/** The fewest points that make `level`. */
const pointsAt = (level: number): string => {
  let low = 0;
  let high = 1e12;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (calculateBaseLevel(String(middle), "0") >= level) high = middle;
    else low = middle;
  }
  return String(high);
};

const mainOf = (level: number, logintip: JsonObject | null = null, onboarding: JsonObject | null = null): LoginTipSave => ({
  points: pointsAt(level),
  basevalue: "0",
  onboarding,
  logintip,
});

describe("who gets a login tip", () => {
  test("level 10 and up, not level 9", () => {
    expect(calculateBaseLevel(pointsAt(9), "0")).toBe(9);
    expect(loginTipKinds(mainOf(9), NOW)).toEqual([]);
    expect(calculateBaseLevel(pointsAt(10), "0")).toBe(10);
    expect(loginTipKinds(mainOf(10), NOW)).toEqual([...TIP_KINDS]);
  });

  test("nobody in the guided start; an account from before it, or past it, does", () => {
    const guided = (state: string): JsonObject => ({ v: 1, guide: { state, step: "collect" } });
    expect(loginTipKinds(mainOf(12, null, guided("pending")), NOW)).toEqual([]);
    expect(loginTipKinds(mainOf(12, null, guided("active")), NOW)).toEqual([]);
    expect(loginTipKinds(mainOf(12, null, guided("done")), NOW)).toHaveLength(5);
    expect(loginTipKinds(mainOf(12, null, guided("skipped")), NOW)).toHaveLength(5);
  });
});

describe("how often", () => {
  test("again at the next login, but not within half an hour", () => {
    const at = (now: number) => restedKinds({ last: NOW, kinds: { locker: NOW }, quiet: null }, now);
    expect(at(NOW + TIP_EVERY_S - 1)).toEqual([]);
    expect(at(NOW + TIP_EVERY_S)).toEqual(["academy", "lab", "hatchery", "upgrade", "locker"]);
  });

  test("they take turns: the kind shown longest ago comes first", () => {
    const kinds = { locker: NOW - 5_000, academy: NOW - 9_000, lab: NOW - 7_000, hatchery: NOW - 8_000, upgrade: NOW - 6_000 };
    expect(restedKinds({ last: NOW - 5_000, kinds, quiet: null }, NOW)).toEqual(["academy", "hatchery", "lab", "upgrade", "locker"]);
  });

  test("none for 24 hours after \"Don't remind me again today\"", () => {
    const at = (now: number) => restedKinds({ last: NOW, kinds: {}, quiet: NOW }, now);
    expect(at(NOW + QUIET_S - 1)).toEqual([]);
    expect(at(NOW + QUIET_S)).toHaveLength(5);
  });

  test("a clock set back shows none early", () => {
    expect(restedKinds({ last: NOW + 60, kinds: {}, quiet: null }, NOW)).toEqual([]);
  });

  test("an unreadable column counts as never shown", () => {
    for (const raw of [null, undefined, 3, "x", [], { last: "soon", kinds: 7 }]) {
      expect(readLoginTip(raw)).toEqual({ last: null, kinds: {}, quiet: null });
    }
    expect(readLoginTip({ last: 5, kinds: { lab: 5, laser: 5 }, quiet: 4 })).toEqual({ last: 5, kinds: { lab: 5 }, quiet: 4 });
  });
});

describe("claiming it", () => {
  const storeOf = () => memoryRedis() as unknown as LeaseStore;

  test("two logins at once: one page gets it, and may ask again", async () => {
    const store = storeOf();
    const read = async () => mainOf(12);
    const answers = await Promise.all([
      claimLoginTip(store, read, 7, "page-on-phone", NOW),
      claimLoginTip(store, read, 7, "page-on-pc", NOW),
    ]);
    expect(answers.filter((kinds) => kinds.length > 0)).toHaveLength(1);
    const winner = (await store.get(loginTipLeaseKey(7)))!;
    expect(await claimLoginTip(store, read, 7, winner, NOW)).toHaveLength(5);
    // Another player is not held up.
    expect(await claimLoginTip(store, read, 8, "page-on-pc", NOW)).toHaveLength(5);
  });

  test("a second device whose yard loaded before the tip showed hears no from the fresh read", async () => {
    const shown = async () => mainOf(12, { last: NOW - 90, kinds: { locker: NOW - 90 } });
    expect(await claimLoginTip(storeOf(), shown, 7, "page-on-pc", NOW)).toEqual([]);
    expect(await claimLoginTip(storeOf(), async () => null, 7, "page-on-pc", NOW)).toEqual([]);
  });
});
