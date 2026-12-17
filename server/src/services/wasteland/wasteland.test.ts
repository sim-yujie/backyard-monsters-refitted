import { describe, expect, test } from "bun:test";

import {
  THRONE_BASEID,
  WASTELAND_SLOTS,
  isWastelandBaseid,
  ringSlots,
  wastelandSlotOf,
} from "../../game-data/events/wastelandMap.js";
import type { FrostWindow } from "../events/eventSchedule/scheduleGame.js";
import type { FrostChainRecord } from "../raids/frostChain.js";
import {
  HELPER_MAX_DAMAGE,
  NO_WASTELAND,
  callRefusal,
  helperAddedDamage,
  helperShinyFor,
  ringOpensAt,
  riftOpen,
  wastelandAfter,
  wastelandInRun,
  wastelandRefusal,
  wastelandViewRefusal,
  yardStatus,
  type WastelandAttackFacts,
  type WastelandRecord,
} from "./wasteland.js";
import { wastelandView } from "./wastelandView.js";

const DAY = 86_400;
const START = 1_797_609_600;
const RUN: FrostWindow = {
  startsAt: START,
  endsAt: START + 14 * DAY,
  chance: 50,
  gapHours: 23,
  ringDays: [5, 6, 7, 8, 9],
  lootEach: [3_000_000, 4_000_000, 5_000_000, 6_000_000, 8_000_000], lootGoo: [1_200_000, 1_600_000, 2_000_000, 2_400_000, 3_200_000],
  helperShiny: 5,
  helpsPerDay: 3,
  helperMinDamage: 20,
};
/** Day 5 of the run, noon: the outer leaves are open, nothing else. */
const DAY5 = START + 4 * DAY + 12 * 3600;
const DONE: FrostChainRecord = { runStart: START, step: 5, lastAt: START + 4 * DAY, riftOpenAt: START + 4 * DAY, prizeAt: null };
const MAP: WastelandRecord = { ...NO_WASTELAND, runStart: START };
const ME = 10;
const FRIEND = 20;

const slot = (baseid: string) => wastelandSlotOf(baseid)!;
const clearedAll = (record: WastelandRecord, baseids: readonly string[]): WastelandRecord => ({
  ...record,
  cleared: { ...record.cleared, ...Object.fromEntries(baseids.map((id) => [id, DAY5])) },
});
const facts = (extra: Partial<WastelandAttackFacts> = {}): WastelandAttackFacts => ({
  window: RUN,
  now: DAY5,
  baseid: "301",
  attackerId: ME,
  ownerId: ME,
  ownerChain: DONE,
  owner: MAP,
  friends: true,
  ...extra,
});

describe("the snowflake", () => {
  test("43 yards: 18 outer leaves, 6 outer junctions, 12 inner leaves, 6 inner junctions, the throne", () => {
    expect(WASTELAND_SLOTS).toHaveLength(43);
    expect([0, 1, 2, 3, 4].map((ring) => ringSlots(ring).length)).toEqual([18, 6, 12, 6, 1]);
    expect(WASTELAND_SLOTS.map((one) => one.baseid)).toEqual(Array.from({ length: 43 }, (_, i) => String(301 + i)));
    expect(THRONE_BASEID).toBe("343");
  });

  test("each arm has 2 green junctions and 5 red leaves", () => {
    for (let arm = 0; arm < 6; arm++) {
      const mine = WASTELAND_SLOTS.filter((one) => one.arm === arm);
      expect(mine.filter((one) => one.kind === "junction")).toHaveLength(2);
      expect(mine.filter((one) => one.kind === "leaf")).toHaveLength(5);
    }
  });

  test("feeding: junction <- its 3 outer leaves; inner leaf <- its outer junction; inner junction <- its 2 inner leaves; throne <- all 6", () => {
    const outerJunction = slot("319");
    expect(outerJunction.fedBy).toEqual([0, 1, 2]);
    expect(slot("325").fedBy).toEqual([18]);
    expect(slot("337").fedBy).toEqual([24, 25]);
    expect(slot("343").fedBy).toEqual([36, 37, 38, 39, 40, 41]);
    for (const leaf of ringSlots(0)) expect(leaf.fedBy).toEqual([]);
    // Every feeder sits in the ring just outside.
    for (const one of WASTELAND_SLOTS) for (const index of one.fedBy) expect(WASTELAND_SLOTS[index]!.ring).toBe(one.ring - 1);
  });

  test("leaves easier, junctions tougher, the throne hardest", () => {
    const tough = (ring: number) => ringSlots(ring)[0]!.toughness;
    expect(tough(0)).toBeLessThan(tough(1));
    expect(tough(2)).toBeLessThan(tough(3));
    expect(Math.max(...WASTELAND_SLOTS.map((one) => one.toughness))).toBe(tough(4));
    expect(WASTELAND_SLOTS.filter((one) => one.toughness === tough(4))).toHaveLength(1);
  });

  test("every slot names a layout id; only 301-343 are Wasteland yards", () => {
    for (const one of WASTELAND_SLOTS) expect(one.layoutId).toMatch(/^[a-z0-9]+:/);
    expect(isWastelandBaseid("300")).toBe(false);
    expect(isWastelandBaseid("344")).toBe(false);
    expect(isWastelandBaseid("201")).toBe(false);
    expect(isWastelandBaseid("abc")).toBe(false);
  });
});

describe("the calendar", () => {
  test("ring k opens at the start of its day; day 1 is the run's first", () => {
    expect(ringOpensAt(RUN, 0)).toBe(START + 4 * DAY);
    expect(ringOpensAt(RUN, 4)).toBe(START + 8 * DAY);
    expect(ringOpensAt({ ...RUN, ringDays: [1, 1, 1, 1, 1] }, 4)).toBe(START);
  });

  test("a later ring set to an earlier day opens with the one before", () => {
    expect(ringOpensAt({ ...RUN, ringDays: [5, 3, 7, 8, 9] }, 1)).toBe(START + 4 * DAY);
  });

  test("on a dev server's fast clock (1 day = 900 s) the rings open on fast days", () => {
    const fast: FrostWindow = { ...RUN, daySeconds: 900 };
    expect(ringOpensAt(fast, 0)).toBe(START + 4 * 900);
    expect(ringOpensAt(fast, 4)).toBe(START + 8 * 900);
    // The outer ring waits until its fast day, then opens.
    expect(yardStatus(slot("301"), MAP, fast, START + 4 * 900 - 1)).toBe("waiting");
    expect(yardStatus(slot("301"), MAP, fast, START + 4 * 900)).toBe("open");
    // Without the fast clock, the same window keeps real days.
    expect(yardStatus(slot("301"), MAP, RUN, START + 4 * 900)).toBe("waiting");
  });

  test("the rift is open only once step 5 landed in this run, and only while it runs", () => {
    expect(riftOpen(DONE, RUN, DAY5)).toBe(true);
    expect(riftOpen({ ...DONE, step: 4 }, RUN, DAY5)).toBe(false);
    // Last year's chain: this run starts it again.
    expect(riftOpen({ ...DONE, runStart: START - 365 * DAY }, RUN, DAY5)).toBe(false);
    expect(riftOpen(DONE, RUN, RUN.endsAt)).toBe(false);
    expect(riftOpen(DONE, null, DAY5)).toBe(false);
  });
});

describe("which yards may be attacked", () => {
  test("day 5: outer leaves open; an outer junction waits for its day", () => {
    expect(yardStatus(slot("301"), MAP, RUN, DAY5)).toBe("open");
    expect(yardStatus(slot("319"), clearedAll(MAP, ["301", "302", "303"]), RUN, DAY5)).toBe("waiting");
  });

  test("day 6: a junction opens only once all three of its leaves are cleared", () => {
    const day6 = DAY5 + DAY;
    expect(yardStatus(slot("319"), clearedAll(MAP, ["301", "302"]), RUN, day6)).toBe("locked");
    expect(yardStatus(slot("319"), clearedAll(MAP, ["301", "302", "303"]), RUN, day6)).toBe("open");
    // Another arm's leaves do not feed it.
    expect(yardStatus(slot("319"), clearedAll(MAP, ["304", "305", "306"]), RUN, day6)).toBe("locked");
  });

  test("a cleared yard stays cleared", () => {
    expect(yardStatus(slot("301"), clearedAll(MAP, ["301"]), RUN, DAY5)).toBe("cleared");
    expect(wastelandRefusal(facts({ owner: clearedAll(MAP, ["301"]) }))).toBe("cleared");
  });

  test("the start's gates, in order", () => {
    expect(wastelandRefusal(facts())).toBeNull();
    expect(wastelandRefusal(facts({ window: null }))).toBe("off");
    expect(wastelandRefusal(facts({ now: RUN.endsAt }))).toBe("off");
    expect(wastelandRefusal(facts({ baseid: "201" }))).toBe("notWasteland");
    expect(wastelandRefusal(facts({ ownerChain: { ...DONE, step: 4 } }))).toBe("riftClosed");
    expect(wastelandRefusal(facts({ baseid: "319" }))).toBe("waiting");
    expect(wastelandRefusal(facts({ baseid: "319", now: DAY5 + DAY }))).toBe("locked");
  });

  test("a friend may attack only the yard the owner called for help on", () => {
    const called = { ...MAP, call: { baseid: "302", at: DAY5 } };
    expect(wastelandRefusal(facts({ attackerId: FRIEND, owner: called, baseid: "302" }))).toBeNull();
    expect(wastelandRefusal(facts({ attackerId: FRIEND, owner: called, baseid: "301" }))).toBe("noCall");
    expect(wastelandRefusal(facts({ attackerId: FRIEND, owner: MAP, baseid: "302" }))).toBe("noCall");
    expect(wastelandRefusal(facts({ attackerId: FRIEND, owner: called, baseid: "302", friends: false }))).toBe("notFriend");
  });

  test("View (owner, 12 Dec 2026): every yard of the own map but a cleared one, locked and waiting too", () => {
    expect(wastelandViewRefusal(facts())).toBeNull();
    // 319 waits for its day, then is locked behind its leaves: both may be looked at, neither attacked.
    expect(wastelandViewRefusal(facts({ baseid: "319" }))).toBeNull();
    expect(wastelandRefusal(facts({ baseid: "319" }))).toBe("waiting");
    expect(wastelandViewRefusal(facts({ baseid: "319", now: DAY5 + DAY }))).toBeNull();
    expect(wastelandRefusal(facts({ baseid: "319", now: DAY5 + DAY }))).toBe("locked");
    // The Ice Throne, days away.
    expect(wastelandViewRefusal(facts({ baseid: "343" }))).toBeNull();
    // A cleared yard kept nothing to show.
    expect(wastelandViewRefusal(facts({ owner: clearedAll(MAP, ["301"]) }))).toBe("cleared");
    // The run's own gates, as the attack's.
    expect(wastelandViewRefusal(facts({ window: null }))).toBe("off");
    expect(wastelandViewRefusal(facts({ baseid: "201" }))).toBe("notWasteland");
    expect(wastelandViewRefusal(facts({ ownerChain: { ...DONE, step: 4 } }))).toBe("riftClosed");
  });

  test("View of a friend's map: only the yard they called for help on, never a stranger's", () => {
    const called = { ...MAP, call: { baseid: "302", at: DAY5 } };
    expect(wastelandViewRefusal(facts({ attackerId: FRIEND, owner: called, baseid: "302" }))).toBeNull();
    expect(wastelandViewRefusal(facts({ attackerId: FRIEND, owner: called, baseid: "301" }))).toBe("noCall");
    expect(wastelandViewRefusal(facts({ attackerId: FRIEND, owner: called, baseid: "319" }))).toBe("noCall");
    expect(wastelandViewRefusal(facts({ attackerId: FRIEND, owner: MAP, baseid: "302" }))).toBe("noCall");
    expect(wastelandViewRefusal(facts({ attackerId: FRIEND, owner: called, baseid: "302", friends: false }))).toBe("notFriend");
  });

  test("a call for help names an open yard of the caller's own map", () => {
    expect(callRefusal(RUN, DAY5, DONE, MAP, "301")).toBeNull();
    expect(callRefusal(RUN, DAY5, DONE, MAP, "319")).toBe("waiting");
    expect(callRefusal(RUN, DAY5, DONE, clearedAll(MAP, ["301"]), "301")).toBe("cleared");
    expect(callRefusal(RUN, DAY5, { ...DONE, step: 3 }, MAP, "301")).toBe("riftClosed");
    expect(callRefusal(null, DAY5, DONE, MAP, "301")).toBe("off");
  });
});

describe("damage stays, a yard clears once", () => {
  const hit = { baseid: "301", health: { "1": 500, "2": 0 }, loot: { r1: 100, r2: 0, r3: 0, r4: 7 }, now: DAY5 };

  test("an attack below 90% keeps the fight's health, defenders and damage, and adds up the loot", () => {
    const first = wastelandAfter(MAP, { ...hit, damage: 40, monsters: { C1: 3 } });
    expect(first.cleared).toBe(false);
    expect(first.record.yards["301"]).toEqual({ health: { "1": 500, "2": 0 }, looted: { r1: 100, r2: 0, r3: 0, r4: 7 }, monsters: { C1: 3 }, damage: 40 });
    const second = wastelandAfter(first.record, { ...hit, damage: 70, health: { "1": 100, "2": 0 } });
    expect(second.record.yards["301"]).toEqual({
      health: { "1": 100, "2": 0 },
      looted: { r1: 200, r2: 0, r3: 0, r4: 14 },
      monsters: { C1: 3 },
      damage: 70,
    });
  });

  test("90% clears it, forgets what it kept and ends a call on it", () => {
    const kept = wastelandAfter(MAP, { ...hit, damage: 40 }).record;
    const landing = wastelandAfter({ ...kept, call: { baseid: "301", at: DAY5 } }, { ...hit, damage: 90 });
    expect(landing.cleared).toBe(true);
    expect(landing.record.cleared["301"]).toBe(DAY5);
    expect(landing.record.yards["301"]).toBeUndefined();
    expect(landing.record.call).toBeNull();
  });

  test("a second landing on a cleared yard changes nothing", () => {
    const once = wastelandAfter(MAP, { ...hit, damage: 100 }).record;
    const again = wastelandAfter(once, { ...hit, damage: 30, now: DAY5 + 60 });
    expect(again.cleared).toBe(false);
    expect(again.record).toBe(once);
  });

  test("the throne cleared marks the Krampus prize", () => {
    const landing = wastelandAfter(MAP, { ...hit, baseid: THRONE_BASEID, damage: 95 });
    expect(landing.throneCleared).toBe(true);
    expect(landing.record.throneClearedAt).toBe(DAY5);
    expect(landing.mapCleared).toBe(false);
  });

  test("the last of the 43 yards cleared clears the map (Frostmaw's word on it), whichever yard it is", () => {
    const allBut = (last: string) => clearedAll(MAP, WASTELAND_SLOTS.map((slot) => slot.baseid).filter((id) => id !== last));
    expect(wastelandAfter(allBut("301"), { ...hit, damage: 95 }).mapCleared).toBe(true);
    expect(wastelandAfter(allBut(THRONE_BASEID), { ...hit, baseid: THRONE_BASEID, damage: 95 })).toMatchObject({ throneCleared: true, mapCleared: true });
    // A yard left standing, or the last but one cleared: not yet.
    expect(wastelandAfter(allBut("301"), { ...hit, damage: 60 }).mapCleared).toBe(false);
    expect(wastelandAfter(allBut("302"), { ...hit, damage: 95 }).mapCleared).toBe(false);
  });

  test("a helper's attack never clears: the yard keeps 89% at most, the call stays (owner, 13 Dec 2026)", () => {
    const called: WastelandRecord = { ...MAP, call: { baseid: "301", at: DAY5 } };
    for (const damage of [90, 95, 100]) {
      const landing = wastelandAfter(called, { ...hit, damage, help: true });
      expect(landing).toMatchObject({ cleared: false, throneCleared: false, mapCleared: false });
      expect(landing.record.cleared["301"]).toBeUndefined();
      expect(landing.record.yards["301"]?.damage).toBe(HELPER_MAX_DAMAGE);
      expect(landing.record.call).toEqual({ baseid: "301", at: DAY5 });
    }
    // Under the cap a help keeps what it did, as any attack.
    expect(wastelandAfter(called, { ...hit, damage: 60, help: true }).record.yards["301"]?.damage).toBe(60);
    expect(HELPER_MAX_DAMAGE).toBe(89);
  });

  test("a helper on the Ice Throne never marks the Krampus; the owner after them does", () => {
    const held = wastelandAfter(MAP, { ...hit, baseid: THRONE_BASEID, damage: 100, help: true });
    expect(held.throneCleared).toBe(false);
    expect(held.record.throneClearedAt).toBeNull();
    expect(held.record.yards[THRONE_BASEID]?.damage).toBe(89);
    const finished = wastelandAfter(held.record, { ...hit, baseid: THRONE_BASEID, damage: 91 });
    expect(finished).toMatchObject({ cleared: true, throneCleared: true });
    expect(finished.record.throneClearedAt).toBe(DAY5);
  });

  test("the last yard cleared by a helper is not the map's clear", () => {
    const allBut = clearedAll(MAP, WASTELAND_SLOTS.map((slot) => slot.baseid).filter((id) => id !== "301"));
    expect(wastelandAfter(allBut, { ...hit, damage: 100, help: true }).mapCleared).toBe(false);
  });

  test("a new run starts a fresh map, keeping only the Krampus claim", () => {
    const old: WastelandRecord = { ...clearedAll(MAP, ["301"]), throneClearedAt: DAY5, krampusClaimedAt: DAY5 };
    const next = wastelandInRun(old, { startsAt: START + 365 * DAY });
    expect(next).toEqual({ ...NO_WASTELAND, runStart: START + 365 * DAY, krampusClaimedAt: DAY5 });
    expect(wastelandInRun(old, RUN)).toBe(old);
  });
});

describe("the helper's Shiny (owner, 12-13 Dec 2026: 20 points of damage, once per yard, 15 a day)", () => {
  // A friend's attack that took a called yard from 30% to 50%: 20 points of its own.
  const help = { isHelp: true, damageBefore: 30, damageAfter: 50, paidForYard: false, paidToday: 0 };

  test("an attack that adds 20 points of damage itself pays; 19 does not", () => {
    expect(helperShinyFor(RUN, help)).toBe(5);
    expect(helperShinyFor(RUN, { ...help, damageAfter: 49 })).toBe(0);
    expect(helperShinyFor(RUN, { ...help, damageBefore: 0, damageAfter: 20 })).toBe(5);
    expect(helperShinyFor(RUN, { ...help, damageBefore: 0, damageAfter: 19.9 })).toBe(0);
  });

  test("the yard's total does not count: 70% to 85% is 15 points, no Shiny", () => {
    expect(helperShinyFor(RUN, { ...help, damageBefore: 70, damageAfter: 85 })).toBe(0);
  });

  test("a yard taken 0 to 15 pays nothing; the clear no longer pays a helper (13 Dec 2026: only the caller clears)", () => {
    expect(helperShinyFor(RUN, { ...help, damageBefore: 0, damageAfter: 15 })).toBe(0);
    // 85 to 100 in the fight: 15 points of its own, held at 89% on the map, no Shiny.
    expect(helperShinyFor(RUN, { ...help, damageBefore: 85, damageAfter: 100 })).toBe(0);
  });

  test("the points are the fight's own, before the 89% cap holds the yard back", () => {
    // 75 to 100 in the fight is 25 points, though the yard keeps 89% (14 points).
    expect(helperShinyFor(RUN, { ...help, damageBefore: 75, damageAfter: 100 })).toBe(5);
    expect(helperShinyFor(RUN, { ...help, damageBefore: 15, damageAfter: 92 })).toBe(5);
  });

  test("a yard already paid to this helper pays nothing more, cleared or not", () => {
    expect(helperShinyFor(RUN, { ...help, paidForYard: true })).toBe(0);
    expect(helperShinyFor(RUN, { ...help, damageAfter: 95, paidForYard: true })).toBe(0);
  });

  test("the 4th paid help of the day pays nothing: 3 helps, 15 Shiny a day at most", () => {
    expect(helperShinyFor(RUN, { ...help, paidToday: 2 })).toBe(5);
    expect(helperShinyFor(RUN, { ...help, paidToday: 3 })).toBe(0);
    expect(helperShinyFor(RUN, { ...help, damageAfter: 100, paidToday: 3 })).toBe(0);
    expect(RUN.helperShiny * RUN.helpsPerDay).toBe(15);
  });

  test("a solo attack on the player's own map pays nothing", () => {
    expect(helperShinyFor(RUN, { ...help, isHelp: false })).toBe(0);
    expect(helperShinyFor(RUN, { ...help, isHelp: false, damageBefore: 0, damageAfter: 100 })).toBe(0);
  });

  test("the dashboard's numbers rule: the Shiny, the helps a day and the damage", () => {
    expect(helperShinyFor({ ...RUN, helperShiny: 12 }, { ...help, paidToday: 2 })).toBe(12);
    expect(helperShinyFor({ ...RUN, helperMinDamage: 30 }, help)).toBe(0);
    expect(helperShinyFor({ ...RUN, helperMinDamage: 30 }, { ...help, damageAfter: 60 })).toBe(5);
  });
});

describe("who helped (patch 11.9, owner 16 Dec 2026)", () => {
  test("the points a helper's attack added are the fight's own, whole, the same the Shiny weighs", () => {
    expect(helperAddedDamage({ damageBefore: 10, damageAfter: 44 })).toBe(34);
    // 75 to 100 in the fight: 25 points, though the cap holds the yard at 89%.
    expect(helperAddedDamage({ damageBefore: 75, damageAfter: 100 })).toBe(25);
    expect(helperAddedDamage({ damageBefore: 10.9, damageAfter: 30.2 })).toBe(20);
    expect(helperAddedDamage({ damageBefore: 50, damageAfter: 40 })).toBe(0);
  });

  const HELPED = [
    { username: "Shiro", baseid: "302", damage: 34, at: DAY5, seen: false },
    { username: "Kuro", baseid: "302", damage: 21, at: DAY5 - 60, seen: true },
  ];
  const view = (owner: { userid: number; username: string } | null, window: FrostWindow | null = RUN) =>
    wastelandView({ window, now: DAY5, chain: DONE, record: MAP, owner, friendCalls: [], helped: HELPED });

  test("the own map carries the paid helps as read; a friend's map and a closed run carry none", () => {
    expect(view(null).helped).toEqual(HELPED);
    expect(view({ userid: FRIEND, username: "Friend" }).helped).toEqual([]);
    expect(view(null, null).helped).toEqual([]);
    expect(wastelandView({ window: RUN, now: DAY5, chain: DONE, record: MAP, owner: null, friendCalls: [] }).helped).toEqual([]);
  });

  test("the player's own thank-you notes ride on their own map while the run is on, never a friend's (patch 11.10)", () => {
    const THANKS = [{ username: "uwupeasant", baseid: "304", damage: 27, at: DAY5, seen: false }];
    const thanked = (owner: { userid: number; username: string } | null, window: FrostWindow | null = RUN) =>
      wastelandView({ window, now: DAY5, chain: DONE, record: MAP, owner, friendCalls: [], thanks: THANKS }).thanks;
    expect(thanked(null)).toEqual(THANKS);
    expect(thanked({ userid: FRIEND, username: "Friend" })).toEqual([]);
    expect(thanked(null, null)).toEqual([]);
    expect(wastelandView({ window: RUN, now: DAY5, chain: DONE, record: MAP, owner: null, friendCalls: [] }).thanks).toEqual([]);
  });
});
